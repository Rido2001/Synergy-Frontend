// Project closure: system checks, the closure record, the PM's request (closure / conditional /
// extension) and the PMO decision — the rules of post_utils.createProjectClosureRecord and
// projectClosureApprovalHandler.
import type { ClosureChecklistCategory, ClosureChecklistResult, ClosureFlag, ProjectClosureDetails } from "@/lib/data-api";
import { MONTH_NAMES, TODAY, addMonths, daysBetween, fmtDmy } from "../clock";
import {
  STATUS,
  W,
  employee,
  personRef,
  projectLabel,
  refOf,
  type Closure,
  type Project,
} from "../world";
import { daysOverdue, openAmount } from "../world/metrics";
import { addFiles, fileRow } from "./projects-files";
import { unbilledOrders } from "./projects-finance";
import { allocatedHours, approvedTime, notFound, scopedProject } from "./projects-common";
import { fail, ok, type HandlerMap } from "./types";

const CHECKS: Record<ClosureChecklistCategory, string> = {
  taskAndMilestones: "All tasks & milestones completed",
  billing: "Billing complete",
  collection: "Collection complete",
  timesheetsAndExpenses: "All timesheets & expenses approved",
};
const REQUEST_LABEL = { closure: "Closure", conditional: "Conditional Closure", extension: "Conditional Closure Extension" };
const PERIODS = [3, 6, 9, 12];
const ACTION_WINDOW_DAYS = 30;

function runCheck(p: Project, id: ClosureChecklistCategory): ClosureChecklistResult {
  if (id === "taskAndMilestones") {
    const time = approvedTime(p.id);
    const tasks = W.tasks.filter((t) => t.projectId === p.id);
    const family = (taskId: string) => [taskId, ...tasks.filter((t) => t.parentId === taskId).map((t) => t.id)];
    const actual = (taskId: string) =>
      [...time].filter(([k]) => family(taskId).includes(k.split("-")[0])).reduce((s, [, v]) => s + v.hours, 0);
    const open = tasks.filter((t) => t.status !== "COMPLETE");
    const milestones = open.filter((t) => t.kind === "milestone").map((t) => ({ name: t.name, endDate: fmtDmy(t.end) }));
    const rows = open
      .filter((t) => t.kind !== "milestone")
      .map((t) => ({
        name: t.name,
        endDate: fmtDmy(t.end),
        estimatedWork: family(t.id).reduce((s, id) => s + allocatedHours(id), 0),
        actualWork: actual(t.id),
      }));
    return { passed: !open.length, milestones, tasks: rows };
  }
  if (id === "billing") {
    const orders = unbilledOrders(p).map((o) => ({ ...o, date: fmtDmy(o.date) }));
    return { passed: !orders.length, orders };
  }
  if (id === "collection") {
    const invoices = W.invoices
      .filter((i) => i.projectId === p.id && openAmount(i) > 0)
      .map((i) => ({ id: i.id, ref: i.ref, dueDate: fmtDmy(i.dueDate), amount: i.amount + i.tax, outstanding: openAmount(i), overdueDays: daysOverdue(i) }));
    return { passed: !invoices.length, invoices };
  }
  const pending = new Map<string, { employee: string; month: string; year: string }>();
  for (const l of W.timeLines.filter((x) => x.projectId === p.id && x.status === "pending")) {
    pending.set(`${l.employeeId}-${l.month}`, {
      employee: employee(l.employeeId)?.name ?? "",
      month: MONTH_NAMES[Number(l.month.slice(5)) - 1],
      year: l.month.slice(0, 4),
    });
  }
  const expenses = W.expenses
    .filter((e) => e.projectId === p.id && e.statusId === 1)
    .map((e) => ({ employee: employee(e.employeeId)?.name ?? "", ref: e.ref, date: fmtDmy(e.date), project: projectLabel(p), amount: e.lines.reduce((s, l) => s + l.amount, 0) }));
  return { passed: !pending.size && !expenses.length, timesheets: [...pending.values()], expenses };
}

const countOf = (r: ClosureChecklistResult) =>
  (["tasks", "milestones", "orders", "invoices", "timesheets", "expenses"] as const).reduce((n, k) => n + (r[k]?.length ?? 0), 0);

const flagOf = (p: Project, check: ClosureChecklistCategory): ClosureFlag => ({
  check,
  label: CHECKS[check],
  count: Math.max(1, countOf(runCheck(p, check))),
});

// What the closure record holds beyond the world's Closure: when the conditional closure was approved
// (kept through extensions) and the files uploaded through closure.
const conditionalApprovedOn = new Map(W.closures.filter((c) => c.expiry).map((c) => [c.projectId, c.decidedOn ?? ""]));
const closureFiles = new Map(
  W.closures.map((c) => [c.projectId, W.files.filter((f) => f.projectId === c.projectId && f.category === "Signed Closure Report").map((f) => f.id)]),
);

function details(p: Project, c: Closure | undefined): ProjectClosureDetails {
  const files = (closureFiles.get(p.id) ?? []).flatMap((id) => W.files.filter((f) => f.id === id)).map((f) => fileRow(f, p));
  if (!c) return { files };
  const signed = W.files.find((f) => f.id === (c.signedDocId ?? closureFiles.get(p.id)?.[0]));
  const approved = c.status === "approved";
  return {
    lessonClassification: refOf(W.lessonClassifications.find((l) => l.id === c.lessons?.classificationId)),
    whatWentWell: c.lessons?.wentWell ?? "",
    whatToImprove: c.lessons?.improve ?? "",
    recommendation: c.lessons?.recommendation ?? "",
    remarks: c.remarks ?? "",
    submittedOn: fmtDmy(c.submittedOn),
    approvedOn: approved ? fmtDmy(c.decidedOn ?? "") : "",
    submittedBy: personRef(c.submittedById),
    approvedBy: approved ? personRef(c.decidedById) : personRef(""),
    type: c.expiry ? "conditional" : "",
    request: c.type,
    reason: c.reason,
    flags: c.flagged.map((id) => flagOf(p, id as ClosureChecklistCategory)),
    signedDocument: signed ? { id: signed.id, name: signed.name } : null,
    months: c.months ?? 0,
    conditionalApprovedOn: conditionalApprovedOn.get(p.id) ?? "",
    expiry: c.expiry ?? "",
    daysToExpiry: c.expiry ? daysBetween(TODAY, c.expiry) : null,
    extensionCount: c.extensions,
    actionWindowDays: ACTION_WINDOW_DAYS,
    files,
  };
}

export const projectClosure: HandlerMap = {
  GET_PROJECT_CLOSURE_DETAILS: ({ params, session }) => {
    if (!params.projectId) return ok([]);
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    return ok(details(p, W.closures.find((c) => c.projectId === p.id)));
  },

  GET_PROJECT_CLOSURE_CHECKLIST: ({ params, session }) => {
    if (!params.project) return fail("No project found.", 500);
    const p = scopedProject(session, params.project);
    if (!p) return notFound("Project");
    const isPmo = ["pmo", "portfolio_manager", "admin"].includes(session.role);
    if (!isPmo && p.pmId !== session.employeeId) return fail("Only PM can process closure.", 500);
    if (!(params.checklistAction in CHECKS)) return fail("No project found.", 500);
    return ok(runCheck(p, params.checklistAction as ClosureChecklistCategory));
  },

  CREATE_PROJECT_CLOSURE_RECORD: ({ body, session }) => {
    if (!body.project?.id) return fail("No project found.");
    const p = scopedProject(session, String(body.project.id));
    if (!p) return notFound("Project");
    const requestType = (body.requestType || "closure") as Closure["type"];
    if (!REQUEST_LABEL[requestType]) return fail("Invalid closure request.");
    if (p.statusId === STATUS.CLOSED) return fail("This project is closed and can no longer be changed.");
    if (p.statusId === STATUS.PENDING_CLOSURE || p.statusId === STATUS.PENDING_CONDITIONAL) return fail("A closure request is already pending PMO approval.");

    const c = W.closures.find((x) => x.projectId === p.id);
    const fromConditional = p.statusId === STATUS.CONDITIONALLY_CLOSED;
    if (fromConditional) {
      if (requestType === "conditional") return fail("This project is already under conditional closure.");
      if (c?.expiry && daysBetween(TODAY, c.expiry) > ACTION_WINDOW_DAYS) {
        return fail(`Extensions and final closure can be requested from ${ACTION_WINDOW_DAYS} days before the grace period expires.`);
      }
    } else if (requestType === "extension") return fail("Only a conditionally closed project can be extended.");

    const months = Number(body.months) || 0;
    const needsPeriod = requestType === "conditional" || requestType === "extension";
    if (needsPeriod && !PERIODS.includes(months)) return fail("Select a grace period of 3, 6, 9 or 12 months.");
    if (requestType !== "extension" && !body.signedDocument?.base64) return fail("A signed closure document is required.");
    const flags = requestType === "extension" ? [] : (Object.keys(CHECKS) as ClosureChecklistCategory[]).filter((id) => !runCheck(p, id).passed).map((id) => flagOf(p, id));
    const reason = String(body.reason ?? "").trim();
    if (!reason && (needsPeriod || flags.length)) {
      return {
        statusCode: 400,
        message: needsPeriod ? "A reason is required for a conditional closure or extension." : "A reason is required because some closure checks are flagged.",
        data: { flags },
      };
    }

    const signed = body.signedDocument?.base64 ? addFiles(p, [body.signedDocument], session, "Signed Closure Report")[0] : undefined;
    const others = addFiles(p, body.documents ?? [], session);
    closureFiles.set(p.id, [...(closureFiles.get(p.id) ?? []), ...[signed, ...others].flatMap((f) => (f ? [f.id] : []))]);

    const record: Closure = c ?? { projectId: p.id, type: requestType, status: "pending", submittedOn: TODAY, submittedById: session.employeeId, reason: "", flagged: [], extensions: 0 };
    Object.assign(record, {
      type: requestType,
      status: "pending",
      submittedOn: TODAY,
      submittedById: session.employeeId,
      reason,
      flagged: flags.map((f) => f.check),
      remarks: "",
      decidedOn: undefined,
      decidedById: undefined,
      ...(needsPeriod ? { months } : {}),
      ...(signed ? { signedDocId: signed.id } : {}),
      ...(requestType !== "extension"
        ? {
            lessons: {
              classificationId: body.lessonClassification?.id ?? "",
              wentWell: body.whatWentWell ?? "",
              improve: body.whatToImprove ?? "",
              recommendation: body.recommendation ?? "",
            },
          }
        : {}),
    });
    if (!c) W.closures.push(record);
    p.statusId = needsPeriod || fromConditional ? STATUS.PENDING_CONDITIONAL : STATUS.PENDING_CLOSURE;
    return { statusCode: 200, message: `${REQUEST_LABEL[requestType]} submitted to PMO.`, data: { flags } };
  },

  PROJECT_CLOSURE_APPROVAL: ({ body, session }) => {
    if (!body.project?.id) return fail("No project found.");
    const p = scopedProject(session, String(body.project.id));
    if (!p) return notFound("Project");
    if (body.subaction !== "APPROVE" && body.subaction !== "REJECT") return fail("Invalid decision.");
    if (p.statusId !== STATUS.PENDING_CLOSURE && p.statusId !== STATUS.PENDING_CONDITIONAL) return fail("There is no closure request pending approval.");
    const c = W.closures.find((x) => x.projectId === p.id);
    if (!c) return notFound("Closure request");

    const wasConditional = !!c.expiry;
    c.decidedOn = TODAY;
    c.decidedById = session.employeeId;
    if (body.subaction === "APPROVE") {
      c.status = "approved";
      if (c.type === "conditional") {
        c.expiry = addMonths(TODAY, c.months ?? 0);
        c.extensions = 0;
        conditionalApprovedOn.set(p.id, TODAY);
        p.statusId = STATUS.CONDITIONALLY_CLOSED;
      } else if (c.type === "extension") {
        c.expiry = addMonths(c.expiry ?? TODAY, c.months ?? 0);
        c.extensions += 1;
        p.statusId = STATUS.CONDITIONALLY_CLOSED;
      } else p.statusId = STATUS.CLOSED;
    } else {
      // A request from a conditional state goes back to Conditionally Closed, expiry unchanged.
      c.status = "rejected";
      c.remarks = String(body.rejectReason ?? "");
      p.statusId = c.type === "extension" || wasConditional ? STATUS.CONDITIONALLY_CLOSED : STATUS.PMO_REJECTED;
    }
    return { statusCode: 200, message: `${REQUEST_LABEL[c.type]} ${body.subaction === "APPROVE" ? "approved" : "rejected"}.` };
  },
};
