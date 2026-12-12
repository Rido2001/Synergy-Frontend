import { Fragment, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Panel } from "@/components/data-display/Panel";
import { getExecFinancials, type ExecFinancials as ExecFinancialsData, type ExecGlLineQuery, type PnlAccountType } from "@/lib/data-api";
import { cn, fmtMoney } from "@/lib/utils";
import { DASHBOARD_TABLE_MAX_H, REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { BulletList, ComboChart, HBarChart, WaterfallChart } from "./_exec-charts";
import { EXEC_THRESHOLDS, ExecPageMeta, ExecState, HeroStat, fmtPct, monthLabel, useExecFilters, useExecQuery, useToggleSet } from "./_exec-lib";
import { GlLinesModal } from "./GlLinesModal";
import { cellLink, rowLink, rowToggle } from "@/lib/row-link";
import { allowedRouteIds } from "@/lib/permissions";
import type { RoleKey } from "@/lib/roles";
import { useSettings } from "@/context/SettingsContext";

/** P&L (GL postings, consolidated), revenue vs WBS plan and gross profit. Every P&L figure drills
 *  to its posting lines, and from there to the transaction. */
export function ExecFinancials() {
  const navigate = useNavigate();
  const { linkTo, update } = useExecFilters();
  const { role } = useSettings();
  // Roles without Department Performance drill to the department's budget vs actual instead
  const canOpenDept = allowedRouteIds(role.id as RoleKey).has("exec-departments");
  const openDept = (d: { id: string; name: string }) =>
    navigate(canOpenDept ? linkTo(`/exec/departments/${d.id}`) : linkTo("/exec/budget/departments", { department: d.id, departmentName: d.name }));
  const q = useExecQuery("financials", getExecFinancials);
  const [cell, setCell] = useState<{ query: ExecGlLineQuery; title: string } | null>(null);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="financials" />;
  const { pnl, trend, byDepartment, revenueVsPlan, byCustomer, scopedToProjects, unlinked } = q.data;
  const t = pnl.totals;

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated} period={q.data.period} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <HeroStat label="Revenue" value={fmtMoney(t.revenue)} spark={trend.map((m) => m.revenue)} sub={scopedToProjects ? "Project-tagged GL" : unlinked.total > 0 ? `GL income · ${fmtMoney(unlinked.total)} not linked to projects` : "GL income"} />
        <HeroStat label="Cost of sales" value={fmtMoney(t.cogs)} spark={trend.map((m) => m.cogs)} sub="GL COGS" />
        <HeroStat
          label="Gross profit"
          value={fmtMoney(t.grossProfit)}
          rag={t.grossProfit < 0 ? "R" : undefined}
          sub={`${fmtPct(t.gpPct, 1)} margin`}
          spark={trend.map((m) => m.grossProfit)}
        />
        <HeroStat label="Operating expenses" value={fmtMoney(t.opex)} spark={trend.map((m) => m.opex)} sub="GL expense" />
        <HeroStat
          label="Net result"
          value={fmtMoney(t.net)}
          rag={t.net < 0 ? "R" : undefined}
          sub={`after other ${t.otherIncome - t.otherExpense < 0 ? "−" : "+"}${fmtMoney(Math.abs(t.otherIncome - t.otherExpense))}`}
          className="col-span-2 md:col-span-1"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Profit bridge" sub="Revenue → gross profit → net for the period">
          <WaterfallChart
            steps={[
              { label: "Revenue", value: t.revenue, kind: "total" },
              { label: "COGS", value: -t.cogs, kind: "delta" },
              { label: "Gross profit", value: t.grossProfit, kind: "total" },
              { label: "Opex", value: -t.opex, kind: "delta" },
              { label: "Other", value: t.otherIncome - t.otherExpense, kind: "delta" },
              { label: "Net", value: t.net, kind: "total" },
            ]}
          />
        </Panel>
        <Panel title="Gross profit trend" sub="Revenue and COGS by month, GP margin on the right · click a month to focus it">
          <ComboChart
            data={trend}
            height={260}
            bars={[
              { key: "revenue", label: "Revenue", color: "var(--accent)" },
              { key: "cogs", label: "COGS", color: "var(--amber)" },
            ]}
            lines={[{ key: "gpPct", label: "GP %", color: "var(--green)", right: true }]}
            onIndexClick={(i) => trend[i] && update({ from: trend[i].month, to: trend[i].month })}
          />
        </Panel>
      </div>

      <Panel title="Profit & loss" sub="Click a line or month for the posting lines · expand a heading for its accounts" flush maxBodyHeight={REPORT_TABLE_MAX_H}>
        <PnlTable data={q.data} onCell={(query, title) => setCell({ query, title })} />
      </Panel>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Revenue vs plan by department" sub="Project revenue against phased WBS revenue to date (the current month pro rata, so below the full-month plan in the table) · tick = plan, shaded = −15% to plan">
          <BulletList
            rows={revenueVsPlan.map((d) => ({ id: d.id, label: d.name, actual: d.revenue, plan: d.plan, rag: d.revenueRag, varPct: d.revenueVarPct }))}
            onClick={(d) => d.id && openDept({ id: d.id, name: d.label })}
          />
        </Panel>
        <Panel title="Gross profit by customer" sub="Top 10 by GP · click to filter the dashboard to a customer">
          <HBarChart
            data={byCustomer.map((c) => ({ id: c.id, name: c.name, value: c.grossProfit, rag: c.grossProfit < 0 ? "R" : null }))}
            onClick={(d) => d.id && update({ customer: d.id, customerName: d.name })}
            labelWidth={190}
          />
        </Panel>
      </div>

      {q.data.revenueVsPlanByMonth && q.data.revenueVsPlanByMonth.length > 0 && (
        <Panel
          title="Revenue vs plan by department and month"
          sub="Project department · revenue over each month's phased WBS plan · amber below −5%, red below −15% · click a department to drill into it"
          flush
          maxBodyHeight={DASHBOARD_TABLE_MAX_H}
        >
          <DeptMonthGrid rows={q.data.revenueVsPlanByMonth} onOpen={openDept} />
        </Panel>
      )}

      <Panel title="P&L by department" sub="GL line department · non-project departments combined as Other departments · click a department to drill into it" flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
        <table className="table wrap">
          <thead>
            <tr>
              <th>Department</th>
              <th className="num">Revenue</th>
              <th className="num">COGS</th>
              <th className="num">Gross profit</th>
              <th className="num">GP %</th>
              <th className="num">Opex</th>
              <th className="num">Net</th>
            </tr>
          </thead>
          <tbody>
            {byDepartment.map((d) => (
              <tr key={d.id || d.name} {...(d.id ? rowLink(() => openDept({ id: d.id, name: d.name }), `Open ${d.name}`) : {})}>
                <td className="strong">{d.name}</td>
                <td className="num mono-tnum">{fmtMoney(d.revenue)}</td>
                <td className="num mono-tnum">{fmtMoney(d.cogs)}</td>
                <td className={cn("num mono-tnum strong", d.grossProfit < 0 && "text-red")}>{fmtMoney(d.grossProfit)}</td>
                <td className="num mono-tnum">{fmtPct(d.gpPct, 1)}</td>
                <td className="num mono-tnum">{fmtMoney(d.opex)}</td>
                <td className={cn("num mono-tnum", d.net < 0 && "text-red")}>{fmtMoney(d.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <Panel
        title="Revenue not linked to a project"
        sub={
          unlinked.customerCount
            ? `${fmtMoney(unlinked.total)} from ${unlinked.customerCount} customer${unlinked.customerCount === 1 ? "" : "s"} · invoiced without a project on the line, so it can't count against any plan · click for the lines`
            : "All income in this period is linked to a project"
        }
        flush
        maxBodyHeight={DASHBOARD_TABLE_MAX_H}
      >
        {unlinked.customers.length > 0 && (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Domain</th>
                <th>Sub-domain</th>
                <th className="num">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {unlinked.customers.map((c) => (
                <tr
                  key={c.id || c.name}
                  {...rowLink(
                    () => setCell({ query: { accttype: "Income", unlinked: "T", entity: c.id || undefined }, title: `${c.name} · revenue not linked to a project` }),
                    `Posting lines for ${c.name}`,
                  )}
                >
                  <td className="strong">{c.name}</td>
                  <td className="text-xs">{c.domain.name}</td>
                  <td className="text-xs">{c.subDomain.name}</td>
                  <td className="num mono-tnum">{fmtMoney(c.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <GlLinesModal cell={cell?.query ?? null} title={cell?.title ?? ""} onClose={() => setCell(null)} />
    </>
  );
}

const SECTION_ORDER: { type: PnlAccountType; subtotalAfter?: "gp" | "net" }[] = [
  { type: "Income" },
  { type: "COGS", subtotalAfter: "gp" },
  { type: "Expense" },
  { type: "OthIncome" },
  { type: "OthExpense", subtotalAfter: "net" },
];

/** Statement grid: sections (expandable to accounts) × months + total, with GP and Net subtotals.
 *  The first column is sticky so the grid scrolls horizontally on small screens. */
function PnlTable({ data, onCell }: { data: ExecFinancialsData; onCell: (q: ExecGlLineQuery, title: string) => void }) {
  const { open, toggle } = useToggleSet();
  const months = data.period.months;
  const byType = new Map(data.pnl.sections.map((s) => [s.type, s]));
  const trendByMonth = new Map(data.trend.map((m) => [m.month, m]));

  const stickyCell = "sticky left-0 z-[1] bg-surface";
  const amountCell = (value: number | undefined, query: ExecGlLineQuery, title: string, strong = false) => (
    <td
      className={cn("num mono-tnum cursor-pointer hover:bg-bg-hover hover:underline", strong && "strong", (value ?? 0) < 0 && "text-red")}
      {...cellLink(() => onCell(query, title), `Posting lines: ${title}`)}
    >
      {value ? fmtMoney(value) : "—"}
    </td>
  );

  const subtotal = (kind: "gp" | "net") => (
    <tr className="bg-bg-subtle">
      <td className={cn(stickyCell, "strong bg-bg-subtle")}>{kind === "gp" ? "Gross profit" : "Net result"}</td>
      {months.map((m) => {
        const v = kind === "gp" ? trendByMonth.get(m)?.grossProfit : trendByMonth.get(m)?.net;
        return (
          <td key={m} className={cn("num mono-tnum strong", (v ?? 0) < 0 && "text-red")}>
            {v ? fmtMoney(v) : "—"}
          </td>
        );
      })}
      <td className={cn("num mono-tnum strong", (kind === "gp" ? data.pnl.totals.grossProfit : data.pnl.totals.net) < 0 && "text-red")}>
        {fmtMoney(kind === "gp" ? data.pnl.totals.grossProfit : data.pnl.totals.net)}
        {kind === "gp" && <div className="text-xs font-normal text-text-3">{fmtPct(data.pnl.totals.gpPct, 1)}</div>}
      </td>
    </tr>
  );

  if (!data.pnl.sections.length) return <div className="py-10 text-center text-sm text-text-3">No P&L postings in this period.</div>;

  return (
    <table className="table">
      <thead>
        <tr>
          <th className={cn(stickyCell, "bg-bg-subtle")} style={{ minWidth: 220 }}>
            Line
          </th>
          {months.map((m) => (
            <th key={m} className="num whitespace-nowrap">
              {monthLabel(m)}
            </th>
          ))}
          <th className="num">Total</th>
        </tr>
      </thead>
      <tbody>
        {SECTION_ORDER.map(({ type, subtotalAfter }) => {
          const s = byType.get(type);
          return (
            <Fragment key={type}>
              {s && (
                <>
                  <tr {...rowToggle(() => toggle(type), open.has(type))}>
                    <td className={cn(stickyCell, "strong")}>
                      <span className="flex items-center gap-1.5">
                        {open.has(type) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        {s.label}
                        <span className="text-xs font-normal text-text-3">({s.accounts.length})</span>
                      </span>
                    </td>
                    {months.map((m) => (
                      <Fragment key={m}>{amountCell(s.byMonth[m], { accttype: type, month: m }, `${s.label} · ${monthLabel(m)}`, true)}</Fragment>
                    ))}
                    {amountCell(s.total, { accttype: type }, `${s.label} · ${monthLabel(months[0])} – ${monthLabel(months[months.length - 1])}`, true)}
                  </tr>
                  {open.has(type) &&
                    s.accounts.map((a) => (
                      <tr key={a.id}>
                        <td className={cn(stickyCell, "text-xs")} style={{ paddingLeft: 34, maxWidth: 260 }}>
                          <span className="block truncate">{a.name}</span>
                        </td>
                        {months.map((m) => (
                          <Fragment key={m}>{amountCell(a.byMonth[m], { account: a.id, month: m }, `${a.name} · ${monthLabel(m)}`)}</Fragment>
                        ))}
                        {amountCell(a.total, { account: a.id }, a.name)}
                      </tr>
                    ))}
                </>
              )}
              {subtotalAfter && subtotal(subtotalAfter)}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

type DeptMonthRow = NonNullable<ExecFinancialsData["revenueVsPlanByMonth"]>[number];

/** Department × month grid: revenue with its plan under it, coloured by the revenue variance bands. */
function DeptMonthGrid({ rows, onOpen }: { rows: DeptMonthRow[]; onOpen: (d: { id: string; name: string }) => void }) {
  const months = rows[0]?.months.map((m) => m.month) ?? [];
  const sorted = [...rows].sort((a, b) => sumOf(b, "plan") - sumOf(a, "plan"));
  const tone = (revenue: number, plan: number) => {
    if (plan <= 0) return undefined;
    const v = ((revenue - plan) / plan) * 100;
    return v < EXEC_THRESHOLDS.revenueVar.red ? "text-red" : v < EXEC_THRESHOLDS.revenueVar.amber ? "text-amber" : undefined;
  };
  return (
    <table className="table wrap">
      <thead>
        <tr>
          <th>Department</th>
          {months.map((m) => (
            <th key={m} className="num whitespace-nowrap">
              {monthLabel(m)}
            </th>
          ))}
          <th className="num">Total</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((d) => {
          const revenue = sumOf(d, "revenue");
          const plan = sumOf(d, "plan");
          return (
            <tr key={d.id || d.name} {...(d.id ? rowLink(() => onOpen({ id: d.id, name: d.name }), `Open ${d.name}`) : {})}>
              <td className="strong" style={{ minWidth: 160 }}>
                {d.name}
              </td>
              {d.months.map((m) => (
                <td key={m.month} className="num mono-tnum whitespace-nowrap">
                  <span className={tone(m.revenue, m.plan)}>{fmtMoney(m.revenue)}</span>
                  <span className="block text-xs text-text-3">{fmtMoney(m.plan)}</span>
                </td>
              ))}
              <td className="num mono-tnum whitespace-nowrap strong">
                <span className={tone(revenue, plan)}>{fmtMoney(revenue)}</span>
                <span className="block text-xs font-normal text-text-3">{fmtMoney(plan)}</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function sumOf(d: DeptMonthRow, key: "revenue" | "plan"): number {
  return d.months.reduce((n, m) => n + m[key], 0);
}
