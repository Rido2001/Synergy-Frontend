// Role-based nav visibility + capability matrix, keyed on the canonical backend
// roles (RoleKey). Derived from the design's original 7-role matrix, folded down
// to the 5 NetSuite roles (portfolioÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢pmo, projectÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢project_manager, teamÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢
// project_resource; resourceÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢pmo/project_manager; stake+financeÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢account_manager).
import type { RoleKey } from "@/lib/roles";
import { EXEC_PAGES, EXEC_SECTIONS } from "@/lib/exec-pages";

export interface NavItem {
  id: string;
  label: string;
  icon: string;
  roles: "*" | RoleKey[];
}

export interface NavSection {
  sec: string;
  items: NavItem[];
}

const PMO_PERMS = [
  "portfolios",
  "programmes",
  "projects",
  "projects:create",
  "tasks",
  "sprints",
  "closure-approve",
  "expense-approve",
  "budget-edit",
  "budget-approve",
  "resources",
  "heatmap",
  "risks:create",
  "risks:manage",
  "changes",
  "raid",
  "notes",
  "dashboard-exec",
  "reports",
  "workbook",
  "settings",
];

// Fine-grained capability strings per role (consumed by usePermission / PermissionGate).
export const PERMS: Record<RoleKey, string[]> = {
  admin: ["*"],
  pmo: PMO_PERMS,
  project_manager: [
    "portfolios:view",
    "programmes:view",
    "projects",
    "tasks",
    "sprints",
    "timesheet-approve",
    "expense-approve",
    "closure-submit",
    "purchase-request",
    "budget-edit",
    "resources:edit",
    // Assigning / allocating resources (allocation board, schedule resource lines) is PM-only
    "resources:assign",
    "heatmap",
    "risks:create",
    "risks:manage",
    "changes",
    "raid",
    "notes",
    "dashboard-exec",
    "reports",
    "workbook",
  ],
  project_resource: ["tasks:own", "sprints:view", "time-log", "notes", "my-work", "risks:create"],
  department_leader: ["projects:view", "heatmap", "resources", "notes", "dashboard-exec"],
  // Portfolio managers have the same access as PMO, plus their own portfolio views
  portfolio_manager: [...new Set([
    ...PMO_PERMS,
    "portfolios:view",
    "programmes:view",
    "projects:view",
    "changes",
    "dashboard-exec",
    "reports",
    "workbook:view",
  ])],
  account_manager: [
    "portfolios:view",
    "programmes:view",
    "projects:view",
    "phases:view",
    "milestones:view",
    "changes:approve",
    "purchase-request",
    "dashboard-exec",
    "reports",
    "workbook:view",
  ],
  sales_director: [
    "projects:view",
    "changes:approve",
    "dashboard-exec",
    "reports",
  ],
  executive_director: ["projects:view", "milestones:view", "heatmap", "resources", "dashboard-exec", "reports"],
  finance_team: ["projects:view", "dashboard-exec", "reports", "resources"],
};

export const SECTION_COLOR: Record<string, string> = {
  Overview: "indigo",
  Executive: "violet",
  "Financial Performance": "emerald",
  "Customers & Sales": "indigo",
  "Delivery Control": "amber",
  People: "cyan",
  Delivery: "amber",
  Governance: "rose",
  Resources: "emerald",
  Time: "cyan",
  Finance: "violet",
};

// Each nav item declares which roles see it.
export const NAV: NavSection[] = [
  {
    sec: "Overview",
    items: [
      { id: "home", label: "Dashboard", icon: "home", roles: "*" },
      { id: "my-tasks", label: "My Tasks", icon: "target", roles: ["admin", "pmo", "project_manager", "project_resource", "portfolio_manager", "account_manager", "sales_director"] },
      { id: "project-scorecard", label: "Project Scorecard", icon: "target", roles: ["admin", "pmo", "project_manager", "account_manager", "sales_director", "executive_director", "finance_team"] },
      { id: "pmo-reports", label: "Manager Performance", icon: "users", roles: ["admin", "pmo"] },
    ],
  },
  // The insight pages, one section per registry section (exec-pages.ts), each page for its own roles
  ...EXEC_SECTIONS.map((sec) => ({
    sec,
    items: EXEC_PAGES.filter((p) => p.section === sec).map((p) => ({ id: p.id, label: p.label, icon: p.icon, roles: ["admin", ...p.roles] as RoleKey[] })),
  })),
  {
    sec: "Delivery",
    items: [
      { id: "projects", label: "Projects", icon: "folder", roles: ["admin", "pmo", "project_manager", "portfolio_manager", "department_leader", "account_manager", "sales_director", "executive_director", "finance_team"] },
      // Same audience as `projects:create` (portfolio managers see it through the PMO rule in navVisible)
      { id: "project-create", label: "New Project", icon: "plus", roles: ["admin", "pmo"] },
      {
        id: "project-schedule",
        label: "Project Schedule",
        icon: "gantt",
        roles: ["admin", "pmo", "project_manager", "portfolio_manager"],
      },
      { id: "tasks", label: "Tasks", icon: "list", roles: "*" },
      {
        id: "kanban",
        label: "Kanban Board",
        icon: "kanban",
        roles: ["admin", "pmo", "project_manager", "project_resource"],
      },
      {
        id: "milestones",
        label: "Milestones",
        icon: "flag",
        roles: ["admin", "pmo", "project_manager", "account_manager", "portfolio_manager", "executive_director"],
      },
    ],
  },
  {
    sec: "Governance",
    items: [
      { id: "risks", label: "Risks", icon: "shield", roles: ["admin", "pmo", "project_manager", "portfolio_manager", "account_manager", "project_resource", "department_leader", "sales_director", "executive_director"] },
      { id: "issues", label: "Issues", icon: "bug", roles: ["admin", "pmo", "project_manager", "portfolio_manager", "account_manager", "project_resource", "department_leader", "sales_director", "executive_director"] },
      { id: "change-requests", label: "Change Requests", icon: "swap", roles: ["admin", "pmo", "project_manager", "portfolio_manager", "account_manager", "sales_director", "executive_director"] },
      { id: "change-request-approvals", label: "Change Approvals", icon: "check", roles: ["admin", "account_manager", "sales_director"] },
      { id: "lessons-learned", label: "Lessons Learned", icon: "book", roles: ["admin", "project_manager"] },
    ],
  },
  {
    sec: "Resources",
    items: [
      {
        id: "heatmap",
        label: "Resource Heatmap",
        icon: "grid",
        roles: ["admin", "pmo", "project_manager", "department_leader", "executive_director"],
      },
      // The Department Leader's home dashboard (capacity + time reporting), company-wide, for these roles;
      // portfolio managers through the PMO rule in navVisible
      { id: "department-overview", label: "Department Overview", icon: "building", roles: ["admin", "pmo", "executive_director", "finance_team"] },
      // The executive Resource Utilisation page, opened to PMO / portfolio managers (company-wide) and department leaders
      // (their managed departments, scoped server-side). Admin / exec reach it from the Executive section.
      { id: "exec-resources", label: "Resource Utilisation", icon: "users", roles: ["pmo", "portfolio_manager", "department_leader"] },
      {
        id: "allocation",
        label: "Resource Allocation",
        icon: "gantt",
        roles: ["admin", "pmo", "portfolio_manager", "project_manager"],
      },
      // {
      //   id: "resources",
      //   label: "Resource Profiles",
      //   icon: "users",
      //   roles: ["admin", "pmo", "project_manager"],
      // },
    ],
  },
  {
    sec: "Time",
    items: [
      { id: "my-timesheets", label: "Own Timesheet", icon: "clock", roles: ["admin", "pmo", "project_manager", "project_resource", "portfolio_manager"] },
      { id: "timesheets", label: "Resource Timesheets", icon: "users", roles: ["admin", "pmo", "project_manager", "department_leader", "portfolio_manager", "executive_director"] },
      { id: "timesheet-entry", label: "Timesheet Entry", icon: "clock", roles: ["admin", "pmo", "project_manager", "project_resource", "portfolio_manager"] },
      {
        id: "approvals",
        label: "Timesheet Approval",
        icon: "check",
        roles: ["admin", "project_manager"],
      },
      { id: "timesheet-periods", label: "Timesheet Periods", icon: "sliders", roles: ["admin", "pmo"] },
    ],
  },
  {
    sec: "Finance",
    items: [
      {
        id: "expense-reports",
        label: "Expense Requests",
        icon: "dollar",
        roles: ["admin", "pmo", "project_manager", "project_resource"],
      },
      {
        id: "expense-approvals",
        label: "Expense Approval",
        icon: "check",
        roles: ["admin", "pmo", "project_manager"],
      },
      {
        id: "expense-report-create",
        label: "New Expense Request",
        icon: "plus",
        roles: ["admin", "pmo", "project_manager", "project_resource"],
      },
    ],
  },
];

// Pages a role record's sub code takes away from its role (mirrors the backend's SUB_CODE_DENIED)
const SUB_CODE_HIDDEN: Record<string, string[]> = {
  // Project Assistant: a project manager who records no time
  assistant: ["my-timesheets", "timesheet-entry"],
};

export function navVisible(item: NavItem, roleId: RoleKey, subCode?: string): "visible" | "hidden" {
  if (subCode && SUB_CODE_HIDDEN[subCode]?.includes(item.id)) return "hidden";
  if (item.roles === "*") return "visible";
  if (item.roles.includes(roleId)) return "visible";
  // Portfolio managers see every PMO item
  if (roleId === "portfolio_manager" && item.roles.includes("pmo")) return "visible";
  return "hidden";
}

// Set of route ids the given role may access (admin sees everything).
export function allowedRouteIds(roleId: RoleKey, subCode?: string): Set<string> {
  const ids = new Set<string>();
  NAV.forEach((sec) =>
    sec.items.forEach((it) => {
      if (navVisible(it, roleId, subCode) === "visible") ids.add(it.id);
    }),
  );
  // Project drill-in only for roles that can actually view projects (excludes project_resource).
  const perms = PERMS[roleId] ?? [];
  if (perms.includes("*") || perms.includes("projects") || perms.includes("projects:view")) {
    ids.add("project-detail");
  }
  // The /exec shell, for roles that can open at least one exec page
  if (EXEC_PAGES.some((p) => ids.has(p.id))) ids.add("exec-layout");
  ids.add("timesheet-detail"); // drill-in from the timesheet-approvals queue
  ids.add("expense-report-detail"); // drill-in from the expense-reports list
  // Risk/issue create pages ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â gated to `risks:create` holders (PM, PMO, project resource).
  // department_leader / sales_director only see and edit items they own.
  // View-only roles (account_manager, portfolio_manager) see the registers but can't create.
  if (perms.includes("*") || perms.includes("risks:create")) {
    ids.add("risk-create"); // create page reached from the risk log
    ids.add("issue-create"); // create page reached from the issue log
  }
  // Change-request create page ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â reached from the list, gated to `changes` holders.
  if (perms.includes("*") || perms.includes("changes")) {
    ids.add("change-request-create");
  }
  // Create Project page (PMO / portfolio manager); its edit mode is open to budget editors
  // (PMO and PMs; the backend limits a PM to their own projects).
  if (perms.includes("*") || perms.includes("projects:create")) {
    ids.add("project-create");
  }
  if (perms.includes("*") || perms.includes("budget-edit")) {
    ids.add("project-edit");
  }
  return ids;
}
