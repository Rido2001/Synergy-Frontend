// Portfolio, client and manager rollups of the role dashboards (backend dashboard_utils and
// exec_utils.getPmoManagerReport). Money comes from world/metrics, so it matches the insight pages.
import type {
  NamedRef,
  OverdueInvoicesData,
  PmoBucket,
  PmoManagerReport,
  PmoReportProject,
  PortfolioGroup,
  PortfolioGrouping,
  PortfolioPriority,
  PortfolioSummary,
  SalesDirectorClient,
  SalesDirectorData,
  SalesDirectorProject,
} from "@/lib/data-api";
import { TODAY, fmtDmy } from "../clock";
import {
  ACTIVE_STATUSES,
  STATUS,
  STATUS_NAME,
  W,
  classificationRef,
  customerRef,
  departmentRef,
  personRef,
  projectsInScope,
  statusRef,
  subsidiary,
  subsidiaryRef,
  type Project,
  type Session,
} from "../world";
import {
  budgetOf,
  budgetRag,
  consumedPct,
  daysOverdue,
  invoicesOf,
  isOverdue,
  openAmount,
} from "../world/metrics";
import { ok, truthy, type HandlerMap } from "./types";

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const roundPct = (pct: number | null) => (pct == null ? null : Math.round(pct));

const HOME_STATUSES: number[] = [STATUS.AWARDED, STATUS.IN_PROGRESS, STATUS.PENDING];

/** The role's Awarded / In Progress / Pending projects: what the home tables and rollups count. */
export const homeProjects = (s: Session) =>
  projectsInScope(s).filter((p) => HOME_STATUSES.includes(p.statusId));

export const currencyOf = (p: Project) => subsidiary(p.subsidiaryId)?.currency ?? "";

// ---- Budget rollups (dashboard_utils.rollupPortfolio) ----

interface Tally {
  projectCount: number;
  approvedBudget: number;
  actualBudget: number;
  committedBudget: number;
  health: { G: number; A: number; R: number };
}

const tally = (): Tally => ({
  projectCount: 0,
  approvedBudget: 0,
  actualBudget: 0,
  committedBudget: 0,
  health: { G: 0, A: 0, R: 0 },
});

function count(t: Tally, p: Project): void {
  const b = budgetOf(p);
  const rag = budgetRag(consumedPct(p));
  t.projectCount += 1;
  t.approvedBudget += b.approved;
  t.actualBudget += b.actual;
  t.committedBudget += b.committed;
  if (rag) t.health[rag] += 1;
}

/** Rounded (actual + committed) ÷ approved of a total; null without a budget. */
const pctOf = (t: Tally) =>
  t.approvedBudget > 0
    ? Math.round(((t.actualBudget + t.committedBudget) / t.approvedBudget) * 100)
    : null;

const DIMENSION: Record<PortfolioGrouping, (p: Project) => NamedRef> = {
  subsidiary: (p) => subsidiaryRef(p.subsidiaryId),
  customer: customerRef,
  department: (p) => departmentRef(p.departmentIds[0]),
};

/** Groups by one dimension, largest approved budget first. */
function rollup(projects: Project[], groupBy: PortfolioGrouping): PortfolioGroup[] {
  const groups = new Map<string, Tally & { key: string; name: string }>();
  for (const p of projects) {
    const dim = DIMENSION[groupBy](p);
    const key = dim.id || "0";
    const g = groups.get(key) ?? { key, name: dim.name || "—", ...tally() };
    groups.set(key, g);
    count(g, p);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, consumedPct: pctOf(g) }))
    .sort((a, b) => b.approvedBudget - a.approvedBudget);
}

/** Priority 0–100: budget ÷ largest budget 50%, highest open-risk score ÷ 25 40%, past its end 10%. */
function priorities(projects: Project[]): PortfolioPriority[] {
  const largest = Math.max(1, ...projects.map((p) => p.budget));
  return projects
    .map((p) => {
      const open = W.risks.filter(
        (r) => r.projectId === p.id && r.status === "Open" && !r.inactive,
      );
      const riskScore = Math.max(0, ...open.map((r) => r.likelihood * r.impact));
      const scheduleFlag = p.end < TODAY ? 1 : 0;
      const pct = consumedPct(p);
      return {
        id: p.id,
        ref: p.ref,
        name: p.name,
        customer: customerRef(p),
        approvedBudget: p.budget,
        consumedPct: roundPct(pct),
        health: budgetRag(pct),
        riskScore,
        scheduleFlag,
        priorityScore: Math.round(
          (0.5 * (p.budget / largest) + 0.4 * (riskScore / 25) + 0.1 * scheduleFlag) * 100,
        ),
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore);
}

// ---- Sales director book ----

interface Book extends Tally {
  invoiced: number;
  backlog: number;
  openCRs: number;
  pendingCRs: number;
}

const book = (): Book => ({ ...tally(), invoiced: 0, backlog: 0, openCRs: 0, pendingCRs: 0 });

/** Not yet billed: the sales-order billing splits still to invoice. */
const backlogOf = (p: Project) =>
  sum(
    W.salesOrders
      .filter((so) => so.projectId === p.id)
      .flatMap((so) => so.lines.flatMap((l) => l.splits))
      .filter((s) => s.status !== "Invoiced")
      .map((s) => s.amount),
  );

// ---- PMO Manager Performance ----

function reportRow(p: Project, bucket: PmoBucket, closedOn = ""): PmoReportProject {
  const active = bucket === "active";
  return {
    id: p.id,
    ref: p.ref,
    name: p.name,
    bucket,
    status: STATUS_NAME[p.statusId],
    customer: customerRef(p),
    projectManager: personRef(p.pmId),
    accountManager: personRef(p.amId),
    classification: classificationRef(p),
    departments: p.departmentIds.map(departmentRef),
    endDate: p.end,
    closedOn,
    onTime: bucket === "closed" ? closedOn <= p.end : null,
    overdue: active && p.end < TODAY,
    rag: active ? budgetRag(consumedPct(p)) : null,
  };
}

const isIsoDate = (v: string | undefined): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "");

export const portfolioDashboards: HandlerMap = {
  GET_PORTFOLIO_SUMMARY: ({ params, session }) => {
    const projects = homeProjects(session);
    const groupsBy = {
      subsidiary: rollup(projects, "subsidiary"),
      customer: rollup(projects, "customer"),
      department: rollup(projects, "department"),
    };
    const groupBy = (Object.keys(groupsBy) as PortfolioGrouping[]).find(
      (g) => g === params.groupBy,
    );
    const totals = tally();
    projects.forEach((p) => count(totals, p));
    return ok({
      groupBy: groupBy ?? "subsidiary",
      groups: groupsBy[groupBy ?? "subsidiary"],
      groupsBy,
      totals: { ...totals, consumedPct: pctOf(totals) },
      ...(truthy(params.withPriorities) ? { priorities: priorities(projects) } : {}),
    } satisfies PortfolioSummary);
  },

  GET_PORTFOLIO_PRIORITIES: ({ session }) => ok(priorities(homeProjects(session))),

  GET_SALES_DIRECTOR_CLIENTS: ({ session }) => {
    const clients = new Map<string, SalesDirectorClient>();
    const totals = book();
    for (const p of homeProjects(session)) {
      const b = budgetOf(p);
      const pct = consumedPct(p);
      const crs = W.changeRequests.filter((c) => c.projectId === p.id);
      const pendingCRs = crs.filter(
        (c) => c.status === "pendingAM" || c.status === "pendingSD",
      ).length;
      const row: SalesDirectorProject = {
        id: p.id,
        ref: p.ref,
        name: p.name,
        status: statusRef(p),
        endDate: p.end,
        approvedBudget: b.approved,
        actualBudget: b.actual,
        committedBudget: b.committed,
        consumedPct: roundPct(pct),
        health: budgetRag(pct),
        invoiced: sum(invoicesOf(p).map((i) => i.amount)),
        backlog: backlogOf(p),
        // Open = not approved or rejected yet (drafts and pending)
        openCRs: crs.filter((c) => c.status !== "approved" && c.status !== "rejected").length,
      };
      const who = customerRef(p);
      const client = clients.get(who.id || "none") ?? {
        id: who.id,
        name: who.name || "—",
        ...book(),
        consumedPct: null,
        projects: [],
      };
      clients.set(who.id || "none", client);
      client.projects.push(row);
      for (const t of [client, totals]) {
        count(t, p);
        t.invoiced += row.invoiced;
        t.backlog += row.backlog;
        t.openCRs += row.openCRs;
        t.pendingCRs += pendingCRs;
      }
    }
    return ok({
      clients: [...clients.values()]
        .map((c) => ({ ...c, consumedPct: pctOf(c) }))
        .sort((a, b) => b.approvedBudget - a.approvedBudget),
      totals: { ...totals, clientCount: clients.size, consumedPct: pctOf(totals) },
    } satisfies SalesDirectorData);
  },

  GET_ACCOUNT_MANAGER_OVERDUE_INVOICES: ({ session }) => {
    const overdue = projectsInScope(session)
      .flatMap((p) =>
        invoicesOf(p)
          .filter(isOverdue)
          .map((inv) => ({ inv, p })),
      )
      .sort((a, b) => daysOverdue(b.inv) - daysOverdue(a.inv));
    return ok({
      rows: overdue.slice(0, 50).map(({ inv, p }) => ({
        id: inv.id,
        ref: inv.ref,
        project: p.name,
        customer: customerRef(p).name || "—",
        date: fmtDmy(inv.date),
        dueDate: inv.dueDate,
        daysOverdue: daysOverdue(inv),
        amountRemaining: openAmount(inv),
        currency: currencyOf(p),
      })),
      totalRemaining: sum(overdue.map(({ inv }) => openAmount(inv))),
      count: overdue.length,
      currency: overdue.length ? currencyOf(overdue[0].p) : undefined,
    } satisfies OverdueInvoicesData);
  },

  /** Active today, plus final / conditional closures approved in the period (year, or from–to). */
  GET_PMO_MANAGER_REPORT: ({ params }) => {
    const year = /^\d{4}$/.test(params.year ?? "")
      ? Number(params.year)
      : Number(TODAY.slice(0, 4));
    const from = isIsoDate(params.from) ? params.from : `${year}-01-01`;
    const to = isIsoDate(params.to) ? params.to : `${year}-12-31`;
    const projects: PmoReportProject[] = [];
    for (const p of W.projects) {
      if (params.subsidiary && p.subsidiaryId !== params.subsidiary) continue;
      const c = W.closures.find((x) => x.projectId === p.id);
      const approvedOn = c?.status === "approved" ? (c.decidedOn ?? "") : "";
      const inPeriod = !!approvedOn && approvedOn >= from && approvedOn <= to;
      // A first conditional-closure request still pending is active work
      if (
        ACTIVE_STATUSES.includes(p.statusId) ||
        (p.statusId === STATUS.PENDING_CONDITIONAL && c?.type === "conditional")
      ) {
        projects.push(reportRow(p, "active"));
      } else if (p.statusId === STATUS.CLOSED && inPeriod) {
        projects.push(reportRow(p, "closed", approvedOn));
      } else if (
        p.statusId === STATUS.CONDITIONALLY_CLOSED &&
        c?.type === "conditional" &&
        inPeriod
      ) {
        projects.push(reportRow(p, "conditional", approvedOn));
      }
    }
    return ok({ period: { year, from, to }, asOf: TODAY, projects } satisfies PmoManagerReport);
  },
};
