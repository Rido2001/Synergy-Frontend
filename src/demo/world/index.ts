// The demo world, assembled once at load, plus the lookups and role scoping every handler shares.
// Handlers read W and may change it (writes), so a flow shows its result until the page reloads.
import type { AuthUser } from "@/lib/auth-api";
import { ROLE_BY_ID, type RoleKey } from "@/lib/roles";
import * as base from "./base";
import type { Ref } from "./base";
import { STATUS_NAME, buildPortfolio, type Project } from "./projects";
import { PRESALES_TASKS, buildPeriods, buildTimesheets } from "./time";
import { buildBilling, buildExpenses, buildProjectMonths } from "./finance";
import { buildActivity, buildChangeRequests, buildClosures, buildFiles, buildIssues, buildRisks } from "./registers";

export * from "./base";
export * from "./projects";
export * from "./time";
export * from "./finance";
export * from "./registers";

const portfolio = buildPortfolio();
const billing = buildBilling(portfolio.projects, portfolio.tasks);
const timesheets = buildTimesheets(base.EMPLOYEES, portfolio.allocations);
const risks = buildRisks(portfolio.projects, portfolio.allocations);
const issues = buildIssues();
const changeRequests = buildChangeRequests();
const files = buildFiles(portfolio.projects);
const expenses = buildExpenses();
for (const e of expenses) {
  const dept = base.EMPLOYEES.find((x) => x.id === e.employeeId)?.departmentId ?? "";
  e.lines.forEach((l) => (l.departmentId = dept));
}

export const W = {
  subsidiaries: base.SUBSIDIARIES,
  departments: base.DEPARTMENTS,
  employees: base.EMPLOYEES,
  vendors: base.VENDORS,
  customers: base.CUSTOMERS,
  classifications: base.CLASSIFICATIONS,
  activityCodes: base.ACTIVITY_CODES,
  billingItems: base.BILLING_ITEMS,
  adminItems: base.ADMIN_ITEMS,
  expenseCategories: base.EXPENSE_CATEGORIES,
  riskIssueCategories: base.RISK_ISSUE_CATEGORIES,
  lessonClassifications: base.LESSON_CLASSIFICATIONS,
  projectFileCategories: base.PROJECT_FILE_CATEGORIES,
  currencies: base.CURRENCIES,
  classes: base.CLASSES,
  locations: base.LOCATIONS,

  projects: portfolio.projects,
  tasks: portfolio.tasks,
  allocations: portfolio.allocations,

  timeLines: timesheets.lines,
  timeComments: timesheets.comments,
  presalesTasks: PRESALES_TASKS,
  periods: buildPeriods(),

  projectMonths: buildProjectMonths(portfolio.projects),
  salesOrders: billing.salesOrders,
  invoices: billing.invoices,
  purchaseOrders: billing.purchaseOrders,
  purchaseRequests: billing.purchaseRequests,
  invoiceRequests: billing.invoiceRequests,
  expenses,

  risks,
  issues,
  changeRequests,
  files,
  activity: buildActivity(portfolio.projects, portfolio.tasks, risks, issues, changeRequests, files),
  closures: buildClosures(),
};

// ---- Lookups ----

const EMPTY: Ref = { id: "", name: "" };

export const employee = (id: string | null | undefined) => W.employees.find((e) => e.id === id);
export const project = (id: string | null | undefined) => W.projects.find((p) => p.id === id);
export const customer = (id: string | null | undefined) => W.customers.find((c) => c.id === id);
export const department = (id: string | null | undefined) => W.departments.find((d) => d.id === id);
export const subsidiary = (id: string | null | undefined) => W.subsidiaries.find((s) => s.id === id);
export const task = (id: string | null | undefined) => W.tasks.find((t) => t.id === id);

/** {id, name} of an employee or (for external resources) a vendor; empty ref when unknown. */
export function personRef(id: string | null | undefined): Ref {
  const e = employee(id) ?? W.vendors.find((v) => v.id === id);
  return e ? { id: e.id, name: e.name } : EMPTY;
}
export const refOf = (x: Ref | undefined | null): Ref => (x ? { id: x.id, name: x.name } : EMPTY);
export const customerRef = (p: Project) => refOf(customer(p.customerId));
export const departmentRef = (id: string | null | undefined) => refOf(department(id));
export const subsidiaryRef = (id: string | null | undefined) => refOf(subsidiary(id));
export const statusRef = (p: Project): Ref => ({ id: String(p.statusId), name: STATUS_NAME[p.statusId] });
export const classificationRef = (p: Project) => refOf(W.classifications.find((c) => c.id === p.classificationId));
/** "PRJ-1041 Core Banking ERP Rollout" — how NetSuite shows a project in lists and pickers. */
export const projectLabel = (p: Project) => `${p.ref} ${p.name}`;

/** Id for a record created during the session. */
let seq = 99000;
export const nextId = () => String((seq += 1));

// ---- People and role scope ----

export interface Session {
  employeeId: string;
  role: RoleKey;
}

/** The sales director's team: sales reps whose supervisor is them. */
export const teamOf = (sdId: string) => W.employees.filter((e) => e.salesRep && e.supervisorId === sdId).map((e) => e.id);

/** A department leader's managed departments plus their own (permissions.getProjectScopeFilter). */
export function managedDepartments(empId: string): string[] {
  const e = employee(empId);
  if (!e) return [];
  return [...new Set([...(e.managedDepartmentIds ?? []), e.departmentId])];
}

/** Projects the role sees, the same rules as backend permissions.getProjectScopeFilter. */
export function projectsInScope(s: Session): Project[] {
  switch (s.role) {
    case "project_manager":
      return W.projects.filter((p) => p.pmId === s.employeeId);
    case "account_manager":
      return W.projects.filter((p) => p.amId === s.employeeId);
    case "sales_director": {
      const book = new Set([...teamOf(s.employeeId), s.employeeId]);
      return W.projects.filter((p) => book.has(p.amId));
    }
    case "department_leader": {
      const managed = managedDepartments(s.employeeId);
      return W.projects.filter((p) => p.departmentIds.some((d) => managed.includes(d)));
    }
    case "project_resource":
      return W.projects.filter((p) => W.allocations.some((a) => a.projectId === p.id && a.resourceId === s.employeeId));
    default:
      return W.projects;
  }
}

export const canSeeProject = (s: Session, projectId: string) => projectsInScope(s).some((p) => p.id === projectId);

/** Employed on a date (hire / release dates; empty = no limit). */
export function employedOn(empId: string, isoDate: string): boolean {
  const e = employee(empId);
  if (!e) return false;
  return e.hireDate <= isoDate && (!e.releaseDate || isoDate <= e.releaseDate);
}

// ---- Personas: who you are when you open demo.html?role=<role> ----

export const PERSONA: Record<RoleKey, string> = {
  admin: "1001",
  pmo: "1002",
  portfolio_manager: "1003",
  project_manager: "1004",
  project_resource: "1005",
  account_manager: "1006",
  department_leader: "1007",
  sales_director: "1008",
  executive_director: "1009",
  finance_team: "1010",
};

/** Portal role record ids (customrecord portal roles). */
export const ROLE_RECORD_ID: Record<RoleKey, string> = {
  admin: "1",
  pmo: "2",
  project_manager: "3",
  project_resource: "4",
  account_manager: "5",
  department_leader: "6",
  portfolio_manager: "7",
  sales_director: "8",
  executive_director: "9",
  finance_team: "10",
};

export function authUser(s: Session): AuthUser & { department: string } {
  const e = employee(s.employeeId) ?? W.employees[0];
  const roles = [...new Set([s.role, ...e.roles])];
  const name = (r: RoleKey) => ROLE_BY_ID[r]?.name ?? r;
  let managedScope: AuthUser["managedScope"] = null;
  if (s.role === "department_leader") {
    managedScope = { type: "department", names: (e.managedDepartmentIds ?? []).map((d) => department(d)?.name ?? "") };
  } else if (s.role === "sales_director") {
    managedScope = { type: "team", names: teamOf(e.id).map((id) => employee(id)?.name ?? "") };
  }
  return {
    id: Number(e.id),
    email: e.email,
    name: e.name,
    username: `EMP-${e.id} ${e.name}`,
    department: e.departmentId,
    role: name(s.role),
    permissions: { name: name(s.role), code: s.role },
    roles: roles.map((r) => ({ id: ROLE_RECORD_ID[r], name: name(r), code: r })),
    activeRoleId: ROLE_RECORD_ID[s.role],
    managedScope,
  };
}

/** A one-page PDF ("Sample document — demo data"), base64, for file previews. */
export const SAMPLE_PDF_BASE64 = btoa(
  [
    "%PDF-1.4",
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
    "4 0 obj << /Length 70 >> stream",
    "BT /F1 20 Tf 72 760 Td (Sample document - demo data) Tj ET",
    "endstream endobj",
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    "trailer << /Root 1 0 R >>",
    "%%EOF",
  ].join("\n"),
);
