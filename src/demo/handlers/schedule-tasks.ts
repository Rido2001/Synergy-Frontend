// Schedule Builder, task lists (list, calendar, Kanban, milestones) and task details / updates, from the
// world's WBS (W.tasks), task assignments (W.allocations) and presales CRM tasks. Rules and wire shapes
// follow backend/API get_utils (getProjectSchedules … getProjectTaskDetails) and post_utils (task writes).
import type { ResourceLine } from "@/components/ResourceLinesEditor";
import type { SubmittedRow } from "@/components/ScheduleBuilder";
import type {
  ProjectTask,
  ProjectTaskDetails,
  ScheduleAllocation,
  SchedulesProgress,
  TaskPredecessor,
  TaskProjectSummary,
  TaskResource,
  TaskSummaryTotals,
} from "@/lib/data-api";
import type { MilestoneApiItem } from "@/lib/milestones-api";
import type { TaskApiItem } from "@/lib/tasks-api";
import { TODAY, addDays, countWorkingDays, fmtDmy, fmtMdy } from "../clock";
import {
  STATUS,
  W,
  customer,
  departmentRef,
  employedOn,
  managedDepartments,
  nextId,
  personRef,
  project,
  projectLabel,
  projectsInScope,
  refOf,
  task as taskById,
  type Allocation,
  type PresalesTask,
  type Priority,
  type Session,
  type Task,
  type TaskStatus,
} from "../world";
import { canAccessProject, isUnscoped, notFound, writeBlocked } from "./governance-access";
import { fail, matches, ok, paginate, type Envelope, type HandlerMap } from "./types";

type Params = Record<string, string>;

const STATUS_NAME: Record<TaskStatus, string> = {
  NOTSTART: "Not Started",
  PROGRESS: "In Progress",
  COMPLETE: "Completed",
};
const PRIORITY_NAME: Record<Priority, string> = { HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
const PRIORITY_ID: Record<string, Priority> = { High: "HIGH", Medium: "MEDIUM", Low: "LOW" };
const PREDECESSOR_NAME = {
  FS: "Finish-To-Start (FS)",
  SS: "Start-To-Start (SS)",
  FF: "Finish-To-Finish (FF)",
  SF: "Start-To-Finish (SF)",
};
const ASAP = { id: "ASAP", name: "As Soon As Possible" };
/** The `active` filter: Awarded / In Progress projects. */
const ACTIVE: number[] = [STATUS.AWARDED, STATUS.IN_PROGRESS];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const statusRef = (s: TaskStatus) => ({ id: s, name: STATUS_NAME[s] });
const priorityRef = (p: Priority) => ({ id: p, name: PRIORITY_NAME[p] });
/** NetSuite percent strings ("58.0%"). */
const percent = (n: number) => `${n.toFixed(1)}%`;
const projectRef = (id: string) => ({ id, name: projectLabel(project(id)!) });
const parentRef = (t: Task) => ({ id: t.parentId ?? "", name: taskById(t.parentId)?.name ?? "" });
const isOverdue = (end: string, status: TaskStatus) => end < TODAY && status !== "COMPLETE";
const priorityIds = (raw = "") =>
  raw
    .split(",")
    .map((p) => PRIORITY_ID[p.trim()])
    .filter(Boolean);
const billingItemName = (a: Allocation) =>
  W.billingItems.find((b) => b.id === a.billingItemId)?.name ?? "";
const byEnd = (a: { end: string; id: string }, b: { end: string; id: string }) =>
  a.end.localeCompare(b.end) || Number(a.id) - Number(b.id);

/** Task assignments (the world's allocations) by task id. */
function assignmentsByTask(): Map<string, Allocation[]> {
  const out = new Map<string, Allocation[]>();
  for (const a of W.allocations) {
    const list = out.get(a.taskId);
    if (list) list.push(a);
    else out.set(a.taskId, [a]);
  }
  return out;
}

/** Estimated work set by UPDATE_PROJECT_TASK or the Schedule Builder (hours). */
const estimateOverrides = new Map<string, number>();

/** Native estimatedwork (hours): a task's assignments, a summary's children, milestones none. */
function estimatedHours(t: Task): number {
  const set = estimateOverrides.get(t.id);
  if (set !== undefined) return set;
  if (t.kind === "milestone") return 0;
  if (t.kind === "summary") {
    return W.tasks.filter((c) => c.parentId === t.id).reduce((n, c) => n + estimatedHours(c), 0);
  }
  return W.allocations.filter((a) => a.taskId === t.id).reduce((n, a) => n + a.hours, 0);
}

/** Approved hours per task: native actualwork comes from approved time. */
function approvedHoursByTask(): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of W.timeLines) {
    if (!l.taskId || l.status !== "approved") continue;
    const hours = Object.values(l.entries).reduce((n, e) => n + e.hours, 0);
    out.set(l.taskId, (out.get(l.taskId) ?? 0) + hours);
  }
  return out;
}

/** Actual work on a task; summaries roll up their children. */
function actualHours(t: Task, approved: Map<string, number>): number {
  if (t.kind !== "summary") return approved.get(t.id) ?? 0;
  return W.tasks
    .filter((c) => c.parentId === t.id)
    .reduce((n, c) => n + actualHours(c, approved), 0);
}

/** Summary tasks follow their children (milestones aside): Completed when all are, In Progress once
 *  one has started; % complete weighted by working days, as the world builds them. */
function rollUp(t: Task) {
  let s = taskById(t.parentId);
  while (s) {
    const summary = s;
    const kids = W.tasks.filter((c) => c.parentId === summary.id && c.kind !== "milestone");
    if (kids.length) {
      const weight = (c: Task) => Math.max(1, countWorkingDays(c.start, c.end));
      const total = kids.reduce((n, c) => n + weight(c), 0);
      summary.percent = Math.round(kids.reduce((n, c) => n + weight(c) * c.percent, 0) / total);
      summary.status = kids.every((c) => c.status === "COMPLETE")
        ? "COMPLETE"
        : kids.some((c) => c.status !== "NOTSTART")
          ? "PROGRESS"
          : "NOTSTART";
    }
    s = taskById(summary.parentId);
  }
}

// ---- Scope ----

/** permissions.getTaskScopeFilter: unscoped roles see every task; department leaders the tasks of their
 *  departments' (active) people; other roles their projects' tasks plus any assigned to them. */
function taskScope(s: Session, assignments: Map<string, Allocation[]>): (t: Task) => boolean {
  if (isUnscoped(s)) return () => true;
  const assignedTo = (t: Task, people: Set<string>) =>
    (assignments.get(t.id) ?? []).some((a) => people.has(a.resourceId));
  if (s.role === "department_leader") {
    const depts = managedDepartments(s.employeeId);
    const people = new Set(
      W.employees
        .filter((e) => e.jobResource && employedOn(e.id, TODAY) && depts.includes(e.departmentId))
        .map((e) => e.id),
    );
    return (t) => assignedTo(t, people);
  }
  const projects = new Set(
    s.role === "project_resource" ? [] : projectsInScope(s).map((p) => p.id),
  );
  const me = new Set([s.employeeId]);
  return (t) => projects.has(t.projectId) || assignedTo(t, me);
}

/** permissions.canAccessTask: project tasks of the user's projects or assigned to them; CRM tasks only
 *  their own (unscoped roles: any). */
function canAccessTask(s: Session, id: string, recordType: string): boolean {
  if (isUnscoped(s)) return true;
  if (recordType === "task")
    return W.presalesTasks.some((t) => t.id === id && t.assigneeId === s.employeeId);
  const t = taskById(id);
  return (
    !!t &&
    (canAccessProject(s, t.projectId) ||
      W.allocations.some((a) => a.taskId === t.id && a.resourceId === s.employeeId))
  );
}

/** get_utils.taskListFilters: kind, q, project, active projects, priority, completed, view and scope. */
function taskListFilter(
  params: Params,
  s: Session,
  kind: "task" | "milestone",
  assignments: Map<string, Allocation[]>,
) {
  const inScope = taskScope(s, assignments);
  const priorities = priorityIds(params.priority);
  const hideCompleted = params.includeCompleted !== "true" || params.view === "open";
  const mine = (t: Task) =>
    (assignments.get(t.id) ?? []).some((a) => a.resourceId === s.employeeId);
  return (t: Task) => {
    const p = project(t.projectId);
    return (
      !!p &&
      (t.kind === "milestone") === (kind === "milestone") &&
      matches(params.q, t.name, projectLabel(p), customer(p.customerId)?.name) &&
      (!params.projectId || t.projectId === params.projectId) &&
      (params.active !== "true" || ACTIVE.includes(p.statusId)) &&
      (!priorities.length || priorities.includes(t.priority)) &&
      (!hideCompleted || t.status !== "COMPLETE") &&
      (params.view !== "mine" || mine(t)) &&
      (params.view !== "overdue" || isOverdue(t.end, t.status)) &&
      inScope(t)
    );
  };
}

// ---- Presales (CRM) tasks ----

/** Notes added to CRM tasks during the session. */
const crmNotes = new Map<string, string[]>();
/** Presales tasks carry 2 hours of estimated time per working day. */
const crmHours = (t: PresalesTask) => countWorkingDays(t.start, t.end) * 2;

function crmPercent(t: PresalesTask): number {
  if (t.status !== "PROGRESS") return t.status === "COMPLETE" ? 100 : 0;
  const share = countWorkingDays(t.start, TODAY) / Math.max(1, countWorkingDays(t.start, t.end));
  return Math.min(95, Math.max(5, Math.round(share * 20) * 5));
}

/** get_utils.getMyCrmTasks: the user's presales tasks, open unless includeCompleted. */
function myCrmTasks(params: Params, s: Session): PresalesTask[] {
  const priorities = priorityIds(params.priority);
  const hideCompleted = params.includeCompleted !== "true" || params.view === "open";
  return W.presalesTasks
    .filter(
      (t) =>
        t.assigneeId === s.employeeId &&
        (!hideCompleted || t.status !== "COMPLETE") &&
        matches(params.q, t.name, customer(t.customerId)?.name) &&
        (!priorities.length || priorities.includes(t.priority)) &&
        (params.view !== "overdue" || isOverdue(t.end, t.status)),
    )
    .sort(byEnd);
}

const crmRow = (t: PresalesTask, s: Session) =>
  ({
    id: t.id,
    recordType: "task",
    parent: { id: null, name: null },
    name: t.name,
    notes: "",
    startDate: fmtMdy(t.start),
    endDate: fmtMdy(t.end),
    // The backend sends the CRM task's estimated time (hours) here.
    totalDays: crmHours(t),
    status: statusRef(t.status),
    priority: priorityRef(t.priority),
    project: refOf(t.opportunity),
    constraintType: { id: null, name: null },
    percentageWorkComplete: percent(crmPercent(t)),
    assignees: [
      {
        employee: personRef(t.assigneeId),
        description: "",
        estimatedWork: crmHours(t),
        assignedToMe: t.assigneeId === s.employeeId,
      },
    ],
  }) satisfies TaskApiItem;

// ---- Rows ----

const listRow = (t: Task, s: Session, assignments: Map<string, Allocation[]>) =>
  ({
    id: t.id,
    recordType: "projecttask",
    parent: parentRef(t),
    name: t.name,
    notes: t.description,
    startDate: fmtMdy(t.start),
    endDate: fmtMdy(t.end),
    totalDays: Math.round(estimatedHours(t) / 8),
    isSummaryTask: t.kind === "summary",
    status: statusRef(t.status),
    priority: priorityRef(t.priority),
    project: projectRef(t.projectId),
    constraintType: { id: null, name: null },
    percentageWorkComplete: percent(t.percent),
    assignees: (assignments.get(t.id) ?? []).map((a) => ({
      employee: personRef(a.resourceId),
      description: billingItemName(a),
      estimatedWork: a.hours,
      assignedToMe: a.resourceId === s.employeeId,
    })),
  }) satisfies TaskApiItem;

type Link = Task["predecessors"][number];

/** A task's predecessors as the app accepts them (leaf tasks only): a link to a milestone or summary
 *  stands for the milestone's own predecessors (the world chains each phase's first task to the
 *  previous milestone, which the Schedule Builder rejects). */
function leafLinks(t: Task): Link[] {
  const resolve = (link: Link, depth: number): Link[] => {
    const p = taskById(link.taskId);
    if (!p || p.kind === "task" || depth > 5) return [link];
    return p.predecessors.flatMap((l) =>
      resolve({ ...l, type: link.type, lag: link.lag }, depth + 1),
    );
  };
  return t.predecessors.flatMap((l) => resolve(l, 0));
}

const predecessorRef = (p: Link): TaskPredecessor => ({
  predecessor: { id: p.taskId, name: taskById(p.taskId)?.name ?? "" },
  type: { id: p.type, name: PREDECESSOR_NAME[p.type] },
  lagTime: p.lag,
});

const taskResource = (a: Allocation, s: Session): TaskResource => ({
  employee: personRef(a.resourceId),
  description: billingItemName(a),
  unitCost: 0,
  estimatedWork: a.hours,
  cost: 0,
  startDate: a.start,
  endDate: a.end,
  assignedToMe: a.resourceId === s.employeeId,
  allocationId: a.id,
  allocatedHours: a.hours,
  percentComplete: a.percentComplete,
  resourceType: a.resourceType,
});

const scheduleAllocation = (a: Allocation): ScheduleAllocation => ({
  allocationId: a.id,
  resourceType: a.resourceType,
  resource: personRef(a.resourceId),
  billingItem: a.billingItemId ? refOf(W.billingItems.find((b) => b.id === a.billingItemId)) : null,
  department: a.departmentId ? departmentRef(a.departmentId) : null,
  startDate: a.start,
  endDate: a.end,
  estimatedWork: Math.round((a.hours / 8) * 100) / 100,
  allocation: a.pct,
  allocationType: a.allocationType,
  notes: a.note,
});

const scheduleRow = (t: Task, approved: Map<string, number>) =>
  ({
    id: t.id,
    parent: parentRef(t),
    name: t.name,
    startDate: fmtDmy(t.start),
    endDate: fmtDmy(t.end),
    totalDays: Math.ceil(estimatedHours(t) / 8),
    status: statusRef(t.status),
    priority: priorityRef(t.priority),
    project: projectRef(t.projectId),
    constraintType: ASAP,
    nonBillable: t.nonBillable,
    isSummaryTask: t.kind === "summary",
    isMilestones: t.kind === "milestone",
    percentageWorkComplete: percent(t.percent),
    actualHours: actualHours(t, approved),
    predecessors: leafLinks(t).map(predecessorRef),
    allocations: W.allocations.filter((a) => a.taskId === t.id).map(scheduleAllocation),
  }) satisfies ProjectTask;

const taskDetails = (t: Task, s: Session) =>
  ({
    id: t.id,
    parent: parentRef(t),
    name: t.name,
    description: t.description,
    startDate: t.start,
    endDate: t.end,
    totalDays: Math.round(estimatedHours(t) / 8),
    status: statusRef(t.status),
    priority: priorityRef(t.priority),
    project: projectRef(t.projectId),
    constraintType: ASAP,
    percentageWorkComplete: percent(t.percent),
    baselineStart: t.baselineStart,
    baselineEnd: t.baselineEnd,
    actualStart: t.actualStart,
    actualEnd: t.actualEnd,
    actualHours: actualHours(t, approvedHoursByTask()),
    isNonBillable: t.nonBillable,
    notes: [...t.notes],
    resources: W.allocations.filter((a) => a.taskId === t.id).map((a) => taskResource(a, s)),
    predecessors: leafLinks(t).map(predecessorRef),
  }) satisfies ProjectTaskDetails;

const crmDetails = (t: PresalesTask, s: Session) =>
  ({
    id: t.id,
    parent: { id: "", name: "" },
    name: t.name,
    description: "",
    startDate: fmtMdy(t.start),
    endDate: fmtMdy(t.end),
    totalDays: crmHours(t) / 8,
    status: statusRef(t.status),
    priority: priorityRef(t.priority),
    project: refOf(t.opportunity),
    percentageWorkComplete: percent(crmPercent(t)),
    notes: [...(crmNotes.get(t.id) ?? [])],
    resources: [
      {
        employee: personRef(t.assigneeId),
        description: "",
        unitCost: 0,
        estimatedWork: crmHours(t) / 8,
        cost: 0,
        startDate: fmtMdy(t.start),
        endDate: fmtMdy(t.end),
        assignedToMe: t.assigneeId === s.employeeId,
      },
    ],
    predecessors: [],
  }) satisfies ProjectTaskDetails;

/** get_utils.getProjectTasks: one project's tree, the user's CRM tasks (crm), a due-date window for the
 *  calendar (from/to: leaf tasks, max 500), or (GET_ONGOING_PROJECT_TASKS) the user's open leaf tasks. */
function projectTasks(params: Params, s: Session, ongoing = false): Envelope {
  if (params.crm === "true") return ok(myCrmTasks(params, s).map((t) => crmRow(t, s)));
  const calendar = ISO.test(params.from ?? "") && ISO.test(params.to ?? "");
  if (!params.projectId && !calendar && !ongoing) return fail("Choose a project.");
  const assignments = assignmentsByTask();
  const mine = (t: Task) =>
    (assignments.get(t.id) ?? []).some((a) => a.resourceId === s.employeeId);
  let rows = W.tasks.filter(taskListFilter(params, s, "task", assignments));
  if (calendar)
    rows = rows
      .filter((t) => t.kind !== "summary" && t.end >= params.from && t.end <= params.to)
      .slice(0, 500);
  if (ongoing) rows = rows.filter((t) => t.kind !== "summary" && mine(t));
  return ok(rows.map((t) => listRow(t, s, assignments)));
}

// ---- Schedule Builder saves ----

/** The latest Schedule Builder save per project (demo-clock ms). */
const scheduleRuns = new Map<string, number>();

/** Latest schedule run, for GET_PROJECT_SCHEDULES (and GET_PROJECT's banner): queued for 5 seconds after
 *  a save, then processing, then completed. Blank when the schedule wasn't saved this session. */
export function schedulesProgressOf(projectId: string): SchedulesProgress {
  const at = scheduleRuns.get(projectId);
  if (at === undefined) return { status: "", message: "" };
  const secs = (Date.now() - at) / 1000;
  return { status: secs < 5 ? "Pending" : secs < 10 ? "In Progress" : "Completed", message: "" };
}

function removeWhere<T>(list: T[], drop: (x: T) => boolean) {
  for (let i = list.length - 1; i >= 0; i -= 1) if (drop(list[i])) list.splice(i, 1);
}

function descends(t: Task, ancestorId: string): boolean {
  for (let p = taskById(t.parentId); p; p = taskById(p.parentId))
    if (p.id === ancestorId) return true;
  return false;
}

/** Where a new task goes in W.tasks: after its parent's last descendant, or after the project's last task. */
function insertAt(projectId: string, parentId: string | null): number {
  let at = -1;
  W.tasks.forEach((t, i) => {
    if (t.projectId === projectId && (!parentId || t.id === parentId || descends(t, parentId)))
      at = i;
  });
  return at + 1;
}

/** The task scheduler M/R's allocation step: one allocation per resource line, the first existing one
 *  per resource is updated, the rest are deleted. */
function syncAllocations(t: Task, lines: ResourceLine[]) {
  const byResource = new Map(lines.filter((l) => l.resource?.id).map((l) => [l.resource!.id, l]));
  const kept = new Map<string, Allocation>();
  for (const a of W.allocations) {
    if (a.taskId === t.id && byResource.has(a.resourceId) && !kept.has(a.resourceId))
      kept.set(a.resourceId, a);
  }
  removeWhere(W.allocations, (a) => a.taskId === t.id && kept.get(a.resourceId) !== a);
  for (const [resourceId, l] of byResource) {
    const fields = {
      resourceType: l.resourceType,
      start: l.startDate || t.start,
      end: l.endDate || t.end,
      hours: Math.round(l.estimatedWork * 8),
      pct: l.allocation ?? 0,
      allocationType: l.allocationType,
      billingItemId: l.billingItem?.id ?? "",
      departmentId: l.department?.id ?? null,
      note: l.notes,
    };
    const a = kept.get(resourceId);
    if (a) Object.assign(a, fields);
    else {
      W.allocations.push({
        id: nextId(),
        taskId: t.id,
        projectId: t.projectId,
        resourceId,
        percentComplete: null,
        ...fields,
      });
    }
  }
}

/** What the task scheduler M/R does with a save: delete removed tasks, upsert the changed rows (new
 *  uids become tasks, existing ones keep their status) and sync each task's resource lines. */
function applySchedule(projectId: string, rows: SubmittedRow[], deleted: SubmittedRow[]) {
  const gone = new Set(deleted.map((r) => r.uid));
  removeWhere(W.tasks, (t) => t.projectId === projectId && gone.has(t.id));
  removeWhere(W.allocations, (a) => gone.has(a.taskId));
  const ids = new Map(
    rows.map((r) => [r.uid, taskById(r.uid)?.projectId === projectId ? r.uid : nextId()]),
  );
  const idOf = (uid: string) => ids.get(uid) ?? uid;
  for (const r of rows) {
    const parentId = r.parentId ? idOf(r.parentId) : null;
    let t = taskById(idOf(r.uid));
    if (!t) {
      t = {
        id: idOf(r.uid),
        projectId,
        parentId,
        wbs: "",
        name: "",
        kind: "task",
        start: "",
        end: "",
        baselineStart: "",
        baselineEnd: "",
        actualStart: "",
        actualEnd: "",
        status: "NOTSTART",
        priority: "MEDIUM",
        percent: 0,
        nonBillable: false,
        predecessors: [],
        description: "",
        notes: [],
      };
      W.tasks.splice(insertAt(projectId, parentId), 0, t);
    }
    Object.assign(t, {
      parentId,
      name: r.name.trim(),
      kind: r.isSummaryTask ? "summary" : r.isMilestone ? "milestone" : "task",
      start: r.start,
      end: r.end || r.start,
      baselineStart: r.baselineStart || r.start,
      baselineEnd: r.baselineEnd || r.end || r.start,
      nonBillable: !!r.isNonBillable,
      predecessors: r.predecessors.map((p) => ({ taskId: idOf(p.id), type: p.type, lag: p.lag })),
    } satisfies Partial<Task>);
    if (t.kind === "task") {
      estimateOverrides.set(t.id, r.duration * 8);
      syncAllocations(t, r.resources ?? []);
      rollUp(t);
    }
  }
  for (const t of W.tasks) {
    if (t.projectId === projectId)
      t.predecessors = t.predecessors.filter((p) => !gone.has(p.taskId));
  }
  return idOf;
}

/** The PM's saved task sequence (backend: custrecord_itbs_ppm_prjsched_order): the project's tasks take
 *  that order within their slots in W.tasks; tasks not in it go after. */
function applyOrder(projectId: string, ids: string[]) {
  const pos = new Map(ids.map((id, i) => [id, i]));
  const rank = (t: Task) => pos.get(t.id) ?? ids.length;
  const slots: number[] = [];
  W.tasks.forEach((t, i) => {
    if (t.projectId === projectId) slots.push(i);
  });
  const sorted = slots.map((i) => W.tasks[i]!).sort((a, b) => rank(a) - rank(b));
  slots.forEach((slot, k) => {
    W.tasks[slot] = sorted[k]!;
  });
}

export const scheduleTasks: HandlerMap = {
  GET_PROJECT_SCHEDULES: ({ params, session }) => {
    if (!params.projectId) return fail("Missing required parameter: projectId");
    if (!canAccessProject(session, params.projectId)) return notFound("Project");
    const approved = approvedHoursByTask();
    const data = W.tasks
      .filter((t) => t.projectId === params.projectId)
      .map((t) => scheduleRow(t, approved));
    return ok(data, { schedulesProgress: schedulesProgressOf(params.projectId) });
  },

  CREATE_PROJECT_SCHEDULES: ({ body, session }) => {
    const projectId = String(body.projectId ?? "");
    if (!projectId) return fail("No project found.");
    if (!canAccessProject(session, projectId)) return notFound("Project");
    const blocked = writeBlocked(projectId);
    if (blocked) return blocked;
    // Only the Project Manager assigns resources (backend createProjectSchedule): anyone else's save
    // keeps each task's current allocations, and new tasks get none.
    const canAssign = session.role === "admin" || session.role === "project_manager";
    const rows: SubmittedRow[] = (body.rows ?? []).map((r: SubmittedRow) =>
      canAssign ? r : { ...r, resources: W.allocations.filter((a) => a.taskId === r.uid).map(scheduleAllocation) },
    );
    const deleted: SubmittedRow[] = body.deleted ?? [];
    const order: string[] = Array.isArray(body.order) ? body.order : [];
    // Only the order changed: the backend saves it without a schedule run.
    if (order.length && !rows.length && !deleted.length) {
      applyOrder(projectId, order);
      return { statusCode: 200, message: "Task order saved." };
    }
    const approved = approvedHoursByTask();
    const withTime = deleted
      .map((r) => taskById(r.uid))
      .filter((t): t is Task => !!t && t.projectId === projectId && actualHours(t, approved) > 0);
    if (withTime.length) {
      return fail(
        `These tasks have actual time logged and can't be deleted: ${withTime.map((t) => t.name).join(", ")}.`,
      );
    }
    const outside = rows.filter((r) =>
      (r.resources ?? []).some(
        (l) =>
          (l.startDate && r.start && l.startDate < r.start) ||
          (l.endDate && r.end && l.endDate > r.end),
      ),
    );
    if (outside.length) {
      return fail(
        canAssign
          ? `Resource dates must be within their task dates. Adjust the resources on: ${outside.map((r) => r.name || r.uid).join(", ")}.`
          : `Resource dates must be within their task dates. Ask the project manager to adjust the resources on: ${outside.map((r) => r.name || r.uid).join(", ")} first.`,
      );
    }
    const idOf = applySchedule(projectId, rows, deleted);
    if (order.length) applyOrder(projectId, order.map(idOf));
    scheduleRuns.set(projectId, Date.now());
    return { statusCode: 200, message: "Project Task Creation In Progress." };
  },

  GET_PROJECT_TASKS: ({ params, session }) => projectTasks(params, session),
  GET_ONGOING_PROJECT_TASKS: ({ params, session }) => projectTasks(params, session, true),

  GET_TASK_PROJECT_SUMMARY: ({ params, session }) => {
    const kind = params.kind === "milestone" ? "milestone" : "task";
    const rows = W.tasks.filter(
      taskListFilter({ ...params, projectId: "" }, session, kind, assignmentsByTask()),
    );
    const groups = new Map<string, Task[]>();
    for (const t of rows) groups.set(t.projectId, [...(groups.get(t.projectId) ?? []), t]);
    const data = [...groups]
      .map(([id, list]): TaskProjectSummary => ({
        project: projectRef(id),
        total: list.length,
        overdue: list.filter((t) => isOverdue(t.end, t.status)).length,
        completed: list.filter((t) => t.status === "COMPLETE").length,
      }))
      .sort((a, b) => a.project.name.localeCompare(b.project.name));
    const { rows: page, totalCount } = paginate(data, params, 25);
    const firstPage = (Number(params.page) || 1) === 1;
    const soon = addDays(TODAY, 30);
    const totals: TaskSummaryTotals = {
      total: rows.length,
      overdue: rows.filter((t) => isOverdue(t.end, t.status)).length,
      completed: rows.filter((t) => t.status === "COMPLETE").length,
      upcoming: rows.filter((t) => t.status !== "COMPLETE" && t.end >= TODAY && t.end <= soon)
        .length,
    };
    const crmCount = kind === "task" && firstPage ? myCrmTasks(params, session).length : 0;
    return ok(page, { totalCount, crmCount, totals });
  },

  GET_PROJECT_MILESTONES: ({ params, session }) => {
    if (!params.projectId) return fail("Choose a project.");
    const rows = W.tasks.filter(taskListFilter(params, session, "milestone", assignmentsByTask()));
    return ok(
      rows.map(
        (t) =>
          ({
            id: t.id,
            name: t.name,
            project: projectRef(t.projectId),
            status: statusRef(t.status),
            priority: priorityRef(t.priority),
            dueDate: t.end,
            milestone: true,
            summary: false,
          }) satisfies MilestoneApiItem,
      ),
    );
  },

  GET_KANBAN_TASKS: ({ params, session }) => {
    const status = params.status as TaskStatus;
    if (!(status in STATUS_NAME)) return fail("Unknown status.");
    const mine = params.mine === "true";
    if (!mine && !params.projectId) return fail("Choose a project or My tasks.");
    if (!mine && !canAccessProject(session, params.projectId)) return notFound("Project");
    const assignments = assignmentsByTask();
    const priorities = priorityIds(params.priority);
    // Completed shows the last 30 days (lastmodifieddate: the completion, or the end of a CRM task).
    const recent = (date: string) => status !== "COMPLETE" || date >= addDays(TODAY, -30);
    const assignedToMe = (t: Task) =>
      (assignments.get(t.id) ?? []).some((a) => a.resourceId === session.employeeId);
    const rows = W.tasks
      .filter(
        (t) =>
          t.kind === "task" &&
          t.status === status &&
          (mine ? assignedToMe(t) : t.projectId === params.projectId) &&
          recent(t.actualEnd) &&
          (!priorities.length || priorities.includes(t.priority)) &&
          matches(params.q, t.name, projectLabel(project(t.projectId)!)),
      )
      .sort(byEnd);
    const { rows: page, totalCount } = paginate(rows, params, 50);
    const data: object[] = page.map((t) => ({
      id: t.id,
      recordType: "projecttask",
      name: t.name,
      project: projectRef(t.projectId),
      status: statusRef(t.status),
      priority: priorityRef(t.priority),
      endDate: fmtMdy(t.end),
      resources: (assignments.get(t.id) ?? []).map((a) => ({ employee: personRef(a.resourceId) })),
    }));
    // The user's own CRM tasks ride along on the first page of "My tasks".
    const crm =
      mine && (Number(params.page) || 1) === 1
        ? W.presalesTasks
            .filter(
              (t) =>
                t.assigneeId === session.employeeId &&
                t.status === status &&
                recent(t.end) &&
                (!priorities.length || priorities.includes(t.priority)) &&
                matches(params.q, t.name),
            )
            .sort(byEnd)
        : [];
    for (const t of crm) {
      data.push({
        id: t.id,
        recordType: "task",
        name: t.name,
        project: refOf(t.opportunity),
        status: statusRef(t.status),
        priority: priorityRef(t.priority),
        endDate: fmtMdy(t.end),
        resources: [{ employee: personRef(t.assigneeId) }],
      });
    }
    return ok(data, { totalCount: totalCount + crm.length });
  },

  GET_PROJECT_TASK_DETAILS: ({ params, session }) => {
    if (!params.id) return ok([]);
    if (params.recordType === "task") {
      const t = W.presalesTasks.find(
        (x) => x.id === params.id && (isUnscoped(session) || x.assigneeId === session.employeeId),
      );
      return ok(t ? crmDetails(t, session) : {});
    }
    const t = taskById(params.id);
    return ok(t && taskScope(session, assignmentsByTask())(t) ? taskDetails(t, session) : {});
  },

  UPDATE_PROJECT_TASK: ({ body, session }) => {
    if (!body.id) return fail("Task not found.");
    const t = taskById(String(body.id));
    if (!t || !canAccessTask(session, t.id, "projecttask")) return notFound("Task");
    if (body.startDate || body.endDate) {
      const start: string = body.startDate || t.start;
      const end: string = body.endDate || t.end;
      const outside = W.allocations.filter(
        (a) => a.taskId === t.id && (a.start < start || a.end > end),
      );
      if (outside.length) {
        const list = outside.map(
          (a) => `${personRef(a.resourceId).name} (${fmtDmy(a.start)} – ${fmtDmy(a.end)})`,
        );
        return fail(
          `Can't change the task dates: allocations for ${list.join(", ")} fall outside ${fmtDmy(start)} – ${fmtDmy(end)}. Adjust them on the Resource Allocation board first.`,
        );
      }
    }
    // Like the backend, only the values sent (non-empty) change; dates also reset the baseline.
    if (body.name) t.name = body.name;
    if (body.description) t.description = body.description;
    if (body.estimatedWork) estimateOverrides.set(t.id, Number(body.estimatedWork) * 8);
    if (body.startDate) {
      t.start = body.startDate;
      t.baselineStart = body.baselineStart || body.startDate;
    }
    if (body.endDate) {
      t.end = body.endDate;
      t.baselineEnd = body.baselineEnd || body.endDate;
    }
    if (body.isNonBillable !== undefined) t.nonBillable = !!body.isNonBillable;
    // % complete on external resources' allocations; saving it starts the task.
    const progress: { allocationId?: string; percentComplete?: number | string | null }[] = (
      body.resourceProgress ?? []
    ).filter(
      (p: { allocationId?: string; percentComplete?: unknown }) =>
        p?.allocationId && p.percentComplete != null && p.percentComplete !== "",
    );
    for (const p of progress) {
      const a = W.allocations.find((x) => x.id === p.allocationId);
      if (a) a.percentComplete = Number(p.percentComplete);
    }
    if (progress.length) {
      t.status = "PROGRESS";
      rollUp(t);
    }
    return { statusCode: 200, id: t.id, name: body.name };
  },

  UPDATE_PROJECT_TASK_STATUS: ({ body, session }) => {
    const id = String(body.taskId ?? "");
    if (!id) return fail("Task not found.");
    if (body.type !== "projecttask" && body.type !== "task") return fail("Invalid task type.");
    const item = body.type === "task" ? W.presalesTasks.find((t) => t.id === id) : taskById(id);
    if (!item || !canAccessTask(session, id, body.type)) return notFound("Task");
    const target = body.statusId as TaskStatus;
    // Resources can only start work: move to In Progress, never reopen a completed task.
    if (session.role === "project_resource") {
      if (target !== "PROGRESS") return fail("You can only move tasks to In Progress.");
      if (item.status === "COMPLETE")
        return fail("Completed tasks can only be reopened by the project manager.");
    }
    const t = body.type === "projecttask" ? taskById(id) : undefined;
    if (t && target === "COMPLETE") {
      if (t.kind !== "milestone" && !(actualHours(t, approvedHoursByTask()) > 0)) {
        return fail("This task has no actual time logged, so it can't be completed yet.");
      }
      if (W.timeLines.some((l) => l.taskId === t.id && l.status === "pending")) {
        return fail(
          "This task has timesheets pending approval. Approve or reject them before completing it.",
        );
      }
    }
    item.status = target;
    if (t) {
      if (target === "COMPLETE") {
        t.actualEnd = TODAY;
        t.percent = 100;
      }
      rollUp(t);
    }
    return { statusCode: 200, message: "Status changed successfully." };
  },

  ADD_PROJECT_NOTES: ({ body, session }) => {
    const id = String(body.taskId ?? "");
    const note = String(body.note ?? "").trim();
    if (!id || !note) return fail("Task and note are required.");
    const t = taskById(id);
    if (t && canAccessTask(session, id, "projecttask")) t.notes.push(note);
    else if (W.presalesTasks.some((x) => x.id === id) && canAccessTask(session, id, "task")) {
      crmNotes.set(id, [...(crmNotes.get(id) ?? []), note]);
    } else return notFound("Task");
    return { statusCode: 200, id: nextId() };
  },
};
