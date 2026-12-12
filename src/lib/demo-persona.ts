// Demo persona + demo clock for the role dashboards.
//
// The fixtures-only build has no link between the backend `AuthUser` and
// `PPMData.people`, so the "My Projects / My Tasks / My Time" dashboards resolve
// the current user to a *fixed* person per role. The ids below are pinned to
// well-populated fixtures so the "mine" filters return realistic, non-empty data:
//   - project_manager → P02 (Liam Carstens): PM of PRJ-2041 (the only project with
//     a full task board) plus three more projects.
//   - project_resource → P05 (Mei Tanaka): the most frequent task assignee on PRJ-2041.
import type { RoleKey } from "@/lib/roles";
import { PPMData, type Person } from "@/lib/ppm-data";

export const DEMO_PERSONA: Partial<Record<RoleKey, string>> = {
  project_manager: "P02",
  project_resource: "P05",
};

/** The fixed PPMData person a given role "is", for demo "mine" filters. */
export function personaFor(role: RoleKey | null | undefined): Person | undefined {
  if (!role) return undefined;
  const id = DEMO_PERSONA[role];
  return id ? PPMData.people.find((p) => p.id === id) : undefined;
}

// The fixtures are date-fixed (task due dates cluster in late May / June 2026), so
// comparing against the real `new Date()` would push every task into the "overdue"
// bucket and leave "due today / due this week" empty. Anchor all relative-date logic
// on the dashboards to this demo "now", chosen to sit inside the task window so the
// overdue / due-today / due-soon buckets each stay populated.
export const DEMO_NOW = new Date("2026-05-26T00:00:00");

const DAY_MS = 86_400_000;

/** Whole-day difference (target − DEMO_NOW); negative = in the past. */
export function daysFromNow(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const b = Date.UTC(DEMO_NOW.getFullYear(), DEMO_NOW.getMonth(), DEMO_NOW.getDate());
  return Math.round((a - b) / DAY_MS);
}

/** Relative-date label anchored on DEMO_NOW (mirrors utils.relativeDate). */
export function relativeToNow(dateStr: string | null | undefined): string {
  const diff = daysFromNow(dateStr);
  if (diff == null) return "—";
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return diff < 0 ? `${-diff}d ago` : `in ${diff}d`;
}
