// Governance registers: risks, issues, change requests (with the Account Manager → Sales Director
// approval chain) and closure lessons learned. Scope, row access and write rules follow
// backend/API/permissions.js and get_utils / post_utils (getProjectRisks … projectCRApprovalHandler).
import type {
  ChangeRequestDetails,
  ChangeRequestRow,
  IssueRow,
  IssueSummary,
  LessonLearnedRow,
  RiskRow,
  RiskSummary,
} from "@/lib/data-api";
import { CR_APPROVAL_STATUS } from "@/lib/change-request-ui";
import { ISSUE_SEVERITY, ISSUE_STATUS, RISK_STATUS } from "@/lib/risk-issue";
import type { RoleKey } from "@/lib/roles";
import { TODAY, fmtDmy } from "../clock";
import { between } from "../rng";
import {
  W,
  classificationRef,
  customerRef,
  nextId,
  personRef,
  project,
  projectLabel,
  projectsInScope,
  refOf,
  statusRef,
  teamOf,
  type ChangeRequest,
  type CrStatus,
  type Issue,
  type IssueStatus,
  type Project,
  type Risk,
  type RiskStatus,
  type Session,
  type Severity,
} from "../world";
import {
  canAccessProject,
  isAssignedToProject,
  isUnscoped,
  notFound,
  writeBlocked,
} from "./governance-access";
import {
  fail,
  matches,
  ok,
  paginate,
  truthy,
  type Envelope,
  type HandlerMap,
  type Req,
} from "./types";

type Body = Req["body"];
type Access = "full" | "owner" | "none";

const PMO_ROLES = ["admin", "pmo", "portfolio_manager"];
/** Roles that manage the registers of projects in their scope (permissions.RISK_ISSUE_MANAGERS). */
const MANAGERS = [...PMO_ROLES, "project_manager"];
/** Roles that see only the risks / issues they own. */
const OWNER_ONLY = ["department_leader", "sales_director"];

const ids = (raw?: string) => (raw ? raw.split(",") : []);
const nameOf = <K extends string>(map: Record<K, number>, id: unknown) =>
  (Object.keys(map) as K[]).find((k) => String(map[k]) === String(id));
const categoryRef = (id: string) => refOf(W.riskIssueCategories.find((c) => c.id === id));
const projectRef = (p: Project) => ({ id: p.id, name: projectLabel(p) });
/** Newest first (the backend sorts by internal id, i.e. creation order). */
const newest = (a: { raised: string; id: string }, b: { raised: string; id: string }) =>
  b.raised.localeCompare(a.raised) || Number(b.id) - Number(a.id);

/** Next name in a numbered series ("RSK-0131"). */
function nextRef(refs: string[], prefix: string): string {
  const n = Math.max(0, ...refs.map((r) => Number(r.replace(/\D/g, "")) || 0)) + 1;
  return `${prefix}-${String(n).padStart(4, "0")}`;
}

// ---- Risk / issue access ----

/** permissions.riskIssueScopeFilters: whether the user sees a record (owner = accountable / assignee). */
function visibility(
  s: Session,
): (projectId: string, ownerId: string, raisedById: string) => boolean {
  const mine = (owner: string, raiser: string) => owner === s.employeeId || raiser === s.employeeId;
  if (OWNER_ONLY.includes(s.role)) return (_, owner) => owner === s.employeeId;
  if (s.role === "project_resource") return (_, owner, raiser) => mine(owner, raiser);
  if (isUnscoped(s)) return () => true;
  const scope = new Set(projectsInScope(s).map((p) => p.id));
  return (projectId, owner, raiser) => scope.has(projectId) || mine(owner, raiser);
}

/** permissions.canEditClosedRiskIssue: a closed record is the project PM's (or admin's). */
const canEditClosed = (s: Session, p: Project) =>
  s.role === "admin" || (s.role === "project_manager" && p.pmId === s.employeeId);

/** permissions.riskIssueRowAccess — mirrors the write gate below. */
function rowAccess(
  s: Session,
  p: Project,
  ownerId: string,
  raisedById: string,
  closed: boolean,
): Access {
  if (closed) return canEditClosed(s, p) ? "full" : "none";
  if (PMO_ROLES.includes(s.role)) return "full";
  if (s.role === "project_manager" && p.pmId === s.employeeId) return "full";
  return ownerId === s.employeeId || raisedById === s.employeeId ? "owner" : "none";
}

/** post_utils.openRiskIssueForWrite for a new record: managers raise on projects they can use,
 *  resources on projects they're assigned to; raised as a resource with no owner → the project's PM. */
function createGate(body: Body, s: Session, ownerKey: string): Envelope | null {
  const projectId = String(body.project ?? "");
  if (!projectId) return fail("No project found.");
  const allowed = MANAGERS.includes(s.role)
    ? canAccessProject(s, projectId) || isAssignedToProject(s, projectId)
    : s.role === "project_resource" && isAssignedToProject(s, projectId);
  if (!allowed) return notFound("Project");
  const blocked = writeBlocked(projectId);
  if (blocked) return blocked;
  const asResource = s.role === "project_resource" || !canAccessProject(s, projectId);
  if (!body[ownerKey] && asResource) body[ownerKey] = project(projectId)?.pmId ?? "";
  return null;
}

/** post_utils.openRiskIssueForWrite for an edit: full access for managers in scope, owner-level for the
 *  owner / raiser (only `ownerFields` are kept); closed records are the project PM's. */
function editGate(
  body: Body,
  s: Session,
  rec: { projectId: string; ownerId: string; raisedById: string; closed: boolean },
  label: "Risk" | "Issue",
  ownerFields: string[],
): Envelope | null {
  const moveTo = body.project ? String(body.project) : rec.projectId;
  const full =
    MANAGERS.includes(s.role) &&
    canAccessProject(s, rec.projectId) &&
    (moveTo === rec.projectId || canAccessProject(s, moveTo));
  if (!full && rec.ownerId !== s.employeeId && rec.raisedById !== s.employeeId)
    return notFound(label);
  if (rec.closed && !canEditClosed(s, project(rec.projectId)!)) {
    return fail(`A closed ${label.toLowerCase()} can only be edited by the project manager.`, 403);
  }
  const blocked = writeBlocked(rec.projectId);
  if (blocked) return blocked;
  delete body.dateRaised;
  if (!full)
    for (const key of Object.keys(body))
      if (key !== "id" && !ownerFields.includes(key)) delete body[key];
  return null;
}

// ---- Risks ----

function riskRows(params: Record<string, string>, s: Session): Risk[] {
  const visible = visibility(s);
  const statuses = ids(params.statuses);
  const categories = ids(params.categories);
  return W.risks
    .filter(
      (r) =>
        !r.inactive &&
        visible(r.projectId, r.ownerId, r.raisedById) &&
        matches(params.q, r.ref, r.description) &&
        (!params.projectId || r.projectId === params.projectId) &&
        (!statuses.length || statuses.includes(String(RISK_STATUS[r.status]))) &&
        (!categories.length || categories.includes(r.categoryId)),
    )
    .sort(newest);
}

function riskRow(r: Risk, s: Session): RiskRow {
  const p = project(r.projectId)!;
  return {
    id: r.id,
    ref: r.ref,
    project: projectRef(p),
    dateRaised: r.raised,
    raisedBy: personRef(r.raisedById),
    category: categoryRef(r.categoryId),
    description: r.description,
    status: { id: String(RISK_STATUS[r.status]), name: r.status },
    riskProbability: r.likelihood,
    riskImpact: r.impact,
    personAccountable: personRef(r.ownerId),
    mitigationActions: r.mitigation,
    contingencyPlan: r.contingency,
    additionalComments: r.comments,
    access: rowAccess(s, p, r.ownerId, r.raisedById, r.status === "Closed"),
  };
}

/** Open / Monitoring risks by exposure band (score = likelihood × impact: ≥15 Critical, ≥8 High). */
function riskSummary(rows: Risk[]): RiskSummary {
  const out = { open: 0, monitoring: 0, highExposure: 0, byBand: { Critical: 0, High: 0, Low: 0 } };
  for (const r of rows) {
    if (r.status === "Open") out.open += 1;
    else if (r.status === "Monitoring") out.monitoring += 1;
    else continue;
    const score = r.likelihood * r.impact;
    if (score >= 15) {
      out.highExposure += 1;
      out.byBand.Critical += 1;
    } else if (score >= 8) out.byBand.High += 1;
    else out.byBand.Low += 1;
  }
  return out;
}

// ---- Issues ----

function issueRows(params: Record<string, string>, s: Session): Issue[] {
  const visible = visibility(s);
  const statuses = ids(params.statuses);
  const categories = ids(params.categories);
  const severities = ids(params.severities);
  return W.issues
    .filter(
      (i) =>
        visible(i.projectId, i.ownerId, i.raisedById) &&
        matches(params.q, i.ref, i.description) &&
        (!params.projectId || i.projectId === params.projectId) &&
        (!statuses.length || statuses.includes(String(ISSUE_STATUS[i.status]))) &&
        (!categories.length || categories.includes(i.categoryId)) &&
        (!severities.length || severities.includes(String(ISSUE_SEVERITY[i.severity]))),
    )
    .sort(newest);
}

function issueRow(i: Issue, s: Session): IssueRow {
  const p = project(i.projectId)!;
  return {
    id: i.id,
    ref: i.ref,
    project: projectRef(p),
    dateRaised: i.raised,
    raisedBy: personRef(i.raisedById),
    linkedRisk: {
      id: i.linkedRiskId,
      name: W.risks.find((r) => r.id === i.linkedRiskId)?.ref ?? "",
    },
    category: categoryRef(i.categoryId),
    description: i.description,
    severity: { id: String(ISSUE_SEVERITY[i.severity]), name: i.severity },
    assignedTo: personRef(i.ownerId),
    resolutionPlan: i.resolutionPlan,
    resolutionTargetDate: i.target,
    status: { id: String(ISSUE_STATUS[i.status]), name: i.status },
    additionalComments: i.comments,
    resolutionDate: i.resolved,
    businessImpact: i.businessImpact,
    escalated: i.escalated ? "T" : "F",
    access: rowAccess(s, p, i.ownerId, i.raisedById, i.status === "Closed"),
  };
}

/** Live issues (Open / In Progress): critical, overdue (target before today) and by severity. */
function issueSummary(rows: Issue[]): IssueSummary {
  const out = {
    open: 0,
    inProgress: 0,
    critical: 0,
    overdue: 0,
    bySeverity: { Critical: 0, High: 0, Medium: 0, Low: 0 },
  };
  for (const i of rows) {
    if (i.status === "Open") out.open += 1;
    else if (i.status === "In Progress") out.inProgress += 1;
    else continue;
    if (i.severity === "Critical") out.critical += 1;
    out.bySeverity[i.severity] += 1;
    if (i.target && i.target < TODAY) out.overdue += 1;
  }
  return out;
}

// ---- Change requests ----

/** The role a CR waits on (custrecord_itbs_ppm_prjcr_nextapprovcode) while pending. */
const STAGE: Partial<
  Record<CrStatus, { code: RoleKey; role: "Account Manager" | "Sales Director" }>
> = {
  pendingAM: { code: "account_manager", role: "Account Manager" },
  pendingSD: { code: "sales_director", role: "Sales Director" },
};
const CR_STATUS: Record<CrStatus, { id: string; name: string }> = {
  draft: { id: "", name: "Draft" },
  pendingAM: { id: "1", name: "Pending Approval" },
  pendingSD: { id: "1", name: "Pending Approval" },
  approved: { id: "2", name: "Approved" },
  rejected: { id: "3", name: "Rejected" },
};

const projectScope = (s: Session) => new Set(projectsInScope(s).map((p) => p.id));

/** permissions.getChangeRequestScopeFilter: a sales director approves only his team's projects
 *  (never his own); every other role keeps the project scope. */
function approvalScope(s: Session): Set<string> {
  if (s.role !== "sales_director") return projectScope(s);
  const team = new Set(teamOf(s.employeeId));
  return new Set(W.projects.filter((p) => team.has(p.amId)).map((p) => p.id));
}

/** get_utils.crDraftFilters: drafts belong to their creator (PMO / admin see all). */
const seesDraft = (s: Session, cr: ChangeRequest) =>
  cr.status !== "draft" || cr.raisedById === s.employeeId || PMO_ROLES.includes(s.role);

/** NetSuite datetime text of a note record ("14/07/2026 10:15 am"); past notes at a steady office hour. */
function noteStamp(date: string, seed: string): string {
  const now = new Date();
  const minutes =
    date === TODAY ? now.getHours() * 60 + now.getMinutes() : Math.floor(between(seed, 480, 1050));
  const h = Math.floor(minutes / 60);
  return `${fmtDmy(date)} ${h > 12 ? h - 12 : h}:${String(minutes % 60).padStart(2, "0")} ${h >= 12 ? "pm" : "am"}`;
}

const crRow = (cr: ChangeRequest): ChangeRequestRow => ({
  id: cr.id,
  date: fmtDmy(cr.raisedOn),
  reference: cr.ref,
  title: cr.title,
  project: projectLabel(project(cr.projectId)!),
  description: cr.description,
  nextApprover: STAGE[cr.status]?.role,
  status: CR_STATUS[cr.status].name,
});

function crDetails(cr: ChangeRequest, s: Session): ChangeRequestDetails {
  const stage = STAGE[cr.status];
  const last = cr.history[cr.history.length - 1];
  return {
    id: cr.id,
    ref: cr.ref,
    title: cr.title,
    description: cr.description,
    scopeImpact: cr.impact.scope,
    scheduleImpact: cr.impact.schedule,
    costImpact: cr.impact.cost,
    qualityImpact: cr.impact.quality,
    project: projectRef(project(cr.projectId)!),
    latModifiedBy: personRef(last?.approverId ?? cr.raisedById),
    issuedBy: personRef(cr.raisedById),
    status: {
      id: CR_STATUS[cr.status].id,
      name: stage ? `${CR_STATUS[cr.status].name} - ${stage.role}` : CR_STATUS[cr.status].name,
    },
    canApprove: stage?.code === s.role && approvalScope(s).has(cr.projectId),
    approvalNotes: cr.history
      .filter((h) => h.status === "Approved" || h.status === "Rejected")
      .map((h, n) => ({
        date: noteStamp(h.date, `${cr.id}-${n}`),
        notes: h.notes,
        role: h.role,
        approver: personRef(h.approverId),
        approvalStatus: { id: String(CR_APPROVAL_STATUS[h.status]), name: h.status },
      })),
    attachments: cr.attachments,
  };
}

// ---- Lessons learned ----

function lessonRow(c: (typeof W.closures)[number]): LessonLearnedRow {
  const p = project(c.projectId)!;
  const approved = c.status === "approved";
  const lessons = c.lessons!;
  return {
    id: String(8000 + Number(p.id)),
    project: { id: p.id, name: p.name },
    projectRef: p.ref,
    customer: customerRef(p),
    projectManager: personRef(p.pmId),
    projectStatus: statusRef(p),
    classification: classificationRef(p),
    lessonClassification: refOf(
      W.lessonClassifications.find((l) => l.id === lessons.classificationId),
    ),
    closureType: approved ? (c.type === "closure" ? "closure" : "conditional") : "",
    whatWentWell: lessons.wentWell,
    whatToImprove: lessons.improve,
    recommendation: lessons.recommendation,
    submittedBy: personRef(c.submittedById),
    submittedOn: c.submittedOn,
    approvedBy: personRef(approved ? c.decidedById : ""),
    approvedOn: approved ? (c.decidedOn ?? "") : "",
  };
}

export const governance: HandlerMap = {
  GET_PROJECT_RISKS: ({ params, session }) => {
    if (truthy(params.isLinkedRisks) && !params.projectId) return ok([], { totalCount: 0 });
    const rows = riskRows(params, session);
    const { rows: page, totalCount } = paginate(rows, params, 10);
    return ok(
      page.map((r) => riskRow(r, session)),
      {
        totalCount,
        ...(params.includeSummary === "T" ? { summary: riskSummary(rows) } : {}),
      },
    );
  },

  GET_PROJECT_ISSUES: ({ params, session }) => {
    const rows = issueRows(params, session);
    const { rows: page, totalCount } = paginate(rows, params, 10);
    return ok(
      page.map((i) => issueRow(i, session)),
      {
        totalCount,
        ...(params.includeSummary === "T" ? { summary: issueSummary(rows) } : {}),
      },
    );
  },

  CREATE_PROJECT_RISK: ({ body, session }) => {
    let r = W.risks.find((x) => x.id === String(body.id ?? ""));
    if (body.id) {
      if (!r) return notFound("Risk");
      const rec = {
        projectId: r.projectId,
        ownerId: r.ownerId,
        raisedById: r.raisedById,
        closed: r.status === "Closed",
      };
      const error = editGate(body, session, rec, "Risk", ["mitigationAction", "contingencyPlan"]);
      if (error) return error;
    } else {
      const error = createGate(body, session, "personAccountable");
      if (error) return error;
      r = {
        id: nextId(),
        ref: nextRef(
          W.risks.map((x) => x.ref),
          "RSK",
        ),
        projectId: String(body.project),
        categoryId: "",
        description: "",
        likelihood: 1,
        impact: 1,
        status: "Open",
        ownerId: "",
        raisedById: session.employeeId,
        raised: TODAY,
        mitigation: "",
        contingency: "",
        comments: "",
        inactive: false,
      };
      W.risks.push(r);
    }
    // Like the backend, only the values sent (non-empty) change.
    if (body.dateRaised) r.raised = body.dateRaised;
    if (body.project) r.projectId = String(body.project);
    if (body.category) r.categoryId = String(body.category);
    if (body.description) r.description = body.description;
    if (body.mitigationAction !== undefined) r.mitigation = body.mitigationAction;
    if (body.contingencyPlan !== undefined) r.contingency = body.contingencyPlan;
    if (body.personAccountable) r.ownerId = String(body.personAccountable);
    if (body.status) r.status = nameOf<RiskStatus>(RISK_STATUS, body.status) ?? r.status;
    if (body.additionalComments !== undefined) r.comments = body.additionalComments;
    if (body.probability) r.likelihood = Number(body.probability);
    if (body.impact) r.impact = Number(body.impact);
    if (body.isInactive !== undefined) r.inactive = body.isInactive === true;
    return { statusCode: 200, ref: r.ref, message: "Risk logged successfully." };
  },

  CREATE_PROJECT_ISSUE: ({ body, session }) => {
    let i = W.issues.find((x) => x.id === String(body.id ?? ""));
    if (body.id) {
      if (!i) return notFound("Issue");
      const rec = {
        projectId: i.projectId,
        ownerId: i.ownerId,
        raisedById: i.raisedById,
        closed: i.status === "Closed",
      };
      const error = editGate(body, session, rec, "Issue", [
        "resolutionPlan",
        "resolutionDate",
        "additionalComments",
      ]);
      if (error) return error;
    } else {
      const error = createGate(body, session, "assignedTo");
      if (error) return error;
    }
    if (body.linkedRisk) {
      const riskProject = W.risks.find((r) => r.id === String(body.linkedRisk))?.projectId;
      if (riskProject !== String(body.project || i?.projectId)) {
        return fail("The linked risk must belong to the same project as the issue.");
      }
    }
    if (!i) {
      i = {
        id: nextId(),
        ref: nextRef(
          W.issues.map((x) => x.ref),
          "ISS",
        ),
        projectId: String(body.project),
        linkedRiskId: "",
        categoryId: "",
        description: "",
        severity: "Medium",
        status: "Open",
        escalated: false,
        ownerId: "",
        raisedById: session.employeeId,
        raised: TODAY,
        target: "",
        resolved: "",
        businessImpact: "",
        resolutionPlan: "",
        comments: "",
      };
      W.issues.push(i);
    }
    const wasClosed = i.status === "Closed";
    if (body.dateRaised) i.raised = body.dateRaised;
    if (body.project) i.projectId = String(body.project);
    if (body.status) i.status = nameOf<IssueStatus>(ISSUE_STATUS, body.status) ?? i.status;
    if (body.linkedRisk) i.linkedRiskId = String(body.linkedRisk);
    if (body.category) i.categoryId = String(body.category);
    if (body.description) i.description = body.description;
    if (body.severity) i.severity = nameOf<Severity>(ISSUE_SEVERITY, body.severity) ?? i.severity;
    if (body.assignedTo) i.ownerId = String(body.assignedTo);
    if (body.resolutionPlan !== undefined) i.resolutionPlan = body.resolutionPlan;
    if (body.targetResolutionDate) i.target = body.targetResolutionDate;
    if (body.escalationFlag !== undefined) i.escalated = !!body.escalationFlag;
    if (body.additionalComments !== undefined) i.comments = body.additionalComments;
    if (typeof body.businessImpact === "string") i.businessImpact = body.businessImpact;
    // Closing an issue stamps today's resolution date.
    if (i.status === "Closed" && !wasClosed) i.resolved = TODAY;
    else if (body.resolutionDate) i.resolved = body.resolutionDate;
    return { statusCode: 200, ref: i.ref, message: "Issue logged successfully." };
  },

  GET_PROJECT_CHANGE_REQUESTS: ({ params, session }) => {
    const pending = params.pendingApproval === "T";
    const scope = pending ? approvalScope(session) : projectScope(session);
    const statuses = ids(params.statuses);
    const rows = W.changeRequests
      .filter(
        (cr) =>
          scope.has(cr.projectId) &&
          seesDraft(session, cr) &&
          matches(params.q, cr.ref, cr.title) &&
          (!pending || STAGE[cr.status]?.code === session.role) &&
          (!params.projectId || cr.projectId === params.projectId) &&
          (!statuses.length || statuses.includes(CR_STATUS[cr.status].id)),
      )
      .sort((a, b) => b.raisedOn.localeCompare(a.raisedOn) || Number(b.id) - Number(a.id));
    const { rows: page, totalCount } = paginate(rows, params, 10);
    return ok(page.map(crRow), { totalCount });
  },

  GET_PROJECT_CHANGE_REQUEST_DETAILS: ({ params, session }) => {
    if (!Number(params.id)) return fail("Missing id parameter");
    const cr = W.changeRequests.find((x) => x.id === params.id);
    if (!cr || !projectScope(session).has(cr.projectId) || !seesDraft(session, cr)) {
      return notFound("Change request");
    }
    return ok(crDetails(cr, session));
  },

  CREATE_PROJECT_CR: ({ body, session }) => {
    const projectId = String(body.project?.id ?? "");
    if (!projectId) return fail("No project found.");
    if (!canAccessProject(session, projectId)) return notFound("Project");
    const blocked = writeBlocked(projectId);
    if (blocked) return blocked;
    let cr = W.changeRequests.find((x) => x.id === String(body.id ?? ""));
    if (body.id) {
      if (!cr || !canAccessProject(session, cr.projectId) || !seesDraft(session, cr)) {
        return notFound("Change request");
      }
      const removed: string[] = body.removedAttachmentIds ?? [];
      cr.attachments = cr.attachments.filter((a) => !removed.includes(a.id));
    } else {
      cr = {
        id: nextId(),
        ref: nextRef(
          W.changeRequests.map((x) => x.ref),
          "CR",
        ),
        projectId,
        title: "",
        description: "",
        impact: { scope: "", schedule: "", cost: "", quality: "" },
        status: "draft",
        raisedById: session.employeeId,
        raisedOn: TODAY,
        history: [],
        attachments: [],
      };
      W.changeRequests.push(cr);
    }
    const draft = body.subaction === "draft";
    cr.projectId = projectId;
    cr.title = String(body.title ?? "");
    cr.description = String(body.description ?? "");
    cr.impact = {
      scope: String(body.scopeImpact ?? ""),
      schedule: String(body.scheduleImpact ?? ""),
      cost: String(body.costImpact ?? ""),
      quality: String(body.qualityImpact ?? ""),
    };
    for (const d of body.documents ?? [])
      cr.attachments.push({ id: nextId(), name: String(d.name) });
    // Sending (or resending a draft / rejected CR) restarts the approval at the account manager.
    if (!draft) {
      const status = cr.history.length ? "Resubmitted" : "Submitted";
      cr.history.push({
        date: TODAY,
        approverId: session.employeeId,
        role: "Project Manager",
        status,
        notes: "",
      });
    }
    cr.status = draft ? "draft" : "pendingAM";
    return {
      statusCode: 200,
      ref: cr.ref,
      message: draft ? "CR saved as draft." : "CR Raised successfully.",
    };
  },

  PROJECT_CR_APPROVAL: ({ body, session }) => {
    if (body.subaction !== "APPROVE" && body.subaction !== "REJECT")
      return fail("Invalid decision.");
    const cr = W.changeRequests.find((x) => x.id === String(body.id ?? ""));
    if (!cr || !approvalScope(session).has(cr.projectId)) return notFound("Change request");
    const stage = STAGE[cr.status];
    if (!stage) return fail("This change request is not awaiting approval.");
    if (session.role !== "admin" && stage.code !== session.role) {
      return fail("This change request is not awaiting your approval.");
    }
    const approve = body.subaction === "APPROVE";
    cr.status = !approve ? "rejected" : cr.status === "pendingAM" ? "pendingSD" : "approved";
    cr.history.push({
      date: TODAY,
      approverId: session.employeeId,
      role: stage.role,
      status: approve ? "Approved" : "Rejected",
      notes: String(body.notes ?? ""),
    });
    return { statusCode: 200, message: "CR processed." };
  },

  GET_LESSONS_LEARNED: ({ params }) => {
    const rows = W.closures
      .filter((c) => {
        const p = project(c.projectId);
        const l = c.lessons;
        const approvedOn = c.status === "approved" ? (c.decidedOn ?? "") : "";
        return (
          !!p &&
          !!l &&
          !!(l.wentWell || l.improve || l.recommendation) &&
          matches(params.q, p.ref, p.name) &&
          (!params.customer || p.customerId === params.customer) &&
          (!params.classification || p.classificationId === params.classification) &&
          (!params.projectManager || p.pmId === params.projectManager) &&
          (!params.lessonClassification || l.classificationId === params.lessonClassification) &&
          (!params.department || p.departmentIds.includes(params.department)) &&
          (!params.dateFrom || (!!approvedOn && approvedOn >= params.dateFrom)) &&
          (!params.dateTo || (!!approvedOn && approvedOn <= params.dateTo))
        );
      })
      .sort((a, b) => b.submittedOn.localeCompare(a.submittedOn));
    const { rows: page, totalCount } = paginate(rows, params, 10);
    return ok(page.map(lessonRow), { totalCount });
  },
};
