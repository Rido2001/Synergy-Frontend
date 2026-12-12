// Projects: list and record, Gantt, team, create / edit, activity log, status report and the
// PM's managed projects. Budget, files, money records and closure live in projects-*.ts.
import type { GanttDependency, GanttRow } from "@/components/gantt/types";
import type {
  ActivityEntry,
  NamedRef,
  Phase,
  ProjectGanttResourceData,
  ProjectGanttTaskData,
  ProjectResource,
  ProjectRow,
} from "@/lib/data-api";
import type { StatusReportData } from "@/lib/generatePSR";
import { TODAY, daysBetween, fmtDmy, fmtMdy, parse } from "../clock";
import { rng } from "../rng";
import {
  W,
  classificationRef,
  customerRef,
  departmentRef,
  employee,
  nextId,
  personRef,
  projectLabel,
  projectsInScope,
  statusRef,
  subsidiaryRef,
  type Project,
  type Task,
  type Template,
} from "../world";
import { budgetOf, budgetRag, consumedPct, planOf, revenueOf, revenueRag, scheduleRag, worst } from "../world/metrics";
import { projectClosure } from "./projects-closure";
import { allocatedHours, approvedTime, mergeSpan, notFound, pctText, projectRef, scopedProject, TASK_STATUS_NAME, type Span } from "./projects-common";
import { projectFiles } from "./projects-files";
import { projectFinance } from "./projects-finance";
import { projectBudget } from "./projects-wbs";
import { fail, matches, ok, paginate, truthy, type HandlerMap } from "./types";

/** Statuses the portal may set (Pending, Awarded, In Progress). */
const PORTAL_STATUSES = ["4", "5", "2"];
const TEMPLATE_BY_DEPT: Record<string, Template> = { "101": "erp", "102": "cloud", "103": "data", "104": "cyber", "105": "digital" };

/** Projected End Date edits (the calculated end keeps following the tasks). */
const projectedEnd = new Map<string, string>();
const projectedEndOf = (p: Project) => projectedEnd.get(p.id) ?? p.end;

const tasksOf = (p: Project) => W.tasks.filter((t) => t.projectId === p.id).sort((a, b) => Number(a.id) - Number(b.id));
/** The calculated end follows the last task. */
const calculatedEnd = (p: Project) => tasksOf(p).reduce((m, t) => (t.end > m ? t.end : m), "") || p.end;
const estimatedHours = (p: Project) =>
  Math.round(W.allocations.filter((a) => a.projectId === p.id).reduce((s, a) => s + a.hours, 0) / 8) * 8;
const departmentRefs = (p: Project) => p.departmentIds.map(departmentRef);
const initials = (name: string) =>
  name.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const hoursText = (h: number) => `${Math.round(h * 10) / 10}h`;

/** "18/02/2026 10:24 am": NetSuite date-created columns carry the time. */
function createdText(p: Project): string {
  const r = rng(`created-${p.id}`);
  const hour = 8 + Math.floor(r() * 9);
  return `${fmtDmy(p.created)} ${hour > 12 ? hour - 12 : hour}:${String(Math.floor(r() * 60)).padStart(2, "0")} ${hour >= 12 ? "pm" : "am"}`;
}

function listRow(p: Project) {
  return {
    id: p.id,
    ref: p.ref,
    name: p.name,
    customer: customerRef(p),
    subsidiary: subsidiaryRef(p.subsidiaryId),
    status: statusRef(p),
    projectManager: personRef(p.pmId),
    accountManager: personRef(p.amId),
    classification: classificationRef(p),
    departments: departmentRefs(p).map((d) => d.name),
    startDate: fmtDmy(p.start),
    calculateEndDate: fmtDmy(p.end),
    estiamtedWork: String(estimatedHours(p)),
  } satisfies Partial<ProjectRow>;
}

// ---- Gantt (get_utils.getProjectTasksAssociated) ----

function ganttData(p: Project) {
  const tasks = tasksOf(p);
  const time = approvedTime(p.id);
  const children = (id: string) => tasks.filter((t) => t.parentId === id);
  const rollUp = (t: Task, leaf: (t: Task) => Span | null): Span | null => {
    const kids = children(t.id);
    return kids.length ? kids.reduce<Span | null>((s, k) => mergeSpan(s, rollUp(k, leaf)), null) : leaf(t);
  };
  const estimate = (t: Task): number => {
    const kids = children(t.id);
    return kids.length ? kids.reduce((s, k) => s + estimate(k), 0) : allocatedHours(t.id);
  };
  const leafActual = (t: Task) => [...time].filter(([k]) => k.startsWith(`${t.id}-`)).reduce<Span | null>((s, [, v]) => mergeSpan(s, v), null);

  const rows: (GanttRow & { resourceId?: string })[] = [];
  const projectDependencies: GanttDependency[] = [];
  for (const t of tasks) {
    const summary = t.kind === "summary";
    const milestone = t.kind === "milestone";
    const status = TASK_STATUS_NAME[t.status];
    const planned = rollUp(t, (x) => ({ start: x.start, end: x.end, hours: 0 }))!;
    const baseline = milestone ? null : rollUp(t, (x) => (x.baselineStart && x.baselineEnd ? { start: x.baselineStart, end: x.baselineEnd, hours: 0 } : null));
    const actual = milestone ? null : rollUp(t, leafActual);
    const allocs = W.allocations.filter((a) => a.taskId === t.id);
    const resources = [...new Set(allocs.map((a) => a.resourceId))].map((id) => {
      const mine = allocs.filter((a) => a.resourceId === id);
      return {
        id,
        name: personRef(id).name,
        start: mine.reduce((m, a) => (a.start < m ? a.start : m), mine[0].start),
        end: mine.reduce((m, a) => (a.end > m ? a.end : m), mine[0].end),
      };
    });
    rows.push({
      id: t.id,
      parentId: t.parentId,
      kind: t.kind,
      label: t.name,
      isSummaryTask: summary,
      isMilestones: milestone,
      defaultOpen: summary,
      badge: { text: status },
      meta: actual?.hours ? hoursText(actual.hours) : "",
      searchText: [t.name, status, ...resources.map((r) => r.name)].join(" "),
      data: {
        status,
        statusId: t.status,
        plannedStart: planned.start,
        plannedEnd: planned.end,
        baselineStart: baseline?.start ?? "",
        baselineEnd: baseline?.end ?? "",
        actualStart: t.actualStart || actual?.start || "",
        actualEnd: t.actualEnd || (t.status === "COMPLETE" && actual ? actual.end : ""),
        actualHours: actual?.hours ?? 0,
        estimatedHours: estimate(t),
        percentComplete: t.percent,
        assignees: resources.map((r) => r.name),
      } satisfies ProjectGanttTaskData,
      bars: [
        {
          start: planned.start,
          end: planned.end,
          variant: "soft",
          label: t.name,
          progress: t.percent,
          // The baseline only shows when the plan has moved off it
          ...(baseline && (baseline.start !== planned.start || baseline.end !== planned.end) ? { baseline: { start: baseline.start, end: baseline.end } } : {}),
        },
      ],
    });
    resources.forEach((r, i) => {
      const own = time.get(`${t.id}-${r.id}`);
      rows.push({
        id: `${t.id}-${r.id}-${i}`,
        resourceId: r.id,
        parentId: t.id,
        kind: "resource",
        label: r.name,
        meta: own?.hours ? hoursText(own.hours) : "",
        chip: initials(r.name),
        data: { allocStart: r.start, allocEnd: r.end, actualStart: own?.start ?? "", actualEnd: own?.end ?? "", actualHours: own?.hours ?? 0 } satisfies ProjectGanttResourceData,
        bars: [{ start: r.start, end: r.end, variant: "rail", label: r.name }],
      });
    });
    for (const pr of t.predecessors) projectDependencies.push({ fromRowId: pr.taskId, toRowId: t.id, type: pr.type });
  }
  return { labelColumnTitle: "Task / Resource", data: rows, projectDependencies };
}

// ---- Activity log ----

const ACTIVITY_TYPE: Record<string, ActivityEntry["recordType"]> = { change_request: "cr" };

function activityRow(e: (typeof W.activity)[number]): ActivityEntry {
  const r = rng(`act-${e.id}`);
  // Today's changes all happened before the demo's 09:30
  const hour = e.date === TODAY ? 8 : 8 + Math.floor(r() * 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    id: e.id,
    at: `${e.date}T${pad(hour)}:${pad(Math.floor(r() * 60))}:${pad(Math.floor(r() * 60))}`,
    recordType: ACTIVITY_TYPE[e.recordType] ?? (e.recordType as ActivityEntry["recordType"]),
    recordId: "",
    recordName: e.recordName,
    action: e.action,
    changes: e.changes.map((c) => ({ field: c.field, label: c.field, from: c.from, to: c.to })),
    actor: personRef(e.actorId),
    source: e.source === "automated" ? "script" : e.source,
  };
}

// ---- Status report (get_utils.getProjectStatusReportDetails) ----

const longDate = (iso: string) => (iso ? parse(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }) : "");

function contact(id: string) {
  const e = employee(id);
  if (!e) return { id: "", name: "", email: "", mobilePhone: "", officePhone: "" };
  const r = rng(`phone-${id}`);
  const digits = (n: number) => Array.from({ length: n }, () => Math.floor(r() * 10)).join("");
  return {
    id,
    name: e.name,
    email: e.email,
    mobilePhone: `+966 5${digits(1)} ${digits(3)} ${digits(4)}`,
    officePhone: `+966 ${e.subsidiaryId === "2" ? "12" : "11"} ${digits(3)} ${digits(4)}`,
  };
}

function statusReport(p: Project): StatusReportData {
  const na = [{ text: "N/A", status: "on-track" as const }];
  const orNa = <T,>(xs: T[]) => (xs.length ? xs : na);
  const tasks = (status: Task["status"]) =>
    orNa(
      tasksOf(p)
        .filter((t) => t.status === status)
        .map((t) => ({ text: t.name, status: t.status !== "COMPLETE" && daysBetween(t.end, TODAY) >= 1 ? ("off-track" as const) : ("on-track" as const) })),
    );
  return {
    report_date: longDate(TODAY),
    project_name: projectLabel(p),
    company: { name: subsidiaryRef(p.subsidiaryId).name, logo: "" },
    percent_complete: pctText(p.percentComplete),
    start_date: longDate(p.start),
    end_date: longDate(p.end),
    project_manager: contact(p.pmId),
    account_manager: contact(p.amId),
    // Same idea as the backend: the scorecard's overall check
    overall_status: ({ G: "on-track", A: "at-risk", R: "off-track" } as const)[
      worst(budgetRag(consumedPct(p)), revenueRag(planOf(p) ? (revenueOf(p) / planOf(p) - 1) * 100 : null), scheduleRag(p)) ?? "G"
    ],
    customer: { name: customerRef(p).name, logo: "" },
    sections: {
      completed_activities: tasks("COMPLETE"),
      in_progress: tasks("PROGRESS"),
      upcoming: tasks("NOTSTART"),
      issues: orNa(
        W.issues.filter((i) => i.projectId === p.id).map((i) => ({ text: i.description, status: i.status === "Open" ? ("high-risk" as const) : ("on-track" as const) })),
      ),
      risks: orNa(
        W.risks
          .filter((r) => r.projectId === p.id && !r.inactive)
          .map((r) => ({ text: r.description, status: r.status === "Open" ? ("high-risk" as const) : r.status === "Closed" ? ("on-track" as const) : ("at-risk" as const) })),
      ),
      areas_questions: na,
      last_report_issues: na,
    },
  };
}

const core: HandlerMap = {
  GET_PROJECTS: ({ params, session }) => {
    const is = (value: string, filter?: string) => !filter || value === filter;
    const rows = projectsInScope(session)
      .filter(
        (p) =>
          matches(params.q, p.ref, p.name) &&
          (!truthy(params.active) || p.statusId === 2 || p.statusId === 5) &&
          is(String(p.statusId), params.status) &&
          is(p.classificationId, params.classification) &&
          is(p.pmId, params.projectManager) &&
          is(p.amId, params.accountManager) &&
          is(p.customerId ?? "", params.customer) &&
          is(p.subsidiaryId, params.subsidiary) &&
          (!params.department || p.departmentIds.includes(params.department)),
      )
      .sort((a, b) => Number(b.id) - Number(a.id));
    const page = paginate(rows, params, 10);
    return ok(page.rows.map(listRow), { totalCount: page.totalCount });
  },

  GET_PROJECT: ({ params, session }) => {
    if (!params.id) return fail("Missing required parameter: id");
    const p = scopedProject(session, params.id);
    if (!p) return notFound("Project");
    const phases: Phase[] = tasksOf(p)
      .filter((t) => t.kind === "summary")
      .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
      .map((t) => ({
        id: t.id,
        name: t.name,
        start: fmtMdy(t.start),
        end: fmtMdy(t.end),
        totalWorkDays: daysBetween(t.start, t.end),
        percentageWorkComplete: pctText(t.percent),
        status: { id: t.status, name: TASK_STATUS_NAME[t.status] },
      }));
    const opportunityAttachments: NamedRef[] = W.files.filter((f) => f.projectId === p.id && f.opportunity).map((f) => ({ id: f.id, name: f.name }));
    return ok({
      ...listRow(p),
      schedulesProgress: { status: "", message: "" },
      lessonsMandatory: !!W.classifications.find((c) => c.id === p.classificationId)?.lessonsMandatory,
      percentageComplete: pctText(p.percentComplete),
      currency: "SAR",
      projectClassification: classificationRef(p),
      department: departmentRefs(p).map((d) => d.name).join(", "),
      departmentRefs: departmentRefs(p),
      opportunity: p.opportunity,
      opportunityAttachments,
      dateCreated: createdText(p),
      calculateEndDate: fmtDmy(calculatedEnd(p)),
      projectedEndDate: fmtDmy(projectedEndOf(p)),
      startDateIso: p.start,
      projectedEndDateIso: projectedEndOf(p),
      correctiveAction: p.correctiveAction,
      phases,
      openIssues: W.issues.filter((i) => i.projectId === p.id && i.status === "Open").length,
      openRisks: W.risks.filter((r) => r.projectId === p.id && !r.inactive && r.status === "Open").length,
      budjet: budgetOf(p),
    } satisfies Omit<ProjectRow, "budget"> & { budjet: object });
  },

  GET_TASKS_ASSOCIATED: ({ params, session }) => {
    if (!params.projectId) return fail("Missing required parameter: projectId");
    const p = scopedProject(session, params.projectId);
    return p ? ok(ganttData(p)) : notFound("Project");
  },

  GET_PROJECT_RESOURCES: ({ params, session }) => {
    const scope = new Set(projectsInScope(session).map((p) => p.id));
    const rows = W.allocations
      .filter((a) => scope.has(a.projectId) && (!params.projectId || a.projectId === params.projectId))
      .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
    return ok(
      rows.map((a) => {
        const p = W.projects.find((x) => x.id === a.projectId)!;
        return {
          id: a.id,
          resouce: personRef(a.resourceId),
          customer: customerRef(p),
          project: projectRef(p),
          task: { id: a.taskId, name: W.tasks.find((t) => t.id === a.taskId)?.name ?? "" },
          allocationUnit: { id: "P", name: "Percent of Time" },
          allocationType: a.allocationType === "2" ? { id: "2", name: "Soft" } : { id: "1", name: "Hard" },
          requestedBy: personRef(p.pmId),
          numHours: a.hours,
          startDate: fmtDmy(a.start),
          percentOfTime: pctText(a.pct),
          notes: a.note,
          endDate: fmtDmy(a.end),
        } satisfies Omit<ProjectResource, "resource"> & { resouce: NamedRef };
      }),
    );
  },

  CREATE_PROJECT: ({ body }) => {
    const labels: [string, string][] = [
      ["name", "Project name"], ["subsidiary", "Subsidiary"], ["projectManager", "Project manager"],
      ["status", "Status"], ["projectClassification", "Project classification"], ["startDate", "Start date"], ["endDate", "Estimated end date"],
    ];
    const missing = labels.filter(([k]) => !String(body[k] ?? "").trim()).map(([, label]) => label);
    const departments: string[] = Array.isArray(body.departments) ? body.departments.map(String).filter(Boolean) : [];
    if (!departments.length) missing.push("Departments");
    if (missing.length) return fail(`Missing: ${missing.join(", ")}.`);
    if (body.endDate < body.startDate) return fail("The estimated end date can't be before the start date.");
    if (!PORTAL_STATUSES.includes(String(body.status))) return fail("Invalid project status.");

    const last = Math.max(...W.projects.map((p) => Number(p.ref.split("-")[1]) || 0));
    const p: Project = {
      id: nextId(),
      ref: `PRJ-${last + 1}`,
      name: String(body.name).trim(),
      customerId: String(body.customer ?? "").trim() || null,
      subsidiaryId: String(body.subsidiary),
      classificationId: String(body.projectClassification),
      departmentIds: departments,
      statusId: Number(body.status),
      pmId: String(body.projectManager),
      amId: String(body.accountManager ?? ""),
      opportunity: "",
      created: TODAY,
      start: body.startDate,
      end: body.endDate,
      baselineEnd: body.endDate,
      forecastEnd: body.endDate,
      contract: 0,
      budget: 0,
      perf: 0,
      consumed: 0,
      committed: 0,
      template: TEMPLATE_BY_DEPT[departments[0]] ?? "internal",
      team: [],
      correctiveAction: "",
      percentComplete: 0,
    };
    W.projects.push(p);
    return { statusCode: 200, id: p.id, ref: p.ref, message: `Project ${p.ref} created.` };
  },

  UPDATE_PROJECT_RECORDS: ({ body, session }) => {
    if (!body.id) return fail("No project found.");
    const p = scopedProject(session, String(body.id));
    if (!p) return notFound("Project");
    const departments: string[] | undefined = Array.isArray(body.departments) ? body.departments.map(String).filter(Boolean) : undefined;
    if (departments && !departments.length) return fail("Pick at least one department.");
    if (body.status) {
      if (!PORTAL_STATUSES.includes(String(body.status))) return fail("Invalid project status.");
      if (!PORTAL_STATUSES.includes(String(p.statusId))) return fail("The status can't be changed while the project is closed or in closure.");
    }
    // Saving a Pending / Awarded project starts it, unless a status is given
    if (p.statusId === 4 || p.statusId === 5) p.statusId = 2;
    if (body.status) p.statusId = Number(body.status);
    if (body.projectManager) p.pmId = String(body.projectManager);
    if (body.projectClassification) p.classificationId = String(body.projectClassification);
    if (body.startDate) p.start = body.startDate;
    if (body.endDate) projectedEnd.set(p.id, body.endDate);
    if (String(body.name ?? "").trim()) p.name = String(body.name).trim();
    if (departments) p.departmentIds = departments;
    if (typeof body.correctiveAction === "string") p.correctiveAction = body.correctiveAction.slice(0, 4000);
    return { statusCode: 200, ref: p.ref };
  },

  GET_PROJECT_ACTIVITY: ({ params, session }) => {
    if (!params.projectId) return fail("No project found.");
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    const rows = W.activity
      .filter((e) => e.projectId === p.id)
      .map(activityRow)
      .filter((e) => !params.recordType || e.recordType === params.recordType)
      .sort((a, b) => b.at.localeCompare(a.at) || Number(b.id) - Number(a.id));
    const page = paginate(rows, params, 25);
    return ok(page.rows, { totalCount: page.totalCount });
  },

  GET_PROJECT_STATUS_REPORT_DETAILS: ({ params, session }) => {
    if (!params.projectId) return fail("No project found.");
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    if (p.statusId === 1) return fail("This project is closed and can no longer be changed.");
    return ok(statusReport(p));
  },

  GET_MANAGED_PROJECTS: ({ params, session }) =>
    ok(
      W.projects
        .filter((p) => p.pmId === session.employeeId && matches(params.q, p.ref, p.name))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 50)
        .map((p) => ({ ...projectRef(p), currency: { id: "1", name: "SAR" }, subsidiary: subsidiaryRef(p.subsidiaryId) })),
    ),
};

export const projects: HandlerMap = { ...core, ...projectBudget, ...projectFiles, ...projectFinance, ...projectClosure };
