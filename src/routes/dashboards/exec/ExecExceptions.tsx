import { isActiveProject } from "@/lib/project-status";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { Segmented } from "@/components/chrome/Segmented";
import { useUser } from "@/context/UserContext";
import { getExceptions, type ExceptionProject, type NamedRef, type Rag } from "@/lib/data-api";
import { cn, fmtMoney } from "@/lib/utils";
import { rowLink } from "@/lib/row-link";
import { REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { ExecPageMeta, ExecState, RagCell, fmtPct, useExecQuery, useInitialView } from "./_exec-lib";

type Lens = "delivery" | "financial" | "issues";
type Dim = "department" | "customer" | "projectManager" | "accountManager";

const DIMS: { id: Dim; label: string }[] = [
  { id: "department", label: "Department" },
  { id: "customer", label: "Client" },
  { id: "projectManager", label: "PM" },
  { id: "accountManager", label: "AM" },
];

interface Column {
  id: string;
  label: string;
  rag: Rag;
  test: (p: ExceptionProject) => boolean;
}

const DELIVERY_COLUMNS: Column[] = [
  { id: "overallR", label: "Off track", rag: "R", test: (p) => p.overallRag === "R" },
  { id: "overallA", label: "At risk", rag: "A", test: (p) => p.overallRag === "A" },
  { id: "revenueR", label: "Revenue behind", rag: "R", test: (p) => p.revenueRag === "R" },
  { id: "budgetR", label: "Budget 90%+ used", rag: "R", test: (p) => p.budgetRag === "R" },
  { id: "scheduleR", label: "Past end date", rag: "R", test: (p) => p.scheduleRag === "R" },
  { id: "billingR", label: "Invoices 60+ days overdue", rag: "R", test: (p) => p.billingRag === "R" },
];

const FINANCIAL_COLUMNS = (days: number): Column[] => [
  { id: "overBudget", label: "Over budget", rag: "R", test: (p) => p.flags.overBudget },
  { id: "negativeMargin", label: "Negative margin", rag: "R", test: (p) => p.flags.negativeMargin },
  { id: "billedAhead", label: "Billed ahead", rag: "A", test: (p) => p.flags.billedAhead },
  { id: "overdue90", label: `Overdue ${days}+ days`, rag: "R", test: (p) => p.flags.overdue90 },
  { id: "unbilled", label: "Earned, not billed", rag: "A", test: (p) => p.flags.unbilled },
];

const ISSUE_COLUMNS: Column[] = [
  { id: "openIssues", label: "Open issues", rag: "A", test: (p) => p.openIssues > 0 },
  { id: "escalated", label: "Escalated", rag: "R", test: (p) => p.escalatedIssues > 0 },
  { id: "highRisks", label: "High risks", rag: "R", test: (p) => p.highRisks > 0 },
];

const LENSES: { id: Lens; label: string; title: string; sub: string }[] = [
  { id: "delivery", label: "Delivery", title: "Delivery exceptions", sub: "Overall RAG is the worst of revenue, budget, schedule and billing (overdue invoices), the same rule on every page" },
  { id: "financial", label: "Financial", title: "Financial exceptions", sub: "Billing as of today · margin counts third-party cost only" },
  { id: "issues", label: "Issues", title: "Projects with issues", sub: "Open issues and high-exposure risks (probability × impact ≥ 15) as of today" },
];

/** Exceptions: a matrix of exception counts by department / client / PM / AM, through a delivery,
 *  financial or issues lens (account managers start on issues). Each cell lists its projects below
 *  the matrix; a project opens its scorecard. */
export function ExecExceptions() {
  const navigate = useNavigate();
  const q = useExecQuery("exceptions", getExceptions);
  const { user } = useUser();
  // Opened on a financial list (`show`, e.g. overBudget from the Portfolio Scorecard)
  const show = useInitialView("show");
  const showCol = show && FINANCIAL_COLUMNS(0).some((c) => c.id === show) ? show : null;
  const [lens, setLens] = useState<Lens>(showCol ? "financial" : user.roleId === "account_manager" ? "issues" : "delivery");
  const [dim, setDim] = useState<Dim>("department");
  // Account managers only see their own projects: grouping by AM would show just themselves
  const dims = user.roleId === "account_manager" ? DIMS.filter((d) => d.id !== "accountManager") : DIMS;
  const [cell, setCell] = useState<{ row: string; col: string } | null>(showCol ? { row: "*", col: showCol } : null);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="exceptions" />;
  const { projects, overdueDays } = q.data;
  const columns = lens === "delivery" ? DELIVERY_COLUMNS : lens === "financial" ? FINANCIAL_COLUMNS(overdueDays) : ISSUE_COLUMNS;
  const lensMeta = LENSES.find((l) => l.id === lens)!;

  const groups = new Map<string, { ref: NamedRef; projects: ExceptionProject[] }>();
  projects.forEach((p) => {
    // A project counts under each of its departments; the All row counts it once
    const refs = dim === "department" ? (p.departments?.length ? p.departments : [p.department]) : [p[dim]];
    refs.forEach((r) => {
      const ref = r ?? { id: "", name: "" };
      const key = ref.id || "0";
      const g = groups.get(key) ?? { ref: { id: ref.id || "", name: ref.name || "Unassigned" }, projects: [] };
      g.projects.push(p);
      groups.set(key, g);
    });
  });
  const activeCount = projects.filter((p) => isActiveProject(p.status)).length;
  const count = (list: ExceptionProject[], c: Column) => list.filter(c.test).length;
  const rows = [...groups.entries()]
    .map(([key, g]) => ({ key, ...g, total: columns.reduce((n, c) => n + count(g.projects, c), 0) }))
    .filter((g) => g.total > 0)
    .sort((a, b) => b.total - a.total);

  const selectedCol = cell && columns.find((c) => c.id === cell.col);
  // Budget lists also show the project's corrective action
  const showAction = selectedCol?.id === "overBudget" || selectedCol?.id === "budgetR";
  const selected = selectedCol ? (cell!.row === "*" ? projects : groups.get(cell!.row)?.projects ?? []).filter(selectedCol.test) : [];
  const pick = (row: string, col: string) => setCell((c) => (c && c.row === row && c.col === col ? null : { row, col }));
  const cellButton = (row: string, c: Column, n: number) => (
    <td key={c.id} className="text-center">
      {n > 0 ? (
        <button
          type="button"
          aria-pressed={cell?.row === row && cell.col === c.id}
          onClick={() => pick(row, c.id)}
          className={cn("rounded-[5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", cell?.row === row && cell.col === c.id && "ring-2 ring-[var(--accent)]")}
        >
          <RagCell rag={c.rag}>{n}</RagCell>
        </button>
      ) : (
        <span className="text-text-3">—</span>
      )}
    </td>
  );

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated}>
        <span className="text-xs text-text-3">
          {projects.length} projects in the period, {activeCount} active · a project with several departments counts under each · click a count to list its projects
        </span>
      </ExecPageMeta>

      <Panel
        title={lensMeta.title}
        sub={lensMeta.sub}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              ariaLabel="Lens"
              value={lens}
              options={LENSES}
              onChange={(v) => {
                setLens(v);
                setCell(null);
              }}
            />
            <Segmented
              ariaLabel="Group by"
              value={dim}
              options={dims}
              onChange={(v) => {
                setDim(v);
                setCell(null);
              }}
            />
          </div>
        }
        flush
        maxBodyHeight={REPORT_TABLE_MAX_H}
      >
        {rows.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">No exceptions in this scope.</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>{DIMS.find((d) => d.id === dim)!.label}</th>
                <th className="num">Projects</th>
                {columns.map((c) => (
                  <th key={c.id} className="text-center">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="bg-bg-subtle">
                <td className="strong">All</td>
                <td className="num mono-tnum strong">{projects.length}</td>
                {columns.map((c) => cellButton("*", c, count(projects, c)))}
              </tr>
              {rows.map((g) => (
                <tr key={g.key}>
                  <td className="strong">{g.ref.name}</td>
                  <td className="num mono-tnum">{g.projects.length}</td>
                  {columns.map((c) => cellButton(g.key, c, count(g.projects, c)))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {selectedCol && (
        <Panel
          title={`${selectedCol.label} · ${cell!.row === "*" ? "all" : groups.get(cell!.row)?.ref.name}`}
          sub={`${selected.length} project${selected.length === 1 ? "" : "s"} · click for the scorecard`}
          flush
          maxBodyHeight={REPORT_TABLE_MAX_H}
        >
          <table className="table wrap">
            <thead>
              <tr>
                <th>Project</th>
                <th>PM</th>
                <th className="num">Issues</th>
                <th className="num">Revenue</th>
                <th className="num">GP %</th>
                <th className="num">Budget used</th>
                <th className="num" title="Actual + committed cost over the cost budget">Variance</th>
                {showAction && <th>Corrective action</th>}
                <th className="num">Overdue</th>
                <th className="num">Billing gap</th>
                <th className="text-center">Overall</th>
              </tr>
            </thead>
            <tbody>
              {selected.map((p) => (
                <tr key={p.id} {...rowLink(() => navigate(`/scorecard/${p.id}`), `Open ${p.name} scorecard`)}>
                  <td style={{ minWidth: 200 }}>
                    <div className="strong">{p.name}</div>
                    <div className="text-xs text-text-3">
                      {p.ref} · {p.customer?.name || "—"}
                    </div>
                  </td>
                  <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>
                  <td className={cn("num mono-tnum", p.escalatedIssues > 0 && "text-red")} title={p.escalatedIssues ? `${p.escalatedIssues} escalated` : undefined}>
                    {p.openIssues || "—"}
                  </td>
                  <td className="num mono-tnum">{fmtMoney(p.revenue)}</td>
                  <td className={cn("num mono-tnum", p.grossProfit < 0 && "text-red")}>{fmtPct(p.gpPct, 1)}</td>
                  <td className={cn("num mono-tnum", (p.consumedPct ?? 0) > 100 && "text-red")}>{fmtPct(p.consumedPct)}</td>
                  <td className={cn("num mono-tnum", (p.budgetVariance ?? 0) > 0 && "text-red")}>
                    {p.budgetVariance == null ? "—" : `${p.budgetVariance > 0 ? "+" : ""}${fmtMoney(p.budgetVariance)}`}
                  </td>
                  {showAction && (
                    <td className="text-xs" style={{ minWidth: 200, maxWidth: 320 }}>
                      {p.correctiveAction || <span className="text-text-3">Not recorded</span>}
                    </td>
                  )}
                  <td className="num mono-tnum">{p.overdue ? fmtMoney(p.overdue) : "—"}</td>
                  <td className="num mono-tnum">{p.billingGap ? `${p.billingGap > 0 ? "+" : ""}${fmtMoney(p.billingGap)}` : "—"}</td>
                  <td className="text-center">
                    <RagCell rag={p.overallRag}>{p.overallRag ?? "—"}</RagCell>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}
