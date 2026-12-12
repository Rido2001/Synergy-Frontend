// Timesheets (entry grid, lists, approval, PMO periods) and expense reports, following the backend's
// get_utils / post_utils / timesheet_periods rules.
import type {
  ExpenseReportDetails,
  ExpenseReportRow,
  NamedRef,
  PendingTimesheet,
  TimesheetListRow,
  TimesheetPeriod,
} from "@/lib/data-api";
import type {
  TimesheetComment,
  TimesheetEntry,
  TimesheetLine,
  TimesheetPayload,
  TimesheetSection,
} from "@/lib/timesheet";
import { MONTH_NAMES, TODAY, addDays, fmtDmy, fmtMdy } from "../clock";
import {
  STATUS,
  W,
  customer,
  departmentRef,
  employee,
  managedDepartments,
  nextId,
  personRef,
  project,
  projectLabel,
  refOf,
  subsidiary,
  subsidiaryRef,
  task,
  type ExpenseReport,
  type LineStatus,
  type Session,
  type TimeLine,
} from "../world";
import { canAccessProject, crmHours } from "./resources";
import { fail, matches, ok, paginate, truthy, type Envelope, type HandlerMap } from "./types";

const done = (message: string): Envelope => ({ statusCode: 200, message });

// ---- Timesheets ----

/** Lines on the wire carry the task id next to the composite line id (RECORD_TIMESHEETS reads it). */
type Line = TimesheetLine & { taskId?: string };
interface Changed {
  lineId: string;
  date: string;
  hours: number;
  memo?: string | null;
  line?: Line;
}

const STATUS_NAME: Record<LineStatus, string> = {
  draft: "Draft",
  pending: "Pending Approval",
  approved: "Approved",
  rejected: "Rejected",
};
const STATUS_ID: Record<LineStatus, string> = {
  draft: "",
  pending: "1",
  approved: "2",
  rejected: "3",
};
const LIST_STATUS: Record<string, LineStatus> = {
  draft: "draft",
  "Pending Approval": "pending",
  Approved: "approved",
  Rejected: "rejected",
};

/** "2026-10" from a year and a 0-based month. */
const monthOf = (year: number | string, month0: number) =>
  `${year}-${String(month0 + 1).padStart(2, "0")}`;
const monthName = (mk: string) => MONTH_NAMES[Number(mk.slice(5)) - 1];

const periodRow = (year: number, month: number) =>
  W.periods.find((p) => p.year === year && p.month === month);
const isClosed = (year: number, month: number) => !!periodRow(year, month)?.closed;

const presalesTask = (id?: string) => W.presalesTasks.find((t) => t.id === id);
/** "OPP-0262 Smart Metering" → code and title. */
const splitOpportunity = (name: string) => ({
  code: name.split(" ")[0],
  name: name.slice(name.indexOf(" ") + 1),
});

/** The line id the grid uses: <project>-<task>, <opportunity>-<CRM task>, or the admin item id. */
function wireLineId(l: TimeLine): string {
  if (l.kind === "project") return `${l.projectId}-${l.taskId}`;
  if (l.kind === "presales")
    return `${presalesTask(l.presalesTaskId)?.opportunity.id}-${l.presalesTaskId}`;
  return l.adminItemId ?? "";
}

const entriesOf = (lines: TimeLine[]): TimesheetEntry[] =>
  lines.flatMap((l) =>
    Object.entries(l.entries).map(([date, e]) => ({
      lineId: wireLineId(l),
      date,
      hours: e.hours,
      memo: e.memo ?? "",
      approved: l.status === "approved",
    })),
  );

/** Approval notes on an employee's month, newest first. */
function commentsFor(
  empId: string,
  mk: string,
  keep: (projectId: string) => boolean,
): TimesheetComment[] {
  return W.timeComments
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.employeeId === empId && c.month === mk && keep(c.projectId))
    .sort((a, b) => b.c.createdAt.localeCompare(a.c.createdAt) || b.i - a.i)
    .map(({ c, i }) => ({
      id: String(i + 1),
      project: project(c.projectId)?.name ?? "",
      author: personRef(c.authorId).name,
      status: c.status,
      message: c.message,
      createdAt: fmtMdy(c.createdAt),
    }));
}

function groupBy(lines: Line[], key: (l: Line) => string | undefined): Map<string, Line[]> {
  const out = new Map<string, Line[]>();
  for (const l of lines) {
    const k = key(l);
    if (k) out.set(k, [...(out.get(k) ?? []), l]);
  }
  return out;
}

/** Projects / Presales Task / Administrative Time sections; admin shown when it has lines. */
function buildSections(lines: Line[], admin: Line[]): TimesheetSection[] {
  const sorted = [...lines].sort((a, b) => Number(a.taskId) - Number(b.taskId));
  const out: TimesheetSection[] = [];
  const projects = [...groupBy(sorted, (l) => l.project)].sort(([a], [b]) => Number(a) - Number(b));
  if (projects.length)
    out.push({
      code: "projects",
      name: "Projects",
      style: "accent",
      grouped: true,
      addable: false,
      groups: projects.map(([id, ls]) => {
        const p = project(id);
        return {
          id,
          code: p?.ref,
          name: p?.name,
          meta: { client: customer(p?.customerId)?.name ?? "" },
          lines: ls,
        };
      }),
    });
  const opportunities = [...groupBy(sorted, (l) => l.transaction)];
  if (opportunities.length)
    out.push({
      code: "opportunitytask",
      name: "Presales Task",
      style: "accent",
      grouped: true,
      addable: false,
      groups: opportunities.map(([id, ls]) => {
        const t = W.presalesTasks.find((x) => x.opportunity.id === id);
        return {
          id,
          ...splitOpportunity(t?.opportunity.name ?? ""),
          meta: { client: customer(t?.customerId)?.name ?? "" },
          lines: ls,
        };
      }),
    });
  if (admin.length)
    out.push({
      code: "other",
      name: "Administrative Time",
      style: "warning",
      grouped: false,
      addable: false,
      groups: [{ id: null, lines: admin }],
    });
  return out;
}

const adminLine = (id: string): Line => ({
  id,
  allowFutureDates: true,
  name: W.adminItems.find((i) => i.id === id)?.name ?? "",
});

function payload(
  userId: string,
  year: number,
  month0: number,
  sections: TimesheetSection[],
  lines: TimeLine[],
  comments: TimesheetComment[],
): TimesheetPayload {
  return {
    id: `ts_${userId}_${monthOf(year, month0)}`,
    userId,
    year,
    month: month0,
    status: "draft",
    editable: true,
    submittedAt: null,
    approvedAt: null,
    sections,
    entries: entriesOf(lines),
    comments,
  };
}

/** PM / AM viewers see only the submitted lines of their own projects (getTimesheetsEntries). */
function viewerKeeps(viewer: Session | null, projectId?: string, status?: LineStatus): boolean {
  if (!viewer || (viewer.role !== "project_manager" && viewer.role !== "account_manager"))
    return true;
  const p = project(projectId);
  const mine =
    viewer.role === "project_manager"
      ? p?.pmId === viewer.employeeId
      : p?.amId === viewer.employeeId;
  return mine && status !== "draft";
}

interface ListRow extends TimesheetListRow {
  sort: string;
}

function timesheetLists(params: Record<string, string>, s: Session): Envelope {
  const own = params.scope === "own";
  if (!own && s.role === "project_resource") return ok([], { totalCount: 0 });
  const byProject = !own && s.role === "project_manager";
  const depts = !own && s.role === "department_leader" ? managedDepartments(s.employeeId) : null;
  const status = LIST_STATUS[params.status ?? ""];

  const lines = W.timeLines.filter((l) => {
    if (params.month && Number(l.month.slice(5)) - 1 !== Number(params.month)) return false;
    if (params.year && l.month.slice(0, 4) !== params.year.trim()) return false;
    if (status && l.status !== status) return false;
    if (!matches(params.q, employee(l.employeeId)?.name)) return false;
    if (own) return l.employeeId === s.employeeId;
    if (depts) return depts.includes(employee(l.employeeId)?.departmentId ?? "");
    if (byProject)
      return (
        l.employeeId !== s.employeeId &&
        l.status !== "draft" &&
        project(l.projectId)?.pmId === s.employeeId
      );
    return l.employeeId !== s.employeeId;
  });

  const rows = new Map<string, ListRow>();
  for (const l of lines) {
    const key = byProject
      ? `${l.employeeId}|${l.month}|${l.projectId}|${l.status}`
      : `${l.employeeId}|${l.month}`;
    let row = rows.get(key);
    if (!row) {
      const p = project(l.projectId);
      // The parent timesheet id; PM rows (one per project and status) get a unique suffix.
      row = {
        id: `${l.employeeId}${l.month.replace("-", "")}${byProject ? `-${l.projectId}-${STATUS_ID[l.status]}` : ""}`,
        employee: personRef(l.employeeId),
        month: monthName(l.month),
        year: Number(l.month.slice(0, 4)),
        tasksApproved: 0,
        tasksRejected: 0,
        tasksPendingApproval: 0,
        ...(byProject && p
          ? {
              project: { id: p.id, name: projectLabel(p) },
              status: { id: STATUS_ID[l.status], name: STATUS_NAME[l.status] },
            }
          : {}),
        sort: `${l.month}|${employee(l.employeeId)?.name}|${p?.ref ?? ""}|${l.status}`,
      };
      rows.set(key, row);
    }
    if (l.status === "approved") row.tasksApproved! += 1;
    if (l.status === "rejected") row.tasksRejected! += 1;
    if (l.status === "pending") row.tasksPendingApproval! += 1;
  }
  const data = [...rows.values()]
    .sort(
      (a, b) =>
        b.sort.slice(0, 7).localeCompare(a.sort.slice(0, 7)) || a.sort.localeCompare(b.sort),
    )
    .map(({ sort: _sort, ...row }): TimesheetListRow => {
      if (!own && !depts) return row;
      // One row per month across all lines: the month's overall status.
      const name = row.tasksRejected
        ? "Rejected"
        : row.tasksPendingApproval
          ? "Pending Approval"
          : row.tasksApproved
            ? "Approved"
            : "Draft";
      return { ...row, status: { id: name, name } };
    });
  const page = paginate(data, params, 10);
  return ok(page.rows, { totalCount: page.totalCount });
}

function recordTimesheets(
  body: { year: number; month: number; changedEntries?: Changed[]; subaction?: string },
  s: Session,
): Envelope {
  if (!Array.isArray(body.changedEntries)) return fail("No timesheet entries found.");
  const year = Number(body.year);
  const month0 = Number(body.month);
  if (isClosed(year, month0 + 1))
    return fail(
      `${MONTH_NAMES[month0]} ${year} is closed for timesheet entry. Contact PMO to reopen it.`,
    );
  const me = s.employeeId;
  const mk = monthOf(year, month0);

  const groups = new Map<
    string,
    { id: string; project: string; transaction: string; entries: Changed[] }
  >();
  for (const e of body.changedEntries) {
    const key = `${e.lineId}-${e.line?.project || "-"}-${e.line?.transaction || "-"}`;
    const g = groups.get(key) ?? {
      id: String(e.line?.taskId || e.lineId),
      project: e.line?.project || "",
      transaction: e.line?.transaction || "",
      entries: [],
    };
    g.entries.push(e);
    groups.set(key, g);
  }
  const outside = (entries: Changed[], w: { hard: boolean; start: string; end: string }) =>
    entries.find(
      (e) =>
        Number(e.hours) > 0 &&
        ((w.start && e.date < w.start) || (w.hard && w.end && e.date > w.end)),
    );
  const label = (e: Changed, id: string) => e.line?.name || `task ${id}`;

  // Project and presales time only up to today (one day of timezone slack, as the backend allows),
  // except Hard project allocations with an end date: future time up to that end (window check below).
  const latest = addDays(TODAY, 1);
  for (const g of groups.values()) {
    if (!g.project && !g.transaction) continue;
    if (
      g.project &&
      !g.transaction &&
      W.allocations.some(
        (a) => a.taskId === g.id && a.projectId === g.project && a.resourceId === me && a.allocationType === "1" && !!a.end,
      )
    )
      continue;
    const future = g.entries.find((e) => Number(e.hours) > 0 && e.date > latest);
    if (future)
      return fail(
        `${future.line?.name || `Task ${g.id}`}: time can't be entered for future dates (${future.date}).`,
      );
  }
  for (const g of groups.values()) {
    if (!g.transaction) continue;
    const t = W.presalesTasks.find((x) => x.id === g.id && x.assigneeId === me);
    if (!t) return fail(`You are not assigned to task ${g.id}.`);
    const out = outside(g.entries, { hard: true, start: t.start, end: t.end });
    if (out)
      return fail(
        `${label(out, g.id)}: time can only be entered between ${t.start} and ${t.end} (task period). ${out.date} is outside that period.`,
      );
  }
  for (const g of groups.values()) {
    if (!g.project || g.transaction) continue;
    const mine = W.allocations.filter(
      (a) => a.taskId === g.id && a.projectId === g.project && a.resourceId === me,
    );
    if (!mine.length || task(g.id)?.projectId !== g.project)
      return fail(`You are not assigned to task ${g.id}.`);
    const w = {
      hard: mine.some((a) => a.allocationType === "1"),
      start: mine.reduce((m, a) => (a.start < m ? a.start : m), mine[0].start),
      end: mine.reduce((m, a) => (a.end > m ? a.end : m), mine[0].end),
    };
    const out = outside(g.entries, w);
    if (out)
      return fail(
        w.hard
          ? `${label(out, g.id)}: time can only be entered between ${w.start} and ${w.end} (hard allocation). ${out.date} is outside that period.`
          : `${label(out, g.id)}: time can't be entered before ${w.start}. ${out.date} is before the allocation start.`,
      );
  }

  // Every changed line goes back to draft until the month is submitted.
  for (const g of groups.values()) {
    const kind: TimeLine["kind"] = g.transaction ? "presales" : g.project ? "project" : "admin";
    const id = `${me}-${mk}-${kind === "presales" ? "p" : kind === "project" ? "t" : "a"}${g.id}`;
    let line = W.timeLines.find((l) => l.id === id);
    if (!line) {
      const ref =
        kind === "presales"
          ? { presalesTaskId: g.id }
          : kind === "project"
            ? { projectId: g.project, taskId: g.id }
            : { adminItemId: g.id };
      line = { id, employeeId: me, month: mk, kind, entries: {}, status: "draft", ...ref };
      W.timeLines.push(line);
    }
    line.status = "draft";
    for (const e of g.entries) {
      const hours = Number(e.hours) || 0;
      const memo = (e.memo ?? "").trim();
      if (hours > 0 || memo) line.entries[e.date] = memo ? { hours, memo } : { hours };
      else delete line.entries[e.date];
    }
  }
  if (body.subaction === "submit") {
    for (const l of W.timeLines) {
      if (l.employeeId !== me || l.month !== mk || l.status !== "draft") continue;
      // Project lines wait for the PM; presales and admin lines are approved on submit.
      l.status = l.kind === "project" ? "pending" : "approved";
      l.submittedOn = TODAY;
      if (l.status === "approved") l.approvedOn = TODAY;
    }
  }
  return done("Timesheet recorded successfully.");
}

// ---- Expense reports ----

const APPROVAL: Record<ExpenseReport["statusId"], string> = {
  1: "Pending Approval",
  2: "Approved",
  3: "Rejected",
};
const reportTotal = (r: ExpenseReport) => r.lines.reduce((s, l) => s + l.amount, 0);
const reportProject = (r: ExpenseReport) => {
  const p = project(r.projectId);
  return p ? projectLabel(p) : "";
};
const currencyOf = (name: string) => W.currencies.find((c) => c.name === name);

/** Project resources see their own reports; PMs also those on the projects they manage. */
function inListScope(s: Session, r: ExpenseReport): boolean {
  if (s.role === "project_resource") return r.employeeId === s.employeeId;
  if (s.role === "project_manager")
    return r.employeeId === s.employeeId || project(r.projectId)?.pmId === s.employeeId;
  return true;
}

/** permissions.canUseProject: in scope, or assigned to one of its tasks. */
const canUseProject = (s: Session, projectId: string) =>
  canAccessProject(s, projectId) ||
  W.allocations.some((a) => a.projectId === projectId && a.resourceId === s.employeeId);

export const timeExpense: HandlerMap = {
  GET_TIMESHEET_LISTS: ({ params, session }) => timesheetLists(params, session),

  GET_TASK_FOR_TIMESHEETS: ({ params, session }) => {
    const me = session.employeeId;
    const year = Number(params.year);
    const month0 = Number(params.month) - 1;
    const mk = monthOf(year, month0);

    // One line per task the user is allocated on, on any project that isn't Closed, whatever the month.
    const tasks = new Map<string, Line>();
    for (const a of W.allocations) {
      if (a.resourceId !== me || project(a.projectId)?.statusId === STATUS.CLOSED) continue;
      const id = `${a.projectId}-${a.taskId}`;
      const line = tasks.get(id);
      if (line) {
        // Several allocations on one task: one line spanning them, Hard if any is Hard.
        if (a.start < (line.startDate ?? a.start)) line.startDate = a.start;
        if (a.end > (line.endDate ?? a.end)) line.endDate = a.end;
        line.plannedHours = (line.plannedHours ?? 0) + a.hours;
        if (a.allocationType === "1") line.allocationType = "1";
        line.allowFutureDates = line.allocationType === "1" && !!line.endDate;
        continue;
      }
      tasks.set(id, {
        id,
        taskId: a.taskId,
        name: task(a.taskId)?.name ?? "",
        startDate: a.start,
        endDate: a.end,
        plannedHours: a.hours,
        project: a.projectId,
        allocationType: a.allocationType,
        // As the backend sets it: Hard allocations with an end date take future time up to that end.
        allowFutureDates: a.allocationType === "1" && !!a.end,
      });
    }
    const presales: Line[] = W.presalesTasks
      .filter((t) => t.assigneeId === me && t.status !== "COMPLETE")
      .map((t) => ({
        id: `${t.opportunity.id}-${t.id}`,
        taskId: t.id,
        name: t.name,
        startDate: t.start,
        endDate: t.end,
        plannedHours: crmHours(t),
        transaction: t.opportunity.id,
        allocationType: "1",
        allowFutureDates: false,
      }));
    const sections = buildSections(
      [...tasks.values(), ...presales],
      W.adminItems.map((i) => adminLine(i.id)),
    );
    const lines = W.timeLines.filter((l) => l.employeeId === me && l.month === mk);
    const closed = isClosed(year, month0 + 1);
    const data = payload(
      me,
      year,
      month0,
      sections,
      lines,
      commentsFor(me, mk, () => true),
    );
    return ok({ ...data, editable: !closed, periodClosed: closed } satisfies TimesheetPayload);
  },

  GET_TIMESHEETS_DETAILS: ({ params, session }) => {
    const resource = params.resource;
    if (!resource) return fail("No resource details found.");
    const self = resource === session.employeeId;
    if (!self && session.role === "project_resource") return fail("Timesheet not found", 404);
    if (
      !self &&
      session.role === "department_leader" &&
      !managedDepartments(session.employeeId).includes(employee(resource)?.departmentId ?? "")
    )
      return fail("Timesheet not found", 404);
    const viewer = self ? null : session;
    const year = Number(params.year);
    const month0 = Number(params.month) - 1;
    const mk = monthOf(year, month0);
    const sheet = W.timeLines.filter(
      (l) =>
        l.employeeId === resource &&
        l.month === mk &&
        (!params.project || l.projectId === params.project) &&
        viewerKeeps(viewer, l.projectId, l.status),
    );

    // Planned (allocated) vs actual (all months, not rejected) hours per task, for the approver.
    const hoursOn = (taskId: string, statuses: LineStatus[]) =>
      W.timeLines
        .filter(
          (l) => l.employeeId === resource && l.taskId === taskId && statuses.includes(l.status),
        )
        .reduce((s, l) => s + Object.values(l.entries).reduce((h, e) => h + e.hours, 0), 0);
    const lines: Line[] = sheet
      .filter((l) => l.kind !== "admin")
      .map((l) => {
        if (l.kind === "presales") {
          const t = presalesTask(l.presalesTaskId);
          return {
            id: wireLineId(l),
            taskId: l.presalesTaskId,
            name: t?.name ?? "",
            transaction: t?.opportunity.id,
          };
        }
        const allocs = W.allocations.filter(
          (a) => a.taskId === l.taskId && a.resourceId === resource,
        );
        return {
          id: wireLineId(l),
          taskId: l.taskId,
          name: task(l.taskId)?.name ?? "",
          project: l.projectId,
          ...(allocs.length ? { plannedHours: allocs.reduce((s, a) => s + a.hours, 0) } : {}),
          actualHours: hoursOn(l.taskId ?? "", ["draft", "pending", "approved"]),
          unapprovedHours: hoursOn(l.taskId ?? "", ["draft", "pending"]),
        };
      });
    const admin = sheet
      .filter((l) => l.kind === "admin")
      .map((l) => adminLine(l.adminItemId ?? ""));
    const comments = commentsFor(
      resource,
      mk,
      (pid) => (!params.project || pid === params.project) && viewerKeeps(viewer, pid),
    );
    return ok(payload(resource, year, month0, buildSections(lines, admin), sheet, comments));
  },

  RECORD_TIMESHEETS: ({ body, session }) => recordTimesheets(body, session),

  GET_TIMESHEET_PENDING_APPROVAL: ({ session }) => {
    const groups = new Map<string, PendingTimesheet>();
    for (const l of W.timeLines) {
      const p = project(l.projectId);
      if (
        l.status !== "pending" ||
        !p ||
        (session.role === "project_manager" && p.pmId !== session.employeeId)
      )
        continue;
      const key = `${l.month}|${employee(l.employeeId)?.name}|${p.ref}`;
      const row = groups.get(key) ?? {
        resource: personRef(l.employeeId),
        year: Number(l.month.slice(0, 4)),
        month: monthName(l.month),
        project: { id: p.id, name: projectLabel(p) },
        totalTasks: 0,
      };
      row.totalTasks += 1;
      groups.set(key, row);
    }
    const keys = [...groups.keys()].sort(
      (a, b) => b.slice(0, 7).localeCompare(a.slice(0, 7)) || a.localeCompare(b),
    );
    return ok(keys.map((k) => groups.get(k)));
  },

  TIMESHEETS_APPROVAL: ({ body, session }) => {
    const projectId = String(body.project ?? "");
    if (!projectId) return fail("No project found.");
    if (!canAccessProject(session, projectId)) return fail("Project not found", 404);
    if (body.subaction !== "APPROVE" && body.subaction !== "REJECT")
      return fail("Invalid decision.");
    const resource = String(body.resource);
    const mk = monthOf(body.year, Number(body.month));
    const sheet = W.timeLines.filter((l) => l.employeeId === resource && l.month === mk);
    if (!sheet.length) return fail("Timesheet not found", 404);
    const lines = sheet.filter((l) => l.projectId === projectId);
    if (!lines.length) return fail("No timesheet lines found for this project.", 404);
    const status = body.subaction === "APPROVE" ? "approved" : "rejected";
    for (const l of lines) {
      l.status = status;
      if (status === "approved") l.approvedOn = TODAY;
    }
    W.timeComments.push({
      employeeId: resource,
      month: mk,
      projectId,
      authorId: session.employeeId,
      status,
      message: body.notes ?? "",
      createdAt: TODAY,
    });
    return done("Timesheet processed successfully.");
  },

  GET_TIMESHEET_PERIODS: ({ params }) => {
    const year = Number(params.year);
    if (!Number.isInteger(year) || year <= 2000) return fail("Invalid year.");
    return ok(
      Array.from({ length: 12 }, (_, i): TimesheetPeriod => {
        // A world month nobody has changed is "no row": open, no history.
        const row = periodRow(year, i + 1);
        const changed = row?.changedById ? row : undefined;
        return {
          month: i + 1,
          closed: !!row?.closed,
          changedBy: changed ? personRef(changed.changedById) : null,
          changedOn: changed?.changedOn ? fmtDmy(changed.changedOn) : "",
        };
      }),
    );
  },

  SET_TIMESHEET_PERIOD: ({ body, session }) => {
    const year = Number(body.year);
    const month = Number(body.month);
    if (
      !Number.isInteger(year) ||
      year <= 2000 ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12
    )
      return fail("Invalid period.");
    if (body.subaction !== "CLOSE" && body.subaction !== "REOPEN") return fail("Invalid action.");
    const label = `${MONTH_NAMES[month - 1]} ${year}`;
    const write = (y: number, m: number, closed: boolean) => {
      let row = periodRow(y, m);
      if (!row) W.periods.push((row = { year: y, month: m, closed }));
      Object.assign(row, { closed, changedById: session.employeeId, changedOn: TODAY });
    };
    if (body.subaction === "CLOSE" && body.upTo) {
      const first = Math.min(year, ...W.timeLines.map((l) => Number(l.month.slice(0, 4))));
      let count = 0;
      for (let y = first; y <= year; y += 1)
        for (let m = 1; m <= (y === year ? month : 12); m += 1) {
          if (isClosed(y, m)) continue;
          write(y, m, true);
          count += 1;
        }
      return done(
        count
          ? `Closed ${count} month${count === 1 ? "" : "s"} up to ${label}.`
          : `All months up to ${label} were already closed.`,
      );
    }
    const closed = body.subaction === "CLOSE";
    if (closed === isClosed(year, month))
      return done(`${label} is already ${closed ? "closed" : "open"}.`);
    write(year, month, closed);
    return done(`${label} ${closed ? "closed" : "reopened"} for timesheet entry.`);
  },

  GET_ADMIN_OTHER_TASKS: ({ params }) =>
    ok(W.adminItems.filter((i) => matches(params.q, i.name)).map((i) => adminLine(i.id))),

  GET_EXPENSE_REPORTS: ({ params, session }) => {
    const pmo = session.role === "pmo" || session.role === "portfolio_manager";
    const rows = W.expenses
      .filter((r) => inListScope(session, r) && matches(params.q, r.ref + reportProject(r)))
      .filter(
        (r) =>
          (!params.dateFrom || r.date >= params.dateFrom) &&
          (!params.dateTo || r.date <= params.dateTo),
      )
      .filter(
        (r) => !params.subsidiary || employee(r.employeeId)?.subsidiaryId === params.subsidiary,
      )
      .filter(
        (r) =>
          (!params.status || String(r.statusId) === params.status) &&
          (!params.project || r.projectId === params.project),
      )
      .filter(
        (r) =>
          !params.employee ||
          session.role === "project_resource" ||
          r.employeeId === params.employee,
      )
      // The PMO queue holds the reports PMs raise on their own projects; PMs approve the rest.
      .filter(
        (r) =>
          !truthy(params.pendingApproval) ||
          (r.statusId === 1 && r.employeeId !== session.employeeId && (!pmo || project(r.projectId)?.pmId === r.employeeId)),
      )
      .sort((a, b) => Number(b.id) - Number(a.id))
      .map((r): ExpenseReportRow => ({
        id: r.id,
        reference: r.ref,
        date: fmtDmy(r.date),
        project: reportProject(r),
        subsidiary: subsidiary(employee(r.employeeId)?.subsidiaryId)?.name ?? "",
        employee: personRef(r.employeeId).name,
        amount: reportTotal(r),
        currency: currencyOf(r.currency)?.symbol ?? r.currency,
        status: APPROVAL[r.statusId],
      }));
    const page = paginate(rows, params, 10);
    return ok(page.rows, { totalCount: page.totalCount });
  },

  GET_EXPENSE_REPORT_DETAILS: ({ params, session }) => {
    if (!Number(params.id)) return fail("Missing id parameter");
    const r = W.expenses.find((x) => x.id === params.id);
    if (!r || !(r.employeeId === session.employeeId || canAccessProject(session, r.projectId)))
      return fail("Expense Report not found", 404);
    const cur = currencyOf(r.currency);
    const empty = { id: "", name: "" };
    return ok({
      subsidiary: subsidiaryRef(employee(r.employeeId)?.subsidiaryId),
      employee: personRef(r.employeeId),
      status: { id: String(r.statusId), name: APPROVAL[r.statusId] },
      project: { id: r.projectId, name: reportProject(r) },
      currency: { id: cur?.id ?? "", name: cur?.symbol ?? r.currency },
      date: r.date,
      purpose: r.purpose,
      rejectReason: r.rejectReason,
      attachments: r.attachments.map(refOf),
      lines: r.lines.map((l, i) => ({
        id: String(i + 1),
        memo: l.memo,
        category: refOf(W.expenseCategories.find((c) => c.id === l.categoryId)),
        amount: l.amount,
        class: empty,
        department: departmentRef(l.departmentId),
        location: empty,
      })),
    } satisfies ExpenseReportDetails);
  },

  CREATE_EXPENSE_REPORTS: ({ body, session }) => {
    const projectId = body.project?.id ? String(body.project.id) : "";
    if (projectId && !canUseProject(session, projectId)) return fail("Project not found", 404);
    const lines: { category: string; department: string; amount: number; memo?: string }[] =
      body.lines ?? [];
    if (lines.some((l) => !l?.department)) return fail("Every expense line needs a department.");
    let r = body.id ? W.expenses.find((x) => x.id === String(body.id)) : undefined;
    if (body.id && (!r || r.employeeId !== session.employeeId))
      return fail("Expense report not found", 404);
    if (!r) {
      const ref = `ER-${Math.max(...W.expenses.map((e) => Number(e.ref.slice(3)))) + 1}`;
      r = {
        id: nextId(),
        ref,
        employeeId: session.employeeId,
        date: TODAY,
        rejectReason: "",
        attachments: [],
      } as unknown as ExpenseReport;
      W.expenses.push(r);
    }
    const id = r.id;
    Object.assign(r, {
      projectId,
      currency: W.currencies.find((c) => c.id === String(body.currency))?.name ?? "SAR",
      purpose: body.purpose ?? "",
      date: body.date || r.date,
      statusId: 1,
      lines: lines.map((l, i) => ({
        id: `${id}-${i + 1}`,
        categoryId: String(l.category),
        departmentId: String(l.department),
        amount: Number(l.amount) || 0,
        memo: l.memo ?? "",
      })),
    });
    for (const d of (body.documents ?? []) as NamedRef[])
      r.attachments.push({ id: nextId(), name: d.name });
    return { statusCode: 200, ref: r.ref, message: "Expense report created." };
  },

  EXPENSE_REPORT_APPROVAL: ({ body, session }) => {
    if (body.subaction !== "APPROVE" && body.subaction !== "REJECT")
      return fail("Invalid decision.");
    const r = W.expenses.find((x) => x.id === String(body.id));
    if (!r) return fail("Expense report not found", 404);
    if (r.employeeId === session.employeeId)
      return fail("You cannot approve your own expense report.");
    if (!canAccessProject(session, r.projectId))
      return fail("You can only approve expense report for your projects.");
    const approve = body.subaction === "APPROVE";
    Object.assign(r, {
      statusId: approve ? 2 : 3,
      rejectReason: approve ? "" : (body.notes ?? ""),
      approverId: session.employeeId,
      decidedOn: TODAY,
    });
    return { statusCode: 200, ref: r.ref };
  },

  /** Projects the user manages, is account manager on, or has a task on (expense and register forms). */
  GET_ASSIGNED_PROJECTS: ({ params, session }) => {
    const me = session.employeeId;
    const rows = W.projects
      .filter(
        (p) =>
          p.pmId === me ||
          p.amId === me ||
          W.allocations.some((a) => a.projectId === p.id && a.resourceId === me),
      )
      .filter((p) => matches(params.q, p.ref + p.name))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 50)
      .map((p) => {
        const sub = subsidiary(p.subsidiaryId);
        return {
          id: p.id,
          name: projectLabel(p),
          currency: refOf(currencyOf(sub?.currency ?? "")),
          subsidiary: refOf(sub),
        };
      });
    return ok(rows);
  },
};
