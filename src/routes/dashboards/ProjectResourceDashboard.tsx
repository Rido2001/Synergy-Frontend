import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/chrome/PageHeader";
import { Kpi } from "@/components/data-display/Kpi";
import { Panel } from "@/components/data-display/Panel";
import { EmptyState } from "@/components/chrome/EmptyState";
import { QueryState } from "@/components/chrome/QueryState";
import { useAuth } from "@/context/AuthContext";
import { getDashboardMyWork } from "@/lib/data-api";
import { mapTaskApiItems } from "@/lib/tasks-api";
import type { Task } from "@/components/TasksList";
import { relativeDate } from "@/lib/utils";
import {
  PriorityTag,
  BreakdownBars,
  Donut,
  LegendList,
  DASHBOARD_TABLE_MAX_H,
  DashboardRefresh,
  OverdueText,
  type BreakdownItem,
  type DonutSegment,
} from "./_dashboard-lib";
import { RiskIssuePanels } from "./_dashboard-panels";

/** Local ISO date (YYYY-MM-DD) for "today", to compare against task due dates. */
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Project Resource (team member) dashboard — driven by GET_DASHBOARD_MY_WORK (tasks assigned to
 *  me + my timesheet hours this month) and GET_DASHBOARD_RISKS_ISSUES (risks & issues I raised or own). */
export function ProjectResourceDashboard() {
  const { user } = useAuth();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["dashboard-my-work"],
    queryFn: getDashboardMyWork,
  });

  // Server returns my open non-summary, non-milestone tasks; completed ones only as a count.
  const mine = useMemo(() => mapTaskApiItems(data?.tasks ?? []), [data]);
  const time = data?.time;

  const today = todayIso();
  // Whole-day comparison against local "today" (avoids flagging tasks due today as overdue).
  const isPastDue = (due: string) => !!due && due < today;
  const open = mine.filter((t) => t.status !== "Completed");
  const overdue = open.filter((t) => isPastDue(t.dueDate));
  const dueToday = open.filter((t) => t.dueDate === today);
  const completed = data?.completedCount ?? mine.filter((t) => t.status === "Completed").length;

  // Charts
  const statusSegments: DonutSegment[] = [
    { label: "Not Started", value: mine.filter((t) => t.status === "Not Started").length, color: "var(--slate)" },
    { label: "In Progress", value: mine.filter((t) => t.status === "In Progress").length, color: "var(--amber)" },
    { label: "Completed", value: completed, color: "var(--green)" },
  ];
  const priorityItems: BreakdownItem[] = [
    { label: "High", value: open.filter((t) => t.priority === "High").length, color: "red" },
    { label: "Medium", value: open.filter((t) => t.priority === "Medium").length, color: "amber" },
    { label: "Low", value: open.filter((t) => t.priority === "Low").length, color: "accent" },
  ];

  const subtitle = user?.name ? `Work assigned to ${user.name}` : "Work assigned to you";

  return (
    <div>
      <PageHeader title="My Tasks" subtitle={subtitle} actions={<DashboardRefresh />} />
      <div className="space-y-5 px-4 py-5 md:px-7 md:py-6">
        {isError || isPending ? (
          <QueryState loading={isPending} error={isError} label="your tasks" onRetry={() => refetch()} height={240} />
        ) : (
          <>
            {/* KPI row */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Kpi label="My Tasks" value={open.length} sub="Open assignments" />
              <Kpi label="Due Today" value={dueToday.length} sub="Needs attention" />
              <Kpi label="Overdue" value={overdue.length} sub="Past due date" rag={overdue.length > 0 ? "R" : null} />
              <Kpi label="Completed" value={completed} sub="Marked done" />
            </div>

            {/* Charts — full-width row below the KPIs; side-by-side on desktop, stacked on small screens */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Panel title="Tasks by Status" sub="All assigned to me">
                <div className="flex items-center gap-5">
                  <Donut segments={statusSegments} caption="TASKS" />
                  <LegendList segments={statusSegments} />
                </div>
              </Panel>
              <Panel title="Open Tasks by Priority" sub="Current workload">
                <BreakdownBars items={priorityItems} total={open.length} />
              </Panel>
            </div>

            {/* Due today + overdue */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <MyTaskList title="Due Today" tasks={dueToday} emptyLabel="Nothing due today" />
              <MyTaskList title="Overdue" tasks={overdue} emptyLabel="Nothing overdue" overdue />
            </div>

            {/* My time this month */}
            {time && (
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Kpi
                  label="Hours Logged"
                  value={Math.round(time.submittedHours)}
                  sub={`of ${time.expectedHours}h expected · ${time.month} ${time.year}`}
                />
                <Kpi label="Approved" value={Math.round(time.approvedHours)} sub="Hours approved" />
                <Kpi label="Pending Approval" value={Math.round(time.pendingHours)} sub="Hours awaiting review" />
                <Kpi
                  label="Still to Log"
                  value={Math.max(0, Math.round(time.expectedHours - time.submittedHours))}
                  sub="Hours this month"
                />
              </div>
            )}
          </>
        )}

        {/* Risks & issues I raised or own */}
        <RiskIssuePanels subtitle="Raised by or assigned to you" />
      </div>
    </div>
  );
}

function MyTaskList({
  title,
  tasks,
  emptyLabel,
  overdue = false,
}: {
  title: string;
  tasks: Task[];
  emptyLabel: string;
  overdue?: boolean;
}) {
  return (
    <Panel title={title} sub={`${tasks.length} task${tasks.length === 1 ? "" : "s"}`} flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
      {tasks.length === 0 ? (
        <EmptyState title={emptyLabel} />
      ) : (
        <table className="table static">
          <thead>
            <tr>
              <th>Task</th>
              <th>Project</th>
              <th>Due</th>
              <th>Priority</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id}>
                <td className="strong">{t.name}</td>
                <td>{t.projectName}</td>
                <td>
                  <OverdueText overdue={overdue}>{relativeDate(t.dueDate)}</OverdueText>
                </td>
                <td>{t.priority ? <PriorityTag priority={t.priority} /> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
