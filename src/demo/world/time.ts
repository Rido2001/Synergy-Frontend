// Timesheets for every job resource from June 2025 to yesterday, derived from their allocations,
// plus leave, training, presales and admin time; and the PMO's timesheet periods.
import { TODAY, addDays, lastOfMonth, maxIso, minIso, monthKey, monthsBetween, workingDays } from "../clock";
import { between, rng } from "../rng";
import type { Employee, Ref } from "./base";
import type { Allocation, Priority, TaskStatus } from "./projects";

export type LineStatus = "draft" | "pending" | "approved" | "rejected";

export interface TimeLine {
  /** `${employeeId}-${yyyy-mm}-${key}`. */
  id: string;
  employeeId: string;
  /** "2026-10". */
  month: string;
  kind: "project" | "presales" | "admin";
  projectId?: string;
  taskId?: string;
  presalesTaskId?: string;
  adminItemId?: string;
  /** ISO date → hours (and an optional note). */
  entries: Record<string, { hours: number; memo?: string }>;
  status: LineStatus;
  submittedOn?: string;
  approvedOn?: string;
}

export interface TimeComment {
  employeeId: string;
  month: string;
  projectId: string;
  authorId: string;
  status: "approved" | "rejected" | "pending approval";
  message: string;
  createdAt: string;
}

/** A NetSuite CRM task on an opportunity (the timesheet's Presales Task section; My Tasks). */
export interface PresalesTask {
  id: string;
  name: string;
  opportunity: Ref;
  customerId: string;
  assigneeId: string;
  start: string;
  end: string;
  status: TaskStatus;
  priority: Priority;
}

export interface TimesheetPeriod {
  year: number;
  /** 1–12. */
  month: number;
  closed: boolean;
  changedById?: string;
  changedOn?: string;
}

export const PRESALES_TASKS: PresalesTask[] = [
  { id: "7101", name: "Solution workshop - Smart Metering", opportunity: { id: "4262", name: "OPP-0262 Smart Metering" }, customerId: "3007", assigneeId: "1026", start: "2026-10-20", end: "2026-11-26", status: "PROGRESS", priority: "HIGH" },
  { id: "7102", name: "Demo preparation - Claims Phase 2", opportunity: { id: "4270", name: "OPP-0270 Claims Platform Phase 2" }, customerId: "3004", assigneeId: "1005", start: "2026-11-08", end: "2026-11-26", status: "PROGRESS", priority: "MEDIUM" },
  { id: "7103", name: "RFP response - Data Platform", opportunity: { id: "4266", name: "OPP-0266 Data Platform" }, customerId: "3003", assigneeId: "1029", start: "2026-11-01", end: "2026-11-30", status: "PROGRESS", priority: "HIGH" },
  { id: "7104", name: "Quarterly business review - Falcon Capital", opportunity: { id: "4255", name: "OPP-0255 Falcon Capital Renewal" }, customerId: "3005", assigneeId: "1006", start: "2026-11-15", end: "2026-11-18", status: "NOTSTART", priority: "MEDIUM" },
  { id: "7105", name: "Scope call - Core Banking Phase 2", opportunity: { id: "4271", name: "OPP-0271 Core Banking Phase 2" }, customerId: "3003", assigneeId: "1006", start: "2026-11-02", end: "2026-11-12", status: "PROGRESS", priority: "HIGH" },
  { id: "7106", name: "Pricing review - Smart Metering", opportunity: { id: "4262", name: "OPP-0262 Smart Metering" }, customerId: "3007", assigneeId: "1008", start: "2026-11-16", end: "2026-11-25", status: "NOTSTART", priority: "MEDIUM" },
];

const START = "2025-06-01";
const YESTERDAY = addDays(TODAY, -1);
const CURRENT = monthKey(TODAY);
const LAST_CLOSED = "2026-10"; // the month before the current one

/** October 2026 exceptions, so approvals, reminders and compliance all have something to show. */
const OCT_PENDING = new Set(["1005-201", "1022-201", "1023-202", "1026-206", "1029-210", "1034-218"]);
const OCT_REJECTED = new Set(["1024-201"]);
/** Draft-only months (never submitted) and months with no time at all. */
const DRAFT_ONLY: Record<string, string[]> = { "1027": ["2026-09", "2026-10"] };
const NOTHING: Record<string, string[]> = { "1030": ["2026-10"] };
/** Submitted after month end, and under-filled. */
const LATE: Record<string, Record<string, string>> = { "1035": { "2026-10": "2026-11-04" } };
const UNDERFILLED: Record<string, string[]> = { "1035": ["2026-10"] };

const FIXED_LEAVE: Record<string, [string, string][]> = {
  "1005": [["2026-08-09", "2026-08-20"], ["2025-12-21", "2025-12-25"]],
  "1004": [["2026-07-12", "2026-07-23"]],
};

function leaveDays(e: Employee): Set<string> {
  const out = new Set<string>();
  const blocks = FIXED_LEAVE[e.id] ?? [];
  const add = (from: string, to: string) => workingDays(from, to).forEach((d) => out.add(d));
  blocks.forEach(([f, t]) => add(f, t));
  if (!FIXED_LEAVE[e.id]) {
    // Two seeded leave blocks a year: one in summer, one around year end or spring.
    const summer = addDays("2026-06-14", Math.round(between(`${e.id}-summer`, 0, 70)));
    add(summer, addDays(summer, 9));
    const spring = addDays("2026-02-01", Math.round(between(`${e.id}-spring`, 0, 60)));
    add(spring, addDays(spring, 4));
    const autumn = addDays("2025-09-07", Math.round(between(`${e.id}-autumn`, 0, 60)));
    add(autumn, addDays(autumn, 4));
  }
  return out;
}

export function buildTimesheets(employees: Employee[], allocations: Allocation[]): { lines: TimeLine[]; comments: TimeComment[] } {
  const lines = new Map<string, TimeLine>();
  const comments: TimeComment[] = [];

  const lineFor = (empId: string, date: string, kind: TimeLine["kind"], key: string, extra: Partial<TimeLine>): TimeLine => {
    const month = monthKey(date);
    const id = `${empId}-${month}-${key}`;
    let line = lines.get(id);
    if (!line) {
      line = { id, employeeId: empId, month, kind, entries: {}, status: "draft", ...extra };
      lines.set(id, line);
    }
    return line;
  };

  for (const e of employees.filter((x) => x.jobResource)) {
    const from = maxIso(START, e.hireDate);
    const to = minIso(YESTERDAY, e.releaseDate ?? YESTERDAY);
    if (from > to) continue;
    const leave = leaveDays(e);
    const mine = allocations.filter((a) => a.resourceId === e.id && a.resourceType === "1");
    const presales = PRESALES_TASKS.filter((t) => t.assigneeId === e.id);
    const cap = e.id === "1022" ? 9 : 8; // Ahmed is overbooked and works long days
    const r = rng(`ts-${e.id}`);

    for (const day of workingDays(from, to)) {
      const mk = monthKey(day);
      if (NOTHING[e.id]?.includes(mk)) continue;
      if (UNDERFILLED[e.id]?.includes(mk) && r() < 0.3) continue;
      if (leave.has(day)) {
        lineFor(e.id, day, "admin", "a701", { adminItemId: "701" }).entries[day] = { hours: 8 };
        continue;
      }
      const roll = r();
      if (roll < 0.012) {
        lineFor(e.id, day, "admin", "a702", { adminItemId: "702" }).entries[day] = { hours: 8 };
        continue;
      }
      if (roll < 0.035) {
        const item = roll < 0.03 ? "703" : "704";
        lineFor(e.id, day, "admin", `a${item}`, { adminItemId: item }).entries[day] = { hours: 8 };
        continue;
      }
      // Project time from the allocations active that day.
      const active = mine.filter((a) => a.start <= day && day <= a.end);
      const wanted = active.reduce((s, a) => s + (a.pct / 100) * 8, 0);
      const scale = wanted > cap ? cap / wanted : 1;
      let booked = 0;
      for (const a of active) {
        const hours = Math.round(((a.pct / 100) * 8 * scale) * 2) / 2;
        if (hours <= 0) continue;
        booked += hours;
        lineFor(e.id, day, "project", `t${a.taskId}`, { projectId: a.projectId, taskId: a.taskId }).entries[day] = { hours };
      }
      // Presales work in the gaps.
      const ps = presales.find((t) => t.start <= day && day <= t.end);
      if (ps && booked < 8) {
        const hours = Math.min(8 - booked, 2 + Math.round(r() * 2));
        booked += hours;
        lineFor(e.id, day, "presales", `p${ps.id}`, { presalesTaskId: ps.id }).entries[day] = { hours };
      }
      if (booked < 8) {
        const rest = Math.round((8 - booked) * 2) / 2;
        const item = r() < 0.08 ? "706" : "705";
        lineFor(e.id, day, "admin", `a${item}`, { adminItemId: item }).entries[day] = { hours: rest };
      }
    }
  }

  // Statuses by month and project.
  for (const line of lines.values()) {
    const empId = line.employeeId;
    const key = `${empId}-${line.projectId ?? ""}`;
    const submittedOn = LATE[empId]?.[line.month] ?? addDays(lastOfMonth(line.month), Math.round(between(`${empId}-${line.month}-sub`, -4, 0)));
    if (line.month === CURRENT || DRAFT_ONLY[empId]?.includes(line.month)) {
      line.status = "draft";
      continue;
    }
    line.submittedOn = submittedOn;
    if (line.kind !== "project") {
      line.status = "approved"; // presales and admin lines are approved on submit
      line.approvedOn = submittedOn;
    } else if (line.month === LAST_CLOSED && OCT_PENDING.has(key)) {
      line.status = "pending";
    } else if (line.month === LAST_CLOSED && OCT_REJECTED.has(key)) {
      line.status = "rejected";
    } else {
      line.status = "approved";
      line.approvedOn = addDays(submittedOn, Math.round(between(`${line.id}-appr`, 2, 8)));
    }
  }

  comments.push({
    employeeId: "1024", month: "2026-10", projectId: "201", authorId: "1004", status: "rejected",
    message: "Please split your hours between System configuration and Integrations build - configuration is already over its plan.",
    createdAt: "2026-11-09",
  });
  comments.push({
    employeeId: "1005", month: "2026-09", projectId: "201", authorId: "1004", status: "approved",
    message: "Thanks Priya - approved.", createdAt: "2026-10-06",
  });

  // Day notes on Priya's current month (the grid's "Has a note" marker).
  const memos = ["Mapped the claims GL accounts with the client's finance team.", "Fixed two failed test scripts and re-ran the batch."];
  const priyaNov = [...lines.values()].filter((l) => l.employeeId === "1005" && l.month === CURRENT && l.kind === "project");
  priyaNov.slice(0, 2).forEach((line, i) => {
    const day = Object.keys(line.entries).sort()[i * 3];
    if (day) line.entries[day].memo = memos[i];
  });

  return { lines: [...lines.values()], comments };
}

/** Months up to September 2026 are closed by the PMO; October onwards are open. */
export function buildPeriods(): TimesheetPeriod[] {
  const out: TimesheetPeriod[] = [];
  for (const mk of monthsBetween("2025-01", "2026-12")) {
    const [y, m] = mk.split("-").map(Number);
    const closed = mk <= "2026-09";
    out.push({
      year: y,
      month: m,
      closed,
      changedById: closed ? "1002" : undefined,
      changedOn: closed ? addDays(lastOfMonth(mk), 12) : undefined,
    });
  }
  return out;
}

