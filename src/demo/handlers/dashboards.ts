// Role dashboards (backend dashboard_utils): the home pages' panels, each with its own action and
// together in one GET_ROLE_DASHBOARD request, plus the portfolio / people panels and the PMO's
// Manager Performance report from the dashboards-* modules.
import type {
  ChangeRequestRow,
  ClosureQueueRow,
  ClosureQueues,
  DashboardApprovals,
  DashboardIssueRow,
  DashboardProjectRow,
  DashboardRiskRow,
  DashboardRisksIssues,
  ExpenseReportRow,
  NamedRef,
  PendingTimesheet,
  PmoScheduleSummary,
} from "@/lib/data-api";
import { canAccess } from "../access";
import { MONTH_NAMES, TODAY, addDays, daysBetween, fmtDmy, fmtMdy } from "../clock";
import {
  ACTIVE_STATUSES,
  STATUS,
  W,
  customerRef,
  departmentRef,
  employee,
  personRef,
  project,
  projectLabel,
  projectsInScope,
  refOf,
  statusRef,
  subsidiaryRef,
  teamOf,
  type IssueStatus,
  type Project,
  type RiskStatus,
  type Session,
  type Severity,
} from "../world";
import { budgetOf } from "../world/metrics";
import { peopleDashboards } from "./dashboards-people";
import { currencyOf, homeProjects, portfolioDashboards } from "./dashboards-portfolio";
import { fail, matches, ok, type Envelope, type HandlerMap } from "./types";

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const scopeIds = (s: Session) => new Set(projectsInScope(s).map((p) => p.id));

/** {id, "PRJ-1041 Core Banking ERP Rollout"}: how the backend names a project in its rows. */
function projectRef(id: string): NamedRef {
  const p = project(id);
  return { id, name: p ? projectLabel(p) : "" };
}

/** Grace-period days before expiry in which an extension / final closure can be requested. */
const ACTION_WINDOW_DAYS = 30;

function dashboardRow(p: Project): DashboardProjectRow {
  const b = budgetOf(p);
  return {
    id: p.id,
    ref: p.ref,
    currency: currencyOf(p),
    name: p.name,
    customer: customerRef(p),
    subsidiary: subsidiaryRef(p.subsidiaryId),
    status: statusRef(p),
    projectManager: personRef(p.pmId),
    accountManager: personRef(p.amId),
    department: departmentRef(p.departmentIds[0]),
    dateCreated: fmtMdy(p.created),
    startDate: fmtMdy(p.start),
    calculateEndDate: fmtMdy(p.end),
    estiamtedWork: String(
      sum(W.allocations.filter((a) => a.projectId === p.id).map((a) => a.hours)),
    ),
    approvedBudget: b.approved,
    actualBudget: b.actual,
    committedBudget: b.committed,
  };
}

function closureRow(p: Project): ClosureQueueRow {
  const c = W.closures.find((x) => x.projectId === p.id);
  const conditionalOn =
    c?.type === "conditional" && c.status === "approved" ? (c.decidedOn ?? "") : "";
  return {
    id: p.id,
    ref: p.ref,
    name: p.name,
    customer: customerRef(p),
    status: statusRef(p),
    projectManager: personRef(p.pmId),
    accountManager: personRef(p.amId),
    department: departmentRef(p.departmentIds[0]),
    endDate: p.end,
    request: c?.type ?? "",
    submittedBy: personRef(c?.submittedById),
    submittedOn: c?.submittedOn ?? "",
    reason: c?.reason ?? "",
    pmoRemarks: c?.remarks ?? "",
    months: c?.months ?? 0,
    conditionallyClosedOn: conditionalOn,
    expiry: c?.expiry ?? "",
    daysToExpiry: c?.expiry ? daysBetween(TODAY, c.expiry) : null,
    extensionCount: c?.extensions ?? 0,
  };
}

// ---- Risks & issues (register scope and row access, as permissions.js) ----

const RISK_STATUS_ID: Record<RiskStatus, string> = {
  Open: "1",
  Monitoring: "2",
  Closed: "3",
  Occured: "4",
};
const ISSUE_STATUS_ID: Record<IssueStatus, string> = {
  Open: "1",
  "In Progress": "2",
  Resolved: "3",
  Closed: "4",
};
const SEVERITY_ID: Record<Severity, string> = { Critical: "1", High: "2", Medium: "3", Low: "4" };

const categoryRef = (id: string) => refOf(W.riskIssueCategories.find((c) => c.id === id));

/** Department leaders and sales directors see what they own; resources what they raised or own;
 *  other roles their projects' items plus their own. */
function registerFilter(s: Session) {
  const scope = scopeIds(s);
  return (projectId: string, raisedById: string, ownerId: string) => {
    if (s.role === "department_leader" || s.role === "sales_director")
      return ownerId === s.employeeId;
    if (raisedById === s.employeeId || ownerId === s.employeeId) return true;
    return s.role !== "project_resource" && scope.has(projectId);
  };
}

function rowAccess(
  s: Session,
  projectId: string,
  ownerId: string,
  raisedById: string,
): "full" | "owner" | "none" {
  if (s.role === "admin" || s.role === "pmo" || s.role === "portfolio_manager") return "full";
  if (s.role === "project_manager" && project(projectId)?.pmId === s.employeeId) return "full";
  return ownerId === s.employeeId || raisedById === s.employeeId ? "owner" : "none";
}

function risksAndIssues(s: Session): DashboardRisksIssues {
  const visible = registerFilter(s);
  const byIdDesc = (a: { id: string }, b: { id: string }) => Number(b.id) - Number(a.id);

  const risks = W.risks.filter((r) => !r.inactive && visible(r.projectId, r.raisedById, r.ownerId));
  const riskRows = risks
    .filter((r) => r.status === "Open" || r.status === "Monitoring")
    .sort(byIdDesc)
    .map((r): DashboardRiskRow => ({
      id: r.id,
      ref: r.ref,
      project: projectRef(r.projectId),
      dateRaised: r.raised,
      raisedBy: personRef(r.raisedById),
      category: categoryRef(r.categoryId),
      description: r.description,
      status: { id: RISK_STATUS_ID[r.status], name: r.status },
      riskProbability: r.likelihood,
      riskImpact: r.impact,
      score: r.likelihood * r.impact,
      personAccountable: personRef(r.ownerId),
      mitigationActions: r.mitigation,
      contingencyPlan: r.contingency,
      additionalComments: r.comments,
      access: rowAccess(s, r.projectId, r.ownerId, r.raisedById),
    }))
    .sort((a, b) => b.score - a.score);
  const risksIn = (status: RiskStatus) => risks.filter((r) => r.status === status).length;

  const issues = W.issues.filter((i) => visible(i.projectId, i.raisedById, i.ownerId));
  const issueRows = issues
    .filter((i) => i.status === "Open" || i.status === "In Progress")
    .sort(byIdDesc)
    .map((i): DashboardIssueRow => ({
      id: i.id,
      ref: i.ref,
      project: projectRef(i.projectId),
      dateRaised: i.raised,
      raisedBy: personRef(i.raisedById),
      linkedRisk: {
        id: i.linkedRiskId,
        name: W.risks.find((r) => r.id === i.linkedRiskId)?.ref ?? "",
      },
      category: categoryRef(i.categoryId),
      description: i.description,
      severity: { id: SEVERITY_ID[i.severity], name: i.severity },
      assignedTo: personRef(i.ownerId),
      resolutionPlan: i.resolutionPlan,
      resolutionTargetDate: i.target,
      status: { id: ISSUE_STATUS_ID[i.status], name: i.status },
      additionalComments: i.comments,
      resolutionDate: i.resolved,
      businessImpact: i.businessImpact,
      escalated: i.escalated ? "T" : "F",
      overdue: !!i.target && i.target < TODAY,
      access: rowAccess(s, i.projectId, i.ownerId, i.raisedById),
    }))
    .sort(
      (a, b) =>
        Number(a.severity.id) - Number(b.severity.id) ||
        (a.resolutionTargetDate || "9999").localeCompare(b.resolutionTargetDate || "9999"),
    );
  const issuesIn = (status: IssueStatus) => issues.filter((i) => i.status === status).length;
  const bySeverity = (severity: Severity) =>
    issueRows.filter((i) => i.severity.name === severity).length;

  return {
    risks: {
      total: risks.length,
      open: risksIn("Open"),
      monitoring: risksIn("Monitoring"),
      occurred: risksIn("Occured"),
      closed: risksIn("Closed"),
      highExposure: riskRows.filter((r) => r.score >= 15).length,
      rows: riskRows,
    },
    issues: {
      total: issues.length,
      open: issuesIn("Open"),
      inProgress: issuesIn("In Progress"),
      resolved: issuesIn("Resolved"),
      closed: issuesIn("Closed"),
      critical: bySeverity("Critical"),
      overdue: issueRows.filter((i) => i.overdue).length,
      bySeverity: {
        Critical: bySeverity("Critical"),
        High: bySeverity("High"),
        Medium: bySeverity("Medium"),
        Low: bySeverity("Low"),
      },
      rows: issueRows,
    },
  };
}

// ---- Approval queues ----

/** Project time awaiting the PM, one row per resource, month and project. */
function pendingTimesheets(scope: Set<string>): PendingTimesheet[] {
  const groups = new Map<string, PendingTimesheet>();
  for (const l of W.timeLines) {
    if (l.status !== "pending" || !l.projectId || !scope.has(l.projectId)) continue;
    const key = `${l.employeeId}-${l.month}-${l.projectId}`;
    const row = groups.get(key) ?? {
      resource: personRef(l.employeeId),
      year: Number(l.month.slice(0, 4)),
      month: MONTH_NAMES[Number(l.month.slice(5)) - 1],
      project: projectRef(l.projectId),
      totalTasks: 0,
    };
    groups.set(key, row);
    row.totalTasks += 1;
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.resource.name.localeCompare(b.resource.name) ||
      a.project.name.localeCompare(b.project.name),
  );
}

/** A PM approves the reports on their projects (never their own); the PMO approves the PMs' own. */
function pendingExpenses(s: Session): ExpenseReportRow[] {
  return W.expenses
    .filter((e) => {
      if (e.statusId !== 1) return false;
      const pmId = project(e.projectId)?.pmId;
      if (s.role === "project_manager")
        return pmId === s.employeeId && e.employeeId !== s.employeeId;
      if (s.role === "pmo" || s.role === "portfolio_manager") return e.employeeId === pmId;
      return true;
    })
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map((e) => ({
      id: e.id,
      reference: e.ref,
      date: fmtDmy(e.date),
      subsidiary: subsidiaryRef(employee(e.employeeId)?.subsidiaryId).name,
      project: projectRef(e.projectId).name,
      employee: personRef(e.employeeId).name,
      amount: sum(e.lines.map((l) => l.amount)),
      currency: e.currency,
      status: "Pending Approval",
    }));
}

/** Change requests waiting on the user's stage: the account manager first, then the sales director
 *  of the account manager's team (not on his own projects). */
function pendingChangeRequests(s: Session, scope: Set<string>): ChangeRequestRow[] {
  const team = new Set(teamOf(s.employeeId));
  const stage =
    s.role === "account_manager" ? "pendingAM" : s.role === "sales_director" ? "pendingSD" : null;
  return W.changeRequests
    .filter((c) => {
      if (stage ? c.status !== stage : c.status !== "pendingAM" && c.status !== "pendingSD")
        return false;
      return s.role === "sales_director"
        ? team.has(project(c.projectId)?.amId ?? "")
        : scope.has(c.projectId);
    })
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map((c) => ({
      id: c.id,
      date: fmtDmy(c.raisedOn),
      reference: c.ref,
      title: c.title,
      project: projectRef(c.projectId).name,
      description: c.description,
      status: "Pending Approval",
    }));
}

/** GET_ROLE_DASHBOARD sections and the action each stands in for (that action's access applies). */
const SECTIONS: Record<string, string> = {
  projects: "GET_PROJECT_DETAILS_FOR_DASHBOARD",
  approvals: "GET_DASHBOARD_APPROVALS",
  schedule: "GET_PMO_SCHEDULE_SUMMARY",
  closure: "GET_DASHBOARD_CLOSURE_QUEUES",
  risks: "GET_DASHBOARD_RISKS_ISSUES",
  deptUtil: "GET_DEPARTMENT_UTILIZATION",
  deptTime: "GET_DEPARTMENT_TIME_SUMMARY",
  amInvoices: "GET_ACCOUNT_MANAGER_OVERDUE_INVOICES",
};

export const dashboards: HandlerMap = {
  ...portfolioDashboards,
  ...peopleDashboards,

  GET_ROLE_DASHBOARD: (req) => {
    const sections: Record<string, Envelope> = {};
    for (const key of (req.params.sections ?? "").split(",")) {
      const action = SECTIONS[key];
      if (!action) continue;
      sections[key] = canAccess(req.session.role, action)
        ? dashboards[action]({ ...req, action })
        : fail("Forbidden", 403);
    }
    return ok(sections);
  },

  /** Awarded / In Progress / Pending projects in scope, with the Projects list's filters. */
  GET_PROJECT_DETAILS_FOR_DASHBOARD: ({ params: f, session }) => {
    const rows = homeProjects(session).filter(
      (p) =>
        matches(f.q, p.ref, p.name) &&
        (!f.status || String(p.statusId) === f.status) &&
        (!f.classification || p.classificationId === f.classification) &&
        (!f.projectManager || p.pmId === f.projectManager) &&
        (!f.accountManager || p.amId === f.accountManager) &&
        (!f.department || p.departmentIds.includes(f.department)) &&
        (!f.customer || p.customerId === f.customer) &&
        (!f.subsidiary || p.subsidiaryId === f.subsidiary),
    );
    return rows.length ? ok(rows.map(dashboardRow)) : fail("No active Projects found.", 404);
  },

  GET_DASHBOARD_APPROVALS: ({ session: s }) => {
    const scope = scopeIds(s);
    const queue = <T>(enabled: boolean, rows: () => T[]) => {
      const all = enabled ? rows() : [];
      return { enabled, count: all.length, rows: all.slice(0, 20) };
    };
    return ok({
      timesheets: queue(canAccess(s.role, "TIMESHEETS_APPROVAL"), () => pendingTimesheets(scope)),
      expenses: queue(canAccess(s.role, "EXPENSE_REPORT_APPROVAL"), () => pendingExpenses(s)),
      changeRequests: queue(canAccess(s.role, "PROJECT_CR_APPROVAL"), () =>
        pendingChangeRequests(s, scope),
      ),
    } satisfies DashboardApprovals);
  },

  /** Active projects by end date, their milestones and open tasks (overdue / due in 30 days). */
  GET_PMO_SCHEDULE_SUMMARY: ({ session }) => {
    const active = new Set(
      projectsInScope(session)
        .filter((p) => ACTIVE_STATUSES.includes(p.statusId))
        .map((p) => p.id),
    );
    const soon = addDays(TODAY, 30);
    const bucketOf = (end: string) => (end < TODAY ? "overdue" : end <= soon ? "dueSoon" : "later");
    const ends = W.projects.filter((p) => active.has(p.id)).map((p) => bucketOf(p.end));
    const tasks = W.tasks.filter((t) => active.has(t.projectId));
    const milestones = tasks.filter((t) => t.kind === "milestone");
    const openMilestones = milestones
      .filter((m) => m.status !== "COMPLETE")
      .sort((a, b) => a.end.localeCompare(b.end));
    const openTasks = tasks
      .filter((t) => t.kind === "task" && t.status !== "COMPLETE")
      .map((t) => bucketOf(t.end));
    const countOf = (buckets: string[], bucket: string) =>
      buckets.filter((b) => b === bucket).length;
    return ok({
      schedule: {
        overdue: countOf(ends, "overdue"),
        dueSoon: countOf(ends, "dueSoon"),
        onSchedule: countOf(ends, "later"),
        total: ends.length,
      },
      milestones: {
        overdue: openMilestones.filter((m) => m.end < TODAY).length,
        upcoming: openMilestones.filter((m) => m.end >= TODAY).length,
        achieved: milestones.length - openMilestones.length,
        total: milestones.length,
        top: openMilestones.slice(0, 8).map((m) => ({
          id: m.id,
          name: m.name,
          project: projectRef(m.projectId).name,
          dueDate: m.end,
          status: m.end < TODAY ? "Overdue" : "Upcoming",
        })),
      },
      tasks: {
        overdue: countOf(openTasks, "overdue"),
        dueSoon: countOf(openTasks, "dueSoon"),
        open: openTasks.length,
      },
    } satisfies PmoScheduleSummary);
  },

  /** Projects awaiting the PMO (oldest request first), rejected, and conditionally closed (nearest expiry first). */
  GET_DASHBOARD_CLOSURE_QUEUES: ({ session }) => {
    const rows = projectsInScope(session).map(closureRow);
    const bySubmitted = (a: ClosureQueueRow, b: ClosureQueueRow) =>
      a.submittedOn.localeCompare(b.submittedOn);
    const inStatus = (status: number) =>
      rows.filter((r) => r.status.id === String(status)).sort(bySubmitted);
    const pendingPmo = inStatus(STATUS.PENDING_CLOSURE);
    const pmoRejected = inStatus(STATUS.PMO_REJECTED);
    const pendingConditional = inStatus(STATUS.PENDING_CONDITIONAL);
    const conditionallyClosed = inStatus(STATUS.CONDITIONALLY_CLOSED).sort(
      (a, b) => (a.daysToExpiry ?? 99999) - (b.daysToExpiry ?? 99999),
    );
    return ok({
      pendingPmo,
      pmoRejected,
      pendingConditional,
      conditionallyClosed,
      counts: {
        pendingPmo: pendingPmo.length,
        pmoRejected: pmoRejected.length,
        pendingConditional: pendingConditional.length,
        conditionallyClosed: conditionallyClosed.length,
        expiringSoon: conditionallyClosed.filter(
          (r) => r.daysToExpiry != null && r.daysToExpiry <= ACTION_WINDOW_DAYS,
        ).length,
      },
      actionWindowDays: ACTION_WINDOW_DAYS,
    } satisfies ClosureQueues);
  },

  GET_DASHBOARD_RISKS_ISSUES: ({ session }) => ok(risksAndIssues(session)),
};
