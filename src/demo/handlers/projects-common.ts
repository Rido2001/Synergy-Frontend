// Shared helpers for the project handlers (projects*.ts): scope, write gate, formats, time actuals.
import type { NamedRef } from "@/lib/data-api";
import { W, canSeeProject, project, projectLabel, type Project, type Session, type TaskStatus } from "../world";
import { fail, type Envelope } from "./types";

export const TASK_STATUS_NAME: Record<TaskStatus, string> = {
  NOTSTART: "Not Started",
  PROGRESS: "In Progress",
  COMPLETE: "Completed",
};

/** NetSuite percent fields come back as "58.0%" / "8.33%". */
export const pctText = (n: number) => (Number.isInteger(n) ? `${n}.0%` : `${Math.round(n * 100) / 100}%`);

export const round2 = (n: number) => Math.round(n * 100) / 100;

export const VAT_CODE: NamedRef = { id: "8", name: "VAT_SA:S-SA" };

export const notFound = (what: string) => fail(`${what} not found`, 404);

/** The project when the session may see it (permissions.canAccessProject). */
export const scopedProject = (s: Session, id: string | undefined): Project | undefined =>
  id && canSeeProject(s, id) ? project(id) : undefined;

/** {id, name: "PRJ-1041 Core Banking ERP Rollout"}. */
export const projectRef = (p: Project): NamedRef => ({ id: p.id, name: projectLabel(p) });

const CONDITIONAL_ALLOWED = ["timesheet", "expense", "task_update", "billing", "closure"];

/** permissions.projectWriteBlocked: null when the write may go ahead. */
export function writeBlocked(p: Project, area: string): Envelope | null {
  if (p.statusId === 1) return fail("This project is closed and can no longer be changed.");
  if ((p.statusId === 22 || p.statusId === 23) && !CONDITIONAL_ALLOWED.includes(area)) {
    return fail("This project is under conditional closure. Only timesheets, expenses, task updates and billing are allowed.");
  }
  return null;
}

export interface Span {
  start: string;
  end: string;
  hours: number;
}

export const mergeSpan = (a: Span | undefined | null, b: Span | undefined | null): Span | null =>
  !a ? (b ?? null) : !b ? a : { start: b.start < a.start ? b.start : a.start, end: b.end > a.end ? b.end : a.end, hours: a.hours + b.hours };

/** Approved hours on the project's tasks per `${taskId}-${employeeId}`, first and last day booked (timebills). */
export function approvedTime(projectId: string): Map<string, Span> {
  const out = new Map<string, Span>();
  for (const line of W.timeLines) {
    if (line.projectId !== projectId || line.status !== "approved" || !line.taskId) continue;
    const key = `${line.taskId}-${line.employeeId}`;
    for (const [day, e] of Object.entries(line.entries)) {
      if (e.hours) out.set(key, mergeSpan(out.get(key), { start: day, end: day, hours: e.hours })!);
    }
  }
  return out;
}

/** Estimated work of a task: the hours allocated to it. */
export const allocatedHours = (taskId: string) =>
  W.allocations.filter((a) => a.taskId === taskId).reduce((s, a) => s + a.hours, 0);
