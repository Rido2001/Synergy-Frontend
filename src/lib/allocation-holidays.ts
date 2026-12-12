// Working-day helpers for the Resource Allocation editor (also used by task and resource-line
// date maths). Weekends and holidays come from the NetSuite work calendar via workweek.ts.
import { isNonWorkingDay } from "@/lib/workweek";

const DAY_MS = 86_400_000;

/** A task's date window, ISO yyyy-mm-dd, end inclusive. Allocations must sit inside it. */
export interface DateWindow {
  start: string;
  end: string;
}

/** True when start/end leave the window (an empty window side doesn't constrain). */
export function outsideWindow(start: string, end: string, win: DateWindow): boolean {
  return (!!win.start && !!start && start < win.start) || (!!win.end && !!end && end > win.end);
}

/** Pull start/end inside the window. */
export function clampToWindow(start: string, end: string, win: DateWindow): DateWindow {
  return {
    start: win.start && start < win.start ? win.start : win.end && start > win.end ? win.end : start,
    end: win.end && end > win.end ? win.end : win.start && end < win.start ? win.start : end,
  };
}

/** The message shown wherever allocation dates break the task window. */
export function windowMessage(win: DateWindow, fmt: (iso: string) => string = (s) => s): string {
  return `Dates must be within the task (${fmt(win.start)} – ${fmt(win.end)}).`;
}

/**
 * Inclusive count of working days between two ISO dates (yyyy-mm-dd).
 * Weekend days and holidays are excluded unless `includeWeekends` is true.
 * Returns 0 for empty or invalid ranges (end before start).
 */
export function workingDaysBetween(start: string, end: string, includeWeekends = false): number {
  if (!start || !end || end < start) return 0;

  const startMs = new Date(start + "T00:00:00Z").getTime();
  const endMs = new Date(end + "T00:00:00Z").getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0;

  let count = 0;
  for (let t = startMs; t <= endMs; t += DAY_MS) {
    if (includeWeekends) {
      count++;
    } else if (!isNonWorkingDay(new Date(t).toISOString().slice(0, 10))) {
      count++;
    }
  }
  return count;
}

/**
 * Advance an ISO date (yyyy-mm-dd) by `workDays` working days, skipping weekends and holidays.
 * Inclusive of the start: 1 working day returns the first working day on/after start,
 * so workingDaysBetween(start, result) === max(1, round(workDays)).
 * Returns "" for an empty/invalid start.
 */
export function addWorkingDays(start: string, workDays: number): string {
  const d = new Date(start + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return "";
  const isWeekend = (x: Date) => isNonWorkingDay(x.toISOString().slice(0, 10));
  while (isWeekend(d)) d.setUTCDate(d.getUTCDate() + 1); // start on a working day
  let remaining = Math.max(1, Math.round(workDays));
  while (remaining > 1) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!isWeekend(d)) remaining--;
  }
  return d.toISOString().slice(0, 10);
}
