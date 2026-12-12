import { useCallback } from "react";
import { useAuth } from "@/context/AuthContext";
import { usePermission, useUser } from "@/context/UserContext";
import { getAssignedProjects, getProjects, type NamedRef } from "@/lib/data-api";
/** How the current user may edit one risk/issue: everything, owner-only (the owner or the person
 *  who raised it; no reassigning or moving projects), or not at all. Mirrors the backend gate in post_utils. */
export type RiskIssueEditMode = "full" | "owner" | "none";

/** Risk/issue register access for the current user.
 *  - `canCreate`: PM, PMO, project resource (admin via "*").
 *  - `canManage`: PM, PMO (admin) — role-level ability to manage registers.
 *  - `editMode(ownerId, access, raisedById)`: per item. Prefers the row's server-computed `access` (a PM
 *    only manages items on projects they manage; on a project where they're a resource they
 *    act like one). Falls back to role + owner/raiser when the backend doesn't send it.
 *  - `fetchProjects(q)`: projects the user may raise on — any (PMO / admin), otherwise the
 *    projects they manage or are assigned to (GET_ASSIGNED_PROJECTS). */
export function useRiskIssueAccess() {
  const canCreate = usePermission("risks:create");
  const canManage = usePermission("risks:manage");
  const roleId = useUser().user.roleId;
  const userId = String(useAuth().user?.id ?? "");

  const editMode = useCallback(
    (ownerId?: string | null, access?: RiskIssueEditMode, raisedById?: string | null): RiskIssueEditMode => {
      if (access) return access;
      if (canManage) return "full";
      if (userId && [ownerId, raisedById].some((id) => id && String(id) === userId)) return "owner";
      return "none";
    },
    [canManage, userId],
  );

  const fetchProjects = useCallback(
    (q: string): Promise<NamedRef[]> => {
      const term = q.trim();
      if (roleId === "pmo" || roleId === "portfolio_manager" || roleId === "admin") {
        return getProjects({ page: 1, pageSize: 20, search: term || undefined }).then((r) =>
          r.data.map((p) => ({ id: String(p.id), name: [p.ref, p.name].filter(Boolean).join(" ") })),
        );
      }
      return getAssignedProjects(term);
    },
    [roleId],
  );

  /** Project filter options on the register lists: the projects the user can see. PMs, account
   *  managers and project resources get the projects they manage / are assigned to; every other
   *  role searches GET_PROJECTS, which the server scopes by role. */
  const fetchProjectFilterOptions = useCallback(
    (q: string): Promise<NamedRef[]> => {
      const term = q.trim();
      if (roleId === "project_manager" || roleId === "account_manager" || roleId === "project_resource") {
        return getAssignedProjects(term);
      }
      return getProjects({ page: 1, pageSize: 20, search: term || undefined }).then((r) =>
        r.data.map((p) => ({ id: String(p.id), name: [p.ref, p.name].filter(Boolean).join(" ") })),
      );
    },
    [roleId],
  );

  return { canCreate, canManage, editMode, fetchProjects, fetchProjectFilterOptions };
}
