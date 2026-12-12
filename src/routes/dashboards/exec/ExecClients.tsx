import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { Panel } from "@/components/data-display/Panel";
import { Segmented } from "@/components/chrome/Segmented";
import { getClients, type ClientRow } from "@/lib/data-api";
import { cn, fmtMoney } from "@/lib/utils";
import { rowLink } from "@/lib/row-link";
import { REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { HBarChart } from "./_exec-charts";
import { ExecPageMeta, ExecState, HealthPills, HeroStat, fmtPct, useExecFilters, useExecQuery } from "./_exec-lib";

type SortKey = "revenue" | "overdue" | "backlog" | "highRisks";
const SORTS: { id: SortKey; label: string }[] = [
  { id: "revenue", label: "Revenue" },
  { id: "overdue", label: "Overdue" },
  { id: "backlog", label: "Backlog" },
  { id: "highRisks", label: "Risks" },
];

/** Clients: one row per customer of the period's projects (the user's own book for sales directors
 *  and account managers). Every row opens the client page; the chart bars do the same. */
export function ExecClients() {
  const navigate = useNavigate();
  const { linkTo } = useExecFilters();
  const q = useExecQuery("clients", getClients);
  const [text, setText] = useState("");
  const [sort, setSort] = useState<SortKey>("revenue");

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="clients" />;
  const { totals, clients } = q.data;
  const open = (c: Pick<ClientRow, "id">) => c.id && navigate(linkTo(`/exec/clients/${c.id}`));

  const needle = text.trim().toLowerCase();
  const rows = clients.filter((c) => !needle || c.name.toLowerCase().includes(needle)).sort((a, b) => b[sort] - a[sort] || a.name.localeCompare(b.name));
  const top = clients.filter((c) => c.revenue > 0).slice(0, 10);
  // Revenue contribution: the client's share of the book's period revenue
  const share = (c: ClientRow) => (totals.revenue > 0 ? (c.revenue / totals.revenue) * 100 : null);

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated} period={q.data.period}>
        <span className="text-xs text-text-3">Revenue and gross profit for the period · billing, overdue and backlog as of today · margin counts third-party cost only</span>
      </ExecPageMeta>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <HeroStat label="Clients" value={totals.clientCount} sub={`${totals.projectCount} projects`} />
        <HeroStat label="Revenue" value={fmtMoney(totals.revenue)} sub="GL, project-tagged" />
        <HeroStat label="Gross profit" value={fmtMoney(totals.grossProfit)} rag={totals.grossProfit < 0 ? "R" : undefined} sub={`${fmtPct(totals.gpPct, 1)} margin`} />
        <HeroStat label="Invoiced to date" value={fmtMoney(totals.invoiced)} sub="Net of tax" />
        <HeroStat
          label="Overdue"
          value={fmtMoney(totals.overdue)}
          rag={totals.overdueCount ? "A" : undefined}
          sub={`${totals.overdueCount} invoice${totals.overdueCount === 1 ? "" : "s"} · of ${fmtMoney(totals.outstanding)} open`}
        />
        <HeroStat label="Backlog" value={fmtMoney(totals.backlog)} sub="Unbilled sales orders" />
      </div>

      <Panel title="Top clients by revenue" sub="Period revenue · click a client to open it">
        <HBarChart data={top.map((c) => ({ id: c.id, name: c.name, value: c.revenue, rag: c.overallRag === "R" ? "R" : null }))} onClick={open} labelWidth={200} />
      </Panel>

      <Panel
        title="All clients"
        sub={`${rows.length} of ${clients.length} · click a client for its projects, invoices, change requests and risks`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Search clients</span>
              <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-text-3" aria-hidden />
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Search"
                className="h-8 w-40 rounded-md border border-[var(--grid-strong)] bg-background pl-7 pr-2 text-sm outline-none focus:border-[var(--accent)]"
              />
            </label>
            <Segmented ariaLabel="Sort by" value={sort} options={SORTS} onChange={setSort} />
          </div>
        }
        flush
        maxBodyHeight={REPORT_TABLE_MAX_H}
      >
        {rows.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">{clients.length ? "No client matches the search." : "No clients with projects in this period."}</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Client</th>
                <th className="num">Projects</th>
                <th className="num">Revenue</th>
                <th className="num" title="Share of total revenue">Share</th>
                <th className="num">GP %</th>
                <th className="num">Invoiced</th>
                <th className="num">Overdue</th>
                <th className="num">Backlog</th>
                <th className="num">Complete</th>
                <th>Health</th>
                <th className="num">High risks</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id || c.name} {...(c.id ? rowLink(() => open(c), `Open ${c.name}`) : {})}>
                  <td style={{ minWidth: 200 }}>
                    <div className="strong">{c.name}</div>
                    {c.domain?.name && <div className="text-xs text-text-3">{c.domain.name}</div>}
                  </td>
                  <td className="num mono-tnum">{c.projectCount}</td>
                  <td className="num mono-tnum">{fmtMoney(c.revenue)}</td>
                  <td className="num mono-tnum">{fmtPct(share(c), 1)}</td>
                  <td className={cn("num mono-tnum", c.grossProfit < 0 && "text-red")}>{fmtPct(c.gpPct, 1)}</td>
                  <td className="num mono-tnum">{fmtMoney(c.invoiced)}</td>
                  <td className={cn("num mono-tnum", c.overdue > 0 && "text-amber")}>{c.overdue ? fmtMoney(c.overdue) : "—"}</td>
                  <td className="num mono-tnum">{c.backlog ? fmtMoney(c.backlog) : "—"}</td>
                  <td className="num mono-tnum">{fmtPct(c.completionPct)}</td>
                  <td>
                    <HealthPills health={c.health} />
                  </td>
                  <td className={cn("num mono-tnum", c.highRisks > 0 && "text-red")}>{c.highRisks || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
