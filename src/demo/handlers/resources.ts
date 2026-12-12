// Resourcing: the utilisation heatmap and its cell breakdown, and the resource allocation board
// with its assignment writes (backend get_utils / post_utils resource functions).
import type { AssignmentRow, HeatmapResource, ResourceAllocationLine } from "@/lib/data-api";
import { countWorkingDays, fmtDmy, fmtMdy, maxIso, minIso } from "../clock";
import {
  STATUS,
  W,
  canSeeProject,
  department,
  departmentRef,
  employee,
  managedDepartments,
  nextId,
  personRef,
  project,
  projectLabel,
  refOf,
  subsidiaryRef,
  task,
  type Allocation,
  type PresalesTask,
  type Priority,
  type Session,
  type TaskStatus,
} from "../world";
import { fail, ok, type Envelope, type HandlerMap } from "./types";

/** permissions.canAccessProject: the project is in the role's scope (project resources have none). */
export const canAccessProject = (s: Session, projectId: string) =>
  s.role !== "project_resource" && canSeeProject(s, projectId);

/** A CRM task's estimated time (estimatedtime): 1.5 h per working day of the task. */
export const crmHours = (t: PresalesTask) => Math.round(countWorkingDays(t.start, t.end) * 1.5);

const TASK_STATUS: Record<TaskStatus, string> = {
  NOTSTART: "Not Started",
  PROGRESS: "In Progress",
  COMPLETE: "Completed",
};
const PRIORITY: Record<Priority, string> = { HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
const statusRef = (s: TaskStatus) => ({ id: s, name: TASK_STATUS[s] });
const priorityRef = (p: Priority) => ({ id: p, name: PRIORITY[p] });

const overlaps = (start: string, end: string, from?: string, to?: string) =>
  (!from || end >= from) && (!to || start <= to);
const byId = (a: { id: string }, b: { id: string }) => Number(a.id) - Number(b.id);

/** Department leaders only reach resources of the departments they manage. */
const outOfDepartment = (s: Session, resourceId: string) =>
  s.role === "department_leader" &&
  !managedDepartments(s.employeeId).includes(employee(resourceId)?.departmentId ?? "");

/** permissions.projectWriteBlocked(project, 'allocation'). */
function writeBlocked(projectId: string): Envelope | null {
  const s = project(projectId)?.statusId;
  if (s === STATUS.CLOSED) return fail("This project is closed and can no longer be changed.");
  if (s === STATUS.PENDING_CONDITIONAL || s === STATUS.CONDITIONALLY_CLOSED)
    return fail(
      "This project is under conditional closure. Only timesheets, expenses, task updates and billing are allowed.",
    );
  return null;
}

export const resources: HandlerMap = {
  GET_RESOURCES_UTILIZATION: ({ params, session }) => {
    const { dateFrom: from, dateTo: to } = params;
    const depts =
      session.role === "department_leader" ? managedDepartments(session.employeeId) : null;
    const projectResources = W.employees
      // Project-related departments only (demo subsidiaries are all PPM subsidiaries)
      .filter((e) => e.jobResource && department(e.departmentId)?.projectRelated && (!depts || depts.includes(e.departmentId)))
      .filter(
        (e) => countWorkingDays(maxIso(from, e.hireDate), minIso(to, e.releaseDate || to)) > 0,
      )
      .map((e): HeatmapResource => ({
        id: e.id,
        name: e.name,
        jobTitle: e.jobTitle,
        department: departmentRef(e.departmentId),
        subsidiary: subsidiaryRef(e.subsidiaryId),
        hireDate: e.hireDate,
        releaseDate: e.releaseDate ?? "",
      }));
    const ids = new Set(projectResources.map((r) => r.id));
    const assignments: AssignmentRow[] = [
      ...W.allocations
        .filter((a) => ids.has(a.resourceId) && a.hours > 0 && overlaps(a.start, a.end, from, to))
        .map((a) => ({
          resourceId: a.resourceId,
          source: "project" as const,
          start: a.start,
          end: a.end,
          hours: a.hours,
        })),
      ...W.presalesTasks
        .filter((t) => ids.has(t.assigneeId) && overlaps(t.start, t.end, from, to))
        .map((t) => ({
          resourceId: t.assigneeId,
          source: "crm" as const,
          start: t.start,
          end: t.end,
          hours: crmHours(t),
        })),
    ];
    return ok({ projectResources, assignments });
  },

  GET_RESOURCES_UTILIZATION_DETAILS: ({ params, session }) => {
    const { resourceId: rid, dateFrom: from, dateTo: to } = params;
    if (!rid) return ok([]);
    if (outOfDepartment(session, rid)) return fail("Resource not found", 404);
    const projectLines = W.allocations
      .filter((a) => a.resourceId === rid && a.hours > 0)
      .flatMap((a) => {
        const t = task(a.taskId);
        const p = project(a.projectId);
        if (!t || !p || !(overlaps(a.start, a.end, from, to) || overlaps(t.start, t.end, from, to)))
          return [];
        return [
          {
            id: `p-${t.id}-${a.id}`,
            taskId: t.id,
            billable: true,
            name: t.name,
            notes: t.description,
            startDate: fmtMdy(t.start),
            endDate: fmtMdy(t.end),
            startIso: a.start,
            endIso: a.end,
            status: statusRef(t.status),
            priority: priorityRef(t.priority),
            project: { id: p.id, name: projectLabel(p) },
            estimatedWork: a.hours,
            percentageWorkComplete: `${t.percent}%`,
          } satisfies ResourceAllocationLine,
        ];
      });
    const crmLines = W.presalesTasks
      .filter((t) => t.assigneeId === rid && overlaps(t.start, t.end, from, to))
      .map((t): ResourceAllocationLine => ({
        id: `p-${t.id}`,
        taskId: t.id,
        billable: false,
        name: t.name,
        notes: "",
        startDate: fmtMdy(t.start),
        endDate: fmtMdy(t.end),
        startIso: t.start,
        endIso: t.end,
        status: statusRef(t.status),
        priority: priorityRef(t.priority),
        project: refOf(t.opportunity),
        estimatedWork: crmHours(t),
        percentageWorkComplete: "",
      }));
    return ok([...projectLines, ...crmLines]);
  },

  GET_TASKS_FOR_ALLOCATION: ({ params, session }) => {
    const ids = [...new Set((params.projectIds ?? "").split(",").map((s) => s.trim()))].filter(
      (id) => /^\d+$/.test(id) && canAccessProject(session, id),
    );
    if (!ids.length) return ok({ resources: [], tasks: [], assignments: [] });
    if (ids.length > 5) return fail("Select up to 5 projects.");
    const { from, to } = params;
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    if (!iso.test(from ?? "") || !iso.test(to ?? "") || to < from)
      return fail("A valid date window (from/to) is required.");

    const open: number[] = [STATUS.AWARDED, STATUS.IN_PROGRESS];
    const tasks = W.tasks
      .filter(
        (t) =>
          ids.includes(t.projectId) &&
          t.kind === "task" &&
          t.status !== "COMPLETE" &&
          overlaps(t.start, t.end, from, to),
      )
      .filter((t) => open.includes(project(t.projectId)?.statusId ?? 0))
      .sort(byId);
    const listed = new Set(tasks.map((t) => t.id));
    const allocations = W.allocations
      .filter((a) => listed.has(a.taskId) && overlaps(a.start, a.end, from, to))
      .sort(byId);
    const people = new Map(allocations.map((a) => [a.resourceId, personRef(a.resourceId)]));

    return ok({
      resources: [...people.values()].map((r) => ({ ...r, role: "", capacity: 40 })),
      tasks: tasks.map((t) => {
        const p = project(t.projectId);
        return {
          id: `${t.projectId}-${t.id}`,
          taskId: t.id,
          name: t.name,
          project: { id: t.projectId, name: p ? projectLabel(p) : "" },
          status: TASK_STATUS[t.status],
          priority: PRIORITY[t.priority],
          start: t.start,
          end: t.end,
          isNonBillable: t.nonBillable,
        };
      }),
      assignments: allocations.map((a) => ({
        id: a.id,
        taskId: `${a.projectId}-${a.taskId}`,
        resourceId: a.resourceId,
        resourceName: people.get(a.resourceId)?.name ?? "",
        role: "",
        start: a.start,
        end: a.end,
        note: a.note,
        allocationType: a.allocationType,
        hours: a.hours || null,
        billingItem: a.billingItemId
          ? refOf(W.billingItems.find((b) => b.id === a.billingItemId))
          : null,
        department: a.departmentId ? departmentRef(a.departmentId) : null,
        resourceType: a.resourceType,
      })),
      truncated: false,
    });
  },

  CREATE_RESOURCE_ASSIGNMENT: ({ body, session }) => {
    const [projectId, taskId] = String(body.taskId ?? "").split("-");
    if (!projectId || !taskId) return fail("Task not found.");
    const t = task(taskId);
    if (!t || t.projectId !== projectId || !canAccessProject(session, projectId))
      return fail("Task not found", 404);
    const blocked = writeBlocked(projectId);
    if (blocked) return blocked;
    const { start, end } = body as { start?: string; end?: string };
    if (!start || !end || end < start || start < t.start || end > t.end)
      return fail(
        `Allocation dates must be within the task dates (${fmtDmy(t.start)} – ${fmtDmy(t.end)}).`,
      );

    let a = body.id ? W.allocations.find((x) => x.id === String(body.id)) : undefined;
    if (body.id && (!a || !canAccessProject(session, a.projectId)))
      return fail("Resource assignment not found", 404);
    if (!a) {
      a = { id: nextId(), resourceType: "1", percentComplete: null } as Allocation;
      W.allocations.push(a);
    }
    const hours = (Number(body.estimatedWorkDays) || 0) * 8;
    Object.assign(a, {
      taskId,
      projectId,
      resourceId: String(body.resourceId),
      start,
      end,
      hours,
      pct: Math.round((hours / Math.max(1, countWorkingDays(start, end) * 8)) * 100),
      allocationType: body.allocationType === "2" ? "2" : "1",
      billingItemId: body.billingItem?.id ? String(body.billingItem.id) : "",
      departmentId: body.department?.id ? String(body.department.id) : null,
      note: body.note ?? "",
      ...(body.resourceType ? { resourceType: body.resourceType } : {}),
    });
    return { statusCode: 200, message: "Assignment completed." };
  },

  DELETE_RESOURCE_ASSIGNMENT: ({ body, session }) => {
    const [projectId, taskId] = String(body.taskId ?? "").split("-");
    if (!body.id || !projectId || !taskId) return fail("Resource assignment not found.");
    const i = W.allocations.findIndex((a) => a.id === String(body.id));
    const a = W.allocations[i];
    if (
      !a ||
      a.projectId !== projectId ||
      task(taskId)?.projectId !== projectId ||
      !canAccessProject(session, projectId)
    )
      return fail("Resource assignment not found", 404);
    const blocked = writeBlocked(projectId);
    if (blocked) return blocked;
    W.allocations.splice(i, 1);
    return { statusCode: 200, message: "Assignment removed." };
  },
};
