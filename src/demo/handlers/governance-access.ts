// Record-level rules shared by the schedule/task and governance handlers: the demo's copy of the parts
// of backend/API/permissions.js they need (project scope, project write gate, 404 for out-of-scope).
import { STATUS, W, project, projectsInScope, type Session } from "../world";
import { fail, type Envelope } from "./types";

/** Roles with no project scope (permissions.UNSCOPED_ROLES). */
const UNSCOPED = ["admin", "pmo", "portfolio_manager", "executive_director", "finance_team"];
export const isUnscoped = (s: Session) => UNSCOPED.includes(s.role);

/** permissions.canAccessProject: the project is in the role's scope (project resources have none). */
export const canAccessProject = (s: Session, projectId: string) =>
  s.role !== "project_resource" && projectsInScope(s).some((p) => p.id === projectId);

/** permissions.isAssignedToProject: the user is assigned to one of the project's tasks. */
export const isAssignedToProject = (s: Session, projectId: string) =>
  W.allocations.some((a) => a.projectId === projectId && a.resourceId === s.employeeId);

/** permissions.NOT_FOUND: 404 rather than 403, so out-of-scope records don't leak. */
export const notFound = (what: string) => fail(`${what} not found`, 404);

/** permissions.projectWriteBlocked for schedules, risks / issues and change requests: none of them
 *  may change on a closed project or one under conditional closure. */
export function writeBlocked(projectId: string): Envelope | null {
  const status = project(projectId)?.statusId;
  if (status === STATUS.CLOSED) return fail("This project is closed and can no longer be changed.");
  if (status === STATUS.PENDING_CONDITIONAL || status === STATUS.CONDITIONALLY_CLOSED) {
    return fail(
      "This project is under conditional closure. Only timesheets, expenses, task updates and billing are allowed.",
    );
  }
  return null;
}
