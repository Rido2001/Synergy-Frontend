// Delivery control (GET_DELIVERY, GET_ESCALATIONS) and the project scorecard
// (GET_PROJECT_SCORECARD), as of the demo's today.
import type {
  DeliveryCompletedProject,
  DeliveryData,
  DeliveryMilestone,
  DeliveryProjectRow,
  EscalationsData,
  ProjectScorecard,
  ScorecardCheck,
  ScorecardTaskCounts,
} from "@/lib/data-api";
import { TODAY, addDays, daysBetween, maxIso, monthKey, monthsBetween } from "../clock";
import {
  ACTIVE_STATUSES,
  STATUS,
  W,
  canSeeProject,
  departmentRef,
  personRef,
  project,
  statusRef,
  subsidiaryRef,
  type Project,
  type Task,
} from "../world";
import {
  daysOverdue,
  invoicesOf,
  isOverdue,
  openAmount,
  scheduleRag,
  worst,
} from "../world/metrics";
import {
  CURRENCY,
  SNAPSHOT_MONTHS,
  clientRef,
  deviationOf,
  deviationSnapshots,
  invoiceRag,
  monthlyRevenueVsPlan,
  parseFilters,
  pct,
  periodOf,
  projectRef,
  projectRow,
  raidOf,
  registersOf,
  selectProjects,
  sum,
  varPct,
  type Filters,
} from "./insights-core";
import { fail, ok, type Envelope, type Req } from "./types";

const STALE_DAYS = 14;
const UPCOMING_DAYS = 30;
const CLOSED_STATUSES: number[] = [STATUS.CLOSED, STATUS.CONDITIONALLY_CLOSED];

/** Latest progress signal: an activity log entry or a day with hours on the project's timesheets.
 *  A project the world marks stale stopped progressing at its last log entry. */
function lastActivity(p: Project): string {
  let last = W.activity
    .filter((a) => a.projectId === p.id)
    .reduce((m, a) => (a.date > m ? a.date : m), "");
  if (p.stale) return last;
  for (const l of W.timeLines)
    if (l.projectId === p.id)
      for (const [day, e] of Object.entries(l.entries)) if (e.hours > 0 && day > last) last = day;
  return last;
}

function deliveryRow(p: Project): DeliveryProjectRow {
  const last = lastActivity(p);
  const since = last ? daysBetween(last, TODAY) : null;
  const notStarted = p.start > TODAY;
  const raid = raidOf(p.id);
  return {
    ...projectRef(p),
    customer: clientRef(p),
    projectManager: personRef(p.pmId),
    accountManager: personRef(p.amId),
    department: departmentRef(p.departmentIds[0]),
    status: statusRef(p),
    percentComplete: p.percentComplete,
    startDate: p.start,
    endDate: p.end,
    ...deviationOf(p),
    scheduleRag: scheduleRag(p),
    lastActivity: last,
    daysSinceActivity: since,
    notStarted,
    stale: !notStarted && (since == null || since >= STALE_DAYS),
    escalatedIssues: raid.escalatedIssues,
    openIssues: raid.openIssues,
    highRisks: raid.highRisks,
  };
}

const taskStatusText = (t: Task) =>
  t.status === "COMPLETE" ? "Completed" : t.status === "PROGRESS" ? "In Progress" : "Not Started";

/** Milestones: planned = task baseline end; at risk = open and past its date or forecast after
 *  plan; upcoming = open, planned within 30 days. At risk first, then upcoming, open, achieved. */
function milestones(projects: Project[]): DeliveryData["milestones"] {
  const upcomingTo = addDays(TODAY, UPCOMING_DAYS);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const ORDER = { atRisk: 0, upcoming: 1, onTrack: 2, achieved: 3 } as const;
  const rows = W.tasks
    .filter((t) => t.kind === "milestone" && byId.has(t.projectId))
    .map((t): DeliveryMilestone & { state: keyof typeof ORDER } => {
      const p = byId.get(t.projectId) as Project;
      const completed = t.status === "COMPLETE";
      const planned = t.baselineEnd || t.end;
      const actual = completed ? t.actualEnd || t.end : "";
      const forecast = completed ? actual : t.end;
      const deviationDays = daysBetween(planned, forecast);
      const late = !completed && (forecast < TODAY || deviationDays > 0);
      return {
        id: t.id,
        name: t.name,
        project: projectRef(p),
        customer: clientRef(p),
        projectManager: personRef(p.pmId),
        status: taskStatusText(t),
        completed,
        planned,
        forecast,
        actual,
        deviationDays,
        late,
        state: completed
          ? "achieved"
          : late
            ? "atRisk"
            : planned <= upcomingTo
              ? "upcoming"
              : "onTrack",
        onTime: completed ? deviationDays <= 0 : null,
      };
    })
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.planned.localeCompare(b.planned));
  const count = (s: keyof typeof ORDER) => rows.filter((m) => m.state === s).length;
  return {
    rows: rows.slice(0, 300),
    total: rows.length,
    late: count("atRisk"),
    atRisk: count("atRisk"),
    upcoming: count("upcoming"),
    achieved: count("achieved"),
    onTrack: count("onTrack"),
    upcomingDays: UPCOMING_DAYS,
  };
}

/** Projects closed or conditionally closed with an end date this year; on time = forecast end on
 *  or before baseline end. Plus on-time % per department (each of a project's departments). */
export function completedThisYear(f: Filters, req?: Req) {
  const year = TODAY.slice(0, 4);
  const done = selectProjects(
    { ...f, start: `${year}-01-01`, end: `${year}-12-31` },
    { statuses: CLOSED_STATUSES, session: req?.session },
  ).filter((p) => p.end.startsWith(year));
  const completed: DeliveryCompletedProject[] = done
    .map((p) => {
      const d = deviationOf(p);
      return {
        ...projectRef(p),
        customer: clientRef(p),
        projectManager: personRef(p.pmId),
        department: departmentRef(p.departmentIds[0]),
        endDate: p.end,
        baselineEnd: d.baselineEnd,
        deviationDays: d.deviationDays,
        onTime: d.deviationDays <= 0,
      };
    })
    .sort((a, b) => b.endDate.localeCompare(a.endDate));
  const departments = [...new Set(done.flatMap((p) => p.departmentIds))]
    .map((id) => {
      const mine = completed.filter((c) => project(c.id)?.departmentIds.includes(id));
      const onTime = mine.filter((c) => c.onTime).length;
      return {
        ...departmentRef(id),
        completed: mine.length,
        onTime,
        onTimePct: pct(onTime, mine.length),
      };
    })
    .sort((a, b) => b.completed - a.completed);
  return { completed, departments };
}

const activeScope = (req: Req) =>
  selectProjects(parseFilters(req.params), {
    anyDate: true,
    statuses: ACTIVE_STATUSES,
    session: req.session,
  });

function getDelivery(req: Req): DeliveryData {
  const active = activeScope(req);
  const rows = active
    .map(deliveryRow)
    .sort((a, b) => (b.deviationDays ?? 0) - (a.deviationDays ?? 0));
  const done = completedThisYear(parseFilters(req.params), req);
  const ms = milestones(active);
  const raid = active.map((p) => raidOf(p.id));
  const total = (k: "crPending" | "crApproved" | "escalatedIssues") => sum(raid.map((r) => r[k]));
  const trendRows = rows.filter((r) => (r.deviationDays ?? 0) > 0).slice(0, 8);
  return {
    asOf: TODAY,
    staleDays: STALE_DAYS,
    signals: {
      active: rows.length,
      onTrack: rows.filter((r) => r.scheduleRag === "G").length,
      delayed: rows.filter((r) => r.scheduleRag === "A" || r.scheduleRag === "R").length,
      stale: rows.filter((r) => r.stale).length,
      completed: done.completed.length,
      onTimePct: pct(done.completed.filter((c) => c.onTime).length, done.completed.length),
      lateMilestones: ms.late,
      escalatedIssues: total("escalatedIssues"),
      crPending: total("crPending"),
      crApproved: total("crApproved"),
    },
    projects: rows,
    milestones: ms,
    completed: done.completed,
    onTimeDepartments: done.departments,
    deviationTrend: {
      months: SNAPSHOT_MONTHS,
      projects: trendRows.map((r) => ({
        id: r.id,
        ref: r.ref,
        name: r.name,
        deviationDays: r.deviationDays,
        months: deviationSnapshots(project(r.id) as Project),
      })),
    },
  };
}

const SEVERITY: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };

/** Open issues on active projects (escalated first, then severity), high-exposure risks and CRs. */
function getEscalations(req: Req): EscalationsData {
  const active = activeScope(req);
  const regs = registersOf(new Set(active.map((p) => p.id)), req.session);
  const issues = [...regs.issues].sort(
    (a, b) =>
      Number(b.escalated) - Number(a.escalated) ||
      (SEVERITY[a.severity] ?? 9) - (SEVERITY[b.severity] ?? 9),
  );
  const crCounts: Record<string, number> = {};
  regs.changeRequests.forEach((c) => (crCounts[c.status] = (crCounts[c.status] ?? 0) + 1));
  const crProjects = active
    .map((p) => {
      const pending = regs.changeRequests.filter(
        (c) => c.project.id === p.id && c.status === "Pending Approval",
      );
      return {
        project: projectRef(p),
        projectManager: personRef(p.pmId),
        pending: pending.length,
        oldest: pending.reduce((m, c) => (!m || c.date < m ? c.date : m), ""),
      };
    })
    .filter((c) => c.pending > 0)
    .sort((a, b) => b.pending - a.pending || a.oldest.localeCompare(b.oldest));
  return {
    asOf: TODAY,
    counts: {
      escalatedIssues: issues.filter((i) => i.escalated).length,
      openIssues: issues.length,
      highRisks: regs.risks.filter((r) => r.high).length,
      openRisks: regs.risks.length,
      changeRequests: crCounts,
    },
    issues,
    risks: regs.risks,
    changeRequests: regs.changeRequests,
    crProjects,
  };
}

// ---- Project scorecard ----

const emptyCounts = (): ScorecardTaskCounts => ({
  completed: 0,
  inProgress: 0,
  notStarted: 0,
  overdue: 0,
});
const bucketOf = (t: Task): keyof ScorecardTaskCounts =>
  t.status === "COMPLETE"
    ? "completed"
    : t.end < TODAY
      ? "overdue"
      : t.status === "PROGRESS"
        ? "inProgress"
        : "notStarted";
const r1 = (n: number) => Math.round(n * 10) / 10;

function scorecard(p: Project): ProjectScorecard {
  const months = monthsBetween(monthKey(p.start), monthKey(maxIso(p.end, TODAY)));
  const f = parseFilters({ from: months[0], to: months[months.length - 1] });
  f.months = f.elapsed = months; // the whole project life, however long
  const row = projectRow(p, f);
  const monthly = monthlyRevenueVsPlan(months, [p]);

  // Tasks and team: planned hours from the allocations, booked hours from the timesheets
  const leaves = W.tasks.filter((t) => t.projectId === p.id && t.kind === "task");
  const counts = emptyCounts();
  leaves.forEach((t) => (counts[bucketOf(t)] += 1));
  const total = leaves.length;
  const team = new Map<string, ProjectScorecard["team"][number]>();
  const member = (id: string) => {
    if (!team.has(id))
      team.set(id, {
        id,
        name: personRef(id).name,
        plannedHours: 0,
        actualHours: 0,
        approvedHours: 0,
        pendingHours: 0,
        plannedDays: 0,
        actualDays: 0,
        utilisationPct: null,
        tasks: emptyCounts(),
      });
    return team.get(id)!;
  };
  for (const a of W.allocations.filter((x) => x.projectId === p.id)) {
    const m = member(a.resourceId);
    m.plannedHours += a.hours;
    const t = leaves.find((x) => x.id === a.taskId);
    if (t) m.tasks[bucketOf(t)] += 1;
  }
  const pendingSheets = new Set<string>();
  for (const l of W.timeLines.filter((x) => x.projectId === p.id)) {
    const hours = sum(Object.values(l.entries).map((e) => e.hours));
    const m = member(l.employeeId);
    m.actualHours += hours;
    if (l.status === "approved") m.approvedHours += hours;
    if (l.status === "pending") {
      m.pendingHours += hours;
      pendingSheets.add(`${l.employeeId}-${l.month}`);
    }
  }
  const teamList = [...team.values()]
    .map((m) => ({
      ...m,
      plannedDays: r1(m.plannedHours / 8),
      actualDays: r1(m.actualHours / 8),
      utilisationPct: pct(m.actualHours, m.plannedHours),
    }))
    .sort((a, b) => b.actualHours - a.actualHours);
  const planned = sum(teamList.map((m) => m.plannedHours));
  const actual = sum(teamList.map((m) => m.actualHours));

  const ms = W.tasks
    .filter((t) => t.projectId === p.id && t.kind === "milestone")
    .sort((a, b) => a.end.localeCompare(b.end))
    .map((t) => ({
      id: t.id,
      name: t.name,
      dueDate: t.end,
      status: taskStatusText(t),
      percentComplete: t.percent,
      overdue: t.status !== "COMPLETE" && t.end < TODAY,
    }));
  const next = ms.find((m) => m.status !== "Completed" && m.dueDate >= TODAY);

  const d = deviationOf(p);
  const duration = daysBetween(p.start, d.baselineEnd);
  const snapshots = deviationSnapshots(p);
  const schedule = {
    ...d,
    baselineSource: "tasks" as const,
    deviationPct: duration > 0 ? r1((d.deviationDays / duration) * 100) : null,
    trend: SNAPSHOT_MONTHS.filter((m) => m in snapshots).map((m) => ({
      month: m,
      deviationDays: snapshots[m],
    })),
  };

  const inv = invoicesOf(p);
  const overdue = inv.filter(isOverdue);
  const maxDays = Math.max(0, ...overdue.map(daysOverdue));
  const AGING: [string, number][] = [
    ["1–30 days", 30],
    ["31–60 days", 60],
    ["61–90 days", 90],
    ["90+ days", Infinity],
  ];
  const invoices = {
    invoicedTotal: sum(inv.map((i) => i.amount)),
    overdueCount: overdue.length,
    overdueAmount: sum(overdue.map(openAmount)),
    maxDaysOverdue: maxDays,
    aging: AGING.map(([label, max], i) => {
      const inBucket = overdue.filter(
        (x) => daysOverdue(x) <= max && daysOverdue(x) > (AGING[i - 1]?.[1] ?? 0),
      );
      return { label, count: inBucket.length, amount: sum(inBucket.map(openAmount)) };
    }),
  };

  const risks = W.risks.filter((r) => r.projectId === p.id && !r.inactive);
  const openRisks = risks.filter((r) => r.status === "Open" || r.status === "Monitoring");
  const issues = W.issues.filter(
    (i) => i.projectId === p.id && (i.status === "Open" || i.status === "In Progress"),
  );
  const raid = raidOf(p.id);
  const bySeverity = { Critical: 0, High: 0, Medium: 0, Low: 0 };
  issues.forEach((i) => (bySeverity[i.severity] += 1));
  const high = openRisks.filter((r) => r.likelihood * r.impact >= 15).length;

  // Status checks: revenue earned against time elapsed, schedule, tasks, risks, invoices, budget
  const earnedPct = pct(row.revenue, p.contract);
  const elapsedPct =
    duration > 0
      ? r1(Math.min(100, Math.max(0, (daysBetween(p.start, TODAY) / duration) * 100)))
      : null;
  const gap = earnedPct != null && elapsedPct != null ? earnedPct - elapsedPct : null;
  const overduePct = pct(counts.overdue, total) ?? 0;
  const dev = d.deviationDays;
  const scheduleCheck: Pick<ScorecardCheck, "rag" | "detail"> =
    row.scheduleRag === "R" && p.end < TODAY
      ? { rag: "R", detail: "Past end date and not closed" }
      : {
          rag: dev <= 5 ? "G" : dev <= 15 ? "A" : "R",
          detail:
            dev > 0
              ? `${dev} days past baseline end`
              : dev < 0
                ? `${-dev} days ahead of baseline end`
                : "On baseline end date",
        };
  const checks: ScorecardCheck[] = [
    {
      id: "budget",
      label: "Budget",
      rag: row.budgetRag,
      detail:
        row.consumedPct == null ? "No cost budget" : `${row.consumedPct}% of cost budget used`,
    },
    {
      id: "revenue",
      label: "Revenue",
      rag: gap == null ? null : gap >= -5 ? "G" : gap >= -15 ? "A" : "R",
      detail:
        earnedPct == null
          ? "No WBS revenue plan"
          : `${earnedPct}% of WBS plan earned, ${elapsedPct}% of time elapsed`,
    },
    { id: "schedule", label: "Schedule", ...scheduleCheck },
    {
      id: "tasks",
      label: "Tasks",
      rag: !total ? null : !counts.overdue ? "G" : overduePct <= 10 ? "A" : "R",
      detail: total ? `${counts.overdue} of ${total} tasks overdue` : "No tasks",
    },
    {
      id: "risks",
      label: "Risks",
      rag: !high ? "G" : high < 3 ? "A" : "R",
      detail: `${high} high-exposure of ${openRisks.length} open`,
    },
    {
      id: "invoices",
      label: "Invoices",
      rag: invoiceRag(overdue.length, maxDays),
      detail: overdue.length
        ? `${overdue.length} overdue, oldest ${maxDays} days`
        : "Nothing overdue",
    },
  ];
  const overall = worst(...checks.map((c) => c.rag));
  const rag = (id: ScorecardCheck["id"]) => checks.find((c) => c.id === id)?.rag ?? null;

  // Cost forecast: EAC = actual ÷ % complete once 10% is done; burn = last 3 months' cost
  const spent = row.actualBudget + row.committedBudget;
  const budget = row.approvedBudget;
  const performance = p.percentComplete >= 10;
  const eac = Math.round(
    performance
      ? Math.max(spent, row.actualBudget / (p.percentComplete / 100))
      : Math.max(budget, spent),
  );
  const recent = monthly.filter((m) => m.month <= monthKey(TODAY)).slice(-3);
  const burnRate = recent.length ? Math.round(sum(recent.map((m) => m.cost)) / recent.length) : 0;
  const pendingExpenses = W.expenses.filter((e) => e.projectId === p.id && e.statusId === 1);

  return {
    period: periodOf(f),
    project: {
      ...row,
      subsidiary: subsidiaryRef(p.subsidiaryId),
      accountManager: personRef(p.amId),
      currency: "SAR",
      overallRag: overall,
      revenueRag: rag("revenue"),
      scheduleRag: rag("schedule"),
    },
    status: { overall, checks },
    tasks: { ...counts, total, completionPct: pct(counts.completed, total) },
    effort: {
      plannedHours: planned,
      actualHours: actual,
      plannedDays: r1(planned / 8),
      actualDays: r1(actual / 8),
      utilisationPct: pct(actual, planned),
    },
    schedule,
    invoices,
    raid: {
      risks: {
        open: openRisks.length,
        highExposure: high,
        occurred: risks.filter((r) => r.status === "Occured").length,
        closed: risks.filter((r) => r.status === "Closed").length,
      },
      issues: { open: issues.length, bySeverity },
      changeRequests: {
        pending: raid.crPending,
        approved: raid.crApproved,
        rejected: raid.crRejected,
      },
    },
    forecast: {
      method: performance ? "performance" : "budget",
      eac,
      overrunToDate: Math.max(0, spent - budget),
      overrunToDatePct: pct(Math.max(0, spent - budget), budget),
      forecastOverrun: eac - budget,
      forecastOverrunPct: varPct(eac, budget),
      burnRate,
      monthsOfBudgetLeft:
        burnRate > 0 && budget > 0 ? r1(Math.max(0, budget - spent) / burnRate) : null,
    },
    approvals: {
      timesheetHours: sum(teamList.map((m) => m.pendingHours)),
      timesheets: pendingSheets.size,
      expenses: pendingExpenses.length,
      expenseAmount: sum(pendingExpenses.flatMap((e) => e.lines.map((l) => l.amount))),
      nextMilestone: next
        ? { name: next.name, dueDate: next.dueDate, daysLeft: daysBetween(TODAY, next.dueDate) }
        : null,
    },
    financials: {
      revenuePlan: p.contract,
      revenuePlanToDate: row.plan,
      revenueEarnedPct: earnedPct,
      timeElapsedPct: elapsedPct,
      revenue: row.revenue,
      costBudget: budget,
      actualCost: row.actualBudget,
      committedCost: row.committedBudget,
      consumedPct: row.consumedPct,
      cogs: row.cogs,
      glCost: row.cogs,
      grossProfit: row.grossProfit,
      gpPct: row.gpPct,
      projectMargin: row.revenue - row.actualBudget,
      projectMarginPct: pct(row.revenue - row.actualBudget, row.revenue),
    },
    monthly,
    team: teamList,
    milestones: ms,
    currency: CURRENCY,
    truncated: false,
  };
}

function getScorecard(req: Req): Envelope {
  const id = req.params.project;
  if (!id) return fail("No project selected.");
  const p = project(id);
  if (!p || !canSeeProject(req.session, id)) return fail("Project not found", 404);
  return ok(scorecard(p) satisfies ProjectScorecard);
}

export const delivery = {
  GET_DELIVERY: (req: Req) => ok(getDelivery(req) satisfies DeliveryData),
  GET_ESCALATIONS: (req: Req) => ok(getEscalations(req) satisfies EscalationsData),
  GET_PROJECT_SCORECARD: getScorecard,
};
