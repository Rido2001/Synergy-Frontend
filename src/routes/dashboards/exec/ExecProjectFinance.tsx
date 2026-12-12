import { isActiveProject } from "@/lib/project-status";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Panel } from "@/components/data-display/Panel";
import { EmptyState } from "@/components/chrome/EmptyState";
import { ConsumedBar } from "@/components/data-display/ProgressBar";
import { getFinProjectHealth, type FinProjectRow } from "@/lib/data-api";
import { cn, fmtMoney } from "@/lib/utils";
import { ExecPageMeta, ExecState, HeroStat, RagCell, VarianceChip, fmtPct, useCanOpen, useExecFilters, useExecQuery } from "./_exec-lib";
import { rowLink } from "@/lib/row-link";
import { REPORT_TABLE_MAX_H } from "../_dashboard-lib";

type SortKey = "risk" | "name" | "revenue" | "grossProfit" | "gpPct" | "invoiced" | "collectedPct" | "outstanding" | "overdue" | "unbilled";

/** Financial health per project: period revenue (recognised GL income) vs phased WBS plan, gross
 *  margin and budget use, plus the billing position to date — invoiced, collected, outstanding,
 *  overdue and unbilled (WBS plan earned to date less invoiced). Rows open the project scorecard. */
export function ExecProjectFinance() {
  const navigate = useNavigate();
  const { linkTo } = useExecFilters();
  const canOpen = useCanOpen();
  // Overdue drills to Revenue & Billing; PMO, without it, to Receivables
  const overduePage = canOpen("exec-billing") ? "/exec/billing" : "/exec/receivables";
  const q = useExecQuery("fin-project-health", getFinProjectHealth);
  const [search, setSearch] = useState("");
  const [atRiskOnly, setAtRiskOnly] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "risk", desc: false });

  const projects = useMemo(() => q.data?.projects ?? [], [q.data]);
  const totals = useMemo(() => {
    const t = { revenue: 0, plan: 0, cogs: 0, invoiced: 0, invoicedGross: 0, collected: 0, outstanding: 0, overdue: 0, overdueCount: 0, unbilled: 0, G: 0, A: 0, R: 0 };
    projects.forEach((p) => {
      t.revenue += p.revenue;
      t.plan += p.plan;
      t.cogs += p.cogs;
      t.invoiced += p.invoiced;
      t.invoicedGross += p.invoicedGross;
      t.collected += p.collected;
      t.outstanding += p.outstanding;
      t.overdue += p.overdue;
      t.overdueCount += p.overdueCount;
      t.unbilled += p.unbilled;
      if (p.overallRag) t[p.overallRag]++;
    });
    return t;
  }, [projects]);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = projects.filter(
      (p) =>
        (!atRiskOnly || p.overallRag === "R" || p.overallRag === "A") &&
        (!needle || `${p.ref} ${p.name} ${p.customer?.name ?? ""} ${p.projectManager?.name ?? ""}`.toLowerCase().includes(needle)),
    );
    if (sort.key === "risk") return list; // server order: worst RAG, then revenue variance
    const value = (p: FinProjectRow): number | string =>
      sort.key === "name" ? p.name.toLowerCase() : ((p[sort.key as Exclude<SortKey, "risk" | "name">] as number | null) ?? -Infinity);
    return [...list].sort((a, b) => {
      const va = value(a), vb = value(b);
      const c = va < vb ? -1 : va > vb ? 1 : 0;
      return sort.desc ? -c : c;
    });
  }, [projects, search, atRiskOnly, sort]);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="project financials" />;

  const gp = totals.revenue - totals.cogs;
  // Same base as the backend's per-project collectedPct: gross invoices, credit memos left out
  const collectedPct = totals.invoicedGross > 0 ? (totals.collected / totals.invoicedGross) * 100 : null;
  const revenueVarPct = totals.plan > 0 ? ((totals.revenue - totals.plan) / totals.plan) * 100 : null;
  const revenueRag = revenueVarPct == null ? null : revenueVarPct >= -5 ? "G" : revenueVarPct >= -15 ? "A" : "R";

  const header = (key: SortKey, label: string, num = true) => (
    <th className={num ? "num" : undefined}>
      <button
        type="button"
        className="inline-flex items-center gap-1 uppercase hover:text-text-1"
        onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : num }))}
      >
        {label}
        {sort.key === key && (sort.desc ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </button>
    </th>
  );

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated} period={q.data.period}>
        <span className="text-xs text-text-3">
          {projects.length} projects in the period, {projects.filter((p) => isActiveProject(p.status)).length} active · revenue, plan and margin for the period · billing position as of {q.data.asOf}
        </span>
      </ExecPageMeta>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <HeroStat label="Recognised revenue" value={fmtMoney(totals.revenue)} rag={revenueRag} sub={<VarianceChip value={revenueVarPct} rag={revenueRag} suffix={`of ${fmtMoney(totals.plan)} plan`} />} />
        <HeroStat label="Gross margin" value={fmtPct(totals.revenue > 0 ? (gp / totals.revenue) * 100 : null, 1)} rag={gp < 0 ? "R" : undefined} sub={`${fmtMoney(gp)} gross profit`} />
        <HeroStat label="Invoiced to date" value={fmtMoney(totals.invoiced)} sub={`${fmtPct(collectedPct)} collected · ${fmtMoney(totals.outstanding)} outstanding`} />
        <HeroStat
          label="Overdue"
          value={fmtMoney(totals.overdue)}
          rag={totals.overdue > 0 ? "R" : "G"}
          sub={`${totals.overdueCount} invoice${totals.overdueCount === 1 ? "" : "s"} · view ${canOpen("exec-billing") ? "billing" : "receivables"}`}
          to={linkTo(overduePage)}
        />
        <HeroStat label="Unbilled revenue" value={fmtMoney(totals.unbilled)} rag={totals.unbilled > 0 ? "A" : undefined} sub="WBS revenue × % complete, not invoiced" className="col-span-2 md:col-span-1" />
      </div>

      <Panel
        title="Financial health per project"
        sub={`${projects.length} projects · ${totals.R} red, ${totals.A} amber · click a project for its scorecard`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="h-8 w-44 rounded-md border border-[var(--grid-strong)] bg-background px-2 text-sm outline-none focus:border-[var(--accent)]"
              placeholder="Search projects…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search projects"
            />
            <button type="button" className={cn("btn sm", atRiskOnly && "primary")} aria-pressed={atRiskOnly} onClick={() => setAtRiskOnly((v) => !v)}>
              At risk only
            </button>
          </div>
        }
        flush
        maxBodyHeight={REPORT_TABLE_MAX_H}
      >
        {rows.length === 0 ? (
          <EmptyState title="No projects" description="No projects match this selection." />
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                {header("name", "Project", false)}
                {header("revenue", "Revenue")}
                <th className="text-center">vs Plan</th>
                <th className="num" title="Cost of sales posted to the project (third-party cost)">
                  Cost
                </th>
                {header("grossProfit", "Gross profit")}
                {header("gpPct", "GP %")}
                <th className="num">Budget used</th>
                {header("invoiced", "Invoiced")}
                {header("collectedPct", "Collected")}
                {header("outstanding", "Outstanding")}
                {header("overdue", "Overdue")}
                {header("unbilled", "Unbilled")}
                <th className="text-center">
                  <button type="button" className="uppercase hover:text-text-1" onClick={() => setSort({ key: "risk", desc: false })}>
                    Overall
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} {...rowLink(() => navigate(`/scorecard/${p.id}`), `Open ${p.name} scorecard`)}>
                  <td style={{ minWidth: 200, maxWidth: 260 }}>
                    <div className="strong truncate">{p.name}</div>
                    <div className="muted truncate text-xs">
                      {p.ref} · {p.customer?.name || "—"} · {p.projectManager?.name || "No PM"}
                    </div>
                  </td>
                  <td className="num mono-tnum">{fmtMoney(p.revenue)}</td>
                  <td className="text-center">
                    <RagCell rag={p.revenueRag} title={`Plan to date ${fmtMoney(p.plan)}`}>
                      {p.revenueVarPct == null ? "—" : `${p.revenueVarPct >= 0 ? "+" : ""}${p.revenueVarPct.toFixed(0)}%`}
                    </RagCell>
                  </td>
                  <td className="num mono-tnum">{fmtMoney(p.cogs)}</td>
                  <td className={cn("num mono-tnum", p.grossProfit < 0 && "text-red")}>{fmtMoney(p.grossProfit)}</td>
                  <td className={cn("num mono-tnum", p.grossProfit < 0 && "text-red")}>{fmtPct(p.gpPct, 1)}</td>
                  <td className="num" style={{ minWidth: 120 }}>
                    {p.approvedBudget > 0 ? (
                      <div className="flex items-center gap-2">
                        <ConsumedBar actual={p.actualBudget} committed={p.committedBudget} budget={p.approvedBudget} />
                        <span className="mono-tnum w-9 text-right">{fmtPct(p.consumedPct)}</span>
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="num mono-tnum" title={`Plan total ${fmtMoney(p.revenuePlanTotal)}`}>
                    {fmtMoney(p.invoiced)}
                  </td>
                  <td className="num mono-tnum">{fmtPct(p.collectedPct)}</td>
                  <td className="num mono-tnum">{fmtMoney(p.outstanding)}</td>
                  <td className="num">
                    {p.overdue > 0 ? (
                      <Link
                        to={linkTo(overduePage, { project: p.id, projectName: `${p.ref} · ${p.name}` })}
                        onClick={(e) => e.stopPropagation()}
                        title={`${p.overdueCount} overdue invoice(s), oldest ${p.maxDaysOverdue} days`}
                      >
                        <RagCell rag={p.billingRag}>{fmtMoney(p.overdue)}</RagCell>
                      </Link>
                    ) : (
                      <span className="text-text-3">—</span>
                    )}
                  </td>
                  <td className={cn("num mono-tnum", p.unbilled > 0 && "text-amber")} title={p.noWbsRevenue ? "No WBS revenue estimate: earned can't be measured" : p.preGoLive ? "Started before go-live: invoices paid before go-live aren't in NetSuite, so it isn't measured" : `Earned ${fmtMoney(p.earnedByProgress)} (WBS revenue × % complete)`}>
                    {p.unbilled > 0 ? fmtMoney(p.unbilled) : "—"}
                  </td>
                  <td className="text-center">
                    <RagCell rag={p.overallRag}>{p.overallRag ?? "—"}</RagCell>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <p className="text-xs leading-relaxed text-text-3">
        <b className="font-medium text-text-2">Recognised revenue</b> is income posted to the project in the period, against the WBS revenue plan phased to date.{" "}
        <b className="font-medium text-text-2">Collected</b> is customer payments only; a credit note reduces invoiced and is never collected.{" "}
        <b className="font-medium text-text-2">Unbilled</b> is the WBS revenue estimate × reported % complete, less everything invoiced (not measured without a
        WBS revenue estimate or for projects started before go-live). Overall is the worst of revenue, budget, schedule and billing (overdue invoices), the
        same rule on every page; gross profit is shown on its own.
      </p>
    </>
  );
}
