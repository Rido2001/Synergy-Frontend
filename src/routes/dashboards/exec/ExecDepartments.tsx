import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { Donut, LegendList, DASHBOARD_TABLE_MAX_H, type DonutSegment } from "../_dashboard-lib";
import { getExecDepartments, type ExecDepartmentRow, type Rag } from "@/lib/data-api";
import { RagMatrix, UtilGpScatter, type MatrixDimension } from "./_exec-charts";
import { EXEC_THRESHOLDS, ExecPageMeta, ExecState, useCanOpen, useExecFilters, useExecQuery } from "./_exec-lib";

const DIMENSION_PATH: Partial<Record<MatrixDimension, string>> = {
  revenue: "/exec/financials",
  gp: "/exec/financials",
  utilisation: "/exec/resources",
  compliance: "/exec/timesheets",
  onTime: "/exec/delivery/completed",
};

/** Department performance — overall RAG per department across revenue vs plan, budget,
 *  utilisation and timesheet compliance, on-time delivery this year, plus a utilisation × margin map. */
export function ExecDepartments() {
  const navigate = useNavigate();
  const { linkTo } = useExecFilters();
  const canOpen = useCanOpen();
  const q = useExecQuery("departments", getExecDepartments);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="department performance" />;
  const rows = q.data.departments;

  const overall = rows.reduce<Record<Rag, number>>(
    (acc, d) => {
      if (d.overallRag) acc[d.overallRag]++;
      return acc;
    },
    { G: 0, A: 0, R: 0 },
  );
  const segments: DonutSegment[] = [
    { label: "Green", value: overall.G, color: "var(--green)" },
    { label: "Amber", value: overall.A, color: "var(--amber)" },
    { label: "Red", value: overall.R, color: "var(--red)" },
  ];

  const openDept = (d: Pick<ExecDepartmentRow, "id">) => d.id && navigate(linkTo(`/exec/departments/${d.id}`));

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated} period={q.data.period} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Departments by overall RAG" sub="Worst of revenue, budget, utilisation & compliance">
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <Donut segments={segments} size={132} caption="DEPTS" />
            <LegendList segments={segments} />
          </div>
        </Panel>
        <Panel title="Utilisation × gross margin" sub={`Bubble = revenue · green band = ${EXEC_THRESHOLDS.utilisation.low}–${EXEC_THRESHOLDS.utilisation.high}% utilisation · click a bubble`} className="xl:col-span-2">
          <UtilGpScatter rows={rows} onClick={(id) => openDept({ id })} />
        </Panel>
      </div>

      <Panel
        title="Department performance"
        sub="On-time = projects completed this year by their baseline end · click a department for its detail, or a cell for that measure"
        flush
        maxBodyHeight={DASHBOARD_TABLE_MAX_H}
      >
        <RagMatrix
          rows={rows}
          showOnTime
          onRowClick={openDept}
          onCellClick={(d, dim) => {
            if (!d.id) return;
            // On-time drills to Delivery; roles without it (finance) open the department's detail instead
            const path = dim === "onTime" && !canOpen("exec-delivery") ? undefined : DIMENSION_PATH[dim];
            navigate(path ? linkTo(path, { department: d.id, departmentName: d.name }) : linkTo(`/exec/departments/${d.id}`));
          }}
        />
      </Panel>
    </>
  );
}
