import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Panel } from "@/components/data-display/Panel";
import { RagPill } from "@/components/data-display/RagDot";
import { getExecDepartments } from "@/lib/data-api";
import { fmtMoney } from "@/lib/utils";
import { DASHBOARD_TABLE_MAX_H } from "../_dashboard-lib";
import { ComboChart } from "./_exec-charts";
import { ExecPageMeta, ExecState, HeroStat, VarianceChip, fmtPct, useExecFilters, useExecQuery } from "./_exec-lib";
import { PeopleComplianceTable, PeopleUtilTable, ProjectRagTable } from "./_exec-tables";

/** One department: its scorecard KPIs, revenue vs plan trend, projects, people utilisation and
 *  timesheet compliance (GET_EXEC_DEPARTMENTS with the department filter). */
export function ExecDepartmentDetail() {
  const { id = "" } = useParams();
  const { linkTo } = useExecFilters();
  const q = useExecQuery("department-detail", getExecDepartments, { department: id });

  const back = (
    <Link to={linkTo("/exec/departments")} className="inline-flex items-center gap-1 text-xs font-medium text-text-2 hover:text-text-1">
      <ArrowLeft size={13} /> All departments
    </Link>
  );

  if (q.isError || q.isLoading || !q.data)
    return (
      <>
        {back}
        <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="the department" />
      </>
    );

  const d = q.data.department;
  const monthly = q.data.monthly ?? [];
  if (!d)
    return (
      <>
        {back}
        <ExecState label="activity for this department" />
      </>
    );

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated} period={q.data.period} />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          {back}
          <h2 className="font-display text-lg font-semibold tracking-tight">{d.name}</h2>
        </div>
        {d.overallRag && <RagPill value={d.overallRag} />}
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <HeroStat
          label="Revenue vs plan"
          value={fmtMoney(d.revenue)}
          rag={d.revenueRag}
          sub={<VarianceChip value={d.revenueVarPct} rag={d.revenueRag} suffix={`of ${fmtMoney(d.plan)}`} />}
          spark={monthly.map((m) => m.revenue)}
          to={linkTo("/exec/financials", { department: d.id, departmentName: d.name })}
        />
        <HeroStat label="Gross profit" value={fmtMoney(d.grossProfit)} sub={`${fmtPct(d.gpPct, 1)} margin`} />
        <HeroStat label="Budget used" value={fmtPct(d.consumedPct)} rag={d.budgetRag} sub={`${fmtMoney(d.actualBudget + d.committedBudget)} of ${fmtMoney(d.approvedBudget)}`} />
        <HeroStat
          label="Utilisation"
          value={fmtPct(d.utilisationPct)}
          rag={d.utilisationRag}
          sub={`${d.headcount} people`}
          to={linkTo("/exec/resources", { department: d.id, departmentName: d.name })}
        />
        <HeroStat
          label="Timesheet compliance"
          value={fmtPct(d.compliancePct)}
          rag={d.complianceRag}
          sub="Resource-months submitted"
          to={linkTo("/exec/timesheets", { department: d.id, departmentName: d.name })}
          className="col-span-2 md:col-span-1"
        />
      </div>

      <Panel title="Revenue vs plan" sub="Project revenue against phased WBS revenue">
        <ComboChart
          data={monthly}
          height={240}
          bars={[
            { key: "revenue", label: "Revenue", color: "var(--accent)" },
            { key: "plan", label: "Plan", color: "var(--text-3)" },
          ]}
          lines={[{ key: "cost", label: "Project cost (GL)", color: "var(--amber)" }]}
        />
      </Panel>

      <Panel title="Projects" sub={`${q.data.projects?.length ?? 0} in period · worst first · click for the scorecard`} flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
        <ProjectRagTable rows={q.data.projects ?? []} emptyLabel="No projects in this department for the period" />
      </Panel>

      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-2">
        <Panel title="People utilisation" sub="Click a person for their allocation breakdown" flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
          <PeopleUtilTable rows={q.data.people ?? []} />
        </Panel>
        <Panel title="Timesheet compliance" sub="Lowest first · click to open the timesheet" flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
          <PeopleComplianceTable rows={q.data.compliance ?? []} />
        </Panel>
      </div>
    </>
  );
}
