// Pure helpers for the Resource Heatmap. No data — the page pulls raw assignment rows
// (GET_RESOURCES_UTILIZATION / GET_DEPARTMENT_UTILIZATION) and spreads them over a rolling
// window of work weeks. Week boundaries and working days come from the NetSuite work
// calendar (workweek.ts).
import type { AssignmentRow, Employment, HeatmapUtilization } from "@/lib/data-api";
import { employedDays, startOfWorkWeek, workingDaysBetween } from "@/lib/workweek";

const HOURS_PER_DAY = 8;

/** Short column label for a week's first day, e.g. "Sep 1". */
export function weekLabel(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Local calendar date as `YYYY-MM-DD` (the format the backend's `helpers.formatDate` expects). */
export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export interface WeekColumn {
  /** Utilization lookup key — the week's first day, `YYYY-MM-DD`. */
  key: string;
  /** First day of the work week (local). */
  start: Date;
  label: string;
  /** First day of the week as `YYYY-MM-DD` — sent to the backend as `dateFrom`. */
  dateFrom: string;
  /** Last day of the week as `YYYY-MM-DD` — sent to the backend as `dateTo`. */
  dateTo: string;
  /** Working hours in the week (working days × 8; lower in a holiday week). */
  capacityHours: number;
}

/** `count` rolling work-week columns starting from the current work week. */
export function buildWeekColumns(count = 13, from: Date = new Date()): WeekColumn[] {
  const first = startOfWorkWeek(ymd(from));
  const cols: WeekColumn[] = [];
  for (let i = 0; i < count; i++) {
    const start = new Date(first + "T00:00:00");
    start.setDate(start.getDate() + i * 7);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    const dateFrom = ymd(start);
    const dateTo = ymd(end);
    cols.push({
      key: dateFrom,
      start,
      label: weekLabel(start),
      dateFrom,
      dateTo,
      capacityHours: workingDaysBetween(dateFrom, dateTo).length * HOURS_PER_DAY,
    });
  }
  return cols;
}

/** Hours of a task falling in `from`..`to`: its hours spread evenly over its working days.
 *  A task with no working days in its range (e.g. a weekend-only task) counts on its start date. */
export function hoursInRange(row: { start: string; end: string; hours: number }, from: string, to: string): number {
  if (!row.start) return 0;
  const days = workingDaysBetween(row.start, row.end || row.start);
  if (!days.length) return row.start >= from && row.start <= to ? row.hours : 0;
  const inRange = days.filter((d) => d >= from && d <= to).length;
  return (row.hours * inRange) / days.length;
}

/** Whether the person was employed on any day of the week (hire / release dates; empty = no limit). */
export function employedInWeek(c: WeekColumn, r: Employment): boolean {
  return (!r.hireDate || r.hireDate <= c.dateTo) && (!r.releaseDate || r.releaseDate >= c.dateFrom);
}

/** A person's working hours in the week: its working days while employed × 8 (the whole week's
 *  capacity without employment dates). */
export function weekCapacity(c: WeekColumn, r?: Employment): number {
  if (!r || (!r.hireDate && !r.releaseDate)) return c.capacityHours;
  return employedDays(c.dateFrom, c.dateTo, r.hireDate, r.releaseDate) * HOURS_PER_DAY;
}

/** Spread assignment rows over the week columns → utilization[weekKey][resourceId]. With `resources`,
 *  each person's week capacity counts only the days they were employed (weekCapacity). */
export function buildUtilization(
  rows: AssignmentRow[],
  cols: WeekColumn[],
  resources?: (Employment & { id: string })[],
): HeatmapUtilization {
  const byId = new Map((resources ?? []).map((r) => [r.id, r]));
  const util: HeatmapUtilization = {};
  for (const c of cols) {
    for (const row of rows) {
      const hours = hoursInRange(row, c.dateFrom, c.dateTo);
      if (!hours) continue;
      const week = (util[c.key] ??= {});
      const cell = (week[row.resourceId] ??= { totalHours: 0, estimatedUtilization: 0 });
      cell.totalHours += hours;
    }
    for (const [resourceId, cell] of Object.entries(util[c.key] ?? {})) {
      const capacity = weekCapacity(c, byId.get(resourceId));
      cell.totalHours = Math.round(cell.totalHours * 10) / 10;
      cell.estimatedUtilization = capacity ? cell.totalHours / capacity : 0;
    }
  }
  return util;
}

/** Utilization % → heat bucket 0–5, reusing the existing .heat-0..5 classes, on the same bands as
 *  the executive pages (EXEC_THRESHOLDS.utilisation): under 60% amber (3), 60–100% green (1 light
 *  below 80%, 2 from 80%), over 100% red (4, strong 5 past 110%). */
export function heatLevel(pct: number): 0 | 1 | 2 | 3 | 4 | 5 {
  if (!pct) return 0;
  if (pct < 60) return 3;
  if (pct < 80) return 1;
  if (pct <= 100) return 2;
  if (pct <= 110) return 4;
  return 5;
}

/** Initials from a name ("Jane Doe" → "JD") — Avatar needs an `initials` field. */
export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const second = parts.length > 1 ? parts[parts.length - 1][0] ?? "" : parts[0][1] ?? "";
  return (first + second).toUpperCase();
}
