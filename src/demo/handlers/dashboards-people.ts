// People and time panels of the role dashboards (backend dashboard_utils): my work, the department
// leader's utilisation and time reporting, and capacity vs demand. Utilisation counts allocations,
// spread over their working days like the app's heatmap; CRM tasks carry no estimate in the world.
import type {
  AssignmentRow,
  CapacityDemandGroup,
  CapacityVsDemand,
  DashboardMyWork,
  DepartmentTimeResource,
  DepartmentTimeSummary,
  DepartmentUtilizationData,
  NamedRef,
} from "@/lib/data-api";
import type { TaskApiItem } from "@/lib/tasks-api";
import {
  MONTH_NAMES,
  TODAY,
  addDays,
  countWorkingDays,
  firstOfMonth,
  lastOfMonth,
  maxIso,
  minIso,
  monthKey,
  parse,
  workingDays,
} from "../clock";
import {
  W,
  customer,
  department,
  departmentRef,
  employee,
  managedDepartments,
  project,
  projectLabel,
  refOf,
  subsidiaryRef,
  type Employee,
  type LineStatus,
  type Priority,
  type Session,
  type TaskStatus,
  type TimeLine,
} from "../world";
import { ok, type HandlerMap } from "./types";
import { isUnscoped } from "./governance-access";

const HOURS_PER_DAY = 8;
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const lineHours = (l: TimeLine) => sum(Object.values(l.entries).map((e) => e.hours));

const TASK_STATUS: Record<TaskStatus, string> = {
  NOTSTART: "Not Started",
  PROGRESS: "In Progress",
  COMPLETE: "Completed",
};
const PRIORITY: Record<Priority, string> = { HIGH: "High", MEDIUM: "Medium", LOW: "Low" };

/** Working days employed in [from, to] (hire / release dates). */
const employedDays = (e: Employee, from: string, to: string) =>
  countWorkingDays(maxIso(from, e.hireDate), e.releaseDate ? minIso(to, e.releaseDate) : to);

/** Sunday, the first day of the work week holding `iso` (Versos works Sunday–Thursday). */
const weekStart = (iso: string) => addDays(iso, -parse(iso).getDay());

/** Job resources of project-related departments (all, or `deptIds`) employed at some point in [from, to]. */
function jobResources(deptIds: string[] | null, from: string, to: string): Employee[] {
  return W.employees.filter(
    (e) =>
      e.jobResource &&
      department(e.departmentId)?.projectRelated &&
      (!deptIds || deptIds.includes(e.departmentId)) &&
      employedDays(e, from, to) > 0,
  );
}

/** The people's internal allocations overlapping [from, to] (helpers.loadAssignmentRows). */
function assignmentRows(ids: string[], from: string, to: string): AssignmentRow[] {
  return W.allocations
    .filter(
      (a) => a.resourceType === "1" && ids.includes(a.resourceId) && a.start <= to && a.end >= from,
    )
    .map((a): AssignmentRow => ({
      resourceId: a.resourceId,
      source: "project",
      start: a.start,
      end: a.end,
      hours: a.hours,
    }));
}

/** An assignment's hours inside [from, to], spread evenly over its working days. */
function hoursInRange(row: AssignmentRow, from: string, to: string): number {
  const days = workingDays(row.start, row.end);
  if (!days.length) return row.start >= from && row.start <= to ? row.hours : 0;
  return (row.hours * days.filter((d) => d >= from && d <= to).length) / days.length;
}

/** A department leader's managed departments, else the requested or own department
 *  (dashboard_utils.resolveDepartment). `ref` joins several departments into one. */
function resolveDepartment(
  s: Session,
  requested: string | undefined,
): { ref: NamedRef; ids: string[] | null } | null {
  // Unscoped roles (executive director, PMO, portfolio manager, finance): every project-related department
  if (!requested && isUnscoped(s)) return { ref: { id: "", name: "All departments" }, ids: null };
  let ids: string[];
  if (s.role === "department_leader") {
    const managed = managedDepartments(s.employeeId);
    ids = requested && managed.includes(requested) ? [requested] : managed;
  } else {
    ids = [requested || employee(s.employeeId)?.departmentId || ""];
  }
  const depts = W.departments
    .filter((d) => ids.includes(d.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!depts.length) return null;
  return {
    ref: { id: depts.map((d) => d.id).join(","), name: depts.map((d) => d.name).join(", ") },
    ids: depts.map((d) => d.id),
  };
}

/** One person's months (`mks`, YYYY-MM, in order): draft, pending and approved project time, and
 *  approved non-project time. */
function timeRow(e: Employee, mks: string[]): DepartmentTimeResource {
  const lines = W.timeLines.filter((l) => l.employeeId === e.id && mks.includes(l.month));
  const hours = (keep: (l: TimeLine) => boolean) => sum(lines.filter(keep).map(lineHours));
  const filledHours = hours((l) => l.status === "draft");
  const pendingHours = hours((l) => l.status === "pending");
  const approvedHours = hours((l) => l.status === "approved" && l.kind === "project");
  const adminHours = hours((l) => l.status === "approved" && l.kind !== "project");
  const submittedHours = pendingHours + approvedHours + adminHours;
  return {
    resource: {
      id: e.id,
      name: e.name,
      hireDate: e.hireDate,
      releaseDate: e.releaseDate ?? "",
      department: departmentRef(e.departmentId),
      subsidiary: subsidiaryRef(e.subsidiaryId),
    },
    expectedHours: employedDays(e, firstOfMonth(mks[0]), lastOfMonth(mks[mks.length - 1])) * HOURS_PER_DAY,
    filledHours,
    submittedHours,
    pendingHours,
    approvedHours,
    adminHours,
    status:
      pendingHours > 0
        ? "Submitted"
        : filledHours > 0
          ? "Filled"
          : submittedHours > 0
            ? "Approved"
            : "Not Submitted",
  };
}

export const peopleDashboards: HandlerMap = {
  /** Open project tasks and CRM tasks assigned to me, and my timesheet hours this month. */
  GET_DASHBOARD_MY_WORK: ({ session }) => {
    const me = employee(session.employeeId);
    const assignees = [
      { employee: { id: session.employeeId, name: me?.name ?? "" }, assignedToMe: true },
    ];
    const mine = new Set(
      W.allocations.filter((a) => a.resourceId === session.employeeId).map((a) => a.taskId),
    );
    const assigned = W.tasks.filter((t) => t.kind === "task" && mine.has(t.id));
    const projectTasks = assigned
      .filter((t) => t.status !== "COMPLETE")
      .sort((a, b) => a.end.localeCompare(b.end))
      .map((t): TaskApiItem => {
        const p = project(t.projectId);
        const estimate = sum(W.allocations.filter((a) => a.taskId === t.id).map((a) => a.hours));
        return {
          id: t.id,
          recordType: "projecttask",
          name: t.name,
          startDate: t.start,
          endDate: t.end,
          totalDays: Math.round(estimate / HOURS_PER_DAY),
          status: { id: t.status, name: TASK_STATUS[t.status] },
          priority: { id: t.priority, name: PRIORITY[t.priority] },
          project: { id: t.projectId, name: p ? projectLabel(p) : "" },
          percentageWorkComplete: `${t.percent}.0%`,
          assignees,
        };
      });
    const crmTasks = W.presalesTasks
      .filter((t) => t.assigneeId === session.employeeId && t.status !== "COMPLETE")
      .map((t): TaskApiItem => ({
        id: t.id,
        recordType: "task",
        name: t.name,
        startDate: t.start,
        endDate: t.end,
        totalDays: 0,
        status: { id: t.status, name: TASK_STATUS[t.status] },
        priority: { id: t.priority, name: PRIORITY[t.priority] },
        project: refOf(customer(t.customerId)),
        percentageWorkComplete: "",
        assignees,
      }));

    const mk = monthKey(TODAY);
    const lines = W.timeLines.filter((l) => l.employeeId === session.employeeId && l.month === mk);
    const hours = (status?: LineStatus) =>
      sum(lines.filter((l) => !status || l.status === status).map(lineHours));
    return ok({
      tasks: [...projectTasks, ...crmTasks],
      completedCount: assigned.length - projectTasks.length,
      time: {
        year: Number(mk.slice(0, 4)),
        month: MONTH_NAMES[Number(mk.slice(5)) - 1],
        submittedHours: hours(),
        approvedHours: hours("approved"),
        pendingHours: hours("pending"),
        expectedHours: me ? employedDays(me, firstOfMonth(mk), lastOfMonth(mk)) * HOURS_PER_DAY : 0,
      },
    } satisfies DashboardMyWork);
  },

  GET_DEPARTMENT_UTILIZATION: ({ params, session }) => {
    const dept = resolveDepartment(session, params.department);
    const from = params.dateFrom || weekStart(TODAY);
    const to = params.dateTo || addDays(from, 13 * 7 - 1);
    const people = dept ? jobResources(dept.ids, from, to) : [];
    return ok({
      department: dept?.ref ?? null,
      projectResources: people.map((e) => ({
        id: e.id,
        name: e.name,
        jobTitle: e.jobTitle,
        department: departmentRef(e.departmentId),
        subsidiary: subsidiaryRef(e.subsidiaryId),
        hireDate: e.hireDate,
        releaseDate: e.releaseDate ?? "",
      })),
      assignments: assignmentRows(
        people.map((e) => e.id),
        from,
        to,
      ),
    } satisfies DepartmentUtilizationData);
  },

  GET_DEPARTMENT_TIME_SUMMARY: ({ params, session }) => {
    const year = Number(params.year) || Number(TODAY.slice(0, 4));
    // A month range of the year (monthFrom..monthTo); a single `month` still works
    const month = Number(params.month) || Number(TODAY.slice(5, 7));
    const monthFrom = Number(params.monthFrom) || month;
    const monthTo = Math.max(monthFrom, Number(params.monthTo) || monthFrom);
    const mks = Array.from({ length: monthTo - monthFrom + 1 }, (_, i) => `${year}-${String(monthFrom + i).padStart(2, "0")}`);
    const dept = resolveDepartment(session, params.department);
    const resources = dept
      ? jobResources(dept.ids, firstOfMonth(mks[0]), lastOfMonth(mks[mks.length - 1]))
          .map((e) => timeRow(e, mks))
          .sort((a, b) => a.resource.name.localeCompare(b.resource.name))
      : [];
    const total = (hours: (r: DepartmentTimeResource) => number) => sum(resources.map(hours));
    return ok({
      period: {
        year,
        month: monthFrom === monthTo ? MONTH_NAMES[monthFrom - 1] : `${MONTH_NAMES[monthFrom - 1]} – ${MONTH_NAMES[monthTo - 1]}`,
        monthFrom,
        monthTo,
      },
      department: dept?.ref ?? null,
      resources,
      totals: {
        filled: total((r) => r.filledHours),
        submitted: total((r) => r.submittedHours),
        pending: total((r) => r.pendingHours),
        approved: total((r) => r.approvedHours),
        admin: total((r) => r.adminHours),
        expected: total((r) => r.expectedHours ?? 0),
      },
    } satisfies DepartmentTimeSummary);
  },

  /** Capacity (working days employed × 8) against allocated hours, by department, over N work weeks. */
  GET_CAPACITY_VS_DEMAND: ({ params }) => {
    const weeks = Math.max(1, Math.min(52, Number(params.weeks) || 13));
    const first = weekStart(TODAY);
    const end = addDays(first, weeks * 7 - 1);
    const groups = new Map<string, CapacityDemandGroup>();
    for (const e of jobResources(null, first, end)) {
      const g = groups.get(e.departmentId) ?? {
        key: e.departmentId,
        name: department(e.departmentId)?.name ?? "—",
        capacityHours: 0,
        demandHours: 0,
        utilizationPct: 0,
        deltaHours: 0,
      };
      groups.set(e.departmentId, g);
      g.capacityHours += employedDays(e, first, end) * HOURS_PER_DAY;
      g.demandHours += sum(
        assignmentRows([e.id], first, end).map((r) => hoursInRange(r, first, end)),
      );
    }
    const list = [...groups.values()]
      .map((g) => ({
        ...g,
        capacityHours: Math.round(g.capacityHours),
        demandHours: Math.round(g.demandHours),
        utilizationPct: pct(g.demandHours, g.capacityHours),
        deltaHours: Math.round(g.capacityHours - g.demandHours),
      }))
      .sort((a, b) => b.demandHours - a.demandHours);
    const capacityHours = sum(list.map((g) => g.capacityHours));
    const demandHours = sum(list.map((g) => g.demandHours));
    return ok({
      weeks: Array.from({ length: weeks }, (_, i) => addDays(first, i * 7)),
      groups: list,
      totals: { capacityHours, demandHours, utilizationPct: pct(demandHours, capacityHours) },
    } satisfies CapacityVsDemand);
  },
};
