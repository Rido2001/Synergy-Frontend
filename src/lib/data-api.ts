// Client for the itbs_sl_fetch_ppm_data Suitelet (backend/API). Every response is
// { statusCode, ... } regardless of HTTP status, same envelope convention as
// auth-api.ts. Reads go through callData (GET); writes go through callDataPost (POST).
import { getDataAPIurl } from "@/lib/utils";
import type { TimesheetDraftRequest, TimesheetLine, TimesheetPayload } from "@/lib/timesheet";
import type { GanttDependency, GanttRow } from "@/components/gantt/types";
import {
  toAllocationPriority,
  toAllocationStatus,
  type AllocationAssignment,
  type AllocationResource,
  type AllocationTask,
  type ResourceType,
} from "@/lib/allocation-data";
import { Milestone } from "@/components/MilestonesList";
import type { StatusReportData } from "@/lib/generatePSR";
import type { TaskApiItem } from "@/lib/tasks-api";

export const PROJECT_STATUSES = [
  { id: 1, name: 'Closed' },
  { id: 2, name: 'In Progress' },
  { id: 3, name: 'Not Awarded' },
  { id: 4, name: 'Pending' },
  { id: 5, name: 'Awarded' },
  { id: 20, name: 'Pending PMO Approval - Closure' },
  { id: 21, name: 'PMO Rejected' },
  { id: 22, name: 'Pending PMO Approval - Conditional Closure' },
  { id: 23, name: 'Conditionally Closed' }
];

export const APPROVAL_STATUSES = [
  { id: 1, name: 'Pending Approval' },
  { id: 2, name: 'Approved' },
  { id: 3, name: 'Rejected' }
];

export interface NamedRef {
  id: string;
  name: string;
}

export interface Phase {
  id: string;
  name: string;
  start: string;
  end: string;
  totalWorkDays: number;
  status: NamedRef;
  /** NetSuite returns a string like "58.0%". */
  percentageWorkComplete?: string;
  /** Not returned by the backend yet - reserved for when gate tracking lands. */
  gate?: string;
}

export interface Budget {
  approved: number;
  actual: number;
  committed: number;
}

export interface TaskResource {
  employee: NamedRef;
  description: string;
  unitCost: number;
  estimatedWork: number;
  cost: number;
  startDate: string;
  endDate: string;
  /** True when this assignment's resource is the current user (set server-side). */
  assignedToMe: boolean;
  /** Matching resourceallocation id ("" when the resource has no allocation on this task). */
  allocationId?: string;
  /** Allocated hours on that resource allocation. */
  allocatedHours?: number;
  /** custevent_itbs_ppm_percentage_complete on the allocation (0–100, null when not set). */
  percentComplete?: number | null;
  /** custevent_itbs_ppm_resource_type on the allocation ("1" Internal when not set). */
  resourceType?: string;
}

/** An approved WBS cost line for a project. */
export interface BudgetLine {
  project: NamedRef;
  task?: NamedRef;
  vendor?: NamedRef;
  activityCode?: NamedRef;
  name: string;
  cost?: number;
  revenue?: number;
  profit?: number;
  margin?: number;
  amount?: number;
}

/** A vendor-bill expense rolled up per PO/status for a project. */
export interface ProjectExpense {
  status: NamedRef;
  purchaseOrder: NamedRef;
  ref: string;
  currency: string;
  amount: number;
  grossAmount: number;
}

export type TaskPredecessor = {
  predecessor: NamedRef;
  type: NamedRef; // id: FS | SS | FF | SF
  lagTime: number;
};

/** A project task or milestone (both are `projecttask` records, same shape). */
export interface ProjectTask {
  id: string;
  /** NetSuite record type this row lives on — "projecttask" or "task" (CRM task). */
  recordType?: string;
  name: string;
  /** Parent task/milestone (`projecttask.parent`). Empty id/name = top-level. */
  parent: NamedRef;
  startDate: string;
  endDate: string;
  totalDays: number;
  status: NamedRef;
  project: NamedRef;
  /** Task priority (e.g. High/Medium/Low). */
  priority?: NamedRef;
  constraintType: NamedRef;
  /** NetSuite returns a string like "58.0%". */
  percentageWorkComplete: string;
  isSummaryTask?: boolean;
  isMilestones?: boolean;
  /** Native nonbillabletask (GET_PROJECT_SCHEDULES). */
  nonBillable?: boolean | string;
  resources?: TaskResource[];
  predecessors?: TaskPredecessor[];
  /** GET_PROJECT_SCHEDULES only: the task's resource allocations, shaped like Schedule Builder resource lines. */
  allocations?: ScheduleAllocation[];
  /** GET_PROJECT_SCHEDULES only: actual hours logged on the task (tasks with time can't be deleted). */
  actualHours?: number;
}

/** One resource allocation returned with a schedule task (GET_PROJECT_SCHEDULES). */
export interface ScheduleAllocation {
  allocationId: string;
  /** "1" Internal (employee) / "2" External (vendor). */
  resourceType: string;
  resource: NamedRef;
  billingItem: NamedRef | null;
  /** ISO yyyy-mm-dd. */
  startDate: string;
  endDate: string;
  /** Estimated work in days (allocated hours / 8). */
  estimatedWork: number;
  /** Allocation percentage (percent of time), null when unknown. */
  allocation: number | null;
  /** "1" Hard / "2" Soft. */
  allocationType: string;
  notes: string;
  /** custevent_itbs_ppm_allocation_dept; when set, the resource's timesheet lines on this task use it. */
  department?: NamedRef | null;
}

/** Full detail for one project task (GET_PROJECT_TASK_DETAILS) — powers the task-info modal.
 *  `resources` (allocations), `notes` and `predecessors` are shown read-only; the editable
 *  General fields are seeded from the task row and persisted via UPDATE_PROJECT_TASK. */
export interface ProjectTaskDetails {
  id: string;
  parent: NamedRef;
  name: string;
  /** Task description (backend `message` field). Editable by PMO/PM. */
  description?: string;
  startDate: string;
  endDate: string;
  /** Task-level estimate in working days (may be empty — the list row is the fallback). */
  totalDays?: number;
  status: NamedRef;
  priority?: NamedRef;
  project: NamedRef;
  constraintType?: NamedRef;
  percentageWorkComplete?: string;
  /** custevent_itbs_ppm_task_baselinestart / baselineend, ISO yyyy-mm-dd (or ""). */
  baselineStart?: string;
  baselineEnd?: string;
  /** custevent_itbs_ppm_task_actualstartdate / actualenddate, ISO yyyy-mm-dd (or ""). Read-only. */
  actualStart?: string;
  actualEnd?: string;
  /** Native actualwork, in hours. */
  actualHours?: number;
  /** Native nonbillabletask checkbox. */
  isNonBillable?: boolean;
  /** Plain note strings attached to the task (userNotes join). */
  notes: string[];
  resources: TaskResource[];
  predecessors: TaskPredecessor[];
}

export interface ProjectRow {
  id: string;
  ref: string;
  name: string;
  /** Latest schedule-builder run (GET_PROJECT only). */
  schedulesProgress?: SchedulesProgress;
  percentageComplete?: any;
  /** Project classification requires lessons learned at closure (GET_PROJECT only). */
  lessonsMandatory?: boolean;
  opportunity?: string;
  classification?: NamedRef;
  customer: NamedRef;
  subsidiary: NamedRef;
  status: NamedRef;
  projectManager: NamedRef;
  /** Not returned by GET_PROJECT yet — flows through automatically if the backend adds it. */
  accountManager?: NamedRef;
  /** custentity_itbs_ppm_proj_classification (options from getProjectClassifications). */
  projectClassification?: NamedRef;
  department?: any;
  /** GET_PROJECTS only: main department plus the project lines' departments (names). */
  departments?: string[];
  /** GET_PROJECT only: the project's departments with ids (picked ones plus its sales orders'). */
  departmentRefs?: NamedRef[];
  startDate: string;
  dateCreated: string;
  calculateEndDate: string;
  /** Editable Projected End Date (user's date format). */
  projectedEndDate?: string;
  /** YYYY-MM-DD copies of startDate / projectedEndDate, for date inputs. */
  startDateIso?: string;
  projectedEndDateIso?: string;
  /** Matches the backend's own field name (typo included) - kept as-is on the wire. */
  estiamtedWork: string;
  /** PMO's corrective action for an over-budget project (GET_PROJECT only; '' when none). */
  correctiveAction?: string;
  phases: Phase[];
  currency: string;
  budget: Budget;
  openIssues?: number;
  openRisks?: number;
  /** Files attached to the project's source opportunity. `id` is the NetSuite file internal id
   *  (feeds GET_FILE_CONTENT). */
  opportunityAttachments?: { id: string; name: string }[];
}

/** Wire shape from GET_PROJECT - `budjet` (typo, possibly-partial) gets normalized into `budget` below. */
interface RawProjectRow extends Omit<ProjectRow, "budget"> {
  budjet?: Partial<Budget>;
}

interface DataEnvelope<T> {
  statusCode: number;
  message?: string;
  data?: T;
  totalCount?: number;
  /** Some write actions (e.g. CREATE_EXPENSE_REPORTS) return a top-level document ref. */
  ref?: string;
  /** CREATE_PROJECT returns the new record's internal id next to its ref. */
  id?: string;
  /** Register lists return KPI counts alongside the page when asked (`includeSummary`). */
  summary?: unknown;
}

export class DataApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataApiError";
  }
}

function resolveDataUrl(): string {
  const injected = getDataAPIurl();
  if (injected) return injected;
  throw new Error("Data API URL is unavailable (no injected span and no VITE_DATA_API_URL for local dev)");
}

async function callData<T>(action: string, params?: Record<string, string | number | undefined | any>): Promise<DataEnvelope<T>> {
  const url = new URL(resolveDataUrl());
  url.searchParams.set("action", action);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
    }
  }

  const res = await fetch(url.toString(), { method: "GET", credentials: "include" });
  const json: DataEnvelope<T> = await res.json();
  if (json.statusCode !== 200) {
    throw new DataApiError(json.message || "Request failed");
  }
  return json;
}

export interface GetProjectsParams {
  page: number;
  pageSize: number;
  search?: string;
  subsidiary?: string;
  status?: string;
  classification?: string;
  projectManager?: string;
  accountManager?: string;
  department?: string;
  customer?: string;
  active?: boolean;
}

export interface GetProjectsResult {
  data: ProjectRow[];
  totalCount: number;
}

export async function getProjects(params: GetProjectsParams): Promise<GetProjectsResult> {
  const res = await callData<ProjectRow[]>("GET_PROJECTS", {
    page: params.page,
    pageSize: params.pageSize,
    q: params.search,
    subsidiary: params.subsidiary,
    classification: params.classification,
    status: params.status,
    projectManager: params.projectManager,
    accountManager: params.accountManager,
    department: params.department,
    customer: params.customer,
    active: params.active,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0 };
}

/** One active project as returned by GET_PROJECT_DETAILS_FOR_DASHBOARD. Budget fields are flat
 *  top-level numbers (absent when no matching WBS/vendorbill row). `calculateEndDate`/`estiamtedWork`
 *  keep the backend's field-name typos. Results are role-scoped server-side (a project_manager sees
 *  only their own projects; PMO/admin see all in-scope subsidiaries). */
export interface DashboardProjectRow {
  id: string;
  ref: string;
  currency: string;
  name: string;
  customer: NamedRef;
  subsidiary: NamedRef;
  status: NamedRef;
  projectManager: NamedRef;
  accountManager: NamedRef;
  department: NamedRef;
  dateCreated: string;
  startDate: string;
  calculateEndDate: string;
  estiamtedWork: string;
  approvedBudget?: number;
  actualBudget?: number;
  committedBudget?: number;
}

/** Raw file bytes for one NetSuite file. `type` is a NetSuite fileType enum (e.g. "PDF"/"JPGIMAGE"),
 *  NOT a MIME type; `contents` is raw base64 (no `data:` prefix). Empty object when no file. */
export interface FileContent {
  name?: string;
  type?: string;
  contents?: string;
}

export async function getFileContent(fileId: string): Promise<FileContent> {
  const res = await callData<FileContent>("GET_FILE_CONTENT", { fileId });
  return res.data ?? {};
}

/** Report-shaped payload for the Progress Report .docx (PM-only backend action). */
export async function getProjectStatusReportDetails(projectId: string): Promise<StatusReportData> {
  const res = await callData<StatusReportData>("GET_PROJECT_STATUS_REPORT_DETAILS", { projectId });
  if (!res.data) throw new DataApiError("Status report response missing data");
  return res.data;
}

/** One row from GET_PROJECT_FILES. `document.id` is the File Cabinet file id (feeds GET_FILE_CONTENT);
 *  `ref` is the category label chosen at upload; the list also includes source-opportunity attachments
 *  (with `category: "Opportunity"`). No size/version/updated fields are provided by the backend. */
export interface ProjectFile {
  id: string;
  ref: string;
  category: string;
  dateUploaded: string;
  project: NamedRef;
  uploadedBy: NamedRef;
  document: NamedRef;
}

export async function getProjectFiles(projectId: string): Promise<ProjectFile[]> {
  const res = await callData<ProjectFile[]>("GET_PROJECT_FILES", { projectId });
  return res.data ?? [];
}

/** Delete an uploaded project file (DELETE_PROJECT_FILE): removes the project-file row and its File Cabinet file. */
export async function deleteProjectFile(id: string): Promise<void> {
  await callDataPost<never>("DELETE_PROJECT_FILE", { id });
}

export type ClosureRequestType = "closure" | "conditional" | "extension";

/** A closure system check flagged at submission (stored snapshot, shown to the PMO). */
export interface ClosureFlag {
  check: ClosureChecklistCategory;
  label: string;
  count: number;
}

/** Project closure record (GET_PROJECT_CLOSURE_DETAILS). The closure fields are absent until the PM
 *  submits — `submittedOn`/`submittedBy.id` indicate a record exists. `files` are every document
 *  uploaded through closure (signed report + other files, any category). Approval state itself lives
 *  on the project's status; `request` says what is (or was last) requested. */
export interface ProjectClosureDetails {
  /** Lessons-learned classification (customlist_itbs_ppm_lessons_classifi). */
  lessonClassification?: NamedRef;
  whatWentWell?: string;
  whatToImprove?: string;
  recommendation?: string;
  /** PMO remarks / reject reason. */
  remarks?: string;
  submittedOn?: string;
  approvedOn?: string;
  submittedBy?: NamedRef;
  approvedBy?: NamedRef;
  files?: ProjectFile[];
  /** "conditional" once a conditional closure has been approved. */
  type?: "" | "closure" | "conditional";
  request?: "" | ClosureRequestType;
  reason?: string;
  flags?: ClosureFlag[];
  signedDocument?: NamedRef | null;
  /** Grace period (months) of the conditional closure / last extension. */
  months?: number;
  conditionalApprovedOn?: string;
  /** Grace period expiry, YYYY-MM-DD. */
  expiry?: string;
  /** Days until expiry (negative when overdue); null when there's no expiry. */
  daysToExpiry?: number | null;
  extensionCount?: number;
  /** Extensions / final closure can be requested this many days before expiry. */
  actionWindowDays?: number;
}

export async function getProjectClosureDetails(projectId: string): Promise<ProjectClosureDetails> {
  const res = await callData<ProjectClosureDetails>("GET_PROJECT_CLOSURE_DETAILS", { projectId });
  return res.data ?? {};
}

// Closure system checks — GET_PROJECT_CLOSURE_CHECKLIST runs one check at a time (checklistAction)
// and returns the outstanding records. Information only: they never block a closure. The backend keys
// off `project` (not `projectId`) and allows the project's PM and the PMO.
export type ClosureChecklistCategory = "taskAndMilestones" | "billing" | "collection" | "timesheetsAndExpenses";
export interface ClosureTaskRow {
  name: string;
  endDate: string;
  estimatedWork?: number;
  actualWork?: number;
}
export interface ClosureTimesheetRow {
  employee: string;
  month: string;
  year: string;
}
export interface ClosureExpenseRow {
  employee: string;
  ref: string;
  date: string;
  project: string;
  amount: number;
}
export interface ClosureInvoiceRow {
  id?: string;
  ref: string;
  dueDate: string;
  amount: number;
  /** Amount still unpaid. */
  outstanding?: number;
  overdueDays: number;
}
export interface ClosureOrderRow {
  ref: string;
  date: string;
  unbilledAmount: number;
}
export interface ClosureChecklistResult {
  passed: boolean;
  milestones?: ClosureTaskRow[];
  tasks?: ClosureTaskRow[];
  timesheets?: ClosureTimesheetRow[];
  expenses?: ClosureExpenseRow[];
  invoices?: ClosureInvoiceRow[];
  orders?: ClosureOrderRow[];
}
export type ClosureChecklistAll = Record<ClosureChecklistCategory, ClosureChecklistResult>;

export async function getProjectClosureChecklist(
  project: string,
  checklistAction: ClosureChecklistCategory,
): Promise<ClosureChecklistResult> {
  const res = await callData<ClosureChecklistResult>("GET_PROJECT_CLOSURE_CHECKLIST", {
    project,
    checklistAction,
  });
  return res.data ?? { passed: false };
}

/** Runs every closure check in parallel for one project. */
export async function getProjectClosureChecklists(project: string): Promise<ClosureChecklistAll> {
  const [taskAndMilestones, billing, collection, timesheetsAndExpenses] = await Promise.all([
    getProjectClosureChecklist(project, "taskAndMilestones"),
    getProjectClosureChecklist(project, "billing"),
    getProjectClosureChecklist(project, "collection"),
    getProjectClosureChecklist(project, "timesheetsAndExpenses"),
  ]);
  return { taskAndMilestones, billing, collection, timesheetsAndExpenses };
}

/** Optional list filters for GET_PROJECT_DETAILS_FOR_DASHBOARD, the same as the Projects list's. */
export interface DashboardProjectFilters {
  q?: string;
  status?: string;
  classification?: string;
  subsidiary?: string;
  projectManager?: string;
  accountManager?: string;
  department?: string;
  customer?: string;
}

export async function getProjectDetailsForDashboard(params?: DashboardProjectFilters): Promise<DashboardProjectRow[]> {
  try {
    const res = await callData<DashboardProjectRow[]>("GET_PROJECT_DETAILS_FOR_DASHBOARD", params);
    return res.data ?? [];
  } catch (e) {
    // Backend returns 404 "No active Projects found." when the caller has none — treat as empty, not error.
    if (e instanceof DataApiError && /no active projects/i.test(e.message)) return [];
    throw e;
  }
}

export async function getProject(id: string): Promise<ProjectRow> {
  const res = await callData<RawProjectRow>("GET_PROJECT", { id });
  if (!res.data) throw new DataApiError("Project response missing data");
  const { budjet, ...rest } = res.data;
  return {
    ...rest,
    budget: {
      approved: budjet?.approved ?? 0,
      actual: budjet?.actual ?? 0,
      committed: budjet?.committed ?? 0,
    },
  };
}

/** Server-side filters shared by the task / milestone list endpoints. */
export interface TaskListFilters {
  q?: string;
  /** Priority names: High, Medium, Low. */
  priority?: string[];
  view?: "all" | "mine" | "overdue" | "open";
  includeCompleted?: boolean;
  /** Only projects that are Awarded / In Progress. */
  active?: boolean;
}

/** Serialise TaskListFilters for callData (omits empty values). */
function taskListParams(f: TaskListFilters = {}) {
  return {
    ...(f.q ? { q: f.q } : {}),
    ...(f.priority?.length ? { priority: f.priority.join(",") } : {}),
    ...(f.view && f.view !== "all" ? { view: f.view } : {}),
    ...(f.includeCompleted ? { includeCompleted: true } : {}),
    ...(f.active ? { active: true } : {}),
  };
}

/** Tasks for one bounded scope: a project (whole tree), the caller's presales tasks (`crm`),
 *  or a due-date window (`from`/`to`, ISO; max 500) for the calendar. */
export async function getProjectTasks(
  params: TaskListFilters & { projectId?: string; crm?: boolean; from?: string; to?: string },
): Promise<ProjectTask[]> {
  const { projectId, crm, from, to, ...filters } = params;
  const res = await callData<ProjectTask[]>("GET_PROJECT_TASKS", {
    ...taskListParams(filters),
    ...(projectId ? { projectId } : {}),
    ...(crm ? { crm: true } : {}),
    ...(from && to ? { from, to } : {}),
  });
  return (res.data ?? []).filter(Boolean).map((t) => ({ ...t, resources: t.resources ?? [], parent: t.parent ?? { id: "", name: "" } }));
}

/** Milestones of one project (GET_PROJECT_MILESTONES). */
export async function getProjectMilestones(params: TaskListFilters & { projectId: string }): Promise<Milestone[]> {
  const { projectId, ...filters } = params;
  const res = await callData<Milestone[]>("GET_PROJECT_MILESTONES", { ...taskListParams(filters), projectId });
  return (res.data ?? [])
}

/** One project row of the all-projects task / milestone lists. */
export interface TaskProjectSummary {
  project: NamedRef;
  total: number;
  overdue: number;
  completed: number;
}

/** Grand totals across every matching project (KPI tiles). */
export interface TaskSummaryTotals {
  total: number;
  overdue: number;
  completed: number;
  /** Not completed and due in the next 30 days. */
  upcoming: number;
}

/** A page of projects with matching tasks or milestones (GET_TASK_PROJECT_SUMMARY). Page 1 of the
 *  task kind also returns `crmCount`: the caller's matching presales tasks. */
export async function getTaskProjectSummary(
  params: TaskListFilters & { kind: "task" | "milestone"; page: number; pageSize: number },
): Promise<{ data: TaskProjectSummary[]; totalCount: number; crmCount: number; totals: TaskSummaryTotals }> {
  const { kind, page, pageSize, ...filters } = params;
  const res = (await callData<TaskProjectSummary[]>("GET_TASK_PROJECT_SUMMARY", {
    ...taskListParams(filters),
    kind,
    page,
    pageSize,
  })) as DataEnvelope<TaskProjectSummary[]> & { crmCount?: number; totals?: TaskSummaryTotals };
  return {
    data: res.data ?? [],
    totalCount: res.totalCount ?? 0,
    crmCount: res.crmCount ?? 0,
    totals: res.totals ?? { total: 0, overdue: 0, completed: 0, upcoming: 0 },
  };
}

// Ongoing summary tasks assigned to the caller — feeds the Kanban board.
export async function getOngoingProjectTasks(params?: { projectId?: string, active?: boolean }): Promise<ProjectTask[]> {
  const res = await callData<ProjectTask[]>("GET_ONGOING_PROJECT_TASKS", { active: true, ...params });
  return (res.data ?? []).filter(Boolean).map((t) => ({ ...t, resources: t.resources ?? [], parent: t.parent ?? { id: "", name: "" } }));
}

/** One Kanban column page (GET_KANBAN_TASKS). Scope is a project or the caller's own tasks;
 *  status is the NetSuite status id. Cards carry `resources` (assignees) like ProjectTask. */
export async function getKanbanTasks(params: {
  status: "NOTSTART" | "PROGRESS" | "COMPLETE";
  projectId?: string;
  mine?: boolean;
  page: number;
  pageSize: number;
  q?: string;
  priority?: string[];
}): Promise<{ data: ProjectTask[]; totalCount: number }> {
  const res = await callData<ProjectTask[]>("GET_KANBAN_TASKS", {
    status: params.status,
    page: params.page,
    pageSize: params.pageSize,
    ...(params.mine ? { mine: true } : { projectId: params.projectId }),
    ...(params.q ? { q: params.q } : {}),
    ...(params.priority?.length ? { priority: params.priority.join(",") } : {}),
  });
  return { data: (res.data ?? []).filter(Boolean), totalCount: res.totalCount ?? 0 };
}

/** Full detail for one task (GET_PROJECT_TASK_DETAILS). `id` is the projecttask (or CRM task)
 *  internal id; `recordType` ("projecttask" | "task") selects which record the backend queries. */
export async function getProjectTaskDetails(id: string, recordType: string = "projecttask"): Promise<ProjectTaskDetails> {
  const res = await callData<ProjectTaskDetails>("GET_PROJECT_TASK_DETAILS", { id, recordType });
  const d = res.data;
  return {
    id: String(d?.id ?? id),
    parent: d?.parent ?? { id: "", name: "" },
    name: d?.name ?? "",
    description: d?.description ?? "",
    startDate: d?.startDate ?? "",
    endDate: d?.endDate ?? "",
    ...(d?.totalDays != null ? { totalDays: d.totalDays } : {}),
    status: d?.status ?? { id: "", name: "" },
    ...(d?.priority ? { priority: d.priority } : {}),
    project: d?.project ?? { id: "", name: "" },
    ...(d?.constraintType ? { constraintType: d.constraintType } : {}),
    ...(d?.percentageWorkComplete != null ? { percentageWorkComplete: d.percentageWorkComplete } : {}),
    baselineStart: d?.baselineStart ?? "",
    baselineEnd: d?.baselineEnd ?? "",
    actualStart: d?.actualStart ?? "",
    actualEnd: d?.actualEnd ?? "",
    actualHours: Number(d?.actualHours) || 0,
    isNonBillable: !!d?.isNonBillable,
    notes: d?.notes ?? [],
    resources: d?.resources ?? [],
    predecessors: d?.predecessors ?? [],
  };
}

export type ScheduleStatus = "In Progress" | "Completed" | "Pending" | "Error" | "";

export interface SchedulesProgress {
  status: ScheduleStatus;
  message: string;
}

export interface ProjectSchedulesResult {
  data: ProjectTask[];
  schedulesProgress: SchedulesProgress;
}

export async function getProjectSchedules(
  params?: { projectId?: string },
): Promise<ProjectSchedulesResult> {
  const res = (await callData<ProjectTask[]>("GET_PROJECT_SCHEDULES", params)) as
    DataEnvelope<ProjectTask[]> & { schedulesProgress?: SchedulesProgress };
  return {
    data: res.data ?? [],
    schedulesProgress: res.schedulesProgress ?? { status: "", message: "" },
  };
}

/** `GanttRow.data` of a task row (GET_TASKS_ASSOCIATED). Dates are ISO (YYYY-MM-DD) or "". */
export interface ProjectGanttTaskData {
  status: string;
  statusId: string;
  /** Planned window: the bar. Summary tasks span their sub-tasks. */
  plannedStart: string;
  plannedEnd: string;
  /** Saved baseline (may equal the plan); "" when none was saved. */
  baselineStart: string;
  baselineEnd: string;
  actualStart: string;
  /** Set once the task is completed. */
  actualEnd: string;
  actualHours: number;
  estimatedHours: number;
  percentComplete: number;
  assignees: string[];
}

/** `GanttRow.data` of a resource row: the allocation window and that person's logged time. */
export interface ProjectGanttResourceData {
  allocStart: string;
  allocEnd: string;
  actualStart: string;
  actualEnd: string;
  actualHours: number;
}

export interface ProjectGanttData {
  labelColumnTitle: string;
  rows: GanttRow[];
  projectDependencies: GanttDependency[];
}

/** Flat task/resource rows shaped for `<GanttChart>` - one row per task, one child row per resource assignment. */
export async function getProjectTasksAssociated(projectId: string): Promise<ProjectGanttData> {
  const res = await callData<{ labelColumnTitle: string; data: GanttRow[]; projectDependencies: GanttDependency[] }>(
    "GET_TASKS_ASSOCIATED",
    { projectId },
  );
  return {
    labelColumnTitle: res.data?.labelColumnTitle ?? "Name",
    rows: res.data?.data ?? [],
    projectDependencies: res.data?.projectDependencies ?? [],
  };
}

export async function getBudgetLines(projectId: string): Promise<BudgetLine[]> {
  const res = await callData<BudgetLine[]>("GET_BUDGET_LINES", { projectId });
  return res.data ?? [];
}

/** Budget rolled up per activity code (GET_BUDGET_PER_ACTIVITY_CODE). Consumed % is derived
 *  on the frontend from approved/actual/committed. */
export interface BudgetActivityLine {
  activityCode: NamedRef;
  approved: number;
  actual: number;
  committed: number;
}

export async function getBudgetPerActivityCode(projectId: string): Promise<BudgetActivityLine[]> {
  const res = await callData<BudgetActivityLine[]>("GET_BUDGET_PER_ACTIVITY_CODE", { projectId });
  return res.data ?? [];
}

export async function getProjectExpenses(projectId: string): Promise<ProjectExpense[]> {
  const res = await callData<ProjectExpense[]>("GET_PROJECT_EXPENSES", { projectId });
  return res.data ?? [];
}

export interface ProjectResource {
  id: string;
  resource: NamedRef;
  customer: NamedRef;
  project: NamedRef;
  task: NamedRef;
  allocationUnit: NamedRef;
  allocationType: NamedRef;
  requestedBy: NamedRef;
  numHours: number;
  startDate: string;
  percentOfTime: string;
  notes: string;
  endDate: string;
}

export async function getProjectResources(projectId: string): Promise<ProjectResource[]> {
  // Wire object has the field misspelled `resouce`; normalize to `resource` for the UI.
  const res = await callData<Array<Omit<ProjectResource, "resource"> & { resouce: NamedRef }>>(
    "GET_PROJECT_RESOURCES",
    { projectId },
  );
  return (res.data ?? []).map(({ resouce, ...rest }) => ({ ...rest, resource: resouce }));
}

// ============ Resource utilization heatmap ============

/** Employment dates (`YYYY-MM-DD`; empty or missing = no limit). People reports count a person only
 *  while employed, so leavers stay in the periods they worked and joiners start at their hire date. */
export interface Employment {
  hireDate?: string;
  releaseDate?: string;
}

/** A job resource returned by GET_RESOURCES_UTILIZATION (job resources employed in the window). */
export interface HeatmapResource extends Employment {
  id: string;
  name: string;
  jobTitle: string;
  department: NamedRef;
  subsidiary: NamedRef;
}

/** One task assignment (project task or CRM task) overlapping the requested window. Dates are
 *  `YYYY-MM-DD`; `hours` is the whole task's estimate — heatmap.ts spreads it over working days. */
export interface AssignmentRow {
  resourceId: string;
  source: "project" | "crm";
  start: string;
  end: string;
  hours: number;
}

/** One resource's allocation for one work week (built client-side by heatmap.buildUtilization). */
export interface HeatmapCell {
  totalHours: number;
  /** Fraction of the week's working hours (0–1+); ×100 for a percentage. */
  estimatedUtilization: number;
}

/** utilization[weekKey][resourceId] — weekKey is the work week's first day; only weeks with work are present. */
export type HeatmapUtilization = Record<string, Record<string, HeatmapCell>>;

export interface ResourceHeatmapData {
  projectResources: HeatmapResource[];
  assignments: AssignmentRow[];
}

/** `dateFrom`/`dateTo` (`YYYY-MM-DD`) bound the heatmap window — tasks overlapping it are returned. */
export async function getResourceHeatmap(dateFrom: string, dateTo: string): Promise<ResourceHeatmapData> {
  const res = await callData<ResourceHeatmapData>("GET_RESOURCES_UTILIZATION", { dateFrom, dateTo });
  return res.data ?? { projectResources: [], assignments: [] };
}

/** One task/assignment line in a resource's weekly allocation breakdown. `billable: true` is a
 *  Project-Task assignment, `false` a CRM Task; `estimatedWork` is that line's hours. */
export interface ResourceAllocationLine {
  id: string;
  taskId: string;
  billable: boolean;
  name: string;
  notes: string;
  startDate: string;
  endDate: string;
  /** Task start/end as `YYYY-MM-DD`, for the clicked week's share of `estimatedWork`. */
  startIso: string;
  endIso: string;
  status: NamedRef;
  priority: NamedRef;
  project: NamedRef;
  estimatedWork: number;
  percentageWorkComplete: string;
}

/** A resource's allocations overlapping a week, one line per allocation (the task line when
 *  unallocated). `dateFrom`/`dateTo` are `YYYY-MM-DD` (the clicked cell's work week);
 *  `estimatedWork` is the whole allocation's hours, not the week's share. */
export async function getResourceUtilizationDetails(
  resourceId: string,
  dateFrom?: string,
  dateTo?: string,
): Promise<ResourceAllocationLine[]> {
  const res = await callData<ResourceAllocationLine[]>("GET_RESOURCES_UTILIZATION_DETAILS", {
    resourceId,
    dateFrom,
    dateTo,
  });
  return res.data ?? [];
}

// ============ Employees (manager pickers) ============

/** Employees list (GET_EMPLOYEES). Optionally filtered by `type`: 'pm' (job managers),
 *  'am' (sales reps), 'pr' (job resources); omit `type` for all active employees. The
 *  `subsidiary` arg is accepted for the manager pickers but the backend does not filter on it. */
export async function getEmployees(args: {
  subsidiary?: string;
  type?: "pm" | "am" | "pr";
  q?: string;
  managedClassification?: any;
  /** Also people who have left (inactive with a release date), for filters over past periods. */
  includeLeavers?: boolean;
}): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_EMPLOYEES", {
    subsidiary: args.subsidiary,
    type: args.type,
    q: args.q,
    managedClassification: args.managedClassification,
    includeLeavers: args.includeLeavers ? "T" : undefined,
  });
  return res.data ?? [];
}

/** Update a project's header fields (PMO "Edit Project Information"). Ids are NetSuite
 *  internal ids; dates are YYYY-MM-DD (`endDate` is the Projected End Date). Only truthy
 *  fields are written server-side. Returns the project's document ref. */
export async function updateProjectInformation(input: {
  id: string;
  projectManager?: string;
  accountManager?: string;
  customer?: string;
  /** Project classification list id (see getProjectClassifications). */
  projectClassification?: string;
  startDate?: string;
  endDate?: string;
  /** Corrective action for an over-budget project; '' clears it. */
  correctiveAction?: string;
  /** Project name (companyname). */
  name?: string;
  /** entitystatus id; applied only while the project is open. */
  status?: string;
  /** Department ids; replaces the project's picked departments. */
  departments?: string[];
}): Promise<{ ref: string }> {
  const res = await callDataPost<never>("UPDATE_PROJECT_RECORDS", { ...input });
  return { ref: res.ref ?? "" };
}

/** Statuses a project can be created with or moved between from the portal (closure ones are
 *  set by the closure workflow only). */
export const NEW_PROJECT_STATUSES: NamedRef[] = [
  { id: "4", name: "Pending" },
  { id: "5", name: "Awarded" },
  { id: "2", name: "In Progress" },
];

export interface CreateProjectInput {
  name: string;
  /** Optional: "" creates the project without a customer. */
  customer: string;
  projectManager: string;
  accountManager: string;
  status: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** YYYY-MM-DD; the Projected End Date. */
  endDate: string;
  subsidiary: string;
  projectClassification: string;
  departments: string[];
}

/** Create a NetSuite project (CREATE_PROJECT, PMO / portfolio manager). */
export async function createProject(input: CreateProjectInput): Promise<{ id: string; ref: string }> {
  const res = await callDataPost<never>("CREATE_PROJECT", { ...input });
  return { id: res.id ?? "", ref: res.ref ?? "" };
}

/** One line of a project's WBS budget record, as stored (GET_PROJECT_WBS). `index` is the
 *  line's position on the record and is what SAVE_PROJECT_WBS edits. */
export interface WbsLine {
  index: number;
  name: string;
  activityCode: NamedRef;
  cost: number;
  revenue: number;
}

export interface ProjectWbs {
  wbsId: string | null;
  lineCount: number;
  lines: WbsLine[];
}

export async function getProjectWbs(projectId: string): Promise<ProjectWbs> {
  const res = await callData<ProjectWbs>("GET_PROJECT_WBS", { projectId });
  return res.data ?? { wbsId: null, lineCount: 0, lines: [] };
}

export interface SaveWbsLine {
  /** Set for a line already on the WBS; omitted for a new line. */
  index?: number;
  /** The line's name when it was loaded, so the server can tell the WBS changed meanwhile. */
  originalName?: string;
  name: string;
  activityCode: string;
  cost: number;
  revenue: number;
}

/** Replace a project's WBS budget lines (SAVE_PROJECT_WBS). Existing lines left out are removed.
 *  `lineCount` is the line count when the WBS was loaded (stale check). */
export async function saveProjectWbs(input: {
  projectId: string;
  lineCount: number;
  lines: SaveWbsLine[];
}): Promise<{ message: string }> {
  const res = await callDataPost<never>("SAVE_PROJECT_WBS", { ...input });
  return { message: res.message ?? "" };
}

/** A subsidiary the caller can access, with its default currency (used to default the
 *  currency on the Create Expense Report form). Superset of NamedRef. */
export interface SubsidiaryOption extends NamedRef {
  currency: { id: string; name: string; exchangerate?: string };
}

export async function getSubsidiaries(q?: string): Promise<SubsidiaryOption[]> {
  const res = await callData<SubsidiaryOption[]>("GET_SUBSIDIARIES", {
    q: q
  });
  return res.data ?? [];
}

// ============ Expense reports (Finance) ============

/** One row in the Expense Reports list (GET_EXPENSE_REPORTS). */
export interface ExpenseReportRow {
  id: string;
  reference: string;
  date: string;
  subsidiary: string;
  project: string;
  employee: string;
  amount: number;
  currency: string;
  status: string;
}

/** One expense line on an expense report's detail (GET_EXPENSE_REPORT_DETAILS). */
export interface ExpenseReportLine {
  id: string;
  memo: string;
  category: NamedRef;
  amount: number;
  class: NamedRef;
  department: NamedRef;
  location: NamedRef;
}

/** Full detail of a single expense report (GET_EXPENSE_REPORT_DETAILS). */
export interface ExpenseReportDetails {
  subsidiary: NamedRef;
  employee: NamedRef;
  /** internalDepartment: department id when the project is internal (lines locked to it), else "". */
  project: NamedRef & { internalDepartment?: string };
  currency: { id: string; name: string };
  date: string;
  rejectReason?: string;
  purpose: string;
  lines: ExpenseReportLine[];
  /** Files attached to the expense report. `id` is the NetSuite file internal id (feeds
   *  GET_FILE_CONTENT for preview/download). */
  attachments?: { id: string; name: string }[];
  /** Approval status of the report. `id` is the NetSuite `approvalstatus` internal id
   *  ("1" Pending Approval / "2" Approved / "3" Rejected). Requires the backend to add it to
   *  GET_EXPENSE_REPORT_DETAILS; absent today, so the approve/reject UI degrades gracefully. */
  status?: NamedRef;
}

export interface GetExpenseReportsParams {
  page: number;
  pageSize: number;
  search?: string;
  subsidiary?: string;
  dateFrom?: string;
  dateTo?: string;
  /** Project status id (PROJECT_STATUSES) of the report's project. */
  status?: string;
  /** Employee internal id; ignored by the backend for project resources. */
  employee?: string;
  /** Project internal id (custbody_itbs_ppm_exp_rep_proj). */
  project?: string;
  /** When true, the backend returns only Pending-Approval reports (approvalstatus filter). */
  pendingApproval?: boolean;
}

export interface GetExpenseReportsResult {
  data: ExpenseReportRow[];
  totalCount: number;
}

export async function getExpenseReports(params: GetExpenseReportsParams): Promise<GetExpenseReportsResult> {
  const res = await callData<ExpenseReportRow[]>("GET_EXPENSE_REPORTS", {
    page: params.page,
    pageSize: params.pageSize,
    q: params.search,
    subsidiary: params.subsidiary,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    status: params.status,
    employee: params.employee,
    project: params.project,
    pendingApproval: params.pendingApproval ? "T" : undefined,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0 };
}

export async function getExpenseReport(id: string): Promise<ExpenseReportDetails> {
  const res = await callData<ExpenseReportDetails>("GET_EXPENSE_REPORT_DETAILS", { id });
  if (!res.data) throw new DataApiError("Expense report response missing data");
  return res.data;
}

// --- Reference-data lookups for the Create Expense Report form ---
// Categories / classes / departments / locations are all scoped to a subsidiary
// (the backend returns [] without one) and support a `q` typeahead filter.

export async function getExpenseCategories(args: { subsidiary: string; q?: string }): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_EXPENSE_CATEGORIES", { subsidiary: args.subsidiary, q: args.q });
  return res.data ?? [];
}

/** An employee's department from their employee record (GET_MY_DEPARTMENT); null when none. Without
 *  `employeeId`, the signed-in user's (default on expense lines); with it, that resource's (default on an
 *  allocation line, for PMO / portfolio manager / PM). */
export async function getMyDepartment(employeeId?: string): Promise<NamedRef | null> {
  const res = await callData<NamedRef | null>("GET_MY_DEPARTMENT", { employeeId });
  return res.data ?? null;
}

export async function getAssignedProjects(q?: string): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_ASSIGNED_PROJECTS", { q: q });
  return res.data ?? [];
}

/** Projects the current user manages (GET_MANAGED_PROJECTS). Used by the risk/issue/CR forms. */
export async function getManagedProjects(q?: string): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_MANAGED_PROJECTS", { q: q });
  return res.data ?? [];
}

// ============ Project activity log ============

export type ActivityRecordType = "project" | "task" | "allocation" | "risk" | "issue" | "cr" | "file" | "closure";

/** One row of the project activity log (GET_PROJECT_ACTIVITY), written by the activity User Event. */
export interface ActivityEntry {
  id: string;
  /** Account-timezone timestamp, "YYYY-MM-DDTHH:mm:ss". */
  at: string;
  recordType: ActivityRecordType;
  recordId: string;
  recordName: string;
  action: "create" | "update" | "delete";
  changes: { field: string; label: string; from: string; to: string }[];
  actor: NamedRef;
  /** portal = Synergy, netsuite = edited directly in NetSuite, script = automated (e.g. schedule builder). */
  source: "portal" | "netsuite" | "script";
}

export async function getProjectActivity(params: {
  projectId: string;
  page: number;
  pageSize: number;
  recordType?: ActivityRecordType;
}): Promise<{ data: ActivityEntry[]; totalCount: number }> {
  const res = await callData<ActivityEntry[]>("GET_PROJECT_ACTIVITY", {
    projectId: params.projectId,
    page: params.page,
    pageSize: params.pageSize,
    recordType: params.recordType,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0 };
}

// ============ Risks & Issues registers ============

/** A row in the project risk register (GET_PROJECT_RISKS). */
export interface RiskRow {
  id: string;
  ref: string;
  project: NamedRef;
  dateRaised: string;
  raisedBy: NamedRef;
  category: NamedRef;
  description: string;
  status: NamedRef;
  /** Likelihood (1-5). NOTE: backend currently returns this from the description column. */
  riskProbability: number;
  /** Impact (1-5). Same backend caveat as riskProbability. */
  riskImpact: number;
  personAccountable: NamedRef;
  mitigationActions: string;
  contingencyPlan: string;
  additionalComments: string;
  /** Server-computed edit right for the current user (GET_PROJECT_RISKS / _ISSUES). */
  access?: "full" | "owner" | "none";
}

/** A row in the project issue log (GET_PROJECT_ISSUES). */
export interface IssueRow {
  id: string;
  ref: string;
  project: NamedRef;
  dateRaised: string;
  raisedBy: NamedRef;
  linkedRisk: NamedRef;
  category: NamedRef;
  description: string;
  severity: NamedRef;
  assignedTo: NamedRef;
  resolutionPlan: string;
  resolutionTargetDate: string;
  status: NamedRef;
  additionalComments: string;
  resolutionDate: string;
  /** Business impact ('' when not recorded). */
  businessImpact?: string;
  /** NetSuite checkbox — "T" / "F". */
  escalated: any;
  /** Server-computed edit right for the current user (GET_PROJECT_RISKS / _ISSUES). */
  access?: "full" | "owner" | "none";
}

export interface RegisterListParams {
  page: number;
  pageSize: number;
  search?: string;
  projectId?: string;
  isLinkedRisks?: boolean;
  /** Status / category / severity internal ids (comma-separated for several). */
  status?: string;
  category?: string;
  severity?: string;
  /** Also return KPI counts over the same filters (risk / issue log pages). */
  includeSummary?: boolean;
}

/** Open-risk KPIs over the list's filters. `byBand` uses the `scoreBand` labels. */
export interface RiskSummary {
  open: number;
  monitoring: number;
  highExposure: number;
  byBand: { Critical: number; High: number; Low: number };
}

/** Open-issue KPIs (Open + In Progress) over the list's filters. */
export interface IssueSummary {
  open: number;
  inProgress: number;
  critical: number;
  overdue: number;
  bySeverity: { Critical: number; High: number; Medium: number; Low: number };
}

/** One project closure's lessons learned (GET_LESSONS_LEARNED) — the list carries the full text,
 *  so the details drawer needs no extra call. */
export interface LessonLearnedRow {
  /** Closure record id. */
  id: string;
  project: NamedRef;
  projectRef: string;
  customer: NamedRef;
  projectManager: NamedRef;
  projectStatus: NamedRef;
  /** Project classification (custentity_itbs_ppm_proj_classification). */
  classification: NamedRef;
  /** Lessons-learned classification picked at closure. */
  lessonClassification: NamedRef;
  /** "closure" | "conditional" once approved, else "". */
  closureType: string;
  whatWentWell: string;
  whatToImprove: string;
  recommendation: string;
  submittedBy: NamedRef;
  /** ISO yyyy-mm-dd (or ""). */
  submittedOn: string;
  approvedBy: NamedRef;
  approvedOn: string;
}

export async function getLessonsLearned(params: {
  page: number;
  pageSize: number;
  search?: string;
  customer?: string;
  classification?: string;
  lessonClassification?: string;
  projectManager?: string;
  department?: string;
  /** Approved-on range, `YYYY-MM-DD`. */
  dateFrom?: string;
  dateTo?: string;
}): Promise<{ data: LessonLearnedRow[]; totalCount: number }> {
  const res = await callData<LessonLearnedRow[]>("GET_LESSONS_LEARNED", {
    page: params.page,
    pageSize: params.pageSize,
    q: params.search,
    customer: params.customer,
    classification: params.classification,
    lessonClassification: params.lessonClassification,
    projectManager: params.projectManager,
    department: params.department,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0 };
}

export async function getProjectRisks(
  params: RegisterListParams,
): Promise<{ data: RiskRow[]; totalCount: number; summary?: RiskSummary }> {
  const res = await callData<RiskRow[]>("GET_PROJECT_RISKS", {
    page: params.page,
    pageSize: params.pageSize,
    q: params.search,
    isLinkedRisks: params.isLinkedRisks,
    projectId: params.projectId,
    statuses: params.status,
    categories: params.category,
    includeSummary: params.includeSummary ? "T" : undefined,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0, summary: res.summary as RiskSummary | undefined };
}

export async function getProjectIssues(
  params: RegisterListParams,
): Promise<{ data: IssueRow[]; totalCount: number; summary?: IssueSummary }> {
  const res = await callData<IssueRow[]>("GET_PROJECT_ISSUES", {
    page: params.page,
    pageSize: params.pageSize,
    q: params.search,
    projectId: params.projectId,
    statuses: params.status,
    categories: params.category,
    severities: params.severity,
    includeSummary: params.includeSummary ? "T" : undefined,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0, summary: res.summary as IssueSummary | undefined };
}

// ============ Change requests ============

/** A row in the project change-request register (GET_PROJECT_CHANGE_REQUESTS). */
export interface ChangeRequestRow {
  id: string;
  date: string;
  /** Auto-generated CR reference (record `name`). */
  reference: string;
  title: string;
  /** Project display text. */
  project: string;
  nextApprover?: string;
  description: string;
  /** Approval status text, e.g. "Pending Approval" | "Approved" | "Rejected". */
  status: string;
}

/** One approve/reject decision recorded against a change request. */
export interface ChangeRequestApprovalNote {
  date: string;
  notes: string;
  role: string;
  approver: NamedRef;
  approvalStatus: NamedRef;
}

/** Full change-request details (GET_PROJECT_CHANGE_REQUEST_DETAILS). */
export interface ChangeRequestDetails {
  id: string;
  ref: string;
  title: string;
  description: string;
  scopeImpact: string;
  scheduleImpact: string;
  costImpact: string;
  qualityImpact: string;
  project: NamedRef;
  latModifiedBy: NamedRef;
  issuedBy: NamedRef;
  status: NamedRef;
  /** True when the current user is the next approver in the routing chain. */
  canApprove: boolean;
  approvalNotes: ChangeRequestApprovalNote[];
  /** Files attached to the change request. `id` feeds GET_FILE_CONTENT. */
  attachments?: { id: string; name: string }[];
}

/** CREATE_PROJECT_CR body. `id` present ⇒ update (which restarts the approval chain, unless saved as a draft). */
export interface CreateChangeRequestInput {
  id?: string;
  project: NamedRef;
  title: string;
  description: string;
  scopeImpact: string;
  scheduleImpact: string;
  costImpact: string;
  qualityImpact: string;
  /** Optional supporting files. `type` is the MIME type, `base64` is raw base64 (no `data:` prefix). */
  documents?: { name: string; type: string; base64: string }[];
  /** "draft" saves with a blank approval status and no approver; "submit" (or omitted) sends it for approval. */
  subaction?: "draft" | "submit";
  /** Update only: ids of attached files to detach and delete. */
  removedAttachmentIds?: string[];
}

export async function getProjectChangeRequests(
  params: RegisterListParams & { pendingApproval?: boolean },
): Promise<{ data: ChangeRequestRow[]; totalCount: number }> {
  const res = await callData<ChangeRequestRow[]>("GET_PROJECT_CHANGE_REQUESTS", {
    page: params.page,
    pageSize: params.pageSize,
    q: params.search,
    projectId: params.projectId,
    statuses: params.status,
    pendingApproval: params.pendingApproval ? "T" : undefined,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0 };
}

export async function getProjectChangeRequestDetails(id: string): Promise<ChangeRequestDetails> {
  const res = await callData<ChangeRequestDetails>("GET_PROJECT_CHANGE_REQUEST_DETAILS", { id });
  if (!res.data) throw new DataApiError("Change request response missing data");
  return res.data;
}

export async function createProjectChangeRequest(input: CreateChangeRequestInput): Promise<{ ref: string }> {
  const res = await callDataPost<never>("CREATE_PROJECT_CR", { ...input });
  return { ref: res.ref ?? "" };
}

export async function submitChangeRequestApproval(args: {
  subaction: "APPROVE" | "REJECT";
  id: string;
  notes?: string;
}): Promise<void> {
  await callDataPost("PROJECT_CR_APPROVAL", { ...args });
}

/** One related transaction for a project (GET_PROJECT_RELATED_RECORDS). `type` is display text
 *  (e.g. "Bill"), `ref` is the document number, `name` is the vendor (or customer fallback).
 *  Amounts are numeric; `currency` is the currency text. */
export interface RelatedRecordRow {
  id: string;
  type: string;
  ref: string;
  name: string;
  memo: string;
  date: string;
  status: string;
  daysOverdue: number;
  dueDate: string;
  currency: string;
  transactionAmount: number;
  baseAmount: number;
}

export interface GetProjectRelatedRecordsParams {
  page: number;
  pageSize: number;
  search?: string;
  projectId?: string;
  /** NetSuite transaction type code (VendBill / ExpRept / CustInvc / PurchOrd / SalesOrd); omit for all. */
  type?: string;
}

export async function getProjectRelatedRecords(
  params: GetProjectRelatedRecordsParams,
): Promise<{ data: RelatedRecordRow[]; totalCount: number }> {
  const res = await callData<RelatedRecordRow[]>("GET_PROJECT_RELATED_RECORDS", {
    page: params.page,
    pageSize: params.pageSize,
    q: params.search,
    projectId: params.projectId,
    type: params.type,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0 };
}

/** One sales-order billing-split installment on the project (GET_SALES_ORDER_BILLING_SPLITS).
 *  `status` is "Completed" once invoiced, "Requested" once an invoice request is raised, else "Pending". */
export interface InvoiceRequestRow {
  id: string;
  soRef?: string;
  percentage?: string;
  /** Billing schedule name and the installment's position in it (1-based). */
  schedule?: string;
  sequence?: number | null;
  invoice?: string;
  item?: string;
  description?: string;
  requested: boolean;
  amount: number;
  status?: string;
}

export async function getProjectInvoiceRequests(params: {
  page: number;
  pageSize: number;
  search?: string;
  projectId: string;
}): Promise<{ data: InvoiceRequestRow[]; totalCount: number }> {
  const res = await callData<InvoiceRequestRow[]>("GET_SALES_ORDER_BILLING_SPLITS", {
    page: params.page,
    pageSize: params.pageSize,
    q: params.search,
    projectId: params.projectId,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0 };
}

/** One purchase request raised on the project (GET_PROJECT_PURCHASE_REQUESTS). `status` is
 *  "Completed" once a PO has been created from it, otherwise "Pending". */
export interface PurchaseRequestRow {
  id: string;
  date: string;
  ref: string;
  memo: string;
  currency: string;
  amount: number;
  status?: string;
  lastModifiedDate?: string;
  lastModifiedBy?: string;
}

export async function getProjectPurchaseRequests(params: {
  page: number;
  pageSize: number;
  search?: string;
  projectId: string;
}): Promise<{ data: PurchaseRequestRow[]; totalCount: number }> {
  const res = await callData<PurchaseRequestRow[]>("GET_PROJECT_PURCHASE_REQUESTS", {
    page: params.page,
    pageSize: params.pageSize,
    q: params.search,
    projectId: params.projectId,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0 };
}

/** A purchase request's lines, in the same shape as {@link TransactionDetails} (GET_PURCHASE_REQUEST_DETAILS). */
export async function getPurchaseRequestDetails(id: string): Promise<TransactionDetails> {
  const res = await callData<TransactionDetails>("GET_PURCHASE_REQUEST_DETAILS", { id });
  if (!res.data) throw new DataApiError("Purchase request response missing data");
  return res.data;
}

/** One line item of a related transaction (from GET_TRANSACTION_DETAILS). */
export interface TransactionLineItem {
  id: string;
  desc: string;
  item: NamedRef;
  qty: number;
  qtyInvoiced: number;
  rate: number;
  amount: number;
  taxAmount: number;
  grossAmount: number;
  estExtendedCost?: number;
  estUnitCost?: number;
  taxCodes: NamedRef;
  units: NamedRef;
}

/** A related transaction's details, as returned by GET_TRANSACTION_DETAILS. */
export interface TransactionDetails {
  id: string;
  ref: string;
  date: string;
  recordType?: string;
  project: NamedRef;
  entity: NamedRef;
  currency: NamedRef;
  items: TransactionLineItem[];
}

/** Details for one related transaction (a related-records row). `id` is the transaction internal id. */
export async function getTransactionDetails(id: string): Promise<TransactionDetails> {
  const res = await callData<TransactionDetails>("GET_TRANSACTION_DETAILS", { id });
  if (!res.data) throw new DataApiError("Transaction response missing data");
  return res.data;
}

/** Shared risk/issue category custom list (GET_PROJECT_RISK_ISSUE_CATEGORY). */
export async function getRiskIssueCategories(q?: string): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_PROJECT_RISK_ISSUE_CATEGORY", { q });
  return res.data ?? [];
}

/** CREATE_PROJECT_RISK body. `id` present ⇒ edit (upsert); raisedBy is server-assigned and
 *  dateRaised is only set on create. */
export interface CreateRiskInput {
  id?: string;
  dateRaised?: string;
  project: string;
  category: string;
  description: string;
  probability: number;
  impact: number;
  personAccountable: string;
  status: number | string;
  mitigationAction: string;
  contingencyPlan: string;
  additionalComments: string;
  /** Sets the native isinactive; inactive risks no longer appear in any portal list. */
  isInactive?: boolean;
}

/** What a risk's owner (not the project's PM / PMO) may change; the server drops anything else. */
export interface RiskOwnerUpdate {
  id: string;
  mitigationAction: string;
  contingencyPlan: string;
}

export async function createProjectRisk(input: CreateRiskInput | RiskOwnerUpdate): Promise<{ ref: string }> {
  const res = await callDataPost<never>("CREATE_PROJECT_RISK", { ...input });
  return { ref: res.ref ?? "" };
}

/** CREATE_PROJECT_ISSUE body. `project` + `status` are sent even though the backend helper
 *  does not consume them yet (to be wired server-side). */
export interface CreateIssueInput {
  id?: string;
  /** Only set on create. */
  dateRaised?: string;
  project: string;
  status: number | string;
  linkedRisk: string;
  category: string;
  description: string;
  severity: number | string;
  assignedTo: string;
  resolutionPlan: string;
  targetResolutionDate: string;
  resolutionDate: string;
  escalationFlag: boolean;
  additionalComments: string;
  /** Business impact, shown on the escalations' top issues; '' clears it. */
  businessImpact?: string;
  /** Sets the native isinactive; inactive issues no longer appear in any portal list. */
  isInactive?: boolean;
}

/** What an issue's owner (not the project's PM / PMO) may change; the server drops anything else. */
export interface IssueOwnerUpdate {
  id: string;
  resolutionPlan: string;
  resolutionDate: string;
  additionalComments: string;
}

export async function createProjectIssue(input: CreateIssueInput | IssueOwnerUpdate): Promise<{ ref: string }> {
  const res = await callDataPost<never>("CREATE_PROJECT_ISSUE", { ...input });
  return { ref: res.ref ?? "" };
}

export async function getClasses(args: { subsidiary: string; q?: string }): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_CLASSES", { subsidiary: args.subsidiary, q: args.q });
  return res.data ?? [];
}

/** Omit subsidiary to search across all subsidiaries. */
/** NetSuite project classification list (customlist_itbs_ppm_proj_classificatio), active values only. */
export async function getProjectClassifications(q?: string): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_PROJECT_CLASSIFICATION", { q });
  return res.data ?? [];
}

/** Lessons-learned classifications (GET_LESSONS_LEARNED_CLASSIFICATION, customlist_itbs_ppm_lessons_classifi). */
export async function getLessonsLearnedClassifications(q?: string): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_LESSONS_LEARNED_CLASSIFICATION", { q });
  return res.data ?? [];
}

/** Project file upload categories (GET_PROJECT_FILE_CATEGORY, customlist_itbs_ppm_prj_file_category).
 *  Files store the category name as text, so callers use `name`. */
export async function getProjectFileCategories(q?: string): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_PROJECT_FILE_CATEGORY", { q });
  return res.data ?? [];
}

/** NetSuite default work calendar (GET_WORK_CALENDAR). Day names are lowercase ("friday");
 *  holidays run from the current year onward. */
export interface WorkCalendar {
  workingDay: string[];
  nonWorkingDay: string[];
  holidays: { date: string; description: string }[];
}

export async function getWorkCalendar(): Promise<WorkCalendar> {
  const res = await callData<WorkCalendar>("GET_WORK_CALENDAR");
  if (!res.data) throw new DataApiError("Work calendar response missing data");
  return res.data;
}

/** Departments a resource allocation on this project may use: the project's departments, or its
 *  subsidiary's project departments when it has none (GET_PROJECT_DEPARTMENTS). */
export async function getProjectDepartmentOptions(projectId: string): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_PROJECT_DEPARTMENTS", { projectId });
  return res.data ?? [];
}

/** Activity codes (the cseg_paactivitycode segment's values) for WBS budget lines. */
export async function getActivityCodes(q?: string): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_ACTIVITY_CODES", { q });
  return res.data ?? [];
}

export async function getDepartments(args: { subsidiary?: string; q?: string, fetchAll?: boolean; internalProjectDept?: boolean }): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_DEPARTMENTS", {
    subsidiary: args.subsidiary,
    q: args.q,
    fetchAll: args.fetchAll,
    // Departments for internal (portal-created) projects, e.g. the Create Project page
    internalProjectDept: args.internalProjectDept ? "true" : undefined,
  });
  return res.data ?? [];
}

/** A customer with its sales rep (the account manager), when it has one. */
export type CustomerRef = NamedRef & { accountManager?: NamedRef };

/** Omit subsidiary to search across all subsidiaries. */
export async function getCustomers(args: { subsidiary?: string; q?: string; isInternalCustomer?: boolean }): Promise<CustomerRef[]> {
  const res = await callData<CustomerRef[]>("GET_CUSTOMERS", {
    subsidiary: args.subsidiary,
    q: args.q,
    // Only internal customers (custentity_itbs_internal_customer), e.g. the Create Project page
    isInternalCustomer: args.isInternalCustomer ? "true" : undefined,
  });
  return res.data ?? [];
}

export async function getLocations(args: { subsidiary: string; q?: string }): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_LOCATIONS", { subsidiary: args.subsidiary, q: args.q });
  return res.data ?? [];
}

/** Currencies (GET_CURRENCIES). `description` carries the symbol. */
export async function getCurrencies(q?: string): Promise<NamedRef[]> {
  const res = await callData<Array<NamedRef & { description?: string }>>("GET_CURRENCIES", { q });
  return res.data ?? [];
}

/** Fields the CREATE_EXPENSE_REPORTS POST action expects. Subsidiary/entity are set
 *  server-side from the caller, so only currency + purpose + date + lines are sent. */
export interface CreateExpenseLineInput {
  category: string;
  amount: number;
  memo?: string;
  department?: string;
  class?: string;
  location?: string;
}

export interface CreateExpenseReportInput {
  /** Always sent so create + edit share one payload shape: "" (or absent) = create; a real id loads +
   *  updates that report and resets it to Pending. The backend treats a falsy id as a create. */
  id?: string;
  currency: string;
  currencySymbol?: string;
  purpose: string;
  date: string;
  project: NamedRef;
  lines: CreateExpenseLineInput[];
  /** Optional receipts/supporting files. `type` is the MIME type, `base64` is raw base64 (no `data:`
   *  prefix). The backend files these under a folder named after `project.name` and attaches each to
   *  the saved expense report (helpers.createFileAttachments). */
  documents?: { name: string; type: string; base64: string }[];
}

/** Create (or, when input.id is set, update + resubmit) an expense report; returns the document ref. */
export async function createExpenseReport(input: CreateExpenseReportInput): Promise<{ ref: string }> {
  const res = await callDataPost<never>("CREATE_EXPENSE_REPORTS", { ...input });
  return { ref: res.ref ?? "" };
}

export interface AllocationBoardData {
  tasks: AllocationTask[];
  resources: AllocationResource[];
  assignments: AllocationAssignment[];
  /** True when the backend hit its row cap (narrow the projects or the date window). */
  truncated?: boolean;
}

/** Board scope: 1–5 project ids and an ISO date window (yyyy-mm-dd, inclusive). */
export interface AllocationBoardQuery {
  projectIds: string[];
  from: string;
  to: string;
}

/** Raw wire shapes for GET_TASKS_FOR_ALLOCATION (see backend get_utils.getProjectTasksForAllocation). */
interface RawAllocationResource {
  id: string;
  name: string;
  role: string;
  capacity: number;
}
interface RawAllocationTask {
  id: string;
  taskId: string;
  name: string;
  project: NamedRef;
  status: string;
  priority: string;
  start: string;
  end: string;
  /** Native nonbillabletask checkbox. */
  isNonBillable?: boolean;
}
interface RawAllocationAssignment {
  id: string;
  taskId: string;
  resourceId: string;
  resourceName: string;
  role: string;
  start: string;
  end: string;
  note?: string;
  /** "1" = Hard, "2" = Soft. */
  allocationType?: string;
  /** custevent_itbs_ppm_resource_type on the allocation ("1" Internal when not set). */
  resourceType?: string;
  /** allocationamount in hours (null when the allocation is percent-based). */
  hours?: number | null;
  billingItem?: NamedRef | null;
  /** custevent_itbs_ppm_allocation_dept. */
  department?: NamedRef | null;
}

/**
 * Tasks + resources + assignments for the Resource Allocation Gantt (PM/PMO only).
 * Normalizes the backend payload onto the frontend `Allocation*` types: flattens
 * `project` to its name, coerces status/priority text to the board's unions, and
 * turns the saved hours into estimated work days (8 h/day).
 */
export interface ResourceAssignmentPayload {
  /** Present => update the resourceallocation record; absent => create. */
  id?: string;
  /** Composite "<project>-<task>" (the board's assignment.taskId; the backend splits it). */
  taskId: string;
  resourceId: string;
  start: string;
  end: string;
  estimatedWorkDays?: number;
  /** Derived %: estimated work ÷ the task's working days, as in Schedule Builder; saved as the task assignee's units. */
  allocation?: number;
  /** "1" = Hard, "2" = Soft (backend defaults to Hard). */
  allocationType?: "1" | "2";
  /** Mandatory billing item (from GET_ALLOCATION_BILLING_ITEM), sent as { id, name }. */
  billingItem?: NamedRef;
  /** custevent_itbs_ppm_resource_type; the backend writes it on the resource allocation. */
  resourceType?: string;
  note?: string;
  /** custevent_itbs_ppm_allocation_dept; null clears it. */
  department?: NamedRef | null;
}

export interface ResourceAssignmentInput extends ResourceAssignmentPayload {
  /** Pre-edit state of the assignment; sent on updates so the backend sees what changed. */
  previous?: ResourceAssignmentPayload;
}

/** Create or update a resource assignment (backend branches on `id`). */
export async function createResourceAssignment(input: ResourceAssignmentInput): Promise<void> {
  await callDataPost("CREATE_RESOURCE_ASSIGNMENT", { ...input });
}

export interface DeleteResourceAssignmentInput {
  /** resourceallocation internal id (assignment.id from GET). */
  id: string;
  /** Composite "<project>-<task>". */
  taskId: string;
  /** Used to remove the projecttask assignee line. */
  resourceId: string;
}

export async function deleteResourceAssignment(input: DeleteResourceAssignmentInput): Promise<void> {
  await callDataPost("DELETE_RESOURCE_ASSIGNMENT", { ...input });
}

export async function getTasksForAllocation(query: AllocationBoardQuery): Promise<AllocationBoardData> {
  const res = await callData<{
    resources?: RawAllocationResource[];
    tasks?: RawAllocationTask[];
    assignments?: RawAllocationAssignment[];
    truncated?: boolean;
  }>("GET_TASKS_FOR_ALLOCATION", {
    projectIds: query.projectIds.join(","),
    from: query.from,
    to: query.to,
  });
  const raw = res.data;
  return {
    truncated: !!raw?.truncated,
    resources: (raw?.resources ?? []).map((r) => ({ id: r.id, name: r.name, role: r.role })),
    tasks: (raw?.tasks ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      project: (t.project?.name ?? "").trim(),
      projectId: t.project?.id,
      status: toAllocationStatus(t.status),
      priority: toAllocationPriority(t.priority),
      start: t.start,
      end: t.end,
      isNonBillable: !!t.isNonBillable,
    })),
    assignments: (raw?.assignments ?? []).map((a) => ({
      id: a.id,
      taskId: a.taskId,
      resourceName: a.resourceName,
      resourceId: a.resourceId,
      role: a.role,
      start: a.start,
      end: a.end,
      // 0 / missing hours means "not set": the board falls back to the dates and the editor to the task duration.
      ...(a.hours && a.hours > 0 ? { estimatedWorkDays: Math.round((a.hours / 8) * 100) / 100 } : {}),
      ...(a.billingItem?.id ? { billingItem: { id: String(a.billingItem.id), name: a.billingItem.name } } : {}),
      allocationType: a.allocationType === "2" ? "2" : "1",
      resourceType: (a.resourceType === "2" ? "2" : "1") as ResourceType,
      note: a.note,
      department: a.department?.id ? { id: String(a.department.id), name: a.department.name } : null,
    })),
  };
}

/** The presales section is labelled "Opportunity Task" server-side; surface it as "Presales Task". */
function normalizeTimesheetSections(payload: TimesheetPayload): TimesheetPayload {
  return {
    ...payload,
    sections: (payload.sections ?? []).map((s) =>
      s.code === "opportunitytask" ? { ...s, name: "Presales Task" } : s,
    ),
  };
}

/** The current resource's assigned tasks for timesheet entry (PM/PMO only). */
export async function getTasksForTimesheets(
  period?: { year: number; month: number },
): Promise<TimesheetPayload> {
  // month is 0-indexed client-side; send 1-indexed. (Backend ignores these today.)
  const res = await callData<TimesheetPayload>(
    "GET_TASK_FOR_TIMESHEETS",
    period ? { year: period.year, month: period.month + 1 } : undefined,
  );
  if (!res.data) throw new DataApiError("No timesheet data returned");
  return normalizeTimesheetSections(res.data);
}

/** Admin/other items available to log time against (PM/PMO only). */
export async function getAdminOtherTasks(): Promise<TimesheetLine[]> {
  const res = await callData<TimesheetLine[]>("GET_ADMIN_OTHER_TASKS");
  return res.data ?? [];
}

/** One row in the paginated timesheets list (parent monthly timesheet record). */
export interface TimesheetListRow {
  id: string;
  employee: NamedRef;
  status?: NamedRef;
  /** Month as returned by the backend (a month name, e.g. "August"). */
  month: string;
  year: number;
  tasksApproved?: number;
  tasksRejected?: number;
  tasksPendingApproval?: number;
  /** Only present for project managers — the timesheet's project. */
  project?: NamedRef;
}

export interface GetTimesheetListsParams {
  page: number;
  pageSize: number;
  /** 0-indexed month (Jan=0) to filter by; omit for all months. */
  month?: number;
  /** Year to filter by (as typed); omit for all years. */
  year?: string;
  /** "own" = the caller's own months; "resources" (default) = other people's timesheets the role may see. */
  scope?: "own" | "resources";
  /** Employee name search (contains). */
  q?: string;
  /** Line status: "draft" (filled, not submitted) or "Pending Approval" | "Approved" | "Rejected". */
  status?: string;
}

export interface GetTimesheetListsResult {
  data: TimesheetListRow[];
  totalCount: number;
}

/** Paginated list of the current user's timesheets (GET_TIMESHEET_LISTS). */
export async function getTimesheetLists(params: GetTimesheetListsParams): Promise<GetTimesheetListsResult> {
  const res = await callData<TimesheetListRow[]>("GET_TIMESHEET_LISTS", {
    page: params.page,
    pageSize: params.pageSize,
    month: params.month,
    year: params.year,
    scope: params.scope ?? "resources",
    q: params.q,
    status: params.status,
  });
  return { data: res.data ?? [], totalCount: res.totalCount ?? 0 };
}

// ============ Writes (POST) ============

async function callDataPost<T>(action: string, body: Record<string, unknown>): Promise<DataEnvelope<T>> {
  const res = await fetch(resolveDataUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ action, ...body }),
  });
  const json: DataEnvelope<T> = await res.json();
  if (json.statusCode !== 200) {
    throw new DataApiError(json.message || "Request failed");
  }
  return json;
}

/** One file to upload. `type` is the MIME type (backend maps it to a NetSuite file.Type; only
 *  application/pdf, image/jpeg, image/png are supported today). `base64` is raw base64 (no `data:` prefix). */
export interface UploadDocument {
  name: string;
  type: string;
  base64: string;
  category: string;
}

export interface UploadProjectFileInput {
  project: NamedRef;
  documents: UploadDocument[];
}

/** Upload one or more files to a project via the `UPLOAD_PROJECT_FILE` POST action. The backend
 *  files them under a File Cabinet folder named after `project.name` and links each to `project.id`. */
export async function uploadProjectFile(input: UploadProjectFileInput): Promise<void> {
  await callDataPost<never>("UPLOAD_PROJECT_FILE", { ...input });
}

/** Submit a closure request (CREATE_PROJECT_CLOSURE_RECORD). The backend re-runs the system checks;
 *  `reason` is required when any check is flagged and for every conditional / extension request.
 *  `signedDocument` is required for "closure" and "conditional". base64 is raw (no `data:` prefix). */
export interface CreateProjectClosureInput {
  project: NamedRef;
  requestType: ClosureRequestType;
  reason?: string;
  /** 3 | 6 | 9 | 12 — conditional / extension only. */
  months?: number;
  lessonClassification?: NamedRef;
  whatWentWell?: string;
  whatToImprove?: string;
  recommendation?: string;
  signedDocument?: { name: string; type: string; base64: string };
  documents?: { name: string; type: string; base64: string; category: string }[];
}

export async function createProjectClosureRecord(input: CreateProjectClosureInput): Promise<void> {
  await callDataPost<never>("CREATE_PROJECT_CLOSURE_RECORD", { ...input });
}

/** PMO decision on the pending closure request. APPROVE: closure → Closed; conditional → Conditionally
 *  Closed (grace period starts now); extension → expiry pushed out. REJECT: a first request → "PMO
 *  Rejected"; an extension / final closure from conditional → back to Conditionally Closed. */
export async function projectClosureApproval(args: {
  subaction: "APPROVE" | "REJECT";
  project: NamedRef;
  rejectReason?: string;
}): Promise<void> {
  await callDataPost("PROJECT_CLOSURE_APPROVAL", { ...args });
}

/** One open purchase-order line for a project (GET_PURCHASE_REQUEST_LINES). `qtyLeft` is the unbilled
 *  quantity still available to request. `item` is a {id,name} ref; the email submit needs the name only. */
export interface PurchaseRequestLine {
  id: string;
  tranLineId: string;
  tranId: string;
  tranRef?: string;
  taxSchedule: string;
  vendor?: NamedRef;
  skuPartNumber?: string;
  item: NamedRef;
  description: string;
  department?: string;
  activityCode?: string;
  class?: string;
  location?: string;
  country?: string;
  subsidiary?: string;
  unitPrice: number;
  qty: number;
  qtyRequested?: number;
  qtyBilled?: number;
  qtyLeft: number;
  applyWhTax?: Boolean;
  whTaxCode?: string;
  whTaxRate?: number;
}

export async function getPurchaseRequestLines(projectId: string): Promise<PurchaseRequestLine[]> {
  // The backend guards on `id` but filters on `projectId`; send both.
  const res = await callData<PurchaseRequestLine[]>("GET_PURCHASE_REQUEST_LINES", {
    projectId,
    id: projectId,
  });
  return res.data ?? [];
}

/** A chosen purchase-request line, flattened for the email template (`item` is a string; `amount` = qty×unitPrice). */
export interface PurchaseRequestItem {
  item: NamedRef;
  description: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface SendPurchaseRequestInput {
  project: NamedRef;
  projectName: string;
  items: PurchaseRequestItem[];
  totalAmount: string;
  documents?: { name: string; type: string; base64: string; category: string }[];
  comments?: string;
}

export async function sendPurchaseRequestEmail(input: SendPurchaseRequestInput): Promise<void> {
  await callDataPost<never>("SEND_PURCHASE_REQUEST_EMAIL", { ...input });
}

/** One billing-schedule installment of a sales-order line (customrecord_itbs_so_billing_split_det).
 *  `invoice.id` is set once the split has been invoiced. */
export interface InvoiceRequestSplit {
  id: string;
  sequence: number;
  schedule: string;
  percentage: number;
  amount: number;
  requested: boolean;
  invoice?: NamedRef;
}

/** One sales-order line for a project with its billing splits (GET_INVOICE_REQUEST_LINES). `id` is the line unique key. */
export interface InvoiceRequestLine {
  id: string;
  tranId: string;
  tranRef: string;
  item: NamedRef;
  description: string;
  splits: InvoiceRequestSplit[];
}

/** Raw GET_INVOICE_REQUEST_LINES payload: lines keyed by line unique key. */
type RawInvoiceRequestLines = Record<
  string,
  {
    tranid: string;
    tranRef: string;
    item: NamedRef;
    description: string;
    splits: {
      id: string;
      sequence: number;
      schedule: string;
      percentage: string | number;
      amount: number;
      requested: boolean | string;
      invoice?: NamedRef;
    }[];
  }
>;

export async function getInvoiceRequestLines(projectId: string): Promise<InvoiceRequestLine[]> {
  // The backend guards on `id` but filters on `projectId`; send both.
  const res = await callData<RawInvoiceRequestLines>("GET_INVOICE_REQUEST_LINES", {
    projectId,
    id: projectId,
  });
  return Object.entries(res.data ?? {}).map(([lineKey, l]) => ({
    id: lineKey,
    tranId: l.tranid,
    tranRef: l.tranRef,
    item: l.item,
    description: l.description,
    splits: l.splits
      .map((s) => ({
        id: s.id,
        sequence: s.sequence,
        schedule: s.schedule,
        percentage: parseFloat(String(s.percentage)) || 0,
        amount: s.amount,
        requested: s.requested === true || s.requested === "T",
        invoice: s.invoice?.id ? s.invoice : undefined,
      }))
      .sort((a, b) => a.sequence - b.sequence),
  }));
}

/** A chosen billing split, flattened for the email template; `tranId`/`splitId`/`percentage` feed the
 *  PPM Invoice Request record (one per sales order, a line per split). */
export interface InvoiceRequestItem extends PurchaseRequestItem {
  tranId: string;
  splitId: string;
  percentage: number;
}

/** SEND_INVOICE_REQUEST_EMAIL body — mirrors {@link SendPurchaseRequestInput}. */
export interface SendInvoiceRequestInput extends Omit<SendPurchaseRequestInput, "items"> {
  items: InvoiceRequestItem[];
}

/** `emailSent` is false when the request was saved but the email to Sales failed. */
export async function sendInvoiceRequestEmail(input: SendInvoiceRequestInput): Promise<{ emailSent: boolean }> {
  const res = await callDataPost<{ emailSent?: boolean }>("SEND_INVOICE_REQUEST_EMAIL", { ...input });
  return { emailSent: res.data?.emailSent !== false };
}

export async function createProjectSchedules(input: any): Promise<any> {
  const res = await callDataPost<never>("CREATE_PROJECT_SCHEDULES", { ...input });
  return res;
}

/** Update a project task's status. `statusId` is the NetSuite status id (e.g. NOTSTART/PROGRESS/COMPLETE).
 *  `recordType` is the record kind this row lives on ("projecttask" or "task"); the backend loads that
 *  record via `submitFields({ type })`. The backend reads the record id from `taskId`, so both are sent. */
export async function updateProjectTaskStatus(input: { id: string; statusId: string; recordType: string }): Promise<void> {
  await callDataPost<never>("UPDATE_PROJECT_TASK_STATUS", {
    id: input.id,
    taskId: input.id,
    statusId: input.statusId,
    type: input.recordType,
  });
}

/** Update a task's editable General fields via UPDATE_PROJECT_TASK.
 *  `estimatedWork` is in working DAYS — the backend multiplies by 8 to store hours.
 *  Predecessors are intentionally omitted (view-only on the modal); the backend guards
 *  against a missing `predecessors` array so existing predecessors are left untouched. */
export async function updateProjectTask(input: {
  id: string;
  name: string;
  description: string;
  startDate: string;
  /** ISO task end; with startDate it is the task window its allocations must sit inside. */
  endDate?: string;
  estimatedWork: number;
  /** Optional project-task fields; omitted keys are left untouched by the backend. */
  baselineStart?: string;
  baselineEnd?: string;
  /** Per-resource % complete, saved on each resource allocation. Only applied by the backend when
   *  that allocation's resource type is not Internal. `resourceType` is optional (unchanged when omitted). */
  resourceProgress?: { allocationId: string; resourceType?: string; percentComplete: number | null }[];
  isNonBillable?: boolean;
}): Promise<void> {
  await callDataPost<never>("UPDATE_PROJECT_TASK", { ...input });
}

/** Attach a new note to a task via ADD_PROJECT_NOTES (backend fields: `note`, `taskId`). */
export async function addProjectNote(input: { taskId: string; note: string }): Promise<void> {
  await callDataPost<never>("ADD_PROJECT_NOTES", { ...input });
}

export async function fetchAdminOtherLines(query: string): Promise<NamedRef[]> {
  const res = await fetch(`${resolveDataUrl()}&action=GET_ADMIN_OTHER_TASKS&q=${encodeURIComponent(query)}`);
  const json = await res.json();
  return json.statusCode === 200 ? json.data : [];
}

// ============ Timesheet approval / detail (approver flow) ============

/** Job resources (GET_RESOURCES). Optional `q` filters by name. `resourceType` picks the list:
 *  "1" Internal (or empty) -> employees, "2" External -> vendors. */
export async function getResources(q?: string, resourceType?: string): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_RESOURCES", { q, ...(resourceType ? { resourceType } : {}) });
  return res.data ?? [];
}

/** Billing items for the resource-assignment picker (GET_ALLOCATION_BILLING_ITEM), scoped to a project.
 *  Internal resources get Principal items, External get Agent. The backend tests truthiness, so the
 *  flag is sent only when true (never as "false"). */
export async function getAllocationBillingItems(projectId: string, q?: string, isInternalResource?: boolean): Promise<NamedRef[]> {
  const res = await callData<NamedRef[]>("GET_ALLOCATION_BILLING_ITEM", { projectId, q, isInternalResource: isInternalResource || undefined });
  return res.data ?? [];
}

/** One submitted timesheet awaiting approval — grouped by resource, period and project. */
export interface PendingTimesheet {
  resource: NamedRef;
  /** Full year, e.g. 2026. */
  year: number;
  /** Month name as stored on the record, e.g. "August". */
  month: string;
  project: NamedRef;
  totalTasks: number;
}

/** Every timesheet pending approval in the approver's scope (GET_TIMESHEET_PENDING_APPROVAL). */
export async function getTimesheetPendingApproval(): Promise<PendingTimesheet[]> {
  const res = await callData<PendingTimesheet[]>("GET_TIMESHEET_PENDING_APPROVAL");
  return res.data ?? [];
}

/**
 * One resource's saved timesheet for a month (GET_TIMESHEETS_DETAILS) — the read-only
 * view an approver reviews. Backend expects a 1-indexed month (like getTasksForTimesheets)
 * and returns entries carrying an `approved` flag per day.
 */
export async function getTimesheetDetails(args: {
  resource: string;
  year: number;
  month: number;
  project?: string;
}): Promise<TimesheetPayload> {
  const res = await callData<TimesheetPayload>("GET_TIMESHEETS_DETAILS", {
    project: args.project,
    resource: args.resource,
    year: args.year,
    month: args.month + 1,
  });
  if (!res.data) throw new DataApiError("No timesheet detail returned");
  return normalizeTimesheetSections(res.data);
}

/** Approve or reject one project within a resource's month (TIMESHEETS_APPROVAL POST). */
export async function submitTimesheetApproval(args: {
  subaction: "APPROVE" | "REJECT";
  resource: string;
  project: string;
  year: number;
  /** 0-indexed month (backend does MONTH_NAMES[month]). */
  month: number;
  notes?: string;
}): Promise<void> {
  await callDataPost("TIMESHEETS_APPROVAL", { ...args });
}

/** Approve or reject one expense report (EXPENSE_REPORT_APPROVAL POST). `notes` (reject reason) is sent
 *  for the UI/audit but the backend currently does not persist it. */
export async function submitExpenseReportApproval(args: {
  subaction: "APPROVE" | "REJECT";
  id: string;
  notes?: string;
}): Promise<void> {
  await callDataPost("EXPENSE_REPORT_APPROVAL", { ...args });
}

/** Draft vs. submit-for-approval discriminator carried in the RECORD_TIMESHEETS body. */
export type TimesheetSubaction = "draft" | "submit";

/** Persist the month's changed timesheet cells via the `RECORD_TIMESHEETS` POST action. */
export async function recordTimesheets(
  payload: TimesheetDraftRequest,
  subaction: TimesheetSubaction,
): Promise<void> {
  // Backend reads year + 0-indexed month + changedEntries[{lineId,date,hours,line,memo}] + subaction.
  // month stays 0-indexed (server does MONTH_NAMES[body.month]); addedLines/totalHours are ignored server-side.
  // MEMO CONTRACT (backend TODO): each changedEntries element now carries an optional `memo` (per-cell note,
  // null when cleared). Persist it here, and echo it back as `memo` on each entry row from
  // GET_TASK_FOR_TIMESHEETS / GET_TIMESHEETS_DETAILS so notes survive a reload (see memosFromApi).
  await callDataPost("RECORD_TIMESHEETS", { ...payload, subaction } as unknown as Record<string, unknown>);
}

/** One month's PMO closure state (GET_TIMESHEET_PERIODS). `month` is 1-12. */
export interface TimesheetPeriod {
  month: number;
  closed: boolean;
  changedBy: NamedRef | null;
  changedOn: string;
}

/** The 12 months of `year` with their closure state (PMO). */
export async function getTimesheetPeriods(year: number): Promise<TimesheetPeriod[]> {
  const res = await callData<TimesheetPeriod[]>("GET_TIMESHEET_PERIODS", { year });
  return res.data ?? [];
}

/** Close or reopen a month (1-12) for timesheet entry; `upTo` closes every month through it.
 *  Returns the backend's confirmation message. */
export async function setTimesheetPeriod(args: {
  subaction: "CLOSE" | "REOPEN";
  year: number;
  month: number;
  upTo?: boolean;
}): Promise<string> {
  const res = await callDataPost("SET_TIMESHEET_PERIOD", { ...args });
  return res.message ?? "";
}

// ---------------------------------------------------------------------------
// Dashboard section — role-dashboard endpoints (backend/API/dashboard_utils.js)
// ---------------------------------------------------------------------------

/** PMO schedule & performance rollup (GET_PMO_SCHEDULE_SUMMARY). All counts are server-derived. */
export interface PmoScheduleSummary {
  schedule: { overdue: number; dueSoon: number; onSchedule: number; total: number };
  milestones: {
    overdue: number;
    upcoming: number;
    achieved: number;
    total: number;
    top: { id: string; name: string; project: string; dueDate: string; status: string }[];
  };
  tasks: { overdue: number; dueSoon: number; open: number };
}

export async function getPmoScheduleSummary(): Promise<PmoScheduleSummary> {
  const res = await callData<PmoScheduleSummary>("GET_PMO_SCHEDULE_SUMMARY");
  return (
    res.data ?? {
      schedule: { overdue: 0, dueSoon: 0, onSchedule: 0, total: 0 },
      milestones: { overdue: 0, upcoming: 0, achieved: 0, total: 0, top: [] },
      tasks: { overdue: 0, dueSoon: 0, open: 0 },
    }
  );
}

/** Department-scoped utilization (GET_DEPARTMENT_UTILIZATION). Same resource/assignment shape as
 *  GET_RESOURCES_UTILIZATION, so the heatmap helpers apply unchanged. `department` is null when the
 *  caller's department can't be resolved (backend has no department for the employee). */
export interface DepartmentUtilizationData {
  department: NamedRef | null;
  projectResources: HeatmapResource[];
  assignments: AssignmentRow[];
}

export async function getDepartmentUtilization(
  dateFrom: string,
  dateTo: string,
  department?: string,
): Promise<DepartmentUtilizationData> {
  const res = await callData<DepartmentUtilizationData>("GET_DEPARTMENT_UTILIZATION", { dateFrom, dateTo, department });
  return res.data ?? { department: null, projectResources: [], assignments: [] };
}

/** Portfolio budget/health rollup grouped by a dimension (GET_PORTFOLIO_SUMMARY). */
export interface PortfolioGroup {
  key: string;
  name: string;
  projectCount: number;
  approvedBudget: number;
  actualBudget: number;
  committedBudget: number;
  consumedPct: number | null;
  health: { G: number; A: number; R: number };
}
export type PortfolioGrouping = "subsidiary" | "customer" | "department";
export interface PortfolioSummary {
  groupBy: PortfolioGrouping;
  groups: PortfolioGroup[];
  /** Every grouping from the same load, so the dashboard can switch grouping without refetching. */
  groupsBy?: Record<PortfolioGrouping, PortfolioGroup[]>;
  /** Priority ranking, when requested with `withPriorities`. */
  priorities?: PortfolioPriority[];
  totals: {
    projectCount: number;
    approvedBudget: number;
    actualBudget: number;
    committedBudget: number;
    consumedPct: number | null;
    health: { G: number; A: number; R: number };
  };
}

export async function getPortfolioSummary(
  groupBy: PortfolioGrouping = "subsidiary",
  opts?: { withPriorities?: boolean },
): Promise<PortfolioSummary> {
  const res = await callData<PortfolioSummary>("GET_PORTFOLIO_SUMMARY", { groupBy, withPriorities: opts?.withPriorities ? "T" : undefined });
  return (
    res.data ?? {
      groupBy,
      groups: [],
      totals: {
        projectCount: 0,
        approvedBudget: 0,
        actualBudget: 0,
        committedBudget: 0,
        consumedPct: null,
        health: { G: 0, A: 0, R: 0 },
      },
    }
  );
}

// ---- Sales Director dashboard (GET_SALES_DIRECTOR_CLIENTS) ----

/** One project row within a client, for the Sales Director drill-down. */
export interface SalesDirectorProject {
  id: string;
  ref: string;
  name: string;
  status: NamedRef;
  endDate: string;
  approvedBudget: number;
  actualBudget: number;
  committedBudget: number;
  consumedPct: number | null;
  /** Budget-consumption RAG, or null when there is no approved budget. */
  health: "G" | "A" | "R" | null;
  /** Invoiced-to-date (CustInvc), transaction currency. */
  invoiced: number;
  /** Open sales-order backlog (SalesOrd), transaction currency. */
  backlog: number;
  openCRs: number;
}

/** Per-client rollup with nested projects (GET_SALES_DIRECTOR_CLIENTS). */
export interface SalesDirectorClient {
  id: string;
  name: string;
  projectCount: number;
  approvedBudget: number;
  actualBudget: number;
  committedBudget: number;
  consumedPct: number | null;
  invoiced: number;
  backlog: number;
  openCRs: number;
  pendingCRs: number;
  health: { G: number; A: number; R: number };
  projects: SalesDirectorProject[];
}

export interface SalesDirectorData {
  clients: SalesDirectorClient[];
  totals: {
    clientCount: number;
    projectCount: number;
    approvedBudget: number;
    actualBudget: number;
    committedBudget: number;
    consumedPct: number | null;
    invoiced: number;
    backlog: number;
    openCRs: number;
    pendingCRs: number;
    health: { G: number; A: number; R: number };
  };
}

const EMPTY_SALES_DIRECTOR: SalesDirectorData = {
  clients: [],
  totals: {
    clientCount: 0,
    projectCount: 0,
    approvedBudget: 0,
    actualBudget: 0,
    committedBudget: 0,
    consumedPct: null,
    invoiced: 0,
    backlog: 0,
    openCRs: 0,
    pendingCRs: 0,
    health: { G: 0, A: 0, R: 0 },
  },
};

export async function getSalesDirectorClients(): Promise<SalesDirectorData> {
  const res = await callData<SalesDirectorData>("GET_SALES_DIRECTOR_CLIENTS");
  return res.data ?? EMPTY_SALES_DIRECTOR;
}

// ---- Account Manager overdue invoices (GET_ACCOUNT_MANAGER_OVERDUE_INVOICES) ----

/** One open, past-due customer invoice on the account manager's projects. */
export interface OverdueInvoiceRow {
  id: string;
  /** Invoice document number (tranid). */
  ref: string;
  project: string;
  customer: string;
  date: string;
  dueDate: string;
  daysOverdue: number;
  amountRemaining: number;
  currency: string;
}

export interface OverdueInvoicesData {
  rows: OverdueInvoiceRow[];
  /** Open amount across every overdue invoice, in base currency (`currency`); rows are in invoice currency. */
  totalRemaining: number;
  count: number;
  /** Base currency code of totalRemaining, e.g. "SAR". */
  currency?: string;
}

export async function getAccountManagerOverdueInvoices(): Promise<OverdueInvoicesData> {
  const res = await callData<OverdueInvoicesData>("GET_ACCOUNT_MANAGER_OVERDUE_INVOICES");
  return res.data ?? { rows: [], totalRemaining: 0, count: 0 };
}

/** One project's server-computed priority ranking (GET_PORTFOLIO_PRIORITIES). */
export interface PortfolioPriority {
  id: string;
  ref: string;
  name: string;
  customer: NamedRef;
  approvedBudget: number;
  consumedPct: number | null;
  /** Budget-consumption RAG, or null when there is no approved budget. */
  health: "G" | "A" | "R" | null;
  /** Max open-risk exposure (probability × impact, 0–25). */
  riskScore: number;
  /** 1 when past its calculated end date, else 0. */
  scheduleFlag: number;
  /** Blended priority 0–100 (budget 50%, risk 40%, schedule slip 10%). */
  priorityScore: number;
}

export async function getPortfolioPriorities(): Promise<PortfolioPriority[]> {
  const res = await callData<PortfolioPriority[]>("GET_PORTFOLIO_PRIORITIES");
  return res.data ?? [];
}

/** Per-resource time-reporting status for a department + period (GET_DEPARTMENT_TIME_SUMMARY). */
export interface DepartmentTimeResource {
  /** department / subsidiary drive the Department Overview filters (absent from older responses). */
  resource: NamedRef & Employment & { department?: NamedRef; subsidiary?: NamedRef };
  /** The period's working days while employed × 8 (absent from older responses). */
  expectedHours?: number;
  /** Saved as draft, not submitted. */
  filledHours: number;
  /** pending + approved + admin. */
  submittedHours: number;
  /** Project time awaiting PM approval. */
  pendingHours: number;
  /** Project time approved by the PM. */
  approvedHours: number;
  /** Non-project time (admin, presales), approved automatically on submit. */
  adminHours: number;
  /** Submitted = awaiting approval; Filled = draft only. */
  status: "Not Submitted" | "Filled" | "Submitted" | "Approved";
}
export interface DepartmentTimeSummary {
  /** `month` is the period's label (a month name, or "October – December"); monthFrom / monthTo are 1–12. */
  period: { year: number; month: string; monthFrom?: number; monthTo?: number };
  department: NamedRef | null;
  resources: DepartmentTimeResource[];
  totals: { filled: number; submitted: number; pending: number; approved: number; admin: number; expected?: number };
}

export async function getDepartmentTimeSummary(params?: {
  year?: number;
  month?: number;
  /** Month range (1–12) of `year`: a month, a quarter or the whole year. */
  monthFrom?: number;
  monthTo?: number;
  department?: string;
}): Promise<DepartmentTimeSummary> {
  const res = await callData<DepartmentTimeSummary>("GET_DEPARTMENT_TIME_SUMMARY", params);
  return (
    res.data ?? {
      period: { year: new Date().getFullYear(), month: "" },
      department: null,
      resources: [],
      totals: { filled: 0, submitted: 0, pending: 0, approved: 0, admin: 0 },
    }
  );
}

/** Capacity vs demand rollup by department over a rolling window (GET_CAPACITY_VS_DEMAND). */
export interface CapacityDemandGroup {
  key: string;
  name: string;
  capacityHours: number;
  demandHours: number;
  utilizationPct: number;
  /** capacity − demand (negative = over-committed). */
  deltaHours: number;
}
export interface CapacityVsDemand {
  weeks: string[];
  groups: CapacityDemandGroup[];
  totals: { capacityHours: number; demandHours: number; utilizationPct: number };
}

export async function getCapacityVsDemand(params?: {
  weeks?: number;
  groupBy?: string;
}): Promise<CapacityVsDemand> {
  const res = await callData<CapacityVsDemand>("GET_CAPACITY_VS_DEMAND", params);
  return res.data ?? { weeks: [], groups: [], totals: { capacityHours: 0, demandHours: 0, utilizationPct: 0 } };
}

// ---- Closure queues (GET_DASHBOARD_CLOSURE_QUEUES) ----

/** One project awaiting PMO approval / rejected / under conditional closure. */
export interface ClosureQueueRow {
  id: string;
  ref: string;
  name: string;
  customer: NamedRef;
  status: NamedRef;
  projectManager: NamedRef;
  accountManager: NamedRef;
  department: NamedRef;
  endDate: string;
  /** "closure" | "conditional" | "extension" — the pending / last request. */
  request: string;
  submittedBy: NamedRef;
  submittedOn: string;
  reason: string;
  /** PMO rejection remarks. */
  pmoRemarks: string;
  months: number;
  conditionallyClosedOn: string;
  expiry: string;
  /** Days until the conditional-closure grace period expires (negative = expired), or null. */
  daysToExpiry: number | null;
  extensionCount: number;
}

export interface ClosureQueues {
  pendingPmo: ClosureQueueRow[];
  pmoRejected: ClosureQueueRow[];
  pendingConditional: ClosureQueueRow[];
  conditionallyClosed: ClosureQueueRow[];
  counts: {
    pendingPmo: number;
    pmoRejected: number;
    pendingConditional: number;
    conditionallyClosed: number;
    expiringSoon: number;
  };
  actionWindowDays: number;
}

export async function getDashboardClosureQueues(): Promise<ClosureQueues> {
  const res = await callData<ClosureQueues>("GET_DASHBOARD_CLOSURE_QUEUES");
  return (
    res.data ?? {
      pendingPmo: [],
      pmoRejected: [],
      pendingConditional: [],
      conditionallyClosed: [],
      counts: { pendingPmo: 0, pmoRejected: 0, pendingConditional: 0, conditionallyClosed: 0, expiringSoon: 0 },
      actionWindowDays: 30,
    }
  );
}

// ---- Risks & issues (GET_DASHBOARD_RISKS_ISSUES) ----

export interface DashboardRiskRow extends RiskRow {
  /** Probability × impact (1–25). */
  score: number;
}

export interface DashboardIssueRow extends IssueRow {
  /** Past its target resolution date. */
  overdue: boolean;
}

export interface DashboardRisksIssues {
  risks: {
    total: number;
    open: number;
    monitoring: number;
    occurred: number;
    closed: number;
    /** Open / monitoring risks scoring 15 or more. */
    highExposure: number;
    /** Open / monitoring risks, highest score first. */
    rows: DashboardRiskRow[];
  };
  issues: {
    total: number;
    open: number;
    inProgress: number;
    resolved: number;
    closed: number;
    critical: number;
    overdue: number;
    bySeverity: { Critical: number; High: number; Medium: number; Low: number };
    /** Open / in-progress issues, most severe first. */
    rows: DashboardIssueRow[];
  };
}

export async function getDashboardRisksIssues(): Promise<DashboardRisksIssues> {
  const res = await callData<DashboardRisksIssues>("GET_DASHBOARD_RISKS_ISSUES");
  return (
    res.data ?? {
      risks: { total: 0, open: 0, monitoring: 0, occurred: 0, closed: 0, highExposure: 0, rows: [] },
      issues: {
        total: 0,
        open: 0,
        inProgress: 0,
        resolved: 0,
        closed: 0,
        critical: 0,
        overdue: 0,
        bySeverity: { Critical: 0, High: 0, Medium: 0, Low: 0 },
        rows: [],
      },
    }
  );
}

// ---- Approval queues (GET_DASHBOARD_APPROVALS) ----

/** One approval queue; `enabled` is false when the caller's role can't approve that record type. */
export interface ApprovalQueue<T> {
  enabled: boolean;
  count: number;
  rows: T[];
}

export interface DashboardApprovals {
  timesheets: ApprovalQueue<PendingTimesheet>;
  expenses: ApprovalQueue<ExpenseReportRow>;
  changeRequests: ApprovalQueue<ChangeRequestRow>;
}

export async function getDashboardApprovals(): Promise<DashboardApprovals> {
  const res = await callData<DashboardApprovals>("GET_DASHBOARD_APPROVALS");
  return (
    res.data ?? {
      timesheets: { enabled: false, count: 0, rows: [] },
      expenses: { enabled: false, count: 0, rows: [] },
      changeRequests: { enabled: false, count: 0, rows: [] },
    }
  );
}

// ---- Combined role dashboard (GET_ROLE_DASHBOARD) ----

export type RoleDashboardSection =
  | "projects"
  | "approvals"
  | "schedule"
  | "closure"
  | "risks"
  | "deptUtil"
  | "deptTime"
  | "amInvoices";

/** One section's own response envelope; `deferred` when the request ran low on NetSuite governance
 *  and the panel should fetch the section with its own action. */
export interface RoleDashboardEnvelope {
  statusCode?: number;
  data?: unknown;
  message?: string;
  deferred?: boolean;
  /** A search in the section stopped at its row cap: its counts may be low */
  truncated?: boolean;
}

/** Several dashboard panels' data in one Suitelet execution. */
export async function getRoleDashboard(
  sections: RoleDashboardSection[],
  params?: Record<string, string | number | undefined>,
): Promise<Partial<Record<RoleDashboardSection, RoleDashboardEnvelope>>> {
  const res = await callData<Partial<Record<RoleDashboardSection, RoleDashboardEnvelope>>>("GET_ROLE_DASHBOARD", {
    ...params,
    sections: sections.join(","),
  });
  return res.data ?? {};
}

// ---- My work (GET_DASHBOARD_MY_WORK) ----

export interface MyTimeSummary {
  year: number;
  month: string;
  submittedHours: number;
  approvedHours: number;
  pendingHours: number;
  expectedHours: number;
}

export interface DashboardMyWork {
  /** Open tasks (not completed), same wire shape as GET_PROJECT_TASKS items, so mapTaskApiItems applies. */
  tasks: TaskApiItem[];
  time: MyTimeSummary;
  /** Completed tasks assigned to me — counted server-side, not returned in `tasks`. */
  completedCount?: number;
}

export async function getDashboardMyWork(): Promise<DashboardMyWork> {
  const res = await callData<DashboardMyWork>("GET_DASHBOARD_MY_WORK");
  return (
    res.data ?? {
      tasks: [],
      time: { year: new Date().getFullYear(), month: "", submittedHours: 0, approvedHours: 0, pendingHours: 0, expectedHours: 0 },
    }
  );
}

// ---- PMO: Manager Performance page (GET_PMO_MANAGER_REPORT) ----

export type PmoBucket = "active" | "conditional" | "closed";

/** One project handled by a PM / AM: active today, or conditionally closed / closed in the period. */
export interface PmoReportProject {
  id: string;
  ref: string;
  name: string;
  bucket: PmoBucket;
  status: string;
  customer: NamedRef;
  projectManager: NamedRef;
  accountManager: NamedRef;
  classification: NamedRef;
  departments: NamedRef[];
  endDate: string;
  /** Final closure (closed) or conditional closure (conditional) approval date. */
  closedOn: string;
  /** Closed only: closure approved on or before the calculated end date. */
  onTime: boolean | null;
  /** Active only: past the calculated end date. */
  overdue: boolean;
  /** Active only: budget-consumption RAG; null without an approved budget. */
  rag: "G" | "A" | "R" | null;
}

export interface PmoManagerReport {
  period: { year: number; from: string; to: string };
  asOf: string;
  projects: PmoReportProject[];
  /** A search stopped at its row cap: figures may be incomplete */
  truncated?: boolean;
}

export async function getPmoManagerReport(params: {
  year: number;
  from?: string;
  to?: string;
  subsidiary?: string;
  refresh?: "T";
}): Promise<PmoManagerReport> {
  const res = await callData<PmoManagerReport>("GET_PMO_MANAGER_REPORT", params);
  return res.data ?? { period: { year: params.year, from: params.from ?? "", to: params.to ?? "" }, asOf: "", projects: [] };
}

// ---- Executive Director dashboards (GET_EXEC_*, backend/API/exec_utils.js) ----

/** URL-driven filters shared by every exec page. Period is a `YYYY-MM` from/to month range. */
export interface ExecFilters {
  from?: string;
  to?: string;
  subsidiary?: string;
  department?: string;
  employee?: string;
  /** Project account manager (employee id). */
  accountManager?: string;
  customer?: string;
  project?: string;
  /** Budget vs Actual with no period chosen: end the period at the last closed accounting period. */
  toClosed?: "T";
}

export type Rag = "G" | "A" | "R";

/** Currency the amounts are reported in (the consolidation target, or a project's own base
 *  currency on the scorecard). `ratesMissing` lists subsidiaries without a consolidated rate. */
export interface ExecCurrency {
  code: string;
  ratesMissing: string[];
}

export interface ExecPeriod {
  from: string;
  to: string;
  months: string[];
  /** Months of the period whose accounting period is still open: GL actuals are preliminary. */
  preliminary?: string[];
}

/** One project with period revenue vs phased WBS plan, cost budget and RAG per dimension. */
export interface ExecProjectRow {
  id: string;
  ref: string;
  name: string;
  opportunity?: string;
  customer: ExecCustomerRef;
  department: NamedRef;
  projectManager: NamedRef;
  status: NamedRef;
  startDate: string;
  endDate: string;
  percentComplete: number;
  revenue: number;
  /** WBS revenue phased linearly over the project dates, to date within the period. */
  plan: number;
  revenueVarPct: number | null;
  revenueRag: Rag | null;
  cogs: number;
  grossProfit: number;
  gpPct: number | null;
  approvedBudget: number;
  actualBudget: number;
  committedBudget: number;
  consumedPct: number | null;
  budgetRag: Rag | null;
  scheduleRag: Rag | null;
  /** Overdue invoices (null where billing isn't loaded). */
  billingRag?: Rag | null;
  /** Worst of revenue, budget, schedule and billing: the one overall rule. */
  overallRag: Rag | null;
  /** How the WBS revenue plan was spread over months. */
  phasing?: "effort" | "linear";
  percentageComplete?: any;
}

/** A customer with its domain (customer category) and sub-domain (custentity_versos_subdomain). */
export interface ExecCustomerRef extends NamedRef {
  domain?: NamedRef;
  subDomain?: NamedRef;
}

/** Totals of a group of projects (exec_utils.aggregateProjects): every department, customer and
 *  domain row shares these fields. */
export interface ExecRollup {
  id: string;
  name: string;
  projectCount: number;
  revenue: number;
  plan: number;
  revenueVarPct: number | null;
  revenueRag: Rag | null;
  cogs: number;
  grossProfit: number;
  gpPct: number | null;
  approvedBudget: number;
  actualBudget: number;
  committedBudget: number;
  consumedPct: number | null;
  budgetRag: Rag | null;
  overallRag: Rag | null;
  health: { G: number; A: number; R: number };
}

/** A rollup node in a hierarchy (exec_utils.rollupProjects): `children` for inner levels,
 *  `projects` on the innermost one. */
export interface ExecRollupNode extends ExecRollup {
  children?: ExecRollupNode[];
  projects?: ExecProjectRow[];
  /** Income invoiced to these customers without a project on the line (customer domain report). */
  unlinkedRevenue?: number;
}

export interface ExecDepartmentRow extends ExecRollup {
  headcount: number;
  utilisationPct: number | null;
  utilisationRag: Rag | null;
  compliancePct: number | null;
  complianceRag: Rag | null;
  /** Department performance only: projects completed this year and the share finished by their baseline end. */
  completedThisYear?: number;
  onTimePct?: number | null;
}

export interface ExecMonthPoint {
  month: string;
  revenue: number;
  plan: number;
  cost: number;
  cumRevenue: number;
  cumPlan: number;
  glRevenue?: number;
  grossProfit?: number;
  gpPct?: number | null;
}

export interface ExecOverview {
  period: ExecPeriod;
  kpis: {
    revenue: number;
    cogs: number;
    grossProfit: number;
    gpPct: number | null;
    net: number;
    projectRevenue: number;
    /** Income in the period posted to customers without a project on the line. */
    unlinkedRevenue: number;
    revenuePlan: number;
    revenueVarPct: number | null;
    revenueRag: Rag | null;
    projectCount: number;
    activeProjects: number;
    atRiskProjects: number;
    /** Cost budget (WBS cost estimate) of the projects, against actual + committed cost. */
    budget?: number;
    budgetSpent?: number;
    budgetUsedPct?: number | null;
    /** Projects more than 100% through their cost budget. */
    overBudgetProjects?: number;
    utilisationPct: number | null;
    utilisationRag: Rag | null;
    compliancePct: number | null;
    complianceRag: Rag | null;
  };
  monthly: ExecMonthPoint[];
  health: { G: number; A: number; R: number };
  departments: ExecDepartmentRow[];
  atRisk: ExecProjectRow[];
  currency: ExecCurrency;
  truncated: boolean;
}

export interface ExecPnlTotals {
  revenue: number;
  cogs: number;
  grossProfit: number;
  gpPct: number | null;
  opex: number;
  otherIncome: number;
  otherExpense: number;
  net: number;
}

export type PnlAccountType = "Income" | "COGS" | "Expense" | "OthIncome" | "OthExpense";

export interface ExecPnlSection {
  type: PnlAccountType;
  label: string;
  total: number;
  byMonth: Record<string, number>;
  accounts: { id: string; name: string; total: number; byMonth: Record<string, number> }[];
}

export interface ExecFinancials {
  period: ExecPeriod;
  /** True when a customer / PM / project filter restricts the GL to project-tagged lines. */
  scopedToProjects: boolean;
  pnl: { sections: ExecPnlSection[]; totals: ExecPnlTotals };
  trend: (ExecPnlTotals & { month: string })[];
  byDepartment: (ExecPnlTotals & { id: string; name: string })[];
  revenueVsPlan: { id: string; name: string; revenue: number; plan: number; revenueVarPct: number | null; revenueRag: Rag | null }[];
  /** Revenue and each month's full phased plan per project department (absent from older responses). */
  revenueVsPlanByMonth?: { id: string; name: string; months: { month: string; revenue: number; plan: number }[] }[];
  byCustomer: ExecRollup[];
  unlinked: { total: number; customers: ExecUnlinkedCustomer[]; customerCount: number };
  currency: ExecCurrency;
  truncated: boolean;
}

/** A customer's income in the period that isn't linked to any project. */
export interface ExecUnlinkedCustomer {
  id: string;
  name: string;
  domain: NamedRef;
  subDomain: NamedRef;
  amount: number;
}

export interface ExecGlLine {
  id: string;
  ref: string;
  type: string;
  date: string;
  account: string;
  entity: string;
  department: string;
  memo: string;
  amount: number;
}

export interface ExecGlLines {
  rows: ExecGlLine[];
  count: number;
  truncated: boolean;
}

export interface ExecGlLineQuery {
  accttype?: PnlAccountType;
  account?: string;
  month?: string;
  lineDepartment?: string;
  /** Line entity (e.g. a customer) to restrict to. */
  entity?: string;
  /** "T": only lines not linked to a project. */
  unlinked?: "T";
}

export type UtilBucket = "idle" | "under" | "optimal" | "over";

/** Submitted hours (pending + approved) split for the utilisation breakdown. Billable = project tasks
 *  whose "Non-billable" flag is off; pre-sales and admin time are always non-billable. */
export interface UtilBreakdown {
  billableProject: number;
  nonBillableProject: number;
  presales: number;
  /** Hours per admin item name (Internal Training, Vacation, Admin Time…). */
  admin: Record<string, number>;
}

export interface ExecUtilTotals {
  headcount: number;
  capacity: number;
  actual: number;
  billable: number;
  /** Booked project hours (billable + non-billable), the like-for-like comparison for `planned`. */
  project?: number;
  planned: number;
  utilisationPct: number | null;
  billablePct: number | null;
  projectPct?: number | null;
  plannedPct: number | null;
  rag: Rag | null;
  /** Only on the Resource Utilisation page (GET_EXEC_UTILISATION). */
  breakdown?: UtilBreakdown;
}

export interface ExecPersonUtil extends Employment {
  id: string;
  name: string;
  jobTitle: string;
  department: NamedRef;
  capacity: number;
  actual: number;
  billable: number;
  project?: number;
  planned: number;
  utilisationPct: number;
  billablePct: number;
  projectPct?: number;
  plannedPct: number;
  bucket: UtilBucket;
  rag?: Rag | null;
  breakdown?: UtilBreakdown;
}

export interface ExecUtilisation {
  period: ExecPeriod;
  totals: ExecUtilTotals;
  distribution: Record<UtilBucket, number>;
  byDepartment: (ExecUtilTotals & { id: string; name: string })[];
  trend: {
    month: string;
    capacity: number;
    actual: number;
    billable: number;
    project: number;
    planned: number;
    utilisationPct: number | null;
    billablePct: number | null;
    nonBillablePct: number | null;
    /** Booked project time vs planned project allocations — both project-only. */
    projectPct: number | null;
    plannedPct: number | null;
    /** The month's logged time by category (absent from older responses). */
    breakdown?: UtilBreakdown;
  }[];
  people: ExecPersonUtil[];
  /** A search stopped at its row cap: figures may be incomplete */
  truncated?: boolean;
}

/** A resource-month's timesheet: Draft = hours saved but not submitted (or rejected). */
export type TimeStatus = "Not Submitted" | "Draft" | "Pending" | "Approved";

export interface ExecComplianceTotals {
  headcount: number;
  resourceMonths: number;
  compliantMonths: number;
  compliancePct: number | null;
  rag: Rag | null;
  submitted: number;
  approved: number;
  pending: number;
  expected: number;
}

export interface ExecPersonCompliance extends Employment {
  id: string;
  name: string;
  department: NamedRef;
  monthsDue: number;
  monthsSubmitted: number;
  compliancePct: number | null;
  rag: Rag | null;
  submitted: number;
  approved: number;
  pending: number;
  expected: number;
  lastStatus: TimeStatus;
  missingMonths: string[];
  /** Months submitted after their last day (only where a submission date is recorded). */
  lateMonths?: string[];
  /** Months submitted with fewer hours than expected (working days employed x 8). */
  uncompletedMonths?: string[];
}

/** Resource-months of one month by submission category; late and uncompleted can overlap. */
export interface TimesheetSubmissionCounts {
  due: number;
  unsubmitted: number;
  late: number;
  uncompleted: number;
  /** Submitted in full by the month's last day. */
  complete: number;
}

export interface ExecCompliance {
  period: ExecPeriod;
  months: string[];
  totals: ExecComplianceTotals;
  byDepartment: (ExecComplianceTotals & { id: string; name: string })[];
  trend: ({ month: string; compliancePct: number | null; submissions?: TimesheetSubmissionCounts } & Record<TimeStatus, number>)[];
  people: ExecPersonCompliance[];
  /** Whether submission dates can be read (late counts need them), and the earliest one recorded. */
  submissionDates?: { recorded: boolean; from: string };
  /** A search stopped at its row cap: figures may be incomplete */
  truncated?: boolean;
}

export interface ExecDepartments {
  period: ExecPeriod;
  departments: ExecDepartmentRow[];
  truncated: boolean;
  /** Present when a single department is requested. */
  department?: ExecDepartmentRow | null;
  projects?: ExecProjectRow[];
  monthly?: ExecMonthPoint[];
  people?: ExecPersonUtil[];
  compliance?: ExecPersonCompliance[];
  currency: ExecCurrency;
}

export interface ScorecardTaskCounts {
  completed: number;
  inProgress: number;
  notStarted: number;
  overdue: number;
}

export interface ScorecardCheck {
  id: "budget" | "revenue" | "schedule" | "tasks" | "risks" | "invoices";
  label: string;
  rag: Rag | null;
  detail: string;
}

/** One project's scorecard (GET_PROJECT_SCORECARD): PMO, PM, AM and ED, scoped to their projects. */
export interface ProjectScorecard {
  period: ExecPeriod;
  /** overallRag / scheduleRag come from the scorecard's own status checks. */
  project: ExecProjectRow & { subsidiary: NamedRef; accountManager: NamedRef; currency: string };
  status: { overall: Rag | null; checks: ScorecardCheck[] };
  tasks: ScorecardTaskCounts & { total: number; completionPct: number | null };
  effort: { plannedHours: number; actualHours: number; plannedDays: number; actualDays: number; utilisationPct: number | null };
  schedule: {
    baselineEnd: string;
    baselineSource: "tasks" | "project";
    forecastEnd: string;
    deviationDays: number | null;
    deviationPct: number | null;
    /** Deviation days at each month-end snapshot, last 12 months (empty until snapshots exist). */
    trend?: { month: string; deviationDays: number }[];
  };
  invoices: {
    invoicedTotal: number;
    overdueCount: number;
    overdueAmount: number;
    maxDaysOverdue: number;
    aging: { label: string; count: number; amount: number }[];
  };
  raid: {
    risks: { open: number; highExposure: number; occurred: number; closed: number };
    issues: { open: number; bySeverity: Record<"Critical" | "High" | "Medium" | "Low", number> };
    /** Submitted change requests only (drafts are private to their creator). */
    changeRequests: { pending: number; approved: number; rejected: number };
  };
  forecast: {
    method: "performance" | "budget";
    eac: number;
    overrunToDate: number;
    overrunToDatePct: number | null;
    forecastOverrun: number;
    forecastOverrunPct: number | null;
    burnRate: number;
    monthsOfBudgetLeft: number | null;
  };
  approvals: {
    timesheetHours: number;
    timesheets: number;
    expenses: number;
    expenseAmount: number;
    nextMilestone: { name: string; dueDate: string; daysLeft: number | null } | null;
  };
  financials: {
    revenuePlan: number;
    revenuePlanToDate: number;
    /** Revenue to date as % of the whole WBS revenue plan (null without a plan). */
    revenueEarnedPct: number | null;
    /** % of start -> baseline end that has passed (null without dates). */
    timeElapsedPct: number | null;
    revenue: number;
    costBudget: number;
    actualCost: number;
    committedCost: number;
    consumedPct: number | null;
    cogs: number;
    glCost: number;
    grossProfit: number;
    gpPct: number | null;
    /** Revenue less posted project cost (same as actualCost: COGS + Expense + billed purchases). */
    projectMargin: number;
    projectMarginPct: number | null;
  };
  monthly: ExecMonthPoint[];
  team: {
    id: string;
    name: string;
    plannedHours: number;
    actualHours: number;
    approvedHours: number;
    pendingHours: number;
    plannedDays: number;
    actualDays: number;
    utilisationPct: number | null;
    tasks: ScorecardTaskCounts;
  }[];
  milestones: { id: string; name: string; dueDate: string; status: string; percentComplete: number; overdue: boolean }[];
  currency: ExecCurrency;
  truncated: boolean;
}

type ExecParams = ExecFilters & { refresh?: "T" };

export async function getExecOverview(params: ExecParams): Promise<ExecOverview> {
  return (await callData<ExecOverview>("GET_EXEC_OVERVIEW", params)).data as ExecOverview;
}

export async function getExecFinancials(params: ExecParams): Promise<ExecFinancials> {
  return (await callData<ExecFinancials>("GET_EXEC_FINANCIALS", params)).data as ExecFinancials;
}

export async function getExecGlLines(params: ExecFilters & ExecGlLineQuery): Promise<ExecGlLines> {
  const res = await callData<ExecGlLines>("GET_EXEC_GL_LINES", params);
  return res.data ?? { rows: [], count: 0, truncated: false };
}

export async function getExecDepartments(params: ExecParams): Promise<ExecDepartments> {
  return (await callData<ExecDepartments>("GET_EXEC_DEPARTMENTS", params)).data as ExecDepartments;
}

export async function getExecUtilisation(params: ExecParams): Promise<ExecUtilisation> {
  return (await callData<ExecUtilisation>("GET_EXEC_UTILISATION", params)).data as ExecUtilisation;
}

/** One person's submitted hours for the period by project › task, pre-sales and admin item
 *  (GET_EXEC_LOGGED_TIME, the Resource Utilisation drill-down). Hours. */
export interface ExecLoggedTime {
  projects: { id: string; name: string; hours: number; billable: number; tasks: { id: string; name: string; hours: number; billable: number }[] }[];
  presales: number;
  admin: { name: string; hours: number }[];
  total: number;
}

export async function getExecLoggedTime(params: ExecParams): Promise<ExecLoggedTime | null> {
  return (await callData<ExecLoggedTime | null>("GET_EXEC_LOGGED_TIME", params)).data ?? null;
}

export async function getExecTimesheetCompliance(params: ExecParams): Promise<ExecCompliance> {
  return (await callData<ExecCompliance>("GET_EXEC_TIMESHEET_COMPLIANCE", params)).data as ExecCompliance;
}

/** Domain -> sub-domain -> customer -> projects (GET_EXEC_CUSTOMER_DOMAINS). */
export interface ExecCustomerDomains {
  period: ExecPeriod;
  totals: Omit<ExecRollup, "id" | "name"> & { unlinkedRevenue: number };
  domains: ExecRollupNode[];
  currency: ExecCurrency;
  truncated: boolean;
}

export async function getExecCustomerDomains(params: ExecParams): Promise<ExecCustomerDomains> {
  return (await callData<ExecCustomerDomains>("GET_EXEC_CUSTOMER_DOMAINS", params)).data as ExecCustomerDomains;
}

export async function getProjectScorecard(params: { project: string; refresh?: "T" }): Promise<ProjectScorecard> {
  return (await callData<ProjectScorecard>("GET_PROJECT_SCORECARD", params)).data as ProjectScorecard;
}


// ---- Finance Insights (GET_FIN_*) ----

/** Billing position to date for a project, reporting currency. */
export interface FinBilling {
  /** WBS revenue estimate at completion. */
  revenuePlanTotal: number;
  invoiced: number;
  /** Invoices incl. tax less the credit memos applied to them: the base of collectedPct. */
  invoicedGross: number;
  /** Customer payments only (a credit note is never collected). */
  collected: number;
  collectedPct: number | null;
  outstanding: number;
  overdue: number;
  overdueCount: number;
  maxDaysOverdue: number;
  /** earnedByProgress not yet invoiced (never negative); 0 when not measured (see billingGap). */
  unbilled: number;
  /** Plan total not yet invoiced (never negative). */
  toBill: number;
  /** WBS revenue estimate × reported % complete. */
  earnedByProgress: number;
  /** Invoiced (net) less earnedByProgress: positive = billed ahead of progress, negative = behind.
   *  null = not measured: no WBS revenue estimate, or started before go-live (its invoices paid
   *  before go-live aren't in NetSuite). */
  billingGap: number | null;
  billingRag: Rag;
  /** Started before the go-live date (data Suitelet deployment parameter): its WBS revenue estimate
   *  holds only what was left at go-live, and earned to date is counted from go-live. */
  preGoLive: boolean;
  /** No WBS revenue estimate: earned can't be measured. */
  noWbsRevenue: boolean;
}

export interface FinProjectRow extends Omit<ExecProjectRow, "billingRag">, FinBilling {
  accountManager: NamedRef;
}

export interface FinProjectHealth {
  period: ExecPeriod;
  asOf: string;
  projects: FinProjectRow[];
  /** Go-live date (YYYY-MM-DD) from the data Suitelet deployment; '' when not set (no project flagged). */
  goLive: string;
  currency: ExecCurrency;
  truncated: boolean;
}

export interface FinBillingMonth {
  month: string;
  /** Recognised: income posted to the projects. */
  revenue: number;
  plan: number;
  /** Net of tax, comparable with revenue. */
  invoiced: number;
  /** Including tax: what the customer pays, the base for collected. */
  invoicedGross: number;
  /** Of the invoices raised that month, the amount since paid or credited. */
  collected: number;
  collectedPct: number | null;
  invoiceCount: number;
}

export interface FinOverdueInvoice {
  id: string;
  ref: string;
  project: { id: string; ref: string; name: string };
  projectManager?: NamedRef;
  customer: NamedRef;
  date: string;
  dueDate: string;
  daysOverdue: number;
  amountRemaining: number;
}

export interface FinRevenueBilling {
  period: ExecPeriod;
  asOf: string;
  totals: {
    revenue: number;
    plan: number;
    revenueVarPct: number | null;
    revenueRag: Rag | null;
    invoiced: number;
    invoiceCount: number;
    collected: number;
    collectedPct: number | null;
    outstanding: number;
    overdue: number;
    overdueCount: number;
  };
  trend: FinBillingMonth[];
  aging: { key: string; label: string; amount: number }[];
  overdueInvoices: FinOverdueInvoice[];
  topCustomers: { id: string; name: string; overdue: number; outstanding: number; projects: number }[];
  currency: ExecCurrency;
  truncated: boolean;
}

export type FinClosureStage = "delivery" | "pendingClosure" | "pendingConditional" | "rejected" | "conditional";

export interface FinClosureRow {
  id: string;
  ref: string;
  name: string;
  customer: NamedRef;
  projectManager: NamedRef;
  subsidiary: NamedRef;
  status: NamedRef;
  stage: FinClosureStage;
  percentComplete: number;
  endDate: string;
  /** Conditional closure expiry, else latest task end, else calculated end date. */
  forecastClose: string;
  daysToClose: number | null;
  conditionalExpiry: string;
  revenuePlanTotal: number;
  invoiced: number;
  toBill: number;
  unbilled: number;
  outstanding: number;
  overdue: number;
  billingRag: Rag;
}

export interface FinClosureForecast {
  asOf: string;
  projects: FinClosureRow[];
  currency: ExecCurrency;
  truncated: boolean;
}

export async function getFinProjectHealth(params: ExecParams): Promise<FinProjectHealth> {
  return (await callData<FinProjectHealth>("GET_FIN_PROJECT_HEALTH", params)).data as FinProjectHealth;
}

export async function getFinRevenueBilling(params: ExecParams): Promise<FinRevenueBilling> {
  return (await callData<FinRevenueBilling>("GET_FIN_REVENUE_BILLING", params)).data as FinRevenueBilling;
}

export async function getFinClosureForecast(params: ExecParams): Promise<FinClosureForecast> {
  return (await callData<FinClosureForecast>("GET_FIN_CLOSURE_FORECAST", params)).data as FinClosureForecast;
}

// ---- Budget vs actual (GET_FIN_BUDGET_VS_ACTUAL) ----

/** Actual against budget, signed so that positive is favourable (costs under budget, income over).
 *  `flag` marks a material variance: G favourable, R adverse, null below the threshold. */
export interface BudgetVariance {
  variance: number;
  variancePct: number | null;
  flag: Rag | null;
}

export interface BudgetAccountRow extends BudgetVariance {
  id: string;
  name: string;
  budget: number;
  actual: number;
  /** A data-migration clearing account. */
  migration: boolean;
}

export interface BudgetSection extends BudgetVariance {
  type: PnlAccountType;
  label: string;
  budget: number;
  actual: number;
  accounts: BudgetAccountRow[];
}

export interface BudgetDepartmentRow {
  id: string;
  name: string;
  budget: ExecPnlTotals;
  actual: ExecPnlTotals;
  revenue: BudgetVariance;
  /** Cost of sales + operating expenses. */
  cost: BudgetVariance;
  net: BudgetVariance;
}

export interface FinBudgetVsActual {
  period: ExecPeriod;
  fiscalYear: { name: string; from: string; to: string; /** Last closed period, counted at actual in the outlook. */ actualThrough: string };
  /** Months of the period whose accounting period is still open: their actuals are preliminary. */
  preliminaryMonths?: string[];
  categories: { id: string; name: string }[];
  category: string;
  threshold: { pct: number; amount: number };
  totals: { budget: ExecPnlTotals; actual: ExecPnlTotals; revenue: BudgetVariance; grossProfit: BudgetVariance; opex: BudgetVariance; net: BudgetVariance };
  /** Full year: budget, and the forecast (actual for closed periods, budget for the rest). */
  outlook: { budget: ExecPnlTotals; forecast: ExecPnlTotals };
  /** Every month of the fiscal year; `actual` is null for future months. */
  monthly: { month: string; budget: ExecPnlTotals; actual: ExecPnlTotals | null; past: boolean; /** Accounting period closed */ closed: boolean }[];
  byDepartment: BudgetDepartmentRow[];
  sections: BudgetSection[];
  currency: ExecCurrency;
  truncated: boolean;
}

export async function getFinBudgetVsActual(params: ExecParams): Promise<FinBudgetVsActual> {
  return (await callData<FinBudgetVsActual>("GET_FIN_BUDGET_VS_ACTUAL", params)).data as FinBudgetVsActual;
}

// ---- Clients (GET_CLIENTS / GET_CLIENT_DETAIL) ----

/** Billing to date, sales order backlog and register counts, on a project or summed for a client. */
export interface ClientSums {
  invoiced: number;
  outstanding: number;
  overdue: number;
  overdueCount: number;
  backlog: number;
  openRisks: number;
  highRisks: number;
  openIssues: number;
  escalatedIssues: number;
  crPending: number;
  crApproved: number;
  crRejected: number;
}

export interface ClientRow extends ExecRollup, ClientSums {
  domain?: NamedRef;
  /** Budget-weighted % complete of the client's projects. */
  completionPct: number | null;
}

export interface ClientProjectRow extends ExecProjectRow, ClientSums {
  accountManager: NamedRef;
  maxDaysOverdue: number;
  billingRag: Rag;
  baselineEnd?: string;
  forecastEnd?: string;
  /** Forecast end minus baseline end, in days (positive = late). */
  deviationDays?: number | null;
}

export interface ClientsData {
  period: ExecPeriod;
  totals: ClientRow & { clientCount: number };
  clients: ClientRow[];
  currency: ExecCurrency;
  truncated: boolean;
}

export interface ClientChangeRequest {
  id: string;
  ref: string;
  name: string;
  project: NamedRef;
  status: string;
  date: string;
  costImpact: string;
}

export interface ClientRisk {
  id: string;
  ref: string;
  description: string;
  project: NamedRef;
  status: string;
  exposure: number;
  high: boolean;
  owner: string;
}

export interface ClientIssue {
  id: string;
  ref: string;
  description: string;
  project: NamedRef;
  status: string;
  severity: string;
  escalated: boolean;
  targetDate: string;
  owner: string;
  /** Business impact (Escalations only; '' when not recorded). */
  businessImpact?: string;
}

export interface ClientDetail {
  period: ExecPeriod;
  client: { id: string; name: string; domain: NamedRef | null; subDomain: NamedRef | null };
  summary: ClientRow;
  projects: ClientProjectRow[];
  overdueInvoices: FinOverdueInvoice[];
  registers: { changeRequests: ClientChangeRequest[]; risks: ClientRisk[]; issues: ClientIssue[] };
  currency: ExecCurrency;
  truncated: boolean;
}

export async function getClients(params: ExecParams): Promise<ClientsData> {
  return (await callData<ClientsData>("GET_CLIENTS", params)).data as ClientsData;
}

export async function getClientDetail(params: ExecParams & { id: string }): Promise<ClientDetail> {
  return (await callData<ClientDetail>("GET_CLIENT_DETAIL", params)).data as ClientDetail;
}

// ---- Delivery control (GET_DELIVERY / GET_ESCALATIONS) ----

export interface DeliveryProjectRow {
  id: string;
  ref: string;
  name: string;
  customer: NamedRef;
  projectManager: NamedRef;
  accountManager: NamedRef;
  department: NamedRef;
  status: NamedRef;
  percentComplete: number;
  startDate: string;
  endDate: string;
  baselineEnd: string;
  forecastEnd: string;
  /** Forecast end minus baseline end, in days (positive = late). */
  deviationDays: number | null;
  scheduleRag: Rag | null;
  /** Latest activity log entry or timesheet line (YYYY-MM-DD). */
  lastActivity: string;
  daysSinceActivity: number | null;
  /** Start date is in the future, so the project is never stale. */
  notStarted: boolean;
  stale: boolean;
  escalatedIssues: number;
  openIssues: number;
  highRisks: number;
}

export interface DeliveryMilestone {
  id: string;
  name: string;
  project: { id: string; ref: string; name: string };
  customer: NamedRef;
  projectManager: NamedRef;
  status: string;
  completed: boolean;
  planned: string;
  /** Forecast end while open; the actual date once achieved. */
  forecast: string;
  /** Date achieved (completed in the portal, else its end date); '' while open. */
  actual?: string;
  deviationDays: number | null;
  late: boolean;
  /** achieved · atRisk (open and past its date or forecast after plan) · upcoming (open, planned
   *  within `upcomingDays`) · onTrack. Absent from older responses. */
  state?: MilestoneState;
  /** Achieved on or before plan; null while open. */
  onTime?: boolean | null;
}

export type MilestoneState = "achieved" | "atRisk" | "upcoming" | "onTrack";

export interface DeliveryCompletedProject {
  id: string;
  ref: string;
  name: string;
  customer: NamedRef;
  projectManager: NamedRef;
  department: NamedRef;
  endDate: string;
  baselineEnd: string;
  deviationDays: number | null;
  /** null = no task baseline, so left out of on-time % */
  onTime: boolean | null;
}

export interface DeliveryData {
  asOf: string;
  staleDays: number;
  signals: {
    active: number;
    onTrack: number;
    delayed: number;
    stale: number;
    completed: number;
    onTimePct: number | null;
    lateMilestones: number;
    escalatedIssues: number;
    crPending: number;
    crApproved: number;
  };
  projects: DeliveryProjectRow[];
  milestones: {
    rows: DeliveryMilestone[];
    total: number;
    late: number;
    atRisk?: number;
    upcoming?: number;
    achieved?: number;
    onTrack?: number;
    upcomingDays?: number;
  };
  completed: DeliveryCompletedProject[];
  onTimeDepartments: { id: string; name: string; completed: number; onTime: number; onTimePct: number | null }[];
  /** Month-end deviation days of the most delayed projects (monthly snapshots; absent from older
   *  responses, empty until snapshots exist). */
  deviationTrend?: { months: string[]; projects: { id: string; ref: string; name: string; deviationDays: number | null; months: Record<string, number> }[] };
  /** A search stopped at its row cap: figures may be incomplete */
  truncated?: boolean;
}

export interface EscalationsData {
  asOf: string;
  counts: { escalatedIssues: number; openIssues: number; highRisks: number; openRisks: number; changeRequests: Record<string, number> };
  issues: ClientIssue[];
  risks: ClientRisk[];
  changeRequests: ClientChangeRequest[];
  /** Projects with change requests awaiting approval (every one, not only the listed rows). */
  crProjects?: EscalationCrProject[];
  /** A search stopped at its row cap: figures may be incomplete */
  truncated?: boolean;
}

export interface EscalationCrProject {
  project: { id: string; ref: string; name: string };
  projectManager: NamedRef | null;
  pending: number;
  /** Date of the oldest pending change request (YYYY-MM-DD). */
  oldest: string;
}

export interface ReceivablesCustomer {
  id: string;
  name: string;
  outstanding: number;
  overdue: number;
  overdueCount: number;
  maxDaysOverdue: number;
  /** Open amount more than 90 days overdue. */
  over90: number;
  highRisk: boolean;
  /** Open amount per aging bucket, in `aging` order. */
  aging: number[];
}

export interface ReceivablesData {
  period: ExecPeriod;
  asOf: string;
  /** Over-90-day AR from which a customer counts as high-risk. */
  riskAmount: number;
  totals: {
    outstanding: number;
    overdue: number;
    overdueCount: number;
    over90: number;
    highRiskCustomers: number;
    /** Days sales outstanding: open AR / gross invoiced in the period's last 3 months × days. */
    dso: number | null;
    invoiceCount: number;
    invoicedGross: number;
    collected: number;
  };
  aging: { key: string; label: string; amount: number }[];
  /** Open credit memos not yet applied: the aging (invoices only) less this = outstanding. */
  unappliedCredits?: number;
  monthly: { month: string; invoiced: number; invoicedGross: number; collected: number; collectedPct: number | null; invoiceCount: number }[];
  customers: ReceivablesCustomer[];
  overdueInvoices: FinOverdueInvoice[];
  /** Overdue per project, every project (the invoice list is capped). */
  overdueProjects?: ReceivablesOverdueProject[];
  currency: ExecCurrency;
  truncated: boolean;
}

export interface ReceivablesOverdueProject {
  project: { id: string; ref: string; name: string };
  customer: NamedRef;
  projectManager: NamedRef;
  overdue: number;
  overdueCount: number;
  maxDaysOverdue: number;
}

// ---- Exceptions (GET_EXCEPTIONS) / data quality (GET_FIN_DATA_QUALITY) ----

export interface ExceptionFlags {
  overBudget: boolean;
  negativeMargin: boolean;
  /** Invoiced ahead of revenue earned by reported progress. */
  billedAhead: boolean;
  /** An open invoice more than `overdueDays` overdue. */
  overdue90: boolean;
  /** WBS plan earned to date not yet invoiced. */
  unbilled: boolean;
}

export interface ExceptionProject {
  id: string;
  ref: string;
  name: string;
  status?: NamedRef;
  customer: NamedRef;
  department: NamedRef;
  /** Every department of the project (it counts under each when grouped by department). */
  departments?: NamedRef[];
  projectManager: NamedRef;
  accountManager: NamedRef;
  revenue: number;
  grossProfit: number;
  gpPct: number | null;
  consumedPct: number | null;
  /** Cost budget (WBS cost estimate). */
  budget?: number;
  /** Actual + committed cost over the cost budget; null without a budget. */
  budgetVariance?: number | null;
  /** The project's corrective action ('' when none). */
  correctiveAction?: string;
  overdue: number;
  maxDaysOverdue: number;
  billingGap: number | null;
  unbilled: number;
  revenueRag: Rag | null;
  budgetRag: Rag | null;
  scheduleRag: Rag | null;
  billingRag?: Rag | null;
  overallRag: Rag | null;
  openIssues: number;
  escalatedIssues: number;
  /** Open risks with probability × impact of 15 or more. */
  highRisks: number;
  flags: ExceptionFlags;
}

export interface ExceptionsData {
  period: ExecPeriod;
  overdueDays: number;
  projects: ExceptionProject[];
  currency: ExecCurrency;
  truncated: boolean;
}

export async function getExceptions(params: ExecParams): Promise<ExceptionsData> {
  return (await callData<ExceptionsData>("GET_EXCEPTIONS", params)).data as ExceptionsData;
}

export interface DataQuality {
  asOf: string;
  clearing: { accounts: { id: string; name: string; balance: number }[]; balance: number };
  untaggedInvoices: { count: number; total: number; rows: { id: string; ref: string; date: string; customer: string; amount: number }[] };
  projectsWithoutPlan: { count: number; activeCount: number; rows: { id: string; ref: string; name: string; customer: NamedRef; projectManager: NamedRef; startDate: string }[] };
  missingTimesheets: { month: string; count: number; headcount: number; rows: { id: string; name: string; department: NamedRef }[] };
  currency: ExecCurrency;
  /** A search stopped at its row cap: figures may be incomplete */
  truncated?: boolean;
}

export async function getFinDataQuality(params: ExecParams): Promise<DataQuality> {
  return (await callData<DataQuality>("GET_FIN_DATA_QUALITY", params)).data as DataQuality;
}

export interface BacklogOrder {
  id: string;
  ref: string;
  date: string;
  project: { id: string; ref: string; name: string; endDate: string };
  customer: NamedRef;
  accountManager: NamedRef;
  total: number;
  /** Unbilled part of the open lines. */
  backlog: number;
}

export interface BacklogData {
  asOf: string;
  totals: { backlog: number; orders: number; clients: number };
  /** Company revenue budget still to come this fiscal year; null for scoped users or without a budget. */
  coverage: { fiscalYear: string; from: string; to: string; remainingBudget: number; coveragePct: number | null } | null;
  clients: { id: string; name: string; backlog: number; orders: number; projects: number }[];
  orders: BacklogOrder[];
  currency: ExecCurrency;
  /** A search stopped at its row cap: figures may be incomplete */
  truncated?: boolean;
}

export async function getBacklog(params: ExecParams): Promise<BacklogData> {
  return (await callData<BacklogData>("GET_BACKLOG", params)).data as BacklogData;
}

export async function getReceivables(params: ExecParams): Promise<ReceivablesData> {
  return (await callData<ReceivablesData>("GET_RECEIVABLES", params)).data as ReceivablesData;
}

export async function getDelivery(params: ExecParams): Promise<DeliveryData> {
  return (await callData<DeliveryData>("GET_DELIVERY", params)).data as DeliveryData;
}

export async function getEscalations(params: ExecParams): Promise<EscalationsData> {
  return (await callData<EscalationsData>("GET_ESCALATIONS", params)).data as EscalationsData;
}
