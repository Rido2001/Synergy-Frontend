// The single home for the app's role model: the canonical role vocabulary
// (the 5 NetSuite backend roles), their display metadata, and the normalizer
// that maps a raw backend role string onto a RoleKey.

export type RoleKey =
  | "admin"
  | "pmo"
  | "project_manager"
  | "project_resource"
  | "account_manager"
  | "department_leader"
  | "portfolio_manager"
  | "sales_director"
  | "executive_director"
  | "finance_team";

export interface Role {
  id: RoleKey;
  name: string;
  short: string;
  /** The role record's sub code, narrowing `id` (e.g. "assistant": a project manager who records no time). */
  subCode?: string;
}

// Display metadata for each role (name/short used across the shell + panels).
export const ROLES: Role[] = [
  { id: "admin", name: "Administrator", short: "Admin" },
  { id: "pmo", name: "PMO", short: "PMO" },
  { id: "project_manager", name: "Project Manager", short: "PM" },
  { id: "project_resource", name: "Project Resource", short: "Resource" },
  { id: "account_manager", name: "Account Manager", short: "Account" },
  { id: "department_leader", name: "Department Leader", short: "Dept Lead" },
  { id: "portfolio_manager", name: "Portfolio Manager", short: "Portfolio" },
  { id: "sales_director", name: "Sales Director", short: "Sales" },
  { id: "executive_director", name: "Executive Director", short: "Exec" },
  { id: "finance_team", name: "Finance Team", short: "Finance" },
];

export const ROLE_BY_ID: Record<string, Role> = Object.fromEntries(ROLES.map((r) => [r.id, r]));
// Accepts both human-readable backend labels ("Project Manager") and already-
// normalized keys ("project_manager"), plus a couple of common variants.
const ROLE_ALIASES: Record<string, RoleKey> = {
  "admin": "admin",
  "administrator": "admin",
  "pmo": "pmo",
  "project manager": "project_manager",
  "project_manager": "project_manager",
  "project resource": "project_resource",
  "project_resource": "project_resource",
  "account manager": "account_manager",
  "account_manager": "account_manager",
  "department leader": "department_leader",
  "department_leader": "department_leader",
  "portfolio manager": "portfolio_manager",
  "portfolio_manager": "portfolio_manager",
  "portfolio": "portfolio_manager",
  "sales director": "sales_director",
  "sales_director": "sales_director",
  "executive director": "executive_director",
  "executive_director": "executive_director",
  "finance team": "finance_team",
  "finance_team": "finance_team",
  "finance": "finance_team",
};

export function normalizeRole(role: string | null | undefined): RoleKey | null {
  if (!role) return null;
  return ROLE_ALIASES[role.trim().toLowerCase()] ?? null;
}

/** The signed-in user's role from its record code (so a renamed role such as "Project Assistant" still maps),
 *  falling back to the display name. */
export function userRoleKey(user: { role?: string; permissions?: unknown } | null | undefined): RoleKey | null {
  const code = (user?.permissions as { code?: string } | undefined)?.code;
  return normalizeRole(code) ?? normalizeRole(user?.role);
}
