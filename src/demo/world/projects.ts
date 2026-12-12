// The demo portfolio: 24 projects across every status, each with a generated WBS (phases, tasks,
// milestones), a baseline, and resource allocations.
import { TODAY, addDays, countWorkingDays, maxIso, minIso, workingDays } from "../clock";
import { between, pick } from "../rng";
import { EMPLOYEES } from "./base";

export const STATUS = {
  CLOSED: 1,
  IN_PROGRESS: 2,
  NOT_AWARDED: 3,
  PENDING: 4,
  AWARDED: 5,
  PENDING_CLOSURE: 20,
  PMO_REJECTED: 21,
  PENDING_CONDITIONAL: 22,
  CONDITIONALLY_CLOSED: 23,
} as const;

export const STATUS_NAME: Record<number, string> = {
  1: "Closed",
  2: "In Progress",
  3: "Not Awarded",
  4: "Pending",
  5: "Awarded",
  20: "Pending PMO Approval - Closure",
  21: "PMO Rejected",
  22: "Pending PMO Approval - Conditional Closure",
  23: "Conditionally Closed",
};

/** Statuses the dashboards treat as active (dashboard_utils.ACTIVE_PROJECT_STATUSES). */
export const ACTIVE_STATUSES: number[] = [2, 4, 5, 20, 21];

export type Template = "erp" | "cloud" | "data" | "cyber" | "digital" | "managed" | "presales" | "internal";
export type TaskStatus = "NOTSTART" | "PROGRESS" | "COMPLETE";
export type Priority = "HIGH" | "MEDIUM" | "LOW";

export interface TeamMember {
  id: string;
  /** Allocation % of a working day on the tasks they're assigned to. */
  pct: number;
}

export interface Project {
  id: string;
  ref: string;
  name: string;
  customerId: string | null;
  subsidiaryId: string;
  classificationId: string;
  /** The first is the main department. */
  departmentIds: string[];
  statusId: number;
  pmId: string;
  /** "" for internal projects. */
  amId: string;
  opportunity: string;
  created: string;
  start: string;
  /** Planned (calculated) end date. */
  end: string;
  baselineEnd: string;
  /** Expected finish: the planned end, or later when the remaining work runs late. */
  forecastEnd: string;
  /** Contract value = WBS revenue estimate (SAR). */
  contract: number;
  /** Approved cost budget = WBS cost estimate (SAR). */
  budget: number;
  /** Revenue to date ÷ plan to date. */
  perf: number;
  /** Actual cost (GL) ÷ budget, today. */
  consumed: number;
  /** Open purchase-order value (SAR). */
  committed: number;
  template: Template;
  team: TeamMember[];
  correctiveAction: string;
  /** Overall % complete, from the tasks. */
  percentComplete: number;
  showcase?: boolean;
  /** No activity for 14+ days (Delivery › Stale). */
  stale?: boolean;
}

export interface Task {
  id: string;
  projectId: string;
  parentId: string | null;
  wbs: string;
  name: string;
  kind: "summary" | "task" | "milestone";
  start: string;
  end: string;
  baselineStart: string;
  baselineEnd: string;
  actualStart: string;
  actualEnd: string;
  status: TaskStatus;
  priority: Priority;
  percent: number;
  nonBillable: boolean;
  predecessors: { taskId: string; type: "FS" | "SS" | "FF" | "SF"; lag: number }[];
  description: string;
  notes: string[];
}

export interface Allocation {
  id: string;
  taskId: string;
  projectId: string;
  resourceId: string;
  /** "1" Internal (employee) / "2" External (vendor). */
  resourceType: "1" | "2";
  start: string;
  end: string;
  hours: number;
  /** Allocation % of a working day. */
  pct: number;
  /** "1" Hard / "2" Soft. */
  allocationType: "1" | "2";
  billingItemId: string;
  departmentId: string | null;
  /** External resources report their own % complete. */
  percentComplete: number | null;
  note: string;
}

interface Spec extends Omit<Project, "percentComplete" | "forecastEnd" | "opportunity" | "correctiveAction"> {
  forecastEnd?: string;
  opportunity?: string;
  correctiveAction?: string;
  /** Leaf tasks or milestones that should still be open after their end date. */
  overdue?: string[];
  /** Explicit assignments by task name (member ids), on top of the rotation. */
  assign?: Record<string, string[]>;
}

const M = (id: string, pct: number): TeamMember => ({ id, pct });

const SPECS: Spec[] = [
  {
    id: "201", ref: "PRJ-1041", name: "Core Banking ERP Rollout", customerId: "3003", subsidiaryId: "1",
    classificationId: "1", departmentIds: ["101", "103"], statusId: 2, pmId: "1004", amId: "1006",
    opportunity: "OPP-0212 Core Banking ERP", created: "2026-02-18",
    start: "2026-03-01", end: "2027-02-25", baselineEnd: "2027-02-18",
    contract: 4_800_000, budget: 2_900_000, perf: 0.94, consumed: 0.68, committed: 260_000,
    template: "erp", showcase: true,
    team: [M("1004", 25), M("1005", 50), M("1022", 75), M("1023", 50), M("1024", 50), M("1025", 50), M("1029", 25)],
    overdue: ["Data migration scripts"],
    assign: { "Data migration scripts": ["1005", "1025"], "System configuration": ["1022", "1024"], "User acceptance testing": ["1005", "1023"] },
  },
  {
    id: "202", ref: "PRJ-1043", name: "Claims Platform Modernisation", customerId: "3004", subsidiaryId: "1",
    classificationId: "1", departmentIds: ["101"], statusId: 2, pmId: "1004", amId: "1006",
    opportunity: "OPP-0231 Claims Platform", created: "2026-04-20",
    start: "2026-05-03", end: "2027-01-14", baselineEnd: "2027-01-14",
    contract: 2_350_000, budget: 1_400_000, perf: 1.02, consumed: 0.42, committed: 60_000,
    template: "erp",
    team: [M("1004", 20), M("1005", 50), M("1023", 50), M("1024", 50)],
    assign: { "System integration testing": ["1005", "1023"] },
  },
  {
    id: "203", ref: "PRJ-1047", name: "Finance Shared Services Upgrade", customerId: "3005", subsidiaryId: "1",
    classificationId: "3", departmentIds: ["101"], statusId: 2, pmId: "1004", amId: "1006",
    opportunity: "OPP-0188 Finance Shared Services", created: "2025-12-28",
    start: "2026-01-11", end: "2026-11-26", baselineEnd: "2026-10-29",
    contract: 1_600_000, budget: 980_000, perf: 0.97, consumed: 1.04, committed: 0,
    template: "erp",
    correctiveAction: "Overrun comes from extra data-cleansing effort. CR-0024 raised to recover SAR 120,000; the remaining hypercare is capped at fixed price.",
    team: [M("1004", 15), M("1022", 50), M("1025", 50)],
  },
  {
    id: "204", ref: "PRJ-1032", name: "Procurement Portal Phase 1", customerId: "3002", subsidiaryId: "2",
    classificationId: "1", departmentIds: ["101"], statusId: 21, pmId: "1004", amId: "1017",
    opportunity: "OPP-0141 e-Procurement Portal", created: "2025-08-24",
    start: "2025-09-07", end: "2026-09-24", baselineEnd: "2026-09-10",
    contract: 1_900_000, budget: 1_150_000, perf: 1, consumed: 0.93, committed: 0,
    template: "erp",
    team: [M("1004", 15), M("1037", 50), M("1024", 25)],
  },
  {
    id: "205", ref: "PRJ-1029", name: "HR Self-Service Rollout", customerId: "3001", subsidiaryId: "1",
    classificationId: "1", departmentIds: ["101"], statusId: 23, pmId: "1004", amId: "1017",
    opportunity: "OPP-0117 HR Self-Service", created: "2025-05-18",
    start: "2025-06-01", end: "2026-05-21", baselineEnd: "2026-05-21",
    contract: 2_100_000, budget: 1_250_000, perf: 1, consumed: 0.88, committed: 0,
    template: "erp",
    team: [M("1004", 15), M("1022", 25), M("1023", 25), M("1037", 25)],
  },
  {
    id: "206", ref: "PRJ-1044", name: "Hybrid Cloud Migration", customerId: "3006", subsidiaryId: "1",
    classificationId: "1", departmentIds: ["102"], statusId: 2, pmId: "1011", amId: "1015",
    opportunity: "OPP-0219 Hybrid Cloud", created: "2026-03-22",
    start: "2026-04-05", end: "2027-03-25", baselineEnd: "2027-03-25",
    contract: 5_200_000, budget: 3_500_000, perf: 1.03, consumed: 0.36, committed: 420_000,
    template: "cloud", showcase: true,
    team: [M("1011", 25), M("1026", 75), M("1027", 40), M("1028", 50)],
  },
  {
    id: "207", ref: "PRJ-1052", name: "Data Centre Consolidation", customerId: "3007", subsidiaryId: "2",
    classificationId: "1", departmentIds: ["102"], statusId: 5, pmId: "1011", amId: "1015",
    opportunity: "OPP-0244 DC Consolidation", created: "2026-10-26",
    start: "2026-12-06", end: "2027-08-26", baselineEnd: "2027-08-26",
    contract: 3_900_000, budget: 2_600_000, perf: 0, consumed: 0, committed: 0,
    template: "cloud",
    team: [M("1011", 20), M("1026", 25), M("1028", 25)],
  },
  {
    id: "208", ref: "PRJ-1038", name: "Managed Backup Service 2026", customerId: "3008", subsidiaryId: "2",
    classificationId: "2", departmentIds: ["102"], statusId: 2, pmId: "1011", amId: "1016",
    opportunity: "OPP-0170 Managed Backup", created: "2025-12-14",
    start: "2026-01-04", end: "2026-12-31", baselineEnd: "2026-12-31",
    contract: 960_000, budget: 540_000, perf: 1, consumed: 0.83, committed: 30_000,
    template: "managed",
    team: [M("1011", 10), M("1027", 25), M("1028", 25)],
  },
  {
    id: "209", ref: "PRJ-1021", name: "Network Refresh", customerId: "3010", subsidiaryId: "1",
    classificationId: "1", departmentIds: ["102"], statusId: 1, pmId: "1011", amId: "1015",
    opportunity: "OPP-0102 Network Refresh", created: "2025-10-19",
    start: "2025-11-02", end: "2026-07-09", baselineEnd: "2026-06-25",
    contract: 1_450_000, budget: 980_000, perf: 1, consumed: 0.97, committed: 0,
    template: "cloud",
    team: [M("1011", 15), M("1027", 50), M("1026", 25)],
  },
  {
    id: "210", ref: "PRJ-1045", name: "Enterprise Data Warehouse", customerId: "3003", subsidiaryId: "1",
    classificationId: "1", departmentIds: ["103"], statusId: 2, pmId: "1012", amId: "1006",
    opportunity: "OPP-0205 Enterprise DWH", created: "2026-01-18",
    start: "2026-02-01", end: "2027-01-21", baselineEnd: "2026-11-26",
    contract: 3_300_000, budget: 2_000_000, perf: 0.76, consumed: 0.71, committed: 150_000,
    template: "data",
    correctiveAction: "Recovery plan agreed with the client: an extra data engineer from December and weekly steering reviews.",
    team: [M("1012", 25), M("1029", 75), M("1030", 50), M("1031", 25)],
    overdue: ["Data quality rules", "Data model approved"],
  },
  {
    id: "211", ref: "PRJ-1049", name: "Customer 360 Analytics", customerId: "3009", subsidiaryId: "2",
    classificationId: "3", departmentIds: ["103"], statusId: 2, pmId: "1012", amId: "1016",
    opportunity: "OPP-0226 Customer 360", created: "2026-05-24",
    start: "2026-06-07", end: "2027-01-28", baselineEnd: "2027-01-28",
    contract: 1_250_000, budget: 700_000, perf: 0.98, consumed: 0.38, committed: 0,
    template: "data",
    team: [M("1012", 20), M("1030", 50), M("1031", 50), M("1038", 50)],
  },
  {
    id: "212", ref: "PRJ-1056", name: "AI Demand Forecasting Pilot", customerId: "3010", subsidiaryId: "1",
    classificationId: "3", departmentIds: ["103"], statusId: 4, pmId: "1012", amId: "1015",
    opportunity: "OPP-0251 Demand Forecasting", created: "2026-11-02",
    start: "2027-01-10", end: "2027-04-29", baselineEnd: "2027-04-29",
    contract: 680_000, budget: 380_000, perf: 0, consumed: 0, committed: 0,
    template: "data",
    team: [M("1012", 10), M("1031", 25)],
  },
  {
    id: "213", ref: "PRJ-1027", name: "BI Dashboards Rollout", customerId: "3001", subsidiaryId: "1",
    classificationId: "1", departmentIds: ["103"], statusId: 20, pmId: "1012", amId: "1017",
    opportunity: "OPP-0097 BI Dashboards", created: "2025-10-20",
    start: "2025-11-02", end: "2026-10-29", baselineEnd: "2026-10-15",
    contract: 1_150_000, budget: 690_000, perf: 1, consumed: 0.86, committed: 0,
    template: "data",
    team: [M("1012", 15), M("1029", 25), M("1030", 25)],
  },
  {
    id: "214", ref: "PRJ-1046", name: "SOC Implementation", customerId: "3006", subsidiaryId: "1",
    classificationId: "1", departmentIds: ["104"], statusId: 2, pmId: "1013", amId: "1015",
    opportunity: "OPP-0214 Security Operations Centre", created: "2026-03-01",
    start: "2026-03-15", end: "2026-12-24", baselineEnd: "2026-12-17",
    contract: 2_750_000, budget: 1_700_000, perf: 0.9, consumed: 0.74, committed: 90_000,
    template: "cyber", stale: true,
    team: [M("1013", 25), M("1032", 75), M("1033", 50)],
  },
  {
    id: "215", ref: "PRJ-1050", name: "Identity & Access Management", customerId: "3005", subsidiaryId: "1",
    classificationId: "1", departmentIds: ["104"], statusId: 2, pmId: "1013", amId: "1006",
    opportunity: "OPP-0229 IAM Programme", created: "2026-06-21",
    start: "2026-07-05", end: "2027-03-11", baselineEnd: "2027-03-11",
    contract: 1_850_000, budget: 1_100_000, perf: 1.05, consumed: 0.3, committed: 0,
    template: "cyber",
    team: [M("1013", 20), M("1032", 25), M("1033", 50)],
  },
  {
    id: "216", ref: "PRJ-1030", name: "Security Assessment 2026", customerId: "3004", subsidiaryId: "1",
    classificationId: "3", departmentIds: ["104"], statusId: 1, pmId: "1013", amId: "1006",
    opportunity: "OPP-0160 Security Assessment", created: "2025-12-21",
    start: "2026-01-04", end: "2026-04-16", baselineEnd: "2026-04-16",
    contract: 420_000, budget: 180_000, perf: 1, consumed: 0.92, committed: 0,
    template: "cyber",
    team: [M("1013", 15), M("1033", 75)],
  },
  {
    id: "217", ref: "PRJ-1034", name: "PCI-DSS Compliance Programme", customerId: "3003", subsidiaryId: "1",
    classificationId: "3", departmentIds: ["104"], statusId: 22, pmId: "1013", amId: "1006",
    opportunity: "OPP-0126 PCI-DSS", created: "2025-09-21",
    start: "2025-10-05", end: "2026-10-22", baselineEnd: "2026-10-22",
    contract: 1_350_000, budget: 760_000, perf: 1, consumed: 0.9, committed: 0,
    template: "cyber",
    team: [M("1013", 15), M("1032", 25), M("1033", 25)],
  },
  {
    id: "218", ref: "PRJ-1042", name: "Patient Portal & Mobile App", customerId: "3008", subsidiaryId: "2",
    classificationId: "1", departmentIds: ["105", "102"], statusId: 2, pmId: "1014", amId: "1016",
    opportunity: "OPP-0208 Patient Portal", created: "2026-02-22",
    start: "2026-03-08", end: "2027-02-04", baselineEnd: "2027-01-21",
    contract: 3_600_000, budget: 2_200_000, perf: 0.88, consumed: 0.9, committed: 70_000,
    template: "digital",
    correctiveAction: "Scope of the mobile release reduced to the agreed MVP; vendor rates renegotiated from January.",
    team: [M("1014", 25), M("1034", 75), M("1035", 50), M("1036", 75), M("1028", 25)],
  },
  {
    id: "219", ref: "PRJ-1048", name: "E-Services Portal Redesign", customerId: "3002", subsidiaryId: "2",
    classificationId: "1", departmentIds: ["105"], statusId: 2, pmId: "1014", amId: "1017",
    opportunity: "OPP-0236 E-Services Portal", created: "2026-07-19",
    start: "2026-08-02", end: "2027-04-15", baselineEnd: "2027-04-15",
    contract: 2_050_000, budget: 1_200_000, perf: 1, consumed: 0.18, committed: 0,
    template: "digital",
    team: [M("1014", 20), M("1034", 25), M("1035", 50), M("1036", 25)],
  },
  {
    id: "220", ref: "PRJ-1055", name: "Loyalty App Upgrade", customerId: "3009", subsidiaryId: "2",
    classificationId: "1", departmentIds: ["105"], statusId: 5, pmId: "1014", amId: "1016",
    opportunity: "OPP-0248 Loyalty App", created: "2026-11-08",
    start: "2026-11-29", end: "2027-05-27", baselineEnd: "2027-05-27",
    contract: 1_400_000, budget: 820_000, perf: 0, consumed: 0, committed: 0,
    template: "digital",
    team: [M("1014", 15), M("1036", 25), M("1035", 25)],
  },
  {
    id: "221", ref: "PRJ-1025", name: "Citizen Feedback Platform", customerId: "3001", subsidiaryId: "2",
    classificationId: "1", departmentIds: ["105"], statusId: 23, pmId: "1014", amId: "1017",
    opportunity: "OPP-0089 Citizen Feedback", created: "2025-08-24",
    start: "2025-09-07", end: "2026-08-20", baselineEnd: "2026-08-20",
    contract: 1_750_000, budget: 1_050_000, perf: 1, consumed: 0.89, committed: 0,
    template: "digital",
    team: [M("1014", 10), M("1034", 25)],
  },
  {
    id: "222", ref: "PRJ-1023", name: "Website Accessibility Upgrade", customerId: "3007", subsidiaryId: "2",
    classificationId: "3", departmentIds: ["105"], statusId: 1, pmId: "1014", amId: "1015",
    opportunity: "OPP-0151 Accessibility Upgrade", created: "2025-12-28",
    start: "2026-01-11", end: "2026-05-21", baselineEnd: "2026-05-21",
    contract: 380_000, budget: 150_000, perf: 1, consumed: 0.95, committed: 0,
    template: "digital",
    team: [M("1014", 10), M("1035", 50)],
  },
  {
    id: "223", ref: "PRJ-1058", name: "Smart Metering Proposal", customerId: "3007", subsidiaryId: "2",
    classificationId: "5", departmentIds: ["102"], statusId: 4, pmId: "1011", amId: "1015",
    opportunity: "OPP-0262 Smart Metering", created: "2026-10-12",
    start: "2026-10-18", end: "2026-12-31", baselineEnd: "2026-12-31",
    contract: 0, budget: 0, perf: 0, consumed: 0, committed: 0,
    template: "presales",
    team: [M("1011", 10), M("1026", 25)],
  },
  {
    id: "224", ref: "PRJ-1040", name: "PPM Portal Adoption", customerId: null, subsidiaryId: "1",
    classificationId: "6", departmentIds: ["106"], statusId: 2, pmId: "1003", amId: "",
    created: "2026-05-31",
    start: "2026-06-07", end: "2026-12-31", baselineEnd: "2026-12-31",
    contract: 0, budget: 120_000, perf: 0, consumed: 0.4, committed: 0,
    template: "internal",
    team: [M("1003", 20), M("1002", 30)],
  },
];

// ---- WBS templates: phases of [task, weight] in sequence; milestones close a phase ----

interface PhaseDef {
  name: string;
  weight: number;
  tasks: [string, number][];
  milestone?: string;
}

const TEMPLATES: Record<Template, PhaseDef[]> = {
  erp: [
    { name: "Initiation & Planning", weight: 0.08, tasks: [["Project kick-off", 0.3], ["Project charter & plan", 0.7]], milestone: "Kick-off complete" },
    { name: "Analysis & Design", weight: 0.18, tasks: [["Requirements workshops", 0.5], ["Solution design document", 0.5]], milestone: "Design sign-off" },
    { name: "Build & Configuration", weight: 0.3, tasks: [["System configuration", 0.45], ["Data migration scripts", 0.3], ["Integrations build", 0.25]] },
    { name: "Testing", weight: 0.2, tasks: [["System integration testing", 0.45], ["User acceptance testing", 0.55]], milestone: "UAT sign-off" },
    { name: "Deployment", weight: 0.14, tasks: [["End-user training", 0.4], ["Go-live cutover", 0.6]], milestone: "Go-live" },
    { name: "Hypercare", weight: 0.1, tasks: [["Hypercare support", 1]], milestone: "Project handover" },
  ],
  cloud: [
    { name: "Assessment & Design", weight: 0.15, tasks: [["Current-state assessment", 0.5], ["Target architecture design", 0.5]], milestone: "Architecture approved" },
    { name: "Landing Zone", weight: 0.2, tasks: [["Landing zone build", 0.6], ["Security baseline", 0.4]] },
    { name: "Migration", weight: 0.4, tasks: [["Migration wave 1", 0.3], ["Migration wave 2", 0.35], ["Migration wave 3", 0.35]], milestone: "Migration complete" },
    { name: "Optimisation & Handover", weight: 0.25, tasks: [["Performance tuning", 0.5], ["Operations handover", 0.5]], milestone: "Handover signed" },
  ],
  data: [
    { name: "Discovery", weight: 0.15, tasks: [["Source system discovery", 0.5], ["Data model design", 0.5]], milestone: "Data model approved" },
    { name: "Data Engineering", weight: 0.4, tasks: [["Ingestion pipelines", 0.4], ["Data quality rules", 0.3], ["Semantic layer", 0.3]] },
    { name: "Analytics", weight: 0.3, tasks: [["Dashboard development", 0.6], ["User acceptance testing", 0.4]], milestone: "Dashboards accepted" },
    { name: "Rollout", weight: 0.15, tasks: [["Training & rollout", 1]], milestone: "Go-live" },
  ],
  cyber: [
    { name: "Assessment", weight: 0.2, tasks: [["Security assessment", 0.6], ["Gap analysis report", 0.4]], milestone: "Assessment report accepted" },
    { name: "Design", weight: 0.2, tasks: [["Control design", 0.6], ["Tool selection", 0.4]] },
    { name: "Implementation", weight: 0.4, tasks: [["Deploy controls", 0.4], ["Integrate log sources", 0.3], ["Playbook development", 0.3]] },
    { name: "Validation & Handover", weight: 0.2, tasks: [["Testing & tuning", 0.5], ["Knowledge transfer", 0.5]], milestone: "Service acceptance" },
  ],
  digital: [
    { name: "Discovery & UX", weight: 0.18, tasks: [["Stakeholder interviews", 0.4], ["UX research & journeys", 0.6]], milestone: "UX concept approved" },
    { name: "Design", weight: 0.17, tasks: [["UI design system", 0.5], ["High-fidelity screens", 0.5]] },
    { name: "Development", weight: 0.4, tasks: [["Development sprint 1", 0.34], ["Development sprint 2", 0.33], ["Development sprint 3", 0.33]] },
    { name: "QA & Launch", weight: 0.25, tasks: [["QA & accessibility testing", 0.6], ["Launch preparation", 0.4]], milestone: "Launch" },
  ],
  managed: [
    { name: "Onboarding", weight: 0.1, tasks: [["Service onboarding", 1]], milestone: "Service live" },
    { name: "Service Delivery H1", weight: 0.45, tasks: [["Q1 service delivery", 0.5], ["Q2 service delivery", 0.5]], milestone: "Half-year service review" },
    { name: "Service Delivery H2", weight: 0.45, tasks: [["Q3 service delivery", 0.5], ["Q4 service delivery", 0.5]], milestone: "Annual service review" },
  ],
  presales: [
    { name: "Pre-sales", weight: 1, tasks: [["Discovery workshops", 0.3], ["Solution design", 0.4], ["Proposal & pricing", 0.3]], milestone: "Proposal submitted" },
  ],
  internal: [
    { name: "Adoption", weight: 1, tasks: [["Portal configuration", 0.3], ["Training sessions", 0.4], ["Adoption review", 0.3]], milestone: "Adoption review complete" },
  ],
};

/** Splits [from, to] into consecutive working-day windows by weight. */
function splitWindow(from: string, to: string, weights: number[]): [string, string][] {
  const days = workingDays(from, to);
  const total = weights.reduce((s, w) => s + w, 0);
  const out: [string, string][] = [];
  let cursor = 0;
  weights.forEach((w, i) => {
    const n = i === weights.length - 1 ? days.length - cursor : Math.max(1, Math.round((days.length * w) / total));
    const first = days[Math.min(cursor, days.length - 1)];
    const last = days[Math.min(cursor + n - 1, days.length - 1)];
    out.push([first, last]);
    cursor += n;
  });
  return out;
}

const CLOSED_LIKE: number[] = [1, 20, 21, 22, 23];
const NOT_STARTED: number[] = [4, 5, 3];

let taskSeq = 50000;
let allocSeq = 90000;

function buildProject(spec: Spec, tasks: Task[], allocations: Allocation[]): Project {
  const forecastEnd = spec.forecastEnd ?? spec.end;
  const pTasks: Task[] = [];
  const phases = TEMPLATES[spec.template];
  const internal = spec.template === "internal" || spec.template === "presales";

  const mkTask = (t: Omit<Task, "id" | "projectId" | "actualStart" | "actualEnd" | "status" | "percent" | "priority" | "nonBillable" | "description" | "notes" | "predecessors"> & Partial<Task>): Task => {
    taskSeq += 1;
    return {
      id: String(taskSeq),
      projectId: spec.id,
      actualStart: "",
      actualEnd: "",
      status: "NOTSTART",
      percent: 0,
      priority: "MEDIUM",
      nonBillable: internal,
      description: "",
      notes: [],
      predecessors: [],
      ...t,
    };
  };

  // 1. Project management runs the whole project.
  pTasks.push(
    mkTask({
      parentId: null, wbs: "1", name: "Project management", kind: "task",
      start: spec.start, end: spec.end, baselineStart: spec.start, baselineEnd: spec.baselineEnd,
      description: "Planning, reporting, steering meetings and change control.",
    }),
  );

  const plannedPhases = splitWindow(spec.start, spec.end, phases.map((p) => p.weight));
  const baselinePhases = splitWindow(spec.start, spec.baselineEnd, phases.map((p) => p.weight));
  let previous: Task | null = null;

  phases.forEach((phase, pi) => {
    const [ps, pe] = plannedPhases[pi];
    const [bs, be] = baselinePhases[pi];
    const summary = mkTask({
      parentId: null, wbs: String(pi + 2), name: phase.name, kind: "summary",
      start: ps, end: pe, baselineStart: bs, baselineEnd: be,
    });
    pTasks.push(summary);
    const planned = splitWindow(ps, pe, phase.tasks.map((t) => t[1]));
    const baseline = splitWindow(bs, be, phase.tasks.map((t) => t[1]));
    phase.tasks.forEach(([name], ti) => {
      const task = mkTask({
        parentId: summary.id, wbs: `${pi + 2}.${ti + 1}`, name, kind: "task",
        start: planned[ti][0], end: planned[ti][1], baselineStart: baseline[ti][0], baselineEnd: baseline[ti][1],
        description: `${name} for ${spec.name}.`,
        priority: pick(`${spec.id}-${name}-prio`, ["HIGH", "MEDIUM", "MEDIUM", "LOW", "HIGH"] as Priority[]),
      });
      if (previous) task.predecessors.push({ taskId: previous.id, type: "FS", lag: 0 });
      pTasks.push(task);
      previous = task;
    });
    if (phase.milestone) {
      const ms = mkTask({
        parentId: summary.id, wbs: `${pi + 2}.${phase.tasks.length + 1}`, name: phase.milestone, kind: "milestone",
        start: pe, end: pe, baselineStart: be, baselineEnd: be, priority: "HIGH",
        description: `${phase.milestone} — signed off by the client.`,
      });
      if (previous) ms.predecessors.push({ taskId: (previous as Task).id, type: "FS", lag: 0 });
      pTasks.push(ms);
      previous = ms;
    }
  });

  // 2. Status and progress against the demo date.
  const overdue = new Set(spec.overdue ?? []);
  for (const t of pTasks) {
    if (t.kind === "summary") continue;
    if (CLOSED_LIKE.includes(spec.statusId)) {
      t.status = "COMPLETE";
    } else if (NOT_STARTED.includes(spec.statusId)) {
      t.status = "NOTSTART";
    } else if (t.end < TODAY && !overdue.has(t.name)) {
      t.status = "COMPLETE";
    } else if (t.start <= TODAY) {
      t.status = "PROGRESS";
    }
    if (t.status === "COMPLETE") {
      t.percent = 100;
      t.actualStart = t.start;
      t.actualEnd = t.kind === "milestone" ? t.end : addDays(t.end, Math.round(between(`${t.id}-ae`, -1, 3)));
    } else if (t.status === "PROGRESS") {
      t.actualStart = t.start;
      if (t.kind === "milestone") t.percent = 0;
      else if (overdue.has(t.name)) t.percent = Math.round(between(`${t.id}-od`, 60, 90) / 5) * 5;
      else {
        const done = countWorkingDays(t.start, TODAY);
        const all = Math.max(1, countWorkingDays(t.start, t.end));
        t.percent = Math.min(95, Math.max(5, Math.round(((done / all) * 100) / 5) * 5));
      }
    }
  }
  // Summaries roll up from their children.
  for (const s of pTasks.filter((t) => t.kind === "summary")) {
    const kids = pTasks.filter((t) => t.parentId === s.id && t.kind === "task");
    const weight = (t: Task) => Math.max(1, countWorkingDays(t.start, t.end));
    const total = kids.reduce((n, k) => n + weight(k), 0);
    s.percent = Math.round(kids.reduce((n, k) => n + weight(k) * k.percent, 0) / Math.max(1, total));
    s.status = kids.every((k) => k.status === "COMPLETE") ? "COMPLETE" : kids.some((k) => k.status !== "NOTSTART") ? "PROGRESS" : "NOTSTART";
    if (s.status !== "NOTSTART") s.actualStart = s.start;
    if (s.status === "COMPLETE") s.actualEnd = kids.reduce((m, k) => maxIso(m, k.actualEnd || k.end), s.start);
  }

  // 3. Allocations: the PM runs project management; the team rotates through the other tasks.
  const pm = spec.team.find((m) => m.id === spec.pmId) ?? spec.team[0];
  const members = spec.team.filter((m) => m.id !== spec.pmId);
  const memberPct = (id: string) => spec.team.find((m) => m.id === id)?.pct ?? 50;
  for (const t of pTasks) {
    if (t.kind !== "task") continue;
    let ids: string[];
    if (t.name === "Project management") ids = [pm.id];
    else if (spec.assign?.[t.name]) ids = spec.assign[t.name];
    else if (members.length === 0) ids = [pm.id];
    else ids = members.map((m) => m.id); // the team works the plan together, each at their own %
    for (const rid of ids) {
      const pct = memberPct(rid);
      allocSeq += 1;
      allocations.push({
        id: String(allocSeq),
        taskId: t.id,
        projectId: spec.id,
        resourceId: rid,
        resourceType: "1",
        start: t.start,
        end: t.end,
        hours: Math.round(countWorkingDays(t.start, t.end) * 8 * (pct / 100)),
        pct,
        allocationType: t.start > TODAY && between(`${t.id}-${rid}-soft`, 0, 1) < 0.35 ? "2" : "1",
        billingItemId: internal ? "" : t.name === "Project management" ? "503" : billingItemFor(EMPLOYEES.find((e) => e.id === rid)?.jobTitle ?? ""),
        departmentId: null,
        percentComplete: null,
        note: "",
      });
    }
  }

  tasks.push(...pTasks);
  const leaves = pTasks.filter((t) => t.kind === "task");
  const weight = (t: Task) => Math.max(1, countWorkingDays(t.start, t.end));
  const totalW = leaves.reduce((n, t) => n + weight(t), 0);
  const percentComplete = Math.round(leaves.reduce((n, t) => n + weight(t) * t.percent, 0) / Math.max(1, totalW));

  return {
    ...spec,
    opportunity: spec.opportunity ?? "",
    correctiveAction: spec.correctiveAction ?? "",
    forecastEnd,
    percentComplete,
  };
}

export function buildPortfolio(): { projects: Project[]; tasks: Task[]; allocations: Allocation[] } {
  const tasks: Task[] = [];
  const allocations: Allocation[] = [];
  const projects = SPECS.map((s) => buildProject(s, tasks, allocations));

  // Forecast end: projects with open overdue work finish later than planned.
  for (const p of projects) {
    if (p.statusId !== STATUS.IN_PROGRESS) continue;
    const late = tasks.filter((t) => t.projectId === p.id && t.kind === "task" && t.status === "PROGRESS" && t.end < TODAY).length;
    if (late > 0) p.forecastEnd = addDays(p.end, 7 * late);
  }

  // Priya (the Project Resource persona) has one task due today on Claims Platform.
  const due = tasks.find((t) => t.projectId === "202" && t.name === "System integration testing");
  if (due) {
    const nextTask = tasks.find((t) => t.predecessors.some((pr) => pr.taskId === due.id));
    due.end = TODAY;
    due.status = "PROGRESS";
    due.percent = 85;
    for (const a of allocations.filter((x) => x.taskId === due.id)) a.end = TODAY;
    if (nextTask && nextTask.start <= TODAY) nextTask.start = addDays(TODAY, 1);
  }

  // External vendor on the cloud migration waves, reporting their own % complete.
  for (const t of tasks.filter((x) => x.projectId === "206" && x.name.startsWith("Migration wave"))) {
    allocSeq += 1;
    allocations.push({
      id: String(allocSeq), taskId: t.id, projectId: "206", resourceId: "2001", resourceType: "2",
      start: t.start, end: t.end, hours: Math.round(countWorkingDays(t.start, t.end) * 8 * 0.5), pct: 50,
      allocationType: "1", billingItemId: "507", departmentId: null,
      percentComplete: t.status === "COMPLETE" ? 100 : t.status === "PROGRESS" ? 60 : 0,
      note: "Vendor team for application re-platforming",
    });
  }

  // A few task notes on the showcase project.
  const note = (name: string, text: string) => {
    const t = tasks.find((x) => x.projectId === "201" && x.name === name);
    if (t) t.notes.push(text);
  };
  note("Data migration scripts", "Customer master cleansed; vendor master waiting on the bank's data owner (Oct 27).");
  note("Data migration scripts", "Trial load 2 passed with 98.6% of records. Final load planned after UAT.");
  note("System configuration", "General ledger and fixed assets configured; payroll interfaces next.");

  return { projects, tasks, allocations };
}

/** Billing item for an allocation, from the resource's job title. */
export function billingItemFor(jobTitle: string): string {
  if (/architect/i.test(jobTitle)) return "505";
  if (/developer|engineer/i.test(jobTitle)) return "504";
  if (/senior|lead|head/i.test(jobTitle)) return "502";
  if (/project manager/i.test(jobTitle)) return "503";
  return "501";
}

export const clampToToday = (isoDate: string) => minIso(isoDate, TODAY);
