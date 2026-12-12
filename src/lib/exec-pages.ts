// The insight pages (executive, finance, sales): one registry drives the sidebar sections and items
// (permissions.ts NAV), the route paths (routes.ts), the breadcrumbs (AppShell) and each page's
// header (ExecLayout).
import type { RoleKey } from "@/lib/roles";

/** Sidebar sections the pages are grouped under, in sidebar order. */
export const EXEC_SECTIONS = ["Executive", "Financial Performance", "Customers & Sales", "Delivery Control", "People"] as const;
export type ExecSection = (typeof EXEC_SECTIONS)[number];

/** A tab on a page: tabs share the page's data and filters (the URL query). */
export interface ExecTab {
  label: string;
  path: string;
}

export interface ExecPage {
  /** Route / nav id. */
  id: string;
  path: string;
  label: string;
  icon: string;
  subtitle: string;
  section: ExecSection;
  /** Roles that see the page (admin always does). */
  roles: RoleKey[];
  /** Period shown when none is chosen (default YTD). "lastMonth" = the last complete month. */
  defaultPeriod?: "mtd" | "qtd" | "ytd" | "cy" | "l12m" | "lastMonth";
  /** Filter-bar dimensions that don't apply to this page (hidden by ExecLayout). */
  hideFilters?: ("subsidiary" | "department" | "employee" | "accountManager" | "customer" | "project")[];
  /** Forward-looking page: hide the period presets and month range. */
  hidePeriod?: boolean;
  /** Sub-views of the page, shown as tabs under its header (the first is the page's own path). */
  tabs?: ExecTab[];
}

const EXEC: RoleKey[] = ["executive_director"];
const EXEC_FINANCE: RoleKey[] = ["executive_director", "finance_team"];
const CLIENT_ROLES: RoleKey[] = ["executive_director", "finance_team", "sales_director", "account_manager"];
const DELIVERY_ROLES: RoleKey[] = ["executive_director", "sales_director", "account_manager"];
// PMO (and portfolio managers, who see every PMO item) get the portfolio, delivery, finance and people
// pages company-wide: the client's PMO View 1 (filtered by department, PM or AM in the filter bar)
const PMO: RoleKey[] = ["pmo"];

export const EXEC_PAGES: ExecPage[] = [
  { id: "exec", path: "/exec", label: "Portfolio Scorecard", icon: "pulse", subtitle: "Cross-department performance at a glance", section: "Executive", roles: [...EXEC, ...PMO] },
  { id: "exec-exceptions", path: "/exec/exceptions", label: "Exceptions", icon: "triangle", subtitle: "Projects off track, with financial exceptions or with open issues, by department, client, PM or AM", section: "Executive", roles: [...CLIENT_ROLES, ...PMO] },
  {
    id: "exec-budget",
    path: "/exec/budget",
    label: "Budget vs Actual",
    icon: "target",
    subtitle: "NetSuite budget against GL actuals, with the full-year outlook",
    section: "Financial Performance",
    roles: [...EXEC_FINANCE, ...PMO],
    // Company budget: project-level filters don't apply
    hideFilters: ["employee", "accountManager", "customer", "project"],
    tabs: [
      { label: "Summary", path: "/exec/budget" },
      { label: "Departments", path: "/exec/budget/departments" },
      { label: "Accounts", path: "/exec/budget/accounts" },
    ],
  },
  { id: "exec-financials", path: "/exec/financials", label: "P&L & Revenue", icon: "dollar", subtitle: "GL profit & loss, revenue vs WBS plan and gross profit", section: "Financial Performance", roles: [...EXEC_FINANCE, ...PMO] },
  {
    id: "exec-project-finance",
    path: "/exec/project-finance",
    label: "Project Financial Health",
    icon: "pulse",
    subtitle: "Revenue vs plan, margin, invoicing, collections and unbilled revenue per project",
    section: "Financial Performance",
    roles: [...EXEC_FINANCE, ...PMO],
    tabs: [
      { label: "Projects", path: "/exec/project-finance" },
      { label: "Billing position", path: "/exec/project-finance/wip" },
    ],
  },
  { id: "exec-billing", path: "/exec/billing", label: "Revenue & Billing", icon: "dollar", subtitle: "Revenue recognition, invoiced vs collected and overdue receivables", section: "Financial Performance", roles: EXEC_FINANCE },
  {
    id: "exec-receivables",
    path: "/exec/receivables",
    label: "Receivables",
    icon: "inbox",
    subtitle: "Overdue invoices, aging by client, collections and days sales outstanding",
    section: "Financial Performance",
    roles: [...CLIENT_ROLES, ...PMO],
    tabs: [
      { label: "Overdue invoices", path: "/exec/receivables" },
      { label: "Collections & DSO", path: "/exec/receivables/collections" },
    ],
  },
  { id: "exec-data-quality", path: "/exec/data-quality", label: "Data Quality", icon: "check", subtitle: "Checks that keep the finance figures right: migration clearing, untagged invoices, plans and timesheets", section: "Financial Performance", roles: EXEC_FINANCE, hidePeriod: true, hideFilters: ["employee", "accountManager", "customer", "project"] },
  { id: "exec-closure-forecast", path: "/exec/closure-forecast", label: "Closure Forecast", icon: "flag", subtitle: "Projects expected to close and the revenue still to bill", hidePeriod: true, section: "Financial Performance", roles: EXEC_FINANCE },
  { id: "exec-clients", path: "/exec/clients", label: "Clients", icon: "star", subtitle: "Revenue, margin, billing, backlog and delivery health per client", section: "Customers & Sales", roles: CLIENT_ROLES },
  { id: "exec-backlog", path: "/exec/backlog", label: "Backlog", icon: "layers", subtitle: "Unbilled sales orders by client and order, and coverage of the revenue budget still to come", section: "Customers & Sales", roles: ["executive_director", "sales_director"], hidePeriod: true },
  { id: "exec-domains", path: "/exec/domains", label: "Customer Domains", icon: "layers", subtitle: "Revenue, plan and margin by customer domain and sub-domain", section: "Customers & Sales", roles: EXEC_FINANCE },
  {
    id: "exec-delivery",
    path: "/exec/delivery",
    label: "Delivery",
    icon: "flag",
    subtitle: "Active projects on track or delayed, milestones, stale projects and completed work",
    section: "Delivery Control",
    roles: [...DELIVERY_ROLES, ...PMO],
    hidePeriod: true,
    tabs: [
      { label: "Status", path: "/exec/delivery" },
      { label: "Delays", path: "/exec/delivery/delays" },
      { label: "Milestones", path: "/exec/delivery/milestones" },
      { label: "Stale", path: "/exec/delivery/stale" },
      { label: "Completed", path: "/exec/delivery/completed" },
    ],
  },
  { id: "exec-escalations", path: "/exec/escalations", label: "Escalations", icon: "bug", subtitle: "Escalated and open issues, high-exposure risks and change requests on active projects", section: "Delivery Control", roles: [...DELIVERY_ROLES, ...PMO], hidePeriod: true },
  { id: "exec-departments", path: "/exec/departments", label: "Department Performance", icon: "building", subtitle: "Revenue, budget, utilisation and timesheet RAG by department", section: "Delivery Control", roles: [...EXEC_FINANCE, ...PMO] },
  { id: "exec-resources", path: "/exec/resources", label: "Resource Utilisation", icon: "users", subtitle: "Logged time against capacity — billable, non-billable and administrative · project-related departments", hideFilters: ["accountManager", "customer", "project"], defaultPeriod: "lastMonth", section: "People", roles: EXEC_FINANCE },
  { id: "exec-timesheets", path: "/exec/timesheets", label: "Timesheet Compliance", icon: "clock", subtitle: "Who has submitted, by department and month · project-related departments", hideFilters: ["accountManager"], section: "People", roles: [...EXEC_FINANCE, ...PMO] },
];

/** The exec page a pathname belongs to (longest matching path wins), or undefined. */
export function execPageForPath(pathname: string): ExecPage | undefined {
  return [...EXEC_PAGES]
    .sort((a, b) => b.path.length - a.path.length)
    .find((p) => pathname === p.path || pathname.startsWith(`${p.path}/`));
}

// The filters (URL query) follow the user between exec pages opened from the sidebar.
const FILTERS_KEY = "exec-filters";
// Section of the page the filters were remembered on: `employee` is the project manager on project
// pages but any employee on People pages, so it doesn't carry over between the two
const FILTERS_PEOPLE_KEY = "exec-filters-people";

const isPeoplePage = (pathname: string) => execPageForPath(pathname)?.section === "People";

export function rememberExecFilters(search: string, pathname: string): void {
  try {
    sessionStorage.setItem(FILTERS_KEY, search);
    sessionStorage.setItem(FILTERS_PEOPLE_KEY, isPeoplePage(pathname) ? "T" : "F");
  } catch {
    /* storage unavailable — pages just open with default filters */
  }
}

/** `path` plus the last exec filters, so switching pages keeps the period / department etc. */
export function withRememberedFilters(path: string): string {
  try {
    const params = new URLSearchParams(sessionStorage.getItem(FILTERS_KEY) ?? "");
    if ((sessionStorage.getItem(FILTERS_PEOPLE_KEY) === "T") !== isPeoplePage(path)) {
      params.delete("employee");
      params.delete("employeeName");
    }
    const search = params.toString();
    return search ? `${path}?${search}` : path;
  } catch {
    return path;
  }
}
