import { Fragment, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Panel } from "@/components/data-display/Panel";
import { Segmented } from "@/components/chrome/Segmented";
import {
  getFinBudgetVsActual,
  type BudgetVariance,
  type ExecGlLineQuery,
  type ExecPnlTotals,
  type FinBudgetVsActual,
  type PnlAccountType,
  type Rag,
} from "@/lib/data-api";
import { cn, fmtMoney } from "@/lib/utils";
import { cellLink, rowLink, rowToggle } from "@/lib/row-link";
import { DASHBOARD_TABLE_MAX_H, REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { ComboChart, HBarChart } from "./_exec-charts";
import { ExecNotice, ExecPageMeta, ExecState, HeroStat, RAG_VAR, VarianceChip, monthLabel, useExecFilters, useExecQuery, useToggleSet } from "./_exec-lib";
import { GlLinesModal } from "./GlLinesModal";

// Budget vs Actual: three tabs over one GET_FIN_BUDGET_VS_ACTUAL dataset (shared React Query
// cache), drilling Summary → Departments → Accounts (filtered to a department) → GL lines.

/** The Budget vs Actual dataset (also the Overview's revenue-vs-budget tile). */
export function useBudget(enabled = true) {
  const [params] = useSearchParams();
  // No period chosen: the default YTD ends at the last closed period (open months are preliminary)
  const toClosed = !params.get("from") && !params.get("to") ? "T" : undefined;
  return useExecQuery("budget-vs-actual", getFinBudgetVsActual, { toClosed }, enabled);
}

type GlCell = { query: ExecGlLineQuery; title: string } | null;

/** Category, period, method and threshold notes over the reporting currency. */
function BudgetMeta({ data }: { data: FinBudgetVsActual }) {
  const [params] = useSearchParams();
  const category = data.categories.find((c) => c.id === data.category)?.name;
  // Absent from responses cached (or a backend deployed) before the field existed
  const open = data.preliminaryMonths ?? [];
  const defaultPeriod = !params.get("from") && !params.get("to");
  return (
    <ExecPageMeta currency={data.currency} truncated={data.truncated}>
      {open.length > 0 && <ExecNotice>Preliminary: {open.map(monthLabel).join(", ")} still open in NetSuite</ExecNotice>}
      <span className="text-xs text-text-3">
        {category ? `Budget: ${category}` : "No budget in NetSuite for this period"}
        {defaultPeriod && ` · ${monthLabel(data.period.from)}–${monthLabel(data.period.to)}, through the last closed period (pick a range to include open months)`} · actuals are posted GL lines · outlook = actual for closed periods + budget for the rest · flagged at ±
        {data.threshold.pct}% and {fmtMoney(data.threshold.amount)}
      </span>
    </ExecPageMeta>
  );
}

/** Favourable-positive variance with its % (coloured when material). */
function VarianceText({ v }: { v: BudgetVariance }) {
  return (
    <span className="mono-tnum whitespace-nowrap" style={v.flag ? { color: RAG_VAR[v.flag] } : undefined}>
      {v.variance > 0 ? "+" : ""}
      {fmtMoney(v.variance)}
      {v.variancePct != null && (
        <span className="ml-1 text-xs text-text-3">
          ({v.variancePct > 0 ? "+" : ""}
          {v.variancePct.toFixed(1)}%)
        </span>
      )}
    </span>
  );
}

/** Chip colour: material variances by their flag, small adverse ones amber. */
function chipRag(v: BudgetVariance): Rag {
  return v.flag ?? (v.variance >= 0 ? "G" : "A");
}

function KpiSub({ v, budget }: { v: BudgetVariance; budget: number }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <VarianceChip value={v.variancePct} rag={chipRag(v)} suffix="vs budget" />
      <span>budget {fmtMoney(budget)}</span>
    </span>
  );
}

// ---- Summary ------------------------------------------------------------------

type Metric = "revenue" | "grossProfit" | "opex" | "net";
const METRICS: { id: Metric; label: string }[] = [
  { id: "revenue", label: "Revenue" },
  { id: "grossProfit", label: "Gross profit" },
  { id: "opex", label: "Opex" },
  { id: "net", label: "Net result" },
];

const OUTLOOK_LINES: { key: keyof ExecPnlTotals; label: string; cost?: boolean; strong?: boolean }[] = [
  { key: "revenue", label: "Revenue" },
  { key: "cogs", label: "Cost of sales", cost: true },
  { key: "grossProfit", label: "Gross profit", strong: true },
  { key: "opex", label: "Operating expenses", cost: true },
  { key: "net", label: "Net result", strong: true },
];

export function ExecBudgetSummary() {
  const { linkTo, update } = useExecFilters();
  const q = useBudget();
  const [metric, setMetric] = useState<Metric>("revenue");
  const [cell, setCell] = useState<GlCell>(null);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="budget vs actual" />;
  const d = q.data;
  const { totals, outlook, fiscalYear } = d;
  const outlookVar = (outlook.budget.revenue ? ((outlook.forecast.revenue - outlook.budget.revenue) / outlook.budget.revenue) * 100 : null);

  const chart = d.monthly.map((m) => ({ month: m.month, budget: m.budget[metric], actual: m.actual ? m.actual[metric] : null }));
  const flagged = d.sections
    .flatMap((s) => s.accounts.filter((a) => a.flag).map((a) => ({ ...a, section: s.label })))
    .sort((a, b) => Math.abs(b.actual - b.budget) - Math.abs(a.actual - a.budget))
    .slice(0, 8);

  return (
    <>
      <BudgetMeta data={d} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <HeroStat label="Revenue" value={fmtMoney(totals.actual.revenue)} sub={<KpiSub v={totals.revenue} budget={totals.budget.revenue} />} to={linkTo("/exec/budget/accounts")} />
        <HeroStat label="Gross profit" value={fmtMoney(totals.actual.grossProfit)} sub={<KpiSub v={totals.grossProfit} budget={totals.budget.grossProfit} />} to={linkTo("/exec/budget/accounts")} />
        <HeroStat label="Operating expenses" value={fmtMoney(totals.actual.opex)} sub={<KpiSub v={totals.opex} budget={totals.budget.opex} />} to={linkTo("/exec/budget/accounts")} />
        <HeroStat label="Net result" value={fmtMoney(totals.actual.net)} rag={totals.actual.net < 0 ? "R" : undefined} sub={<KpiSub v={totals.net} budget={totals.budget.net} />} to={linkTo("/exec/budget/departments")} />
        <HeroStat
          label={`${fiscalYear.name} revenue outlook`}
          value={fmtMoney(outlook.forecast.revenue)}
          sub={
            <span className="flex flex-wrap items-center gap-x-2">
              <VarianceChip value={outlookVar} rag={outlookVar != null && outlookVar < 0 ? "A" : "G"} suffix="vs budget" />
              <span>budget {fmtMoney(outlook.budget.revenue)}</span>
            </span>
          }
          className="col-span-2 md:col-span-1"
        />
      </div>

      <Panel
        title={`${fiscalYear.name} by month`}
        sub="Actual bars against the budget line · click a month to focus the period on it"
        actions={<Segmented ariaLabel="Measure" value={metric} options={METRICS} onChange={setMetric} />}
      >
        <ComboChart
          data={chart}
          height={280}
          bars={[{ key: "actual", label: "Actual", color: "var(--accent)" }]}
          lines={[{ key: "budget", label: "Budget", color: "var(--text-3)", dashed: true }]}
          onIndexClick={(i) => chart[i] && update({ from: chart[i].month, to: chart[i].month, preset: undefined })}
        />
      </Panel>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel
          title="Full-year outlook"
          sub={fiscalYear.actualThrough ? `Actual for closed periods (to ${monthLabel(fiscalYear.actualThrough)}), budget for open and later months` : "Budget for every month: no accounting period of the year is closed yet"}
          flush
        >
          <table className="table static">
            <thead>
              <tr>
                <th>Line</th>
                <th className="num">{fiscalYear.name} budget</th>
                <th className="num">Outlook</th>
                <th className="num">Variance</th>
              </tr>
            </thead>
            <tbody>
              {OUTLOOK_LINES.map((l) => {
                const budget = outlook.budget[l.key] as number;
                const forecast = outlook.forecast[l.key] as number;
                const variance = l.cost ? budget - forecast : forecast - budget;
                return (
                  <tr key={l.key} className={l.strong ? "bg-bg-subtle" : undefined}>
                    <td className={cn(l.strong && "strong")}>{l.label}</td>
                    <td className="num mono-tnum">{fmtMoney(budget)}</td>
                    <td className={cn("num mono-tnum", l.strong && "strong")}>{fmtMoney(forecast)}</td>
                    <td className="num mono-tnum" style={{ color: variance < 0 ? "var(--red)" : "var(--green)" }}>
                      {variance > 0 ? "+" : ""}
                      {fmtMoney(variance)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>

        <Panel title="Largest variances" sub="Accounts past the threshold in the period · click for the posting lines" flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
          {flagged.length === 0 ? (
            <div className="py-10 text-center text-sm text-text-3">No account is past the variance threshold.</div>
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Account</th>
                  <th className="num">Budget</th>
                  <th className="num">Actual</th>
                  <th className="num">Variance</th>
                </tr>
              </thead>
              <tbody>
                {flagged.map((a) => (
                  <tr key={a.id} {...rowLink(() => setCell({ query: { account: a.id }, title: a.name }), `Posting lines for ${a.name}`)}>
                    <td>
                      <div className="strong">{a.name}</div>
                      <div className="text-xs text-text-3">{a.section}</div>
                    </td>
                    <td className="num mono-tnum">{fmtMoney(a.budget)}</td>
                    <td className="num mono-tnum">{fmtMoney(a.actual)}</td>
                    <td className="num">
                      <VarianceText v={a} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <GlLinesModal cell={cell?.query ?? null} title={cell?.title ?? ""} onClose={() => setCell(null)} />
    </>
  );
}

// ---- Departments --------------------------------------------------------------

export function ExecBudgetDepartments() {
  const navigate = useNavigate();
  const { linkTo } = useExecFilters();
  const q = useBudget();

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="budget by department" />;
  const d = q.data;
  const openAccounts = (row: { id: string; name: string }) => row.id && navigate(linkTo("/exec/budget/accounts", { department: row.id, departmentName: row.name }));
  const chart = [...d.byDepartment]
    .filter((r) => r.net.variance)
    .sort((a, b) => Math.abs(b.net.variance) - Math.abs(a.net.variance))
    .slice(0, 12)
    .map((r) => ({ id: r.id, name: r.name, value: r.net.variance, rag: r.net.variance < 0 ? ("R" as const) : ("G" as const) }));

  return (
    <>
      <BudgetMeta data={d} />

      <Panel title="Net result variance by department" sub="Largest 12 · favourable to the right · click a department for its accounts">
        <HBarChart data={chart} onClick={openAccounts} labelWidth={190} />
      </Panel>

      <Panel title="Departments" sub="Budget department against the GL line department · non-project departments combined as Other departments · click a row for its accounts" flush maxBodyHeight={REPORT_TABLE_MAX_H}>
        <table className="table wrap">
          <thead>
            <tr>
              <th rowSpan={2}>Department</th>
              <th className="num" colSpan={3}>
                Revenue
              </th>
              <th className="num" colSpan={3}>
                Cost of sales + opex
              </th>
              <th className="num" rowSpan={2}>
                Net variance
              </th>
            </tr>
            <tr>
              <th className="num">Budget</th>
              <th className="num">Actual</th>
              <th className="num">Variance</th>
              <th className="num">Budget</th>
              <th className="num">Actual</th>
              <th className="num">Variance</th>
            </tr>
          </thead>
          <tbody>
            {d.byDepartment.map((r) => (
              <tr key={r.id || r.name} {...(r.id ? rowLink(() => openAccounts(r), `Accounts for ${r.name}`) : {})}>
                <td className="strong">{r.name}</td>
                <td className="num mono-tnum">{fmtMoney(r.budget.revenue)}</td>
                <td className="num mono-tnum">{fmtMoney(r.actual.revenue)}</td>
                <td className="num">
                  <VarianceText v={r.revenue} />
                </td>
                <td className="num mono-tnum">{fmtMoney(r.budget.cogs + r.budget.opex)}</td>
                <td className="num mono-tnum">{fmtMoney(r.actual.cogs + r.actual.opex)}</td>
                <td className="num">
                  <VarianceText v={r.cost} />
                </td>
                <td className="num">
                  <VarianceText v={r.net} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </>
  );
}

// ---- Accounts -----------------------------------------------------------------

const SECTION_ORDER: { type: PnlAccountType; subtotalAfter?: "grossProfit" | "net" }[] = [
  { type: "Income" },
  { type: "COGS", subtotalAfter: "grossProfit" },
  { type: "Expense" },
  { type: "OthIncome" },
  { type: "OthExpense", subtotalAfter: "net" },
];

export function ExecBudgetAccounts() {
  const q = useBudget();
  const { open, toggle } = useToggleSet(["Income", "COGS", "Expense"]);
  const [cell, setCell] = useState<GlCell>(null);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="budget by account" />;
  const d = q.data;
  const byType = new Map(d.sections.map((s) => [s.type, s]));

  const actualCell = (value: number, query: ExecGlLineQuery, title: string, strong = false) => (
    <td
      className={cn("num mono-tnum cursor-pointer hover:bg-bg-hover hover:underline", strong && "strong")}
      {...cellLink(() => setCell({ query, title }), `Posting lines: ${title}`)}
    >
      {value ? fmtMoney(value) : "—"}
    </td>
  );

  return (
    <>
      <BudgetMeta data={d} />

      <Panel title="Accounts" sub="Expand a heading for its accounts · click an actual for its posting lines" flush maxBodyHeight={REPORT_TABLE_MAX_H}>
        {d.sections.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">No budget or actuals in this period.</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Line</th>
                <th className="num">Budget</th>
                <th className="num">Actual</th>
                <th className="num">Variance</th>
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
                          <td className="strong">
                            <span className="flex items-center gap-1.5">
                              {open.has(type) ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                              {s.label}
                              <span className="text-xs font-normal text-text-3">({s.accounts.length})</span>
                            </span>
                          </td>
                          <td className="num mono-tnum strong">{fmtMoney(s.budget)}</td>
                          {actualCell(s.actual, { accttype: type }, s.label, true)}
                          <td className="num">
                            <VarianceText v={s} />
                          </td>
                        </tr>
                        {open.has(type) &&
                          s.accounts.map((a) => (
                            <tr key={a.id}>
                              <td className="text-xs" style={{ paddingLeft: 34 }}>
                                {a.name}
                                {a.migration && (
                                  <span className="ml-2 rounded px-1.5 py-px text-xs" style={{ background: "var(--amber-soft)", color: "var(--amber)" }}>
                                    Migration clearing
                                  </span>
                                )}
                              </td>
                              <td className="num mono-tnum">{a.budget ? fmtMoney(a.budget) : "—"}</td>
                              {actualCell(a.actual, { account: a.id }, a.name)}
                              <td className="num">
                                <VarianceText v={a} />
                              </td>
                            </tr>
                          ))}
                      </>
                    )}
                    {subtotalAfter && (
                      <tr className="bg-bg-subtle">
                        <td className="strong">{subtotalAfter === "grossProfit" ? "Gross profit" : "Net result"}</td>
                        <td className="num mono-tnum strong">{fmtMoney(d.totals.budget[subtotalAfter])}</td>
                        <td className="num mono-tnum strong">{fmtMoney(d.totals.actual[subtotalAfter])}</td>
                        <td className="num">
                          <VarianceText v={d.totals[subtotalAfter]} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>

      <GlLinesModal cell={cell?.query ?? null} title={cell?.title ?? ""} onClose={() => setCell(null)} />
    </>
  );
}
