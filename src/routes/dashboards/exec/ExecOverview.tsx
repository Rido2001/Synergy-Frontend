import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { RagPill } from "@/components/data-display/RagDot";
import { getDelivery, getExecOverview, getReceivables, type ExecOverview as ExecOverviewData } from "@/lib/data-api";
import { useBudget } from "./ExecBudget";
import { fmtMoney } from "@/lib/utils";
import { Donut, LegendList, DASHBOARD_TABLE_MAX_H, type DonutSegment } from "../_dashboard-lib";
import { ComboChart, RagMatrix, type MatrixDimension } from "./_exec-charts";
import { ExecNotice, ExecPageMeta, ExecState, HeroStat, VarianceChip, fmtPct, monthLabel, useExecFilters, useExecQuery, withParam } from "./_exec-lib";
import { ProjectRagTable } from "./_exec-tables";

const DIMENSION_PATH: Record<MatrixDimension, string> = {
  revenue: "/exec/financials",
  gp: "/exec/financials",
  budget: "/exec/departments",
  utilisation: "/exec/resources",
  compliance: "/exec/timesheets",
  onTime: "/exec/delivery/completed",
};

/** Portfolio Scorecard — the Executive Director's landing page: headline KPIs, revenue vs plan by
 *  month, portfolio health, the department RAG matrix and the projects that need attention. */
export function ExecOverview() {
  const navigate = useNavigate();
  const { linkTo } = useExecFilters();
  const q = useExecQuery("overview", getExecOverview);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="the portfolio scorecard" />;
  const { kpis, monthly, health, departments, atRisk } = q.data;

  const healthSegments: DonutSegment[] = [
    { label: "On Track", value: health.G, color: "var(--green)" },
    { label: "At Risk", value: health.A, color: "var(--amber)" },
    { label: "Off Track", value: health.R, color: "var(--red)" },
  ];

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated} period={q.data.period}>
        {kpis.unlinkedRevenue > 0 && (
          <ExecNotice to={linkTo("/exec/financials")}>
            {fmtMoney(kpis.unlinkedRevenue)} revenue invoiced without a project — not counted against any plan
          </ExecNotice>
        )}
      </ExecPageMeta>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <HeroStat
          label="Revenue vs plan"
          value={fmtMoney(kpis.projectRevenue)}
          rag={kpis.revenueRag}
          sub={<VarianceChip value={kpis.revenueVarPct} rag={kpis.revenueRag} suffix={`of ${fmtMoney(kpis.revenuePlan)}`} />}
          spark={monthly.map((m) => m.revenue)}
          to={linkTo("/exec/financials")}
        />
        <HeroStat
          label="Gross profit"
          value={fmtMoney(kpis.grossProfit)}
          sub={`${fmtPct(kpis.gpPct, 1)} margin · net ${fmtMoney(kpis.net)}`}
          spark={monthly.map((m) => m.grossProfit ?? 0)}
          to={linkTo("/exec/financials")}
        />
        <HeroStat
          label="Projects"
          value={kpis.activeProjects}
          rag={kpis.atRiskProjects > 0 ? (health.R > 0 ? "R" : "A") : "G"}
          sub={`${kpis.atRiskProjects} need attention · ${kpis.projectCount} in period`}
          to={linkTo("/exec/departments")}
        />
        <HeroStat
          label="Utilisation"
          value={fmtPct(kpis.utilisationPct)}
          rag={kpis.utilisationRag}
          sub="Booked hours ÷ capacity"
          to={linkTo("/exec/resources")}
        />
        <HeroStat
          label="Timesheet compliance"
          value={fmtPct(kpis.compliancePct)}
          rag={kpis.complianceRag}
          sub="Resource-months submitted"
          to={linkTo("/exec/timesheets")}
          className="col-span-2 md:col-span-1"
        />
      </div>

      <SignalTiles />
      <BudgetTiles kpis={kpis} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Revenue vs plan" sub="Project revenue (GL) against WBS revenue phased by planned effort · click a month for its P&L" className="xl:col-span-2">
          <ComboChart
            data={monthly}
            bars={[
              { key: "revenue", label: "Revenue", color: "var(--accent)" },
              { key: "plan", label: "Plan", color: "var(--text-3)" },
            ]}
            lines={[
              { key: "cumRevenue", label: "Cumulative revenue", color: "var(--violet)", right: true },
              { key: "cumPlan", label: "Cumulative plan", color: "var(--slate)", dashed: true, right: true },
            ]}
            rightFormat={fmtMoney}
            onIndexClick={(i) => monthly[i] && navigate(linkTo("/exec/financials", { from: monthly[i].month, to: monthly[i].month }))}
          />
        </Panel>
        <Panel title="Portfolio health" sub={`Worst of revenue, budget & schedule · ${monthLabel(q.data.period.from)} – ${monthLabel(q.data.period.to)}`}>
          <div className="flex flex-col items-center gap-4 sm:flex-row xl:flex-col 2xl:flex-row">
            <Donut segments={healthSegments} size={132} caption="PROJECTS" />
            <LegendList segments={healthSegments} />
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border pt-3">
            {(["R", "A", "G"] as const).map((r) => (
              <RagPill key={r} value={r} label={`${health[r]}`} />
            ))}
          </div>
        </Panel>
      </div>

      <Panel
        title="Department scorecard"
        sub="Click a department for its detail, or a cell to open that measure filtered to the department"
        flush
        maxBodyHeight={DASHBOARD_TABLE_MAX_H}
      >
        <RagMatrix
          rows={departments}
          onRowClick={(d) => d.id && navigate(linkTo(`/exec/departments/${d.id}`))}
          onCellClick={(d, dim) => {
            if (!d.id) return; // "Unassigned" has no department to filter on
            navigate(
              dim === "budget"
                ? linkTo(`/exec/departments/${d.id}`)
                : linkTo(DIMENSION_PATH[dim], { department: d.id, departmentName: d.name }),
            );
          }}
        />
      </Panel>

      <Panel
        title="Projects needing attention"
        sub={`${atRisk.length} amber / red · worst first · click for the project scorecard`}
        flush
        maxBodyHeight={DASHBOARD_TABLE_MAX_H}
      >
        <ProjectRagTable rows={atRisk} emptyLabel="Every project is on track" />
      </Panel>
    </>
  );
}

/** Cost budget, projects over budget and overdue invoices (GET_RECEIVABLES, shared with the
 *  Receivables page through the query cache), each a link to its list. */
function BudgetTiles({ kpis }: { kpis: ExecOverviewData["kpis"] }) {
  const { linkTo } = useExecFilters();
  const receivables = useExecQuery("receivables", getReceivables);
  const r = receivables.data?.totals;
  // Absent from responses cached before these figures existed
  if (kpis.budget == null && !r) return null;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {kpis.budget != null && (
        <>
          <HeroStat
            label="Total budget"
            value={fmtMoney(kpis.budget)}
            rag={(kpis.budgetUsedPct ?? 0) > 100 ? "R" : (kpis.budgetUsedPct ?? 0) >= 90 ? "A" : undefined}
            sub={`${fmtMoney(kpis.budgetSpent ?? 0)} spent + committed · ${fmtPct(kpis.budgetUsedPct ?? null)} used`}
            to={linkTo("/exec/project-finance")}
          />
          <HeroStat
            label="Projects over budget"
            value={kpis.overBudgetProjects ?? 0}
            rag={kpis.overBudgetProjects ? "R" : "G"}
            sub="More than 100% of cost budget used"
            to={withParam(linkTo("/exec/exceptions"), "show", "overBudget")}
          />
        </>
      )}
      {r && (
        <HeroStat
          label="Overdue invoices"
          value={fmtMoney(r.overdue)}
          rag={r.overdue > 0 ? "R" : "G"}
          sub={`${r.overdueCount} invoice${r.overdueCount === 1 ? "" : "s"} · by project`}
          to={withParam(linkTo("/exec/receivables"), "view", "project")}
        />
      )}
    </div>
  );
}

/** Delivery and budget signals, each a link to the page behind it (GET_DELIVERY and the budget
 *  dataset; both shared with those pages through the query cache). Hidden until loaded. */
function SignalTiles() {
  const { filters, linkTo } = useExecFilters();
  const delivery = useExecQuery("delivery", getDelivery);
  // The budget is company-level: with a customer / PM / AM / project filter it doesn't apply
  const projectFiltered = !!(filters.customer || filters.employee || filters.accountManager || filters.project);
  const budget = useBudget(!projectFiltered);
  const s = delivery.data?.signals;
  const rev = budget.data?.totals.revenue;
  if (!s && !rev) return null;

  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
      {rev && budget.data && !projectFiltered && (
        <HeroStat
          label="Revenue vs budget"
          value={fmtMoney(budget.data.totals.actual.revenue)}
          rag={rev.flag ?? undefined}
          sub={<VarianceChip value={rev.variancePct} rag={rev.flag ?? (rev.variance >= 0 ? "G" : "A")} suffix={`of ${fmtMoney(budget.data.totals.budget.revenue)}`} />}
          to={linkTo("/exec/budget")}
        />
      )}
      {s && (
        <>
          <HeroStat label="Delayed projects" value={s.delayed} rag={s.delayed ? "A" : "G"} sub={`of ${s.active} active · ${s.lateMilestones} late milestones`} to={linkTo("/exec/delivery/delays")} />
          <HeroStat label="No recent progress" value={s.stale} rag={s.stale ? "A" : "G"} sub={`${delivery.data?.staleDays}+ days without activity`} to={linkTo("/exec/delivery/stale")} />
          <HeroStat label="Completed this year" value={s.completed} sub={`${fmtPct(s.onTimePct)} on time`} to={linkTo("/exec/delivery/completed")} />
          <HeroStat
            label="Escalations"
            value={s.escalatedIssues}
            rag={s.escalatedIssues ? "R" : "G"}
            sub={`${s.crPending} CRs pending · ${s.crApproved} approved`}
            to={linkTo("/exec/escalations")}
            className="col-span-2 md:col-span-1"
          />
        </>
      )}
    </div>
  );
}
