// Load maths for the Resource Allocation page. An assignment's hours (estimated work × 8) are
// spread over its working days and summed per person per work week, reusing the Resource
// Heatmap helpers, so "overbooked" means a week above 100% of capacity, not just overlapping dates.
import { allocationPercent } from "@/components/ResourceLinesEditor";
import type { AllocationAssignment } from "@/lib/allocation-data";
import { workingDaysBetween } from "@/lib/allocation-holidays";
import type { AssignmentRow, HeatmapUtilization } from "@/lib/data-api";
import { buildUtilization, buildWeekColumns, type WeekColumn } from "@/lib/heatmap";
import { startOfWorkWeek } from "@/lib/workweek";

export const HOURS_PER_DAY = 8;
const DAY_MS = 86_400_000;

type Span = { start: string; end: string };

/** Estimated work in days; a draft without one books its whole working-day span. */
export function workDaysOf(a: Span & { estimatedWorkDays?: number }): number {
  return a.estimatedWorkDays ?? workingDaysBetween(a.start, a.end);
}

/** Allocation % as Schedule Builder derives it: estimated work ÷ the task's working-day duration. */
export function allocationPctFor(a: Span & { estimatedWorkDays?: number }, task: Span | undefined): number {
  return allocationPercent(workDaysOf(a), task ? workingDaysBetween(task.start, task.end) : 0);
}

/** Work-week columns covering `from`..`to` (ISO, inclusive). */
export function weekColumnsFor(from: string, to: string): WeekColumn[] {
  const first = startOfWorkWeek(from);
  const days = Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(first + "T00:00:00Z")) / DAY_MS) + 1;
  return buildWeekColumns(Math.max(1, Math.ceil(days / 7)), new Date(first + "T00:00:00"));
}

function toRows(assignments: (Span & { resourceId: string; estimatedWorkDays?: number })[]): AssignmentRow[] {
  return assignments.map((a) => ({
    resourceId: a.resourceId,
    source: "project",
    start: a.start,
    end: a.end,
    hours: workDaysOf(a) * HOURS_PER_DAY,
  }));
}

/** Rounded load % for one person in one week (0 when nothing is booked). */
export function pctOf(util: HeatmapUtilization, weekKey: string, resourceId: string): number {
  return Math.round((util[weekKey]?.[resourceId]?.estimatedUtilization ?? 0) * 100);
}

export type Overbooking = { pct: number; week: string };

export type AllocationLoad = {
  cols: WeekColumn[];
  util: HeatmapUtilization;
  /** Assignment id → the worst week above 100% it sits in. */
  overbooked: Map<string, Overbooking>;
  /** Resource ids with at least one week above 100%. */
  overbookedPeople: Set<string>;
};

/** Weekly load of every person across the loaded assignments, over the board window. */
export function computeLoad(assignments: AllocationAssignment[], from: string, to: string): AllocationLoad {
  const cols = weekColumnsFor(from, to);
  const util = buildUtilization(toRows(assignments), cols);
  const overbooked = new Map<string, Overbooking>();
  const overbookedPeople = new Set<string>();
  for (const a of assignments) {
    for (const c of cols) {
      if (c.dateTo < a.start || c.dateFrom > a.end) continue;
      const pct = pctOf(util, c.key, a.resourceId);
      if (pct <= 100) continue;
      overbookedPeople.add(a.resourceId);
      if (pct > (overbooked.get(a.id)?.pct ?? 0)) overbooked.set(a.id, { pct, week: c.label });
    }
  }
  return { cols, util, overbooked, overbookedPeople };
}

/** Busiest week for a draft's person if the draft were saved (other bookings + the draft itself). */
export function peakLoadWith(
  assignments: AllocationAssignment[],
  draft: Span & { id?: string; resourceId: string; estimatedWorkDays?: number },
): Overbooking | null {
  if (!draft.resourceId || !draft.start || !draft.end || draft.end < draft.start) return null;
  const mine = assignments.filter((a) => a.resourceId === draft.resourceId && a.id !== draft.id);
  const cols = weekColumnsFor(draft.start, draft.end);
  const util = buildUtilization(toRows([...mine, draft]), cols);
  let peak: Overbooking | null = null;
  for (const c of cols) {
    const pct = pctOf(util, c.key, draft.resourceId);
    if (!peak || pct > peak.pct) peak = { pct, week: c.label };
  }
  return peak;
}
