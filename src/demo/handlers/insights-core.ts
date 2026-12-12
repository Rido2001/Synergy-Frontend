// Building blocks of the insight pages, the demo's copy of backend/API/exec_utils.js: the filter
// bar, project rows with their RAG, rollups, billing position, RAID counts and registers.
import type {
  ClientChangeRequest,
  ClientIssue,
  ClientProjectRow,
  ClientRisk,
  ExecCurrency,
  ExecCustomerRef,
  ExecMonthPoint,
  ExecPeriod,
  ExecProjectRow,
  ExecRollup,
  ExecRollupNode,
  FinBilling,
  FinOverdueInvoice,
  NamedRef,
} from "@/lib/data-api";
import type { RoleKey } from "@/lib/roles";
import { TODAY, daysBetween, lastOfMonth, minIso, monthKey, monthsBetween } from "../clock";
import {
  STATUS,
  W,
  canSeeProject,
  customer,
  departmentRef,
  personRef,
  planByMonth,
  project,
  projectLabel,
  projectsInScope,
  statusRef,
  type Project,
  type Session,
} from "../world";
import {
  budgetOf,
  budgetRag,
  cogsOf,
  consumedPct,
  daysOverdue,
  invoicesOf,
  isOverdue,
  openAmount,
  planOf,
  revenueOf,
  revenueRag,
  scheduleRag,
  worst,
  type Rag,
} from "../world/metrics";

export const CURRENT = monthKey(TODAY);
/** Last closed accounting period: later months are preliminary. */
export const LAST_CLOSED = "2026-10";
export const isClosedMonth = (m: string) => m <= LAST_CLOSED;
export const CURRENCY: ExecCurrency = { code: "SAR", ratesMissing: [] };

// ---- Numbers ----

export const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
export const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
export const varPct = (actual: number, plan: number) =>
  plan > 0 ? Math.round(((actual - plan) / plan) * 1000) / 10 : null;

export function groupBy<T>(list: T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of list) out.set(key(x), [...(out.get(key(x)) ?? []), x]);
  return out;
}

export const byRevenueThenName = (a: { revenue: number; name: string }, b: typeof a) =>
  b.revenue - a.revenue || a.name.localeCompare(b.name);

const RAG_ORDER: Record<string, number> = { R: 0, A: 1, G: 2 };
export const byRiskThenVariance = (a: ExecProjectRow, b: ExecProjectRow) =>
  (RAG_ORDER[a.overallRag ?? ""] ?? 3) - (RAG_ORDER[b.overallRag ?? ""] ?? 3) ||
  (a.revenueVarPct ?? 0) - (b.revenueVarPct ?? 0);

// ---- Filters ----

export interface Filters {
  from: string;
  to: string;
  months: string[];
  /** The period's months up to the current one. */
  elapsed: string[];
  start: string;
  end: string;
  /** Capacity and compliance never count days that haven't happened: the end, at most today. */
  actualEnd: string;
  subsidiary: string;
  departments: string[];
  employee: string;
  accountManager: string;
  customer: string;
  project: string;
}

const idParam = (v?: string) => (/^\d+$/.test(v ?? "") ? (v as string) : "");

/** Period (YYYY-MM from / to, default YTD, at most 24 months) and the filter-bar dimensions. */
export function parseFilters(params: Record<string, string>): Filters {
  const valid = (m?: string) => /^\d{4}-\d{2}$/.test(m ?? "");
  let from = valid(params.from) ? params.from : `${CURRENT.slice(0, 4)}-01`;
  let to = valid(params.to) ? params.to : CURRENT;
  if (from > to) [from, to] = [to, from];
  const months = monthsBetween(from, to).slice(-24);
  const end = lastOfMonth(to);
  return {
    from: months[0],
    to,
    months,
    elapsed: months.filter((m) => m <= CURRENT),
    start: `${months[0]}-01`,
    end,
    actualEnd: minIso(end, TODAY),
    subsidiary: idParam(params.subsidiary),
    departments: idParam(params.department) ? [params.department] : [],
    employee: idParam(params.employee),
    accountManager: idParam(params.accountManager),
    customer: idParam(params.customer),
    project: idParam(params.project),
  };
}

export const periodOf = (f: Filters): ExecPeriod => ({
  from: f.from,
  to: f.to,
  months: f.months,
  preliminary: f.months.filter((m) => m <= CURRENT && !isClosedMonth(m)),
});

/** A project-level filter (customer / PM / AM / project) restricts the GL to project lines. */
export const projectFiltered = (f: Filters) =>
  !!(f.customer || f.employee || f.accountManager || f.project);

// ---- Projects ----

/** Projects matching the filters whose dates overlap the period (or any date), optionally in
 *  some statuses and in the role's own book (sales director, account manager…). */
export function selectProjects(
  f: Filters,
  opts: { anyDate?: boolean; statuses?: number[]; session?: Session } = {},
): Project[] {
  return (opts.session ? projectsInScope(opts.session) : W.projects).filter(
    (p) =>
      p.statusId !== STATUS.NOT_AWARDED &&
      (opts.anyDate || (p.start <= f.end && p.end >= f.start)) &&
      (!opts.statuses || opts.statuses.includes(p.statusId)) &&
      (!f.subsidiary || p.subsidiaryId === f.subsidiary) &&
      (!f.departments.length || p.departmentIds.some((d) => f.departments.includes(d))) &&
      (!f.customer || p.customerId === f.customer) &&
      (!f.employee || p.pmId === f.employee) &&
      (!f.accountManager || p.amId === f.accountManager) &&
      (!f.project || p.id === f.project),
  );
}

const UNCATEGORISED: NamedRef = { id: "", name: "Uncategorised" };

export function customerOf(p: Project): ExecCustomerRef {
  const c = customer(p.customerId);
  if (!c) return { id: "", name: "Internal", domain: UNCATEGORISED, subDomain: UNCATEGORISED };
  return { id: c.id, name: c.name, domain: c.domain, subDomain: c.subDomain };
}

export const projectRef = (p: Project) => ({ id: p.id, ref: p.ref, name: p.name });
export const clientRef = (p: Project): NamedRef => ({
  id: p.customerId ?? "",
  name: customerOf(p).name,
});

/** One project's period figures: GL revenue vs plan to date, cost, budget use and RAG. */
export function projectRow(p: Project, f: Pick<Filters, "from" | "to">): ExecProjectRow {
  const revenue = revenueOf(p, f.from, f.to);
  const plan = Math.round(planOf(p, f.from, f.to));
  const cogs = cogsOf(p, f.from, f.to);
  const b = budgetOf(p);
  const consumed = consumedPct(p);
  const revRag = revenueRag(varPct(revenue, plan));
  const budRag = budgetRag(consumed);
  const schRag = scheduleRag(p);
  return {
    id: p.id,
    ref: p.ref,
    name: p.name,
    opportunity: p.opportunity,
    customer: customerOf(p),
    department: departmentRef(p.departmentIds[0]),
    projectManager: personRef(p.pmId),
    status: statusRef(p),
    startDate: p.start,
    endDate: p.end,
    percentComplete: p.percentComplete,
    revenue,
    plan,
    revenueVarPct: varPct(revenue, plan),
    revenueRag: revRag,
    cogs,
    grossProfit: revenue - cogs,
    gpPct: pct(revenue - cogs, revenue),
    approvedBudget: b.approved,
    actualBudget: b.actual,
    committedBudget: b.committed,
    consumedPct: consumed == null ? null : Math.round(consumed),
    budgetRag: budRag,
    scheduleRag: schRag,
    billingRag: billingOf(p).billingRag,
    overallRag: worst(revRag, budRag, schRag, billingOf(p).billingRag),
    phasing: "linear",
  };
}

/** Totals of project rows with derived variance, margin, budget use, RAG and health counts. */
export function aggregate(rows: ExecProjectRow[]): Omit<ExecRollup, "id" | "name"> {
  const total = (
    k: "revenue" | "plan" | "cogs" | "approvedBudget" | "actualBudget" | "committedBudget",
  ) => sum(rows.map((r) => r[k]));
  const [revenue, plan, cogs] = [total("revenue"), total("plan"), total("cogs")];
  const [approved, actual, committed] = [
    total("approvedBudget"),
    total("actualBudget"),
    total("committedBudget"),
  ];
  const consumed = approved > 0 ? ((actual + committed) / approved) * 100 : null;
  const health = { G: 0, A: 0, R: 0 };
  rows.forEach((r) => r.overallRag && (health[r.overallRag] += 1));
  const revRag = revenueRag(varPct(revenue, plan));
  const budRag = budgetRag(consumed);
  return {
    projectCount: rows.length,
    revenue,
    plan,
    revenueVarPct: varPct(revenue, plan),
    revenueRag: revRag,
    cogs,
    grossProfit: revenue - cogs,
    gpPct: pct(revenue - cogs, revenue),
    approvedBudget: approved,
    actualBudget: actual,
    committedBudget: committed,
    consumedPct: consumed == null ? null : Math.round(consumed),
    budgetRag: budRag,
    health,
    overallRag: worst(revRag, budRag),
  };
}

type Dim = (r: ExecProjectRow) => NamedRef | undefined;
export const DIMS: Record<"domain" | "subDomain" | "customer", Dim> = {
  domain: (r) => r.customer.domain,
  subDomain: (r) => r.customer.subDomain,
  customer: (r) => r.customer,
};

/** Groups rows by one or more dimensions, nesting through `children`; largest revenue first. */
export function rollup(
  rows: ExecProjectRow[],
  dims: Dim[],
  leafProjects = false,
): ExecRollupNode[] {
  const [dim, ...rest] = dims;
  return [...groupBy(rows, (r) => dim(r)?.id || "0").values()]
    .map((list): ExecRollupNode => {
      const ref = dim(list[0]);
      const node: ExecRollupNode = {
        id: ref?.id ?? "",
        name: ref?.name || "Unassigned",
        ...aggregate(list),
      };
      if (rest.length) node.children = rollup(list, rest, leafProjects);
      else if (leafProjects) node.projects = [...list].sort(byRiskThenVariance);
      return node;
    })
    .sort(byRevenueThenName);
}

/** Each month's revenue, full phased plan and cost, with running totals. */
export function monthlyRevenueVsPlan(months: string[], projects: Project[]): ExecMonthPoint[] {
  let cumRevenue = 0;
  let cumPlan = 0;
  return months.map((month) => {
    const revenue = sum(projects.map((p) => revenueOf(p, month, month)));
    const plan = Math.round(sum(projects.map((p) => fullPlan(p, month))));
    cumRevenue += revenue;
    cumPlan += plan;
    return {
      month,
      revenue,
      plan,
      cost: sum(projects.map((p) => cogsOf(p, month, month))),
      cumRevenue,
      cumPlan,
    };
  });
}

const fullPlans = new Map<string, Map<string, number>>();
/** A month's whole WBS plan (the world's phasing by working days), future months included. */
export function fullPlan(p: Project, month: string): number {
  if (!fullPlans.has(p.id)) fullPlans.set(p.id, planByMonth(p, "2099-12-31"));
  return fullPlans.get(p.id)?.get(month) ?? 0;
}

// ---- Schedule ----

export const deviationOf = (p: Project) => ({
  baselineEnd: p.baselineEnd,
  forecastEnd: p.forecastEnd,
  deviationDays: daysBetween(p.baselineEnd, p.forecastEnd),
});

/** The last 12 ended months, for the month-end schedule snapshots. */
export const SNAPSHOT_MONTHS = monthsBetween("2025-11", LAST_CLOSED);

/** Days past baseline at each month end (the monthly snapshot run): the slip grew to today's. */
export function deviationSnapshots(p: Project): Record<string, number> {
  const months = SNAPSHOT_MONTHS.filter((m) => m >= monthKey(p.start) && m <= monthKey(p.end));
  const days = Math.max(0, deviationOf(p).deviationDays);
  return Object.fromEntries(
    months.map((m, i) => [m, Math.round(days * ((i + 1) / months.length) ** 2)]),
  );
}

// ---- Billing ----

/** Billing position to date: invoiced (net), collected, open and overdue AR, unbilled work. */
export function billingOf(p: Project): FinBilling {
  const inv = invoicesOf(p);
  const overdue = inv.filter(isOverdue);
  const invoiced = sum(inv.map((i) => i.amount));
  const collected = sum(inv.map((i) => i.paid));
  const earnedByProgress = Math.round((p.contract * p.percentComplete) / 100);
  const measured = p.contract > 0;
  const maxDays = Math.max(0, ...overdue.map(daysOverdue));
  return {
    revenuePlanTotal: p.contract,
    invoiced,
    invoicedGross: sum(inv.map((i) => i.amount + i.tax)),
    collected,
    collectedPct: pct(collected, sum(inv.map((i) => i.amount + i.tax))),
    outstanding: sum(inv.map(openAmount)),
    overdue: sum(overdue.map(openAmount)),
    overdueCount: overdue.length,
    maxDaysOverdue: maxDays,
    unbilled: measured ? Math.max(0, earnedByProgress - invoiced) : 0,
    toBill: Math.max(0, p.contract - invoiced),
    earnedByProgress,
    billingGap: measured ? invoiced - earnedByProgress : null,
    billingRag: invoiceRag(overdue.length, maxDays),
    preGoLive: false,
    noWbsRevenue: !measured,
  };
}

/** Overdue invoices: none G, all under 60 days A, else R. */
export const invoiceRag = (count: number, maxDays: number): Rag =>
  !count ? "G" : maxDays < 60 ? "A" : "R";

/** Open overdue invoices of the projects, most overdue first. */
export function overdueInvoices(projects: Project[], limit = 100): FinOverdueInvoice[] {
  return projects
    .flatMap((p) =>
      invoicesOf(p)
        .filter(isOverdue)
        .map((i) => ({
          id: i.id,
          ref: i.ref,
          project: projectRef(p),
          projectManager: personRef(p.pmId),
          customer: customerOf(p),
          date: i.date,
          dueDate: i.dueDate,
          daysOverdue: daysOverdue(i),
          amountRemaining: openAmount(i),
        })),
    )
    .sort((a, b) => b.daysOverdue - a.daysOverdue)
    .slice(0, limit);
}

/** Unbilled value of the project's sales order lines (splits not yet invoiced). */
export const backlogOf = (projectId: string) =>
  sum(
    W.salesOrders
      .filter((s) => s.projectId === projectId)
      .flatMap((s) => s.lines.flatMap((l) => l.splits))
      .filter((x) => x.status !== "Invoiced")
      .map((x) => x.amount),
  );

// ---- RAID ----

const OPEN_RISK = ["Open", "Monitoring"];
const OPEN_ISSUE = ["Open", "In Progress"];
const exposure = (r: { likelihood: number; impact: number }) => r.likelihood * r.impact;
export const crStatusText = (s: string) =>
  s === "approved" ? "Approved" : s === "rejected" ? "Rejected" : "Pending Approval";

/** Open risks (high = probability × impact ≥ 15), open / escalated issues, submitted CRs. */
export function raidOf(projectId: string) {
  const risks = W.risks.filter(
    (r) => r.projectId === projectId && !r.inactive && OPEN_RISK.includes(r.status),
  );
  const issues = W.issues.filter((i) => i.projectId === projectId && OPEN_ISSUE.includes(i.status));
  const crs = W.changeRequests.filter((c) => c.projectId === projectId && c.status !== "draft");
  const crCount = (text: string) => crs.filter((c) => crStatusText(c.status) === text).length;
  return {
    openRisks: risks.length,
    highRisks: risks.filter((r) => exposure(r) >= 15).length,
    openIssues: issues.length,
    escalatedIssues: issues.filter((i) => i.escalated).length,
    crPending: crCount("Pending Approval"),
    crApproved: crCount("Approved"),
    crRejected: crCount("Rejected"),
  };
}

const OWNER_ONLY: RoleKey[] = ["department_leader", "sales_director"];
const UNSCOPED: RoleKey[] = [
  "admin",
  "pmo",
  "portfolio_manager",
  "executive_director",
  "finance_team",
];

/** The register's access rule: owner-only roles see their own items, the rest their projects'. */
function canSeeItem(s: Session, projectId: string, raisedById: string, ownerId: string) {
  if (OWNER_ONLY.includes(s.role)) return ownerId === s.employeeId;
  const mine = raisedById === s.employeeId || ownerId === s.employeeId;
  if (s.role === "project_resource") return mine;
  return UNSCOPED.includes(s.role) || mine || canSeeProject(s, projectId);
}

const projectText = (id: string): NamedRef => {
  const p = project(id);
  return { id, name: p ? projectLabel(p) : "" };
};
const newest = (a: { id: string }, b: { id: string }) => Number(b.id) - Number(a.id);

/** Submitted change requests, open risks (highest exposure first) and open issues on the projects. */
export function registersOf(ids: Set<string>, s: Session) {
  const changeRequests: ClientChangeRequest[] = W.changeRequests
    .filter((c) => ids.has(c.projectId) && c.status !== "draft")
    .map((c) => ({
      id: c.id,
      ref: c.ref,
      name: c.title,
      project: projectText(c.projectId),
      status: crStatusText(c.status),
      date: c.raisedOn,
      costImpact: c.impact.cost,
    }))
    .sort(newest);
  const risks: ClientRisk[] = W.risks
    .filter((r) => ids.has(r.projectId) && !r.inactive && OPEN_RISK.includes(r.status))
    .filter((r) => canSeeItem(s, r.projectId, r.raisedById, r.ownerId))
    .map((r) => ({
      id: r.id,
      ref: r.ref,
      description: r.description,
      project: projectText(r.projectId),
      status: r.status,
      exposure: exposure(r),
      high: exposure(r) >= 15,
      owner: personRef(r.ownerId).name,
    }))
    .sort((a, b) => b.exposure - a.exposure || newest(a, b));
  const issues: ClientIssue[] = W.issues
    .filter((i) => ids.has(i.projectId) && OPEN_ISSUE.includes(i.status))
    .filter((i) => canSeeItem(s, i.projectId, i.raisedById, i.ownerId))
    .map((i) => ({
      id: i.id,
      ref: i.ref,
      description: i.description,
      project: projectText(i.projectId),
      status: i.status,
      severity: i.severity,
      escalated: i.escalated,
      targetDate: i.target,
      owner: personRef(i.ownerId).name,
      businessImpact: i.businessImpact,
    }))
    .sort(newest);
  return { changeRequests, risks, issues };
}

// ---- Client rows ----

export type ClientProject = ClientProjectRow & { billingGap: number | null; unbilled: number };

/** A project row with billing to date, sales order backlog and RAID counts (Clients, Exceptions). */
export function clientProject(p: Project, f: Filters): ClientProject {
  const b = billingOf(p);
  return {
    ...projectRow(p, f),
    ...raidOf(p.id),
    accountManager: personRef(p.amId),
    invoiced: b.invoiced,
    outstanding: b.outstanding,
    overdue: b.overdue,
    overdueCount: b.overdueCount,
    maxDaysOverdue: b.maxDaysOverdue,
    billingRag: b.billingRag,
    billingGap: b.billingGap,
    unbilled: b.unbilled,
    backlog: backlogOf(p.id),
  };
}

const CLIENT_SUMS = [
  "invoiced",
  "outstanding",
  "overdue",
  "overdueCount",
  "backlog",
  "openRisks",
  "highRisks",
  "openIssues",
  "escalatedIssues",
  "crPending",
  "crApproved",
  "crRejected",
] as const;

/** Rollup + billing / backlog / RAID sums and the budget-weighted completion %. */
export function aggregateClient(rows: ClientProject[]) {
  const weight = sum(rows.map((r) => r.approvedBudget));
  const weighted = sum(rows.map((r) => r.percentComplete * r.approvedBudget));
  const plain = sum(rows.map((r) => r.percentComplete));
  const sums = Object.fromEntries(
    CLIENT_SUMS.map((k) => [k, sum(rows.map((r) => r[k]))]),
  ) as Record<(typeof CLIENT_SUMS)[number], number>;
  return {
    ...aggregate(rows),
    ...sums,
    completionPct: rows.length
      ? Math.round((weight > 0 ? weighted / weight : plain / rows.length) * 10) / 10
      : null,
  };
}
