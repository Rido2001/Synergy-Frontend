// Financial Performance pages: Budget vs Actual, P&L & Revenue (+ its posting lines), Project
// Financial Health, Revenue & Billing, Receivables, Data Quality, Closure Forecast and Backlog.
import type {
  BacklogData,
  BudgetDepartmentRow,
  BudgetSection,
  BudgetVariance,
  DataQuality,
  ExecFinancials,
  ExecGlLine,
  ExecGlLines,
  ExecPnlSection,
  FinBudgetVsActual,
  FinClosureForecast,
  FinClosureRow,
  FinProjectHealth,
  FinRevenueBilling,
  PnlAccountType,
  ReceivablesData,
} from "@/lib/data-api";
import { TODAY, daysBetween, monthKey, monthsBetween } from "../clock";
import {
  ACTIVE_STATUSES,
  STATUS,
  W,
  personRef,
  subsidiaryRef,
  statusRef,
  type Invoice,
  type Project,
} from "../world";
import { daysOverdue, invoicesOf, isOverdue, openAmount } from "../world/metrics";
import {
  CURRENCY,
  CURRENT,
  LAST_CLOSED,
  billingOf,
  byRiskThenVariance,
  clientRef,
  customerOf,
  isClosedMonth,
  monthlyRevenueVsPlan,
  overdueInvoices,
  parseFilters,
  pct,
  periodOf,
  projectFiltered,
  projectRef,
  projectRow,
  rollup,
  DIMS,
  selectProjects,
  sum,
  varPct,
  type Filters,
} from "./insights-core";
import {
  BUDGET_CATEGORY,
  FISCAL_YEAR,
  MIGRATION_ACCOUNTS,
  accountOf,
  addPnl,
  departmentGroup,
  emptyPnl,
  finishPnl,
  glLines,
  ledger,
  pnlOf,
  unlinkedRevenue,
  type GlLine,
  type GlScope,
  type Pnl,
} from "./insights-gl";
import { compliance, departmentRows, resourcesFor } from "./insights-people";
import { fail, ok, type Envelope, type Req } from "./types";

const PNL_TYPES: PnlAccountType[] = ["Income", "COGS", "Expense", "OthIncome", "OthExpense"];
const PNL_LABEL: Record<PnlAccountType, string> = {
  Income: "Revenue",
  COGS: "Cost of Sales",
  Expense: "Operating Expenses",
  OthIncome: "Other Income",
  OthExpense: "Other Expenses",
};
const COST_TYPES: PnlAccountType[] = ["COGS", "Expense", "OthExpense"];

/** The GL scope of the filters: a project-level filter keeps the lines of the period's projects. */
export const glScope = (f: Filters, from = f.from, to = f.to): GlScope => ({
  from,
  to,
  subsidiary: f.subsidiary,
  departments: f.departments,
  projectIds: projectFiltered(f) ? new Set(selectProjects(f).map((p) => p.id)) : null,
});

export const unlinkedOf = (f: Filters) =>
  f.project || f.employee || f.accountManager
    ? { customers: [], total: 0 }
    : unlinkedRevenue({ ...glScope(f), projectIds: null, customer: f.customer });

// ---- Budget vs actual ----

/** Actual against budget, positive = favourable; flagged at ≥5% and ≥100,000. */
function variance(type: PnlAccountType, budget: number, actual: number): BudgetVariance {
  const raw = actual - budget;
  const fav = COST_TYPES.includes(type) ? -raw : raw;
  const variancePct = budget ? Math.round((fav / Math.abs(budget)) * 1000) / 10 : null;
  const flagged = Math.abs(raw) >= 100_000 && (variancePct == null || Math.abs(variancePct) >= 5);
  return { variance: fav, variancePct, flag: flagged ? (fav < 0 ? "R" : "G") : null };
}

function budgetVsActual(params: Record<string, string>): FinBudgetVsActual {
  let f = parseFilters(params);
  // No period chosen: end at the last closed period
  if (params.toClosed === "T" && !isClosedMonth(f.to)) {
    const last = f.months.filter(isClosedMonth).pop();
    if (last) f = parseFilters({ ...params, to: last });
  }
  const fy = f.to.startsWith(FISCAL_YEAR.from.slice(0, 4))
    ? FISCAL_YEAR
    : {
        name: `FY ${f.to.slice(0, 4)}`,
        from: `${f.to.slice(0, 4)}-01`,
        to: `${f.to.slice(0, 4)}-12`,
      };
  const hasBudget = fy === FISCAL_YEAR;
  const inScope = (l: { subsidiary: string; department: string }) =>
    (!f.subsidiary || l.subsidiary === f.subsidiary) &&
    (!f.departments.length || f.departments.includes(l.department));
  const budget = hasBudget ? ledger().budget.filter(inScope) : [];
  const actual = glLines({
    from: fy.from,
    to: fy.to,
    subsidiary: f.subsidiary,
    departments: f.departments,
  });
  const inPeriod = (m: string) => m >= f.from && m <= f.to;
  const fyMonths = monthsBetween(fy.from, fy.to);

  const monthly = fyMonths.map((m) => {
    const b = pnlOf(budget.filter((x) => x.month === m));
    const a = pnlOf(actual.filter((x) => x.month === m));
    return { month: m, budget: b, actual: a };
  });
  const outlook = emptyPnl();
  const fyBudget = emptyPnl();
  for (const m of monthly)
    (Object.keys(outlook) as (keyof Pnl)[]).forEach((k) => {
      outlook[k] += isClosedMonth(m.month) ? m.actual[k] : m.budget[k];
      fyBudget[k] += m.budget[k];
    });

  const periodActual = glLines({
    from: f.from,
    to: f.to,
    subsidiary: f.subsidiary,
    departments: f.departments,
  });
  const periodBudget = budget.filter((b) => inPeriod(b.month));
  const accounts = new Map<string, { budget: number; actual: number }>();
  const accountRow = (id: string) =>
    accounts.get(id) ?? accounts.set(id, { budget: 0, actual: 0 }).get(id)!;
  periodBudget.forEach((b) => (accountRow(b.account).budget += b.amount));
  periodActual.forEach((l) => (accountRow(l.account).actual += l.amount));
  const sections: BudgetSection[] = PNL_TYPES.map((type) => {
    const rows = [...accounts.entries()]
      .filter(([id]) => accountOf(id).type === type)
      .map(([id, v]) => ({
        id,
        name: accountOf(id).name,
        ...v,
        migration: MIGRATION_ACCOUNTS.includes(id),
        ...variance(type, v.budget, v.actual),
      }))
      .sort((a, b) => Math.abs(b.actual - b.budget) - Math.abs(a.actual - a.budget));
    const b = sum(rows.map((r) => r.budget));
    const a = sum(rows.map((r) => r.actual));
    return {
      type,
      label: PNL_LABEL[type],
      budget: b,
      actual: a,
      accounts: rows,
      ...variance(type, b, a),
    };
  }).filter((s) => s.accounts.length);

  const depts = new Map<string, { id: string; name: string; budget: Pnl; actual: Pnl }>();
  const dept = (id: string) => {
    const g = departmentGroup(id);
    return (
      depts.get(g.key) ??
      depts
        .set(g.key, { id: g.id, name: g.name, budget: emptyPnl(), actual: emptyPnl() })
        .get(g.key)!
    );
  };
  periodBudget.forEach((b) => addPnl(dept(b.department).budget, b.account, b.amount));
  periodActual.forEach((l) => addPnl(dept(l.department).actual, l.account, l.amount));
  const byDepartment: BudgetDepartmentRow[] = [...depts.values()]
    .map((d) => {
      const [b, a] = [finishPnl(d.budget), finishPnl(d.actual)];
      return {
        id: d.id,
        name: d.name,
        budget: b,
        actual: a,
        revenue: variance("Income", b.revenue, a.revenue),
        cost: variance("COGS", b.cogs + b.opex, a.cogs + a.opex),
        net: variance("Income", b.net, a.net),
      };
    })
    .sort((x, y) => y.budget.revenue - x.budget.revenue || y.actual.revenue - x.actual.revenue);

  const [tb, ta] = [finishPnl(pnlOf(periodBudget)), finishPnl(pnlOf(periodActual))];
  return {
    period: periodOf(f),
    fiscalYear: { ...fy, actualThrough: fyMonths.filter(isClosedMonth).pop() ?? "" },
    preliminaryMonths: f.months.filter((m) => m <= CURRENT && !isClosedMonth(m)),
    categories: hasBudget ? [BUDGET_CATEGORY] : [],
    category: hasBudget ? BUDGET_CATEGORY.id : "",
    threshold: { pct: 5, amount: 100_000 },
    totals: {
      budget: tb,
      actual: ta,
      revenue: variance("Income", tb.revenue, ta.revenue),
      grossProfit: variance("Income", tb.grossProfit, ta.grossProfit),
      opex: variance("Expense", tb.opex, ta.opex),
      net: variance("Income", tb.net, ta.net),
    },
    outlook: { budget: finishPnl(fyBudget), forecast: finishPnl(outlook) },
    monthly: monthly.map((m) => ({
      month: m.month,
      budget: finishPnl(m.budget),
      actual: m.month <= CURRENT ? finishPnl(m.actual) : null,
      past: m.month < CURRENT,
      closed: isClosedMonth(m.month),
    })),
    byDepartment,
    sections,
    currency: CURRENCY,
    truncated: false,
  };
}

// ---- P&L & revenue ----

function financials(f: Filters): ExecFinancials {
  const scope = glScope(f);
  const lines = glLines(scope);
  const sectionMap = new Map<PnlAccountType, ExecPnlSection>();
  const trend = new Map(f.months.map((m) => [m, emptyPnl()]));
  for (const l of lines) {
    const type = accountOf(l.account).type;
    trend.get(l.month) && addPnl(trend.get(l.month)!, l.account, l.amount);
    const s =
      sectionMap.get(type) ??
      sectionMap
        .set(type, { type, label: PNL_LABEL[type], total: 0, byMonth: {}, accounts: [] })
        .get(type)!;
    s.total += l.amount;
    s.byMonth[l.month] = (s.byMonth[l.month] ?? 0) + l.amount;
    let a = s.accounts.find((x) => x.id === l.account);
    if (!a)
      s.accounts.push(
        (a = { id: l.account, name: accountOf(l.account).name, total: 0, byMonth: {} }),
      );
    a.total += l.amount;
    a.byMonth[l.month] = (a.byMonth[l.month] ?? 0) + l.amount;
  }
  const sections = PNL_TYPES.flatMap((t) => sectionMap.get(t) ?? []);
  sections.forEach((s) => s.accounts.sort((a, b) => Math.abs(b.total) - Math.abs(a.total)));

  const depts = new Map<string, { id: string; name: string; pnl: Pnl }>();
  for (const l of lines) {
    const g = departmentGroup(l.department);
    const d =
      depts.get(g.key) ?? depts.set(g.key, { id: g.id, name: g.name, pnl: emptyPnl() }).get(g.key)!;
    addPnl(d.pnl, l.account, l.amount);
  }
  const projects = selectProjects(f);
  const rows = projects.map((p) => projectRow(p, f));
  const unlinked = unlinkedOf(f);
  return {
    period: periodOf(f),
    scopedToProjects: !!scope.projectIds,
    pnl: { sections, totals: finishPnl(pnlOf(lines)) },
    trend: f.months.map((m) => ({ month: m, ...finishPnl(trend.get(m)!) })),
    byDepartment: [...depts.values()]
      .map((d) => ({ id: d.id, name: d.name, ...finishPnl(d.pnl) }))
      .sort((a, b) => b.revenue - a.revenue),
    revenueVsPlan: departmentRows(rows, null, null).map((d) => ({
      id: d.id,
      name: d.name,
      revenue: d.revenue,
      plan: d.plan,
      revenueVarPct: d.revenueVarPct,
      revenueRag: d.revenueRag,
    })),
    revenueVsPlanByMonth: [...new Set(projects.flatMap((p) => p.departmentIds))].map((id) => {
      const mine = projects.filter((p) => p.departmentIds.includes(id));
      return {
        ...departmentGroup(id),
        id,
        name: departmentGroup(id).name,
        months: monthlyRevenueVsPlan(f.months, mine).map((m) => ({
          month: m.month,
          revenue: m.revenue,
          plan: m.plan,
        })),
      };
    }),
    byCustomer: rollup(
      rows.filter((r) => r.customer.id),
      [DIMS.customer],
    )
      .filter((c) => c.revenue || c.cogs)
      .sort((a, b) => b.grossProfit - a.grossProfit)
      .slice(0, 10),
    unlinked: {
      total: unlinked.total,
      customers: unlinked.customers.slice(0, 15),
      customerCount: unlinked.customers.length,
    },
    currency: CURRENCY,
    truncated: false,
  };
}

/** Posting lines behind a P&L cell: account type and/or account, month, department, entity. */
function glLinesOf(params: Record<string, string>): Envelope {
  const f = parseFilters(params);
  const type = PNL_TYPES.find((t) => t === params.accttype);
  if (!type && !params.account) return fail("An account type or account is required.");
  const month = /^\d{4}-\d{2}$/.test(params.month ?? "") ? params.month : "";
  const unlinked = params.unlinked === "T";
  const scope = glScope(f, month || f.from, month || f.to);
  if (params.lineDepartment) scope.departments = [params.lineDepartment];
  if (unlinked) scope.projectIds = null;
  if (params.entity && !unlinked) scope.projectIds = new Set([params.entity]);
  const rows = glLines(scope)
    .filter(
      (l) =>
        (!type || accountOf(l.account).type === type) &&
        (!params.account || l.account === params.account) &&
        (!unlinked ||
          (!l.projectId &&
            !MIGRATION_ACCOUNTS.includes(l.account) &&
            (!params.entity || l.customerId === params.entity))),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id));
  const toRow = (l: GlLine): ExecGlLine => ({
    id: l.id,
    ref: l.ref,
    type: l.type,
    date: l.date,
    account: accountOf(l.account).name,
    entity: l.entity,
    department: l.department ? (W.departments.find((d) => d.id === l.department)?.name ?? "") : "",
    memo: l.memo,
    amount: l.amount,
  });
  return ok({
    rows: rows.slice(0, 100).map(toRow),
    count: rows.length,
    truncated: rows.length > 100,
  } satisfies ExecGlLines);
}

// ---- Project billing, AR ----

const AGING = [
  { key: "current", label: "Not yet due", min: 0, max: 0 },
  { key: "d30", label: "1–30 days", min: 1, max: 30 },
  { key: "d60", label: "31–60 days", min: 31, max: 60 },
  { key: "d90", label: "61–90 days", min: 61, max: 90 },
  { key: "d90plus", label: "90+ days", min: 91, max: Infinity },
];
const agingOf = (invoices: Invoice[]) =>
  AGING.map((b) =>
    sum(
      invoices
        .filter((i) => openAmount(i) > 0 && daysOverdue(i) >= b.min && daysOverdue(i) <= b.max)
        .map(openAmount),
    ),
  );

/** Invoiced (net / gross), collected and count per invoice month, for the period's months. */
function invoiceMonths(f: Filters, invoices: Invoice[]) {
  return f.months.map((month) => {
    const mine = invoices.filter((i) => monthKey(i.date) === month);
    const gross = sum(mine.map((i) => i.amount + i.tax));
    const collected = sum(mine.map((i) => i.paid));
    return {
      month,
      invoiced: sum(mine.map((i) => i.amount)),
      invoicedGross: gross,
      collected,
      collectedPct: pct(collected, gross),
      invoiceCount: mine.length,
    };
  });
}

function projectHealth(f: Filters): FinProjectHealth {
  const projects = selectProjects(f)
    .map((p) => {
      const row = projectRow(p, f);
      const b = billingOf(p);
      return {
        ...row,
        ...b,
        accountManager: personRef(p.amId),
      };
    })
    .sort(byRiskThenVariance);
  return {
    period: periodOf(f),
    asOf: TODAY,
    projects,
    goLive: "",
    currency: CURRENCY,
    truncated: false,
  };
}

function revenueBilling(f: Filters): FinRevenueBilling {
  const ar = selectProjects(f, { anyDate: true });
  const invoices = ar.flatMap(invoicesOf);
  const byMonth = invoiceMonths(f, invoices);
  const monthly = monthlyRevenueVsPlan(f.months, selectProjects(f));
  const trend = monthly.map((m, i) => ({ ...byMonth[i], revenue: m.revenue, plan: m.plan }));
  const overdue = invoices.filter(isOverdue);
  const [revenue, plan] = [sum(trend.map((t) => t.revenue)), sum(trend.map((t) => t.plan))];
  const gross = sum(trend.map((t) => t.invoicedGross));
  const collected = sum(trend.map((t) => t.collected));
  const customers = [...new Set(overdue.map((i) => i.customerId))].map((id) => {
    const mine = ar.filter((p) => p.customerId === id);
    const inv = mine.flatMap(invoicesOf);
    return {
      id,
      name: customerOf(mine[0]).name,
      overdue: sum(inv.filter(isOverdue).map(openAmount)),
      outstanding: sum(inv.map(openAmount)),
      projects: mine.filter((p) => invoicesOf(p).some(isOverdue)).length,
    };
  });
  const aging = agingOf(invoices);
  return {
    period: periodOf(f),
    asOf: TODAY,
    totals: {
      revenue,
      plan,
      revenueVarPct: varPct(revenue, plan),
      revenueRag:
        varPct(revenue, plan) == null
          ? null
          : varPct(revenue, plan)! >= -5
            ? "G"
            : varPct(revenue, plan)! >= -15
              ? "A"
              : "R",
      invoiced: sum(trend.map((t) => t.invoiced)),
      invoiceCount: sum(trend.map((t) => t.invoiceCount)),
      collected,
      collectedPct: pct(collected, gross),
      outstanding: sum(invoices.map(openAmount)),
      overdue: sum(overdue.map(openAmount)),
      overdueCount: overdue.length,
    },
    trend,
    aging: AGING.map((b, i) => ({ key: b.key, label: b.label, amount: aging[i] })),
    overdueInvoices: overdueInvoices(ar),
    topCustomers: customers.sort((a, b) => b.overdue - a.overdue).slice(0, 10),
    currency: CURRENCY,
    truncated: false,
  };
}

function receivables(f: Filters, req: Req): ReceivablesData {
  const projects = selectProjects(f, { anyDate: true, session: req.session });
  const invoices = projects.flatMap(invoicesOf);
  const monthly = invoiceMonths(f, invoices);
  const outstanding = sum(invoices.map(openAmount));
  // DSO: open AR ÷ gross invoiced in the last three complete months × their days
  const recent = monthsBetween("2026-08", LAST_CLOSED);
  const recentGross = sum(
    invoices.filter((i) => recent.includes(monthKey(i.date))).map((i) => i.amount + i.tax),
  );
  const recentDays = daysBetween(`${recent[0]}-01`, `${CURRENT}-01`);
  const customers = [...new Set(projects.map((p) => p.customerId ?? ""))]
    .map((id) => {
      const mine = invoices.filter((i) => i.customerId === id);
      const aging = agingOf(mine);
      const overdue = mine.filter(isOverdue);
      return {
        id,
        name: customerOf(projects.find((p) => (p.customerId ?? "") === id)!).name,
        outstanding: sum(mine.map(openAmount)),
        overdue: sum(overdue.map(openAmount)),
        overdueCount: overdue.length,
        maxDaysOverdue: Math.max(0, ...overdue.map(daysOverdue)),
        over90: aging[4],
        highRisk: aging[4] >= 100_000,
        aging,
      };
    })
    .filter((c) => c.outstanding > 0)
    .sort((a, b) => b.over90 - a.over90 || b.overdue - a.overdue);
  const aging = agingOf(invoices);
  const overdue = invoices.filter(isOverdue);
  return {
    period: periodOf(f),
    asOf: TODAY,
    riskAmount: 100_000,
    totals: {
      outstanding,
      overdue: sum(overdue.map(openAmount)),
      overdueCount: overdue.length,
      over90: aging[4],
      highRiskCustomers: customers.filter((c) => c.highRisk).length,
      dso: recentGross > 0 ? Math.round((outstanding / recentGross) * recentDays) : null,
      invoiceCount: sum(monthly.map((m) => m.invoiceCount)),
      invoicedGross: sum(monthly.map((m) => m.invoicedGross)),
      collected: sum(monthly.map((m) => m.collected)),
    },
    aging: AGING.map((b, i) => ({ key: b.key, label: b.label, amount: aging[i] })),
    unappliedCredits: sum(aging) - outstanding,
    monthly,
    customers,
    overdueInvoices: overdueInvoices(projects, 500),
    overdueProjects: projects
      .map((p) => ({ p, b: billingOf(p) }))
      .filter(({ b }) => b.overdueCount > 0)
      .map(({ p, b }) => ({
        project: projectRef(p),
        customer: clientRef(p),
        projectManager: personRef(p.pmId),
        overdue: b.overdue,
        overdueCount: b.overdueCount,
        maxDaysOverdue: b.maxDaysOverdue,
      }))
      .sort((a, b) => b.overdue - a.overdue),
    currency: CURRENCY,
    truncated: false,
  };
}

// ---- Data quality, closure forecast, backlog ----

function dataQuality(f: Filters): DataQuality {
  const clearing = MIGRATION_ACCOUNTS.map((id) => {
    const lines = ledger().lines.filter((l) => l.account === id);
    // Raw ledger balance, debit-positive: income lines are credits
    const balance = sum(lines.map((l) => l.amount)) * (accountOf(id).type === "Income" ? -1 : 1);
    return { id, name: accountOf(id).name, balance };
  });
  const untagged = [...ledger().untagged].sort((a, b) => b.date.localeCompare(a.date));
  const active = selectProjects(f, { anyDate: true, statuses: ACTIVE_STATUSES });
  const noPlan = active.filter((p) => !p.contract && !p.budget);
  const last = LAST_CLOSED;
  const comp = compliance(
    parseFilters({
      from: last,
      to: last,
      subsidiary: f.subsidiary,
      department: f.departments[0] ?? "",
    }),
    resourcesFor(
      parseFilters({
        from: last,
        to: last,
        subsidiary: f.subsidiary,
        department: f.departments[0] ?? "",
      }),
    ),
  );
  const missing = comp.people
    .filter((p) => p.row.monthsSubmitted < p.row.monthsDue)
    .map((p) => ({ id: p.e.id, name: p.e.name, department: p.row.department }));
  return {
    asOf: TODAY,
    clearing: { accounts: clearing, balance: sum(clearing.map((a) => Math.abs(a.balance))) },
    untaggedInvoices: {
      count: untagged.length,
      total: sum(untagged.map((i) => i.amount)),
      rows: untagged.slice(0, 50),
    },
    projectsWithoutPlan: {
      count: noPlan.length,
      activeCount: active.length,
      rows: noPlan.map((p) => ({
        id: p.id,
        ref: p.ref,
        name: p.name,
        customer: clientRef(p),
        projectManager: personRef(p.pmId),
        startDate: p.start,
      })),
    },
    missingTimesheets: {
      month: last,
      count: missing.length,
      headcount: comp.people.length,
      rows: missing.sort((a, b) => a.name.localeCompare(b.name)),
    },
    currency: CURRENCY,
  };
}

/** Projects in delivery or under conditional closure, when they should close and what is left to
 *  bill. A pending conditional closure counts as conditional (its closure record is conditional). */
function closureForecast(f: Filters): FinClosureForecast {
  const statuses = [
    STATUS.AWARDED,
    STATUS.IN_PROGRESS,
    STATUS.PENDING,
    STATUS.PENDING_CLOSURE,
    STATUS.PMO_REJECTED,
    STATUS.PENDING_CONDITIONAL,
    STATUS.CONDITIONALLY_CLOSED,
  ];
  const projects: FinClosureRow[] = selectProjects(f, { anyDate: true, statuses }).map((p) => {
    const closure = W.closures.find((c) => c.projectId === p.id && c.status !== "rejected");
    const conditional =
      p.statusId === STATUS.CONDITIONALLY_CLOSED ||
      (p.statusId === STATUS.PENDING_CONDITIONAL && closure?.type === "conditional" && !!closure.expiry);
    const stage: FinClosureRow["stage"] = conditional
      ? "conditional"
      : p.statusId === STATUS.PENDING_CLOSURE
        ? "pendingClosure"
        : p.statusId === STATUS.PENDING_CONDITIONAL
          ? "pendingConditional"
          : p.statusId === STATUS.PMO_REJECTED
            ? "rejected"
            : "delivery";
    const expiry = conditional ? (closure?.expiry ?? "") : "";
    const forecastClose = expiry || p.end;
    const b = billingOf(p);
    return {
      ...projectRef(p),
      customer: clientRef(p),
      projectManager: personRef(p.pmId),
      subsidiary: subsidiaryRef(p.subsidiaryId),
      status: statusRef(p),
      stage,
      percentComplete: p.percentComplete,
      endDate: p.end,
      forecastClose,
      daysToClose: daysBetween(TODAY, forecastClose),
      conditionalExpiry: expiry,
      revenuePlanTotal: b.revenuePlanTotal,
      invoiced: b.invoiced,
      toBill: b.toBill,
      unbilled: b.unbilled,
      outstanding: b.outstanding,
      overdue: b.overdue,
      billingRag: b.billingRag,
    };
  });
  return {
    asOf: TODAY,
    projects: projects.sort((a, b) => a.forecastClose.localeCompare(b.forecastClose)),
    currency: CURRENCY,
    truncated: false,
  };
}

function backlog(f: Filters, req: Req): BacklogData {
  const projects = new Map(
    selectProjects(f, { anyDate: true, session: req.session }).map((p) => [p.id, p]),
  );
  const orders = W.salesOrders
    .filter((s) => projects.has(s.projectId))
    .map((s) => {
      const p = projects.get(s.projectId) as Project;
      const splits = s.lines.flatMap((l) => l.splits);
      return {
        id: s.id,
        ref: s.ref,
        date: s.date,
        project: { ...projectRef(p), endDate: p.end },
        customer: clientRef(p),
        accountManager: personRef(p.amId),
        total: sum(s.lines.map((l) => l.amount)),
        backlog: sum(splits.filter((x) => x.status !== "Invoiced").map((x) => x.amount)),
      };
    })
    .filter((o) => o.backlog > 0)
    .sort((a, b) => b.backlog - a.backlog);
  const clients = [...new Set(orders.map((o) => o.customer.id))].map((id) => {
    const mine = orders.filter((o) => o.customer.id === id);
    return {
      id,
      name: mine[0].customer.name,
      backlog: sum(mine.map((o) => o.backlog)),
      orders: mine.length,
      projects: new Set(mine.map((o) => o.project.id)).size,
    };
  });
  const total = sum(orders.map((o) => o.backlog));
  // Coverage of the company revenue budget still to come (org-wide users only)
  const unscoped = [
    "executive_director",
    "finance_team",
    "pmo",
    "portfolio_manager",
    "admin",
  ].includes(req.session.role);
  const remaining = sum(
    ledger()
      .budget.filter((b) => b.month >= CURRENT && accountOf(b.account).type === "Income")
      .map((b) => b.amount),
  );
  return {
    asOf: TODAY,
    totals: { backlog: total, orders: orders.length, clients: clients.length },
    coverage: unscoped
      ? {
          fiscalYear: FISCAL_YEAR.name,
          from: CURRENT,
          to: FISCAL_YEAR.to,
          remainingBudget: remaining,
          coveragePct: pct(total, remaining),
        }
      : null,
    clients: clients.sort((a, b) => b.backlog - a.backlog),
    orders,
    currency: CURRENCY,
  };
}

const F = (req: Req) => parseFilters(req.params);

export const finance = {
  GET_FIN_BUDGET_VS_ACTUAL: (req: Req) =>
    ok(budgetVsActual(req.params) satisfies FinBudgetVsActual),
  GET_EXEC_FINANCIALS: (req: Req) => ok(financials(F(req)) satisfies ExecFinancials),
  GET_EXEC_GL_LINES: (req: Req) => glLinesOf(req.params),
  GET_FIN_PROJECT_HEALTH: (req: Req) => ok(projectHealth(F(req)) satisfies FinProjectHealth),
  GET_FIN_REVENUE_BILLING: (req: Req) => ok(revenueBilling(F(req)) satisfies FinRevenueBilling),
  GET_RECEIVABLES: (req: Req) => ok(receivables(F(req), req) satisfies ReceivablesData),
  GET_FIN_DATA_QUALITY: (req: Req) => ok(dataQuality(F(req)) satisfies DataQuality),
  GET_FIN_CLOSURE_FORECAST: (req: Req) => ok(closureForecast(F(req)) satisfies FinClosureForecast),
  GET_BACKLOG: (req: Req) => ok(backlog(F(req), req) satisfies BacklogData),
};
