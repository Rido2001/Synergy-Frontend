// Project lifecycle state derived from the NetSuite project status (entitystatus). Shared by the
// project page and the Closure tab so "Conditionally Closed" is never mistaken for Closed.
import type { NamedRef } from "@/lib/data-api";

/** Known status internal ids (helpers.PROJECT_STATUS on the backend). */
export const PROJECT_STATUS_ID = {
  closed: "1",
  pendingPmo: "20",
  pmoRejected: "21",
  pendingConditional: "22",
  conditionallyClosed: "23",
};

export type ProjectState =
  | "open"
  | "pendingPmo" // closure (incl. a final closure from conditional) awaiting PMO
  | "pmoRejected"
  | "pendingConditional" // conditional closure / extension / final-from-conditional awaiting PMO
  | "conditional" // Conditionally Closed
  | "closed";

export function projectState(status?: NamedRef | null): ProjectState {
  const id = status?.id ?? "";
  const name = status?.name ?? "";
  const is = (statusId: string, re: RegExp) => (statusId && id === statusId) || re.test(name);
  if (is(PROJECT_STATUS_ID.pendingConditional, /pending conditional/i)) return "pendingConditional";
  if (is(PROJECT_STATUS_ID.conditionallyClosed, /conditional(ly)? closed/i)) return "conditional";
  if (is(PROJECT_STATUS_ID.closed, /^\s*(closed|completed?)\s*$/i)) return "closed";
  if (is(PROJECT_STATUS_ID.pendingPmo, /pending pmo/i)) return "pendingPmo";
  if (is(PROJECT_STATUS_ID.pmoRejected, /reject/i)) return "pmoRejected";
  return "open";
}

/** Active = still being delivered: Awarded, In Progress, Pending, Pending PMO Approval - Closure or
 *  PMO Rejected (dashboard_utils ACTIVE_PROJECT_STATUSES, the one active rule on every page). */
export function isActiveProject(status?: NamedRef | null): boolean {
  const state = projectState(status);
  return state === "open" || state === "pendingPmo" || state === "pmoRejected";
}

/** Under conditional closure (requested or approved): only timesheets, expenses, task updates and
 *  billing stay open — mirrors permissions.projectWriteBlocked on the backend. */
export function isUnderConditionalClosure(state: ProjectState): boolean {
  return state === "conditional" || state === "pendingConditional";
}
