// Insight pages (Executive, Financial Performance, Customers & Sales, Delivery Control, People):
// the GET_EXEC_* / GET_FIN_* / client / delivery actions of backend/API/exec_utils.js, answered from
// the demo world. Building blocks: insights-core (filters, project rows, rollups, billing, RAID),
// insights-gl (company ledger and budget), insights-people (utilisation, compliance).
import type {
  ClientDetail,
  ClientsData,
  ExceptionsData,
  ExecCompliance,
  ExecCustomerDomains,
  ExecDepartments,
  ExecLoggedTime,
  ExecOverview,
  ExecRollupNode,
  ExecUtilisation,
  TimeStatus,
} from "@/lib/data-api";
import {
  STATUS,
  W,
  customer,
  managedDepartments,
  project,
  projectLabel,
  type Session,
} from "../world";
import {
  CURRENCY,
  DIMS,
  aggregate,
  aggregateClient,
  byRevenueThenName,
  byRiskThenVariance,
  clientProject,
  deviationOf,
  groupBy,
  monthlyRevenueVsPlan,
  overdueInvoices,
  parseFilters,
  pct,
  periodOf,
  projectRow,
  registersOf,
  rollup,
  selectProjects,
  sum,
  varPct,
  type ClientProject,
  type Filters,
} from "./insights-core";
import { completedThisYear, delivery } from "./insights-delivery";
import { finance, glScope, unlinkedOf } from "./insights-finance";
import { finishPnl, glLines, pnlOf } from "./insights-gl";
import {
  adminLabel,
  compliance,
  departmentRows,
  emptyBreakdown,
  personUtil,
  resourcesFor,
  sumCompliance,
  sumUtil,
  utilisation,
} from "./insights-people";
import { fail, ok, type HandlerMap, type Req } from "./types";
import { revenueRag } from "../world/metrics";

const CLOSED: number[] = [STATUS.CLOSED, STATUS.CONDITIONALLY_CLOSED];

// ---- Portfolio scorecard, domains, departments ----

function overview(f: Filters): ExecOverview {
  const projects = selectProjects(f);
  const rows = projects.map((p) => projectRow(p, f));
  const lines = glLines(glScope(f));
  const totals = finishPnl(pnlOf(lines));
  const people = resourcesFor(f);
  const util = utilisation(f, people);
  const comp = compliance(f, people);
  const u = sumUtil(util);
  const c = sumCompliance(comp.people);
  const revenue = sum(rows.map((r) => r.revenue));
  const plan = sum(rows.map((r) => r.plan));
  const atRisk = rows
    // Finished projects no longer need attention
    .filter((r) => (r.overallRag === "R" || r.overallRag === "A") && r.status.id !== "1" && r.status.id !== "23")
    .sort(byRiskThenVariance);
  const budget = sum(rows.map((r) => r.approvedBudget));
  const spent = sum(rows.map((r) => r.actualBudget + r.committedBudget));
  return {
    period: periodOf(f),
    kpis: {
      budget,
      budgetSpent: spent,
      budgetUsedPct: pct(spent, budget),
      overBudgetProjects: rows.filter((r) => (r.consumedPct ?? 0) > 100).length,
      revenue: totals.revenue,
      cogs: totals.cogs,
      grossProfit: totals.grossProfit,
      gpPct: totals.gpPct,
      net: totals.net,
      projectRevenue: revenue,
      unlinkedRevenue: unlinkedOf(f).total,
      revenuePlan: plan,
      revenueVarPct: varPct(revenue, plan),
      revenueRag: revenueRag(varPct(revenue, plan)),
      projectCount: rows.length,
      activeProjects: projects.filter((p) => !CLOSED.includes(p.statusId)).length,
      atRiskProjects: atRisk.length,
      utilisationPct: u.utilisationPct,
      utilisationRag: u.rag,
      compliancePct: c.compliancePct,
      complianceRag: c.rag,
    },
    monthly: monthlyRevenueVsPlan(f.months, projects).map((m) => {
      const g = finishPnl(pnlOf(lines.filter((l) => l.month === m.month)));
      return { ...m, glRevenue: g.revenue, grossProfit: g.grossProfit, gpPct: g.gpPct };
    }),
    health: {
      G: rows.filter((r) => r.overallRag === "G").length,
      A: rows.filter((r) => r.overallRag === "A").length,
      R: rows.filter((r) => r.overallRag === "R").length,
    },
    departments: departmentRows(rows, util, comp.people),
    atRisk: atRisk.slice(0, 10),
    currency: CURRENCY,
    truncated: false,
  };
}

/** Domain → sub-domain → customer → projects, with income invoiced without a project added in. */
function customerDomains(f: Filters): ExecCustomerDomains {
  const rows = selectProjects(f)
    .filter((p) => p.customerId)
    .map((p) => projectRow(p, f));
  const domains = rollup(rows, [DIMS.domain, DIMS.subDomain, DIMS.customer], true);
  const unlinked = unlinkedOf(f);
  const node = (list: ExecRollupNode[], ref: { id: string; name: string }, leaf: boolean) => {
    let n = list.find((x) => x.id === ref.id);
    if (!n)
      list.push(
        (n = { ...ref, ...aggregate([]), ...(leaf ? { projects: [] } : { children: [] }) }),
      );
    return n;
  };
  for (const c of unlinked.customers) {
    const d = node(domains, c.domain, false);
    const s = node(d.children!, c.subDomain, false);
    const cust = node(s.children!, { id: c.id, name: c.name }, true);
    [d, s, cust].forEach((n) => (n.unlinkedRevenue = (n.unlinkedRevenue ?? 0) + c.amount));
  }
  const sortTree = (list: ExecRollupNode[]) => {
    list.forEach((n) => {
      n.unlinkedRevenue ??= 0;
      if (n.children) sortTree(n.children);
    });
    list.sort(
      (a, b) =>
        b.revenue + b.unlinkedRevenue! - (a.revenue + a.unlinkedRevenue!) ||
        a.name.localeCompare(b.name),
    );
  };
  sortTree(domains);
  return {
    period: periodOf(f),
    totals: { ...aggregate(rows), unlinkedRevenue: unlinked.total },
    domains,
    currency: CURRENCY,
    truncated: false,
  };
}

function departments(f: Filters): ExecDepartments {
  const projects = selectProjects(f);
  const rows = projects.map((p) => projectRow(p, f));
  const util = utilisation(f, resourcesFor(f));
  const comp = compliance(f, resourcesFor(f));
  const onTime = completedThisYear(f).departments;
  const list = departmentRows(rows, util, comp.people).map((d) => {
    const o = onTime.find((x) => x.id === d.id);
    return { ...d, completedThisYear: o?.completed ?? 0, onTimePct: o?.onTimePct ?? null };
  });
  const id = f.departments[0];
  return {
    period: periodOf(f),
    departments: list,
    currency: CURRENCY,
    truncated: false,
    ...(id && {
      department: list.find((d) => d.id === id) ?? null,
      projects: rows.sort(byRiskThenVariance),
      monthly: monthlyRevenueVsPlan(f.months, projects),
      people: util.map(personUtil).sort((a, b) => b.utilisationPct - a.utilisationPct),
      compliance: comp.people
        .map((p) => p.row)
        .sort((a, b) => (a.compliancePct ?? 0) - (b.compliancePct ?? 0)),
    }),
  };
}

// ---- People ----

/** Department leaders only see their managed departments (the requested one if it is theirs). */
function peopleFilters(req: Req): Filters {
  const f = parseFilters(req.params);
  if (req.session.role === "department_leader") {
    const managed = managedDepartments(req.session.employeeId);
    if (!managed.includes(f.departments[0])) f.departments = managed;
  }
  return f;
}

function utilisationPage(f: Filters): ExecUtilisation {
  const byMonth = new Map(f.elapsed.map((m) => [m, emptyBreakdown()]));
  const util = utilisation(f, resourcesFor(f), byMonth);
  const people = util.map(personUtil).sort((a, b) => b.utilisationPct - a.utilisationPct);
  const distribution = { idle: 0, under: 0, optimal: 0, over: 0 };
  people.forEach((p) => (distribution[p.bucket] += 1));
  const trend = f.elapsed.map((month) => {
    const cell = (k: "capacity" | "actual" | "billable" | "project" | "planned") =>
      sum(util.map((p) => p.months.get(month)?.[k] ?? 0));
    const capacity = cell("capacity");
    const [actual, billable, project, planned] = [
      cell("actual"),
      cell("billable"),
      cell("project"),
      cell("planned"),
    ];
    return {
      month,
      capacity,
      actual,
      billable,
      project,
      planned: Math.round(planned),
      utilisationPct: pct(actual, capacity),
      billablePct: pct(billable, capacity),
      nonBillablePct: pct(actual - billable, capacity),
      projectPct: pct(project, capacity),
      plannedPct: pct(planned, capacity),
      breakdown: byMonth.get(month),
    };
  });
  return {
    period: periodOf(f),
    totals: sumUtil(util, true),
    distribution,
    byDepartment: [...groupBy(util, (p) => p.e.departmentId).values()]
      .map((list) => ({ ...personUtil(list[0]).department, ...sumUtil(list, true) }))
      .sort((a, b) => (b.utilisationPct ?? 0) - (a.utilisationPct ?? 0)),
    trend,
    people,
  };
}

/** One person's submitted hours by project › task, pre-sales and admin item (the drill-down). */
function loggedTime(f: Filters, employee: string): ExecLoggedTime {
  const empty = { projects: [], presales: 0, admin: [], total: 0 };
  if (!resourcesFor({ ...f, employee }).length) return empty;
  const tasks = new Map<string, { id: string; name: string; hours: number; billable: number }>();
  const admin = new Map<string, number>();
  let presales = 0;
  for (const l of W.timeLines) {
    if (l.employeeId !== employee || (l.status !== "pending" && l.status !== "approved")) continue;
    const hours = sum(
      Object.entries(l.entries)
        .filter(([d]) => d >= f.start && d <= f.actualEnd)
        .map(([, e]) => e.hours),
    );
    if (!hours) continue;
    if (l.kind === "presales") presales += hours;
    else if (l.kind === "admin") {
      const label = adminLabel(W.adminItems.find((a) => a.id === l.adminItemId));
      admin.set(label, (admin.get(label) ?? 0) + hours);
    } else {
      const t = W.tasks.find((x) => x.id === l.taskId);
      const key = `${l.projectId}|${l.taskId}`;
      const row = tasks.get(key) ?? {
        id: l.taskId ?? "",
        name: t?.name ?? "No task",
        hours: 0,
        billable: 0,
      };
      row.hours += hours;
      row.billable += t?.nonBillable ? 0 : hours;
      tasks.set(key, row);
    }
  }
  const byHours = (a: { hours: number }, b: { hours: number }) => b.hours - a.hours;
  const projects = [...groupBy([...tasks.entries()], ([k]) => k.split("|")[0]).entries()]
    .map(([id, list]) => {
      const rows = list.map(([, r]) => r).sort(byHours);
      const p = project(id);
      return {
        id,
        name: p ? projectLabel(p) : "Project",
        hours: sum(rows.map((r) => r.hours)),
        billable: sum(rows.map((r) => r.billable)),
        tasks: rows,
      };
    })
    .sort(byHours);
  const adminRows = [...admin.entries()].map(([name, hours]) => ({ name, hours })).sort(byHours);
  return {
    projects,
    presales,
    admin: adminRows,
    total: sum(projects.map((p) => p.hours)) + presales + sum(adminRows.map((a) => a.hours)),
  };
}

function compliancePage(f: Filters): ExecCompliance {
  const comp = compliance(f, resourcesFor(f));
  const trend = comp.months.map((month) => {
    const cells = comp.people.flatMap((p) => p.months.get(month) ?? []);
    const counts: Record<TimeStatus, number> = {
      Approved: 0,
      Pending: 0,
      Draft: 0,
      "Not Submitted": 0,
    };
    cells.forEach((c) => (counts[c.status] += 1));
    const submitted = cells.filter((c) => c.submitted > 0);
    return {
      month,
      ...counts,
      compliancePct: pct(counts.Approved + counts.Pending, cells.length),
      submissions: {
        due: cells.length,
        unsubmitted: cells.length - submitted.length,
        late: submitted.filter((c) => c.late).length,
        uncompleted: submitted.filter((c) => c.uncompleted).length,
        complete: submitted.filter((c) => !c.late && !c.uncompleted).length,
      },
    };
  });
  const earliest = W.timeLines.reduce(
    (m, l) => (l.submittedOn && (!m || l.submittedOn < m) ? l.submittedOn : m),
    "",
  );
  return {
    period: periodOf(f),
    months: comp.months,
    totals: sumCompliance(comp.people),
    byDepartment: [...groupBy(comp.people, (p) => p.e.departmentId).values()]
      .map((list) => ({ ...list[0].row.department, ...sumCompliance(list) }))
      .sort((a, b) => (a.compliancePct ?? 0) - (b.compliancePct ?? 0)),
    trend,
    people: comp.people
      .map((p) => p.row)
      .sort(
        (a, b) => (a.compliancePct ?? 0) - (b.compliancePct ?? 0) || a.name.localeCompare(b.name),
      ),
    submissionDates: { recorded: true, from: earliest },
  };
}

// ---- Clients and exceptions (the user's own book for sales directors and account managers) ----

const clientProjects = (f: Filters, s: Session, withInternal = false): ClientProject[] =>
  selectProjects(f, { session: s })
    .filter((p) => withInternal || p.customerId)
    .map((p) => clientProject(p, f));

function clients(f: Filters, s: Session): ClientsData {
  const rows = clientProjects(f, s);
  const list = [...groupBy(rows, (r) => r.customer.id).values()]
    .map((g) => ({
      id: g[0].customer.id,
      name: g[0].customer.name,
      domain: g[0].customer.domain,
      ...aggregateClient(g),
    }))
    .sort(byRevenueThenName);
  return {
    period: periodOf(f),
    totals: { id: "", name: "All clients", clientCount: list.length, ...aggregateClient(rows) },
    clients: list,
    currency: CURRENCY,
    truncated: false,
  };
}

function clientDetail(f: Filters, s: Session, id: string): ClientDetail {
  const fc = { ...f, customer: id };
  const rows = clientProjects(fc, s)
    .map((r) => ({ ...r, ...deviationOf(project(r.id)!) }))
    .sort(byRiskThenVariance);
  const c = rows.length ? customer(id) : undefined;
  const regs = registersOf(new Set(rows.map((r) => r.id)), s);
  return {
    period: periodOf(f),
    client: c
      ? { id, name: c.name, domain: c.domain, subDomain: c.subDomain }
      : { id, name: "", domain: null, subDomain: null },
    summary: { id, name: c?.name ?? "", domain: c?.domain, ...aggregateClient(rows) },
    projects: rows,
    overdueInvoices: overdueInvoices(rows.map((r) => project(r.id)!)),
    registers: {
      changeRequests: regs.changeRequests.slice(0, 100),
      risks: regs.risks.slice(0, 100),
      issues: regs.issues.slice(0, 100),
    },
    currency: CURRENCY,
    truncated: false,
  };
}

function exceptions(f: Filters, s: Session): ExceptionsData {
  const projects = clientProjects(f, s, true).map((r) => ({
    id: r.id,
    ref: r.ref,
    name: r.name,
    status: r.status,
    customer: { id: r.customer.id, name: r.customer.name },
    department: r.department,
    projectManager: r.projectManager,
    accountManager: r.accountManager,
    revenue: r.revenue,
    grossProfit: r.grossProfit,
    gpPct: r.gpPct,
    consumedPct: r.consumedPct,
    budget: r.approvedBudget,
    budgetVariance:
      r.approvedBudget > 0 ? r.actualBudget + r.committedBudget - r.approvedBudget : null,
    correctiveAction: project(r.id)?.correctiveAction ?? "",
    overdue: r.overdue,
    maxDaysOverdue: r.maxDaysOverdue,
    billingGap: r.billingGap,
    unbilled: r.unbilled,
    revenueRag: r.revenueRag,
    budgetRag: r.budgetRag,
    scheduleRag: r.scheduleRag,
    billingRag: r.billingRag,
    overallRag: r.overallRag,
    openIssues: r.openIssues,
    escalatedIssues: r.escalatedIssues,
    highRisks: r.highRisks,
    flags: {
      overBudget: (r.consumedPct ?? 0) > 100,
      negativeMargin: r.revenue > 0 && r.grossProfit < 0,
      billedAhead: (r.billingGap ?? 0) > 0,
      overdue90: r.maxDaysOverdue > 90,
      unbilled: r.unbilled > 0,
    },
  }));
  return { period: periodOf(f), overdueDays: 90, projects, currency: CURRENCY, truncated: false };
}

const F = (req: Req) => parseFilters(req.params);

export const insights: HandlerMap = {
  ...delivery,
  ...finance,
  GET_EXEC_OVERVIEW: (req) => ok(overview(F(req)) satisfies ExecOverview),
  GET_EXEC_CUSTOMER_DOMAINS: (req) => ok(customerDomains(F(req)) satisfies ExecCustomerDomains),
  GET_EXEC_DEPARTMENTS: (req) => ok(departments(F(req)) satisfies ExecDepartments),
  GET_EXEC_UTILISATION: (req) => ok(utilisationPage(peopleFilters(req)) satisfies ExecUtilisation),
  GET_EXEC_LOGGED_TIME: (req) =>
    req.params.employee
      ? ok(loggedTime(peopleFilters(req), req.params.employee) satisfies ExecLoggedTime)
      : fail("An employee is required"),
  GET_EXEC_TIMESHEET_COMPLIANCE: (req) => ok(compliancePage(F(req)) satisfies ExecCompliance),
  GET_CLIENTS: (req) => ok(clients(F(req), req.session) satisfies ClientsData),
  GET_CLIENT_DETAIL: (req) =>
    req.params.id
      ? ok(clientDetail(F(req), req.session, req.params.id) satisfies ClientDetail)
      : fail("A client id is required."),
  GET_EXCEPTIONS: (req) => ok(exceptions(F(req), req.session) satisfies ExceptionsData),
};
