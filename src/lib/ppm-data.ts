// ITBS PPM — fixture data + domain types (ported from the Claude design's data.js)

export type Rag = "G" | "A" | "R";

export interface Subsidiary {
  id: string;
  name: string;
  code: string;
  currency: string;
}

export interface Person {
  id: string;
  name: string;
  role: string;
  initials: string;
  skills: string[];
  rate: number;
  dept: string;
}

export interface Portfolio {
  id: string;
  name: string;
  sub: string;
  owner: string;
  priority: number;
  rag: Rag;
  budget: number;
  spend: number;
  projects: number;
  programmes: number;
  goal: string;
}

export interface Programme {
  id: string;
  portfolio: string;
  name: string;
  owner: string;
  rag: Rag;
  projects: number;
  budget: number;
}

export interface Project {
  id: string;
  code: string;
  name: string;
  portfolio: string;
  programme: string | null;
  sub: string;
  pm: string;
  status: string;
  rag: Rag;
  phase: string;
  start: string;
  end: string;
  budget: number;
  actual: number;
  committed: number;
  progress: number;
  priority: number;
  billable: boolean;
  tasksOpen: number;
  tasksTotal: number;
  risksOpen: number;
}

export interface Phase {
  id: string;
  name: string;
  start: string;
  end: string;
  status: string;
  gate: string;
}

export interface Milestone {
  id: string;
  project: string;
  name: string;
  planned: string;
  actual: string | null;
  variance: number | null;
  status: string;
}

export interface TaskColumn {
  id: string;
  name: string;
}

export interface BoardTask {
  id: string;
  code: string;
  project: string;
  title: string;
  assignee: string;
  priority: string;
  status: string;
  due: string;
  est: number;
  points: number;
  sprint: string | null;
  deps: string[];
}

// ---- Milestone/task view-model (used by <MilestonesList>) ----
export interface Attachment {
  id: string;
  name: string;
  size?: number;
  url?: string;
}

export interface Task {
  id: string;
  name: string;
  status: string;
  milestone?: boolean;
  projectId: string;
  projectName: string;
  priority?: string;
  dueDate: string;
  parentId?: string;
  attachments?: Attachment[];
}


// Re-export the shared date helpers so fixture-model consumers can import them
// from the domain module alongside the types (definitions live in ./utils).

export interface Sprint {
  id: string;
  project: string;
  name: string;
  start: string;
  end: string;
  capacity: number;
  committed: number;
  completed: number;
  status: string;
}

export interface Risk {
  id: string;
  project: string;
  title: string;
  category: string;
  prob: number;
  impact: number;
  score: number;
  status: string;
  owner: string;
  mitigation: string;
  raised: string;
}

export interface Issue {
  id: string;
  project: string;
  title: string;
  severity: string;
  status: string;
  owner: string;
  raised: string;
}

export interface Change {
  id: string;
  project: string;
  title: string;
  cost: number;
  days: number;
  status: string;
  requester: string;
  submitted: string;
}

export interface Decision {
  id: string;
  project: string;
  date: string;
  text: string;
  owner: string;
  linked: string[];
}

export interface Assumption {
  id: string;
  project: string;
  text: string;
  owner: string;
  valid: string;
}

export interface BudgetLine {
  id: string;
  cat: string;
  planned: number;
  committed: number;
  actual: number;
  ytd: number;
}

export interface Timesheet {
  id: string;
  resource: string;
  week: string;
  project: string;
  total: number;
  billable: number;
  status: string;
  submitted: string;
}

export interface Note {
  id: string;
  project: string;
  author: string;
  at: string;
  text: string;
  kind: string;
}

export interface Template {
  id: string;
  name: string;
  phases: number;
  tasks: number;
  owner: string;
  updated: string;
}

const subsidiaries: Subsidiary[] = [
  { id: "us", name: "ITBS North America", code: "US", currency: "USD" },
  { id: "emea", name: "ITBS EMEA", code: "EMEA", currency: "EUR" },
  { id: "apac", name: "ITBS Asia Pacific", code: "APAC", currency: "SGD" },
  { id: "uk", name: "ITBS United Kingdom", code: "UK", currency: "GBP" },
];

const people: Person[] = [
  {
    id: "P01",
    name: "Amara Okafor",
    role: "Engagement Director",
    initials: "AO",
    skills: ["NetSuite", "Solution Architecture"],
    rate: 215,
    dept: "Delivery",
  },
  {
    id: "P02",
    name: "Liam Carstens",
    role: "Senior Project Manager",
    initials: "LC",
    skills: ["Agile", "Risk Mgmt"],
    rate: 175,
    dept: "Delivery",
  },
  {
    id: "P03",
    name: "Priya Iyer",
    role: "Functional Lead",
    initials: "PI",
    skills: ["ARM", "Revenue Recognition"],
    rate: 165,
    dept: "Functional",
  },
  {
    id: "P04",
    name: "Jonas Berger",
    role: "Technical Architect",
    initials: "JB",
    skills: ["SuiteScript", "SDF", "RESTlet"],
    rate: 195,
    dept: "Technical",
  },
  {
    id: "P05",
    name: "Mei Tanaka",
    role: "SuiteScript Developer",
    initials: "MT",
    skills: ["SuiteScript", "SuiteFlow"],
    rate: 145,
    dept: "Technical",
  },
  {
    id: "P06",
    name: "Diego Salinas",
    role: "Senior Consultant",
    initials: "DS",
    skills: ["Finance", "Procurement"],
    rate: 155,
    dept: "Functional",
  },
  {
    id: "P07",
    name: "Hannah Reuter",
    role: "Test Lead",
    initials: "HR",
    skills: ["QA", "UAT Coordination"],
    rate: 125,
    dept: "Quality",
  },
  {
    id: "P08",
    name: "Ravi Subramaniam",
    role: "Integration Specialist",
    initials: "RS",
    skills: ["Boomi", "REST APIs"],
    rate: 160,
    dept: "Technical",
  },
  {
    id: "P09",
    name: "Sofia Andersson",
    role: "Change Manager",
    initials: "SA",
    skills: ["OCM", "Training"],
    rate: 140,
    dept: "Advisory",
  },
  {
    id: "P10",
    name: "Marco Visser",
    role: "Junior Consultant",
    initials: "MV",
    skills: ["Reporting", "Workbook"],
    rate: 95,
    dept: "Functional",
  },
  {
    id: "P11",
    name: "Chen Wei",
    role: "Resource Manager",
    initials: "CW",
    skills: ["Capacity Planning"],
    rate: 165,
    dept: "PMO",
  },
  {
    id: "P12",
    name: "Olive Greenfield",
    role: "Finance Controller",
    initials: "OG",
    skills: ["Finance", "Audit"],
    rate: 180,
    dept: "Finance",
  },
  {
    id: "P13",
    name: "Tariq Rahman",
    role: "Data Engineer",
    initials: "TR",
    skills: ["SuiteAnalytics", "SQL"],
    rate: 150,
    dept: "Technical",
  },
  {
    id: "P14",
    name: "Elena Marchetti",
    role: "Programme Manager",
    initials: "EM",
    skills: ["Programme Mgmt"],
    rate: 200,
    dept: "PMO",
  },
];

const portfolios: Portfolio[] = [
  {
    id: "PF-001",
    name: "Global SAP-to-NetSuite Migration",
    sub: "us",
    owner: "P01",
    priority: 95,
    rag: "A",
    budget: 4_800_000,
    spend: 3_120_000,
    projects: 6,
    programmes: 2,
    goal: "ERP Modernisation",
  },
  {
    id: "PF-002",
    name: "EMEA Finance Transformation",
    sub: "emea",
    owner: "P14",
    priority: 88,
    rag: "G",
    budget: 2_650_000,
    spend: 1_180_000,
    projects: 4,
    programmes: 1,
    goal: "Finance Excellence",
  },
  {
    id: "PF-003",
    name: "APAC Subsidiary Roll-out",
    sub: "apac",
    owner: "P02",
    priority: 76,
    rag: "A",
    budget: 1_950_000,
    spend: 1_490_000,
    projects: 5,
    programmes: 1,
    goal: "Regional Expansion",
  },
  {
    id: "PF-004",
    name: "Revenue Recognition Programme",
    sub: "us",
    owner: "P03",
    priority: 92,
    rag: "R",
    budget: 1_280_000,
    spend: 1_215_000,
    projects: 3,
    programmes: 1,
    goal: "Compliance",
  },
  {
    id: "PF-005",
    name: "UK Brexit Compliance & VAT",
    sub: "uk",
    owner: "P12",
    priority: 71,
    rag: "G",
    budget: 720_000,
    spend: 410_000,
    projects: 2,
    programmes: 0,
    goal: "Compliance",
  },
  {
    id: "PF-006",
    name: "Customer Success SuiteApp Suite",
    sub: "us",
    owner: "P09",
    priority: 64,
    rag: "G",
    budget: 1_140_000,
    spend: 540_000,
    projects: 4,
    programmes: 1,
    goal: "Customer Retention",
  },
];

const programmes: Programme[] = [
  {
    id: "PG-001",
    portfolio: "PF-001",
    name: "Order-to-Cash Migration",
    owner: "P02",
    rag: "A",
    projects: 3,
    budget: 1_950_000,
  },
  {
    id: "PG-002",
    portfolio: "PF-001",
    name: "Procure-to-Pay Migration",
    owner: "P06",
    rag: "G",
    projects: 3,
    budget: 2_850_000,
  },
  {
    id: "PG-003",
    portfolio: "PF-002",
    name: "EMEA Consolidation Programme",
    owner: "P14",
    rag: "G",
    projects: 4,
    budget: 2_650_000,
  },
  {
    id: "PG-004",
    portfolio: "PF-003",
    name: "APAC Wave 1 Roll-out",
    owner: "P02",
    rag: "A",
    projects: 5,
    budget: 1_950_000,
  },
  {
    id: "PG-005",
    portfolio: "PF-004",
    name: "ARM Implementation",
    owner: "P03",
    rag: "R",
    projects: 3,
    budget: 1_280_000,
  },
  {
    id: "PG-006",
    portfolio: "PF-006",
    name: "CS SuiteApp Build Programme",
    owner: "P09",
    rag: "G",
    projects: 4,
    budget: 1_140_000,
  },
];

const projects: Project[] = [
  {
    id: "PRJ-2041",
    code: "OTC-Wave2",
    name: "Order-to-Cash Wave 2 — North Hub",
    portfolio: "PF-001",
    programme: "PG-001",
    sub: "us",
    pm: "P02",
    status: "In Progress",
    rag: "A",
    phase: "Build",
    start: "2026-02-12",
    end: "2026-09-30",
    budget: 680_000,
    actual: 421_900,
    committed: 88_500,
    progress: 58,
    priority: 92,
    billable: true,
    tasksOpen: 27,
    tasksTotal: 84,
    risksOpen: 4,
  },
  {
    id: "PRJ-2042",
    code: "P2P-Phase1",
    name: "Procurement Streamline — Phase 1",
    portfolio: "PF-001",
    programme: "PG-002",
    sub: "us",
    pm: "P06",
    status: "In Progress",
    rag: "G",
    phase: "Discovery",
    start: "2026-03-01",
    end: "2026-08-15",
    budget: 410_000,
    actual: 92_400,
    committed: 31_000,
    progress: 22,
    priority: 78,
    billable: true,
    tasksOpen: 19,
    tasksTotal: 48,
    risksOpen: 2,
  },
  {
    id: "PRJ-2043",
    code: "ARM-Core",
    name: "ARM Core Build & Cutover",
    portfolio: "PF-004",
    programme: "PG-005",
    sub: "us",
    pm: "P03",
    status: "In Progress",
    rag: "R",
    phase: "UAT",
    start: "2025-09-02",
    end: "2026-06-30",
    budget: 720_000,
    actual: 698_400,
    committed: 18_900,
    progress: 86,
    priority: 96,
    billable: true,
    tasksOpen: 14,
    tasksTotal: 122,
    risksOpen: 7,
  },
  {
    id: "PRJ-2044",
    code: "EMEA-Cons",
    name: "EMEA Subsidiary Consolidation",
    portfolio: "PF-002",
    programme: "PG-003",
    sub: "emea",
    pm: "P14",
    status: "In Progress",
    rag: "G",
    phase: "Build",
    start: "2026-01-20",
    end: "2026-12-15",
    budget: 880_000,
    actual: 318_000,
    committed: 56_000,
    progress: 35,
    priority: 81,
    billable: false,
    tasksOpen: 22,
    tasksTotal: 71,
    risksOpen: 3,
  },
  {
    id: "PRJ-2045",
    code: "APAC-SG-W1",
    name: "Singapore Wave 1 Go-Live",
    portfolio: "PF-003",
    programme: "PG-004",
    sub: "apac",
    pm: "P02",
    status: "In Progress",
    rag: "A",
    phase: "UAT",
    start: "2025-11-10",
    end: "2026-07-31",
    budget: 540_000,
    actual: 466_200,
    committed: 24_500,
    progress: 78,
    priority: 84,
    billable: true,
    tasksOpen: 11,
    tasksTotal: 92,
    risksOpen: 5,
  },
  {
    id: "PRJ-2046",
    code: "APAC-AU-Disc",
    name: "Australia Discovery",
    portfolio: "PF-003",
    programme: "PG-004",
    sub: "apac",
    pm: "P01",
    status: "Planning",
    rag: "G",
    phase: "Planning",
    start: "2026-05-04",
    end: "2026-08-28",
    budget: 220_000,
    actual: 18_400,
    committed: 0,
    progress: 8,
    priority: 62,
    billable: true,
    tasksOpen: 8,
    tasksTotal: 20,
    risksOpen: 1,
  },
  {
    id: "PRJ-2047",
    code: "UK-VAT",
    name: "UK VAT Rate Engine Rebuild",
    portfolio: "PF-005",
    programme: null,
    sub: "uk",
    pm: "P12",
    status: "In Progress",
    rag: "G",
    phase: "Build",
    start: "2026-03-09",
    end: "2026-09-12",
    budget: 320_000,
    actual: 145_600,
    committed: 12_000,
    progress: 42,
    priority: 70,
    billable: false,
    tasksOpen: 16,
    tasksTotal: 58,
    risksOpen: 2,
  },
  {
    id: "PRJ-2048",
    code: "CS-Portal",
    name: "Customer Success Portal — MVP",
    portfolio: "PF-006",
    programme: "PG-006",
    sub: "us",
    pm: "P09",
    status: "In Progress",
    rag: "G",
    phase: "Build",
    start: "2026-02-24",
    end: "2026-10-31",
    budget: 460_000,
    actual: 184_200,
    committed: 24_000,
    progress: 38,
    priority: 60,
    billable: true,
    tasksOpen: 24,
    tasksTotal: 65,
    risksOpen: 2,
  },
  {
    id: "PRJ-2049",
    code: "TIME-App",
    name: "Mobile Time Entry App",
    portfolio: "PF-006",
    programme: "PG-006",
    sub: "us",
    pm: "P04",
    status: "In Progress",
    rag: "A",
    phase: "Build",
    start: "2026-04-01",
    end: "2026-09-15",
    budget: 180_000,
    actual: 76_500,
    committed: 4_500,
    progress: 41,
    priority: 58,
    billable: false,
    tasksOpen: 13,
    tasksTotal: 36,
    risksOpen: 1,
  },
  {
    id: "PRJ-2050",
    code: "DATA-Hub",
    name: "Data Warehouse — Phase 0",
    portfolio: "PF-002",
    programme: "PG-003",
    sub: "emea",
    pm: "P13",
    status: "On Hold",
    rag: "A",
    phase: "Planning",
    start: "2026-01-12",
    end: "2026-08-30",
    budget: 510_000,
    actual: 86_400,
    committed: 0,
    progress: 14,
    priority: 55,
    billable: false,
    tasksOpen: 6,
    tasksTotal: 31,
    risksOpen: 2,
  },
  {
    id: "PRJ-2051",
    code: "OTC-W1-Closeout",
    name: "OTC Wave 1 — Hypercare & Closeout",
    portfolio: "PF-001",
    programme: "PG-001",
    sub: "us",
    pm: "P02",
    status: "In Progress",
    rag: "G",
    phase: "Hypercare",
    start: "2026-04-15",
    end: "2026-06-30",
    budget: 145_000,
    actual: 92_300,
    committed: 6_200,
    progress: 64,
    priority: 68,
    billable: true,
    tasksOpen: 9,
    tasksTotal: 28,
    risksOpen: 0,
  },
  {
    id: "PRJ-2052",
    code: "EMEA-FinClose",
    name: "EMEA Fast Financial Close",
    portfolio: "PF-002",
    programme: "PG-003",
    sub: "emea",
    pm: "P12",
    status: "Planning",
    rag: "G",
    phase: "Planning",
    start: "2026-05-26",
    end: "2026-12-22",
    budget: 290_000,
    actual: 4_800,
    committed: 0,
    progress: 4,
    priority: 66,
    billable: false,
    tasksOpen: 4,
    tasksTotal: 12,
    risksOpen: 0,
  },
  {
    id: "PRJ-2053",
    code: "JP-Locale",
    name: "Japan Localization Pack",
    portfolio: "PF-003",
    programme: "PG-004",
    sub: "apac",
    pm: "P05",
    status: "Submitted",
    rag: "G",
    phase: "Planning",
    start: "2026-06-01",
    end: "2027-01-15",
    budget: 380_000,
    actual: 0,
    committed: 0,
    progress: 0,
    priority: 72,
    billable: true,
    tasksOpen: 0,
    tasksTotal: 0,
    risksOpen: 0,
  },
  {
    id: "PRJ-2054",
    code: "COMPL-Sox",
    name: "SoX Control Library Refresh",
    portfolio: "PF-005",
    programme: null,
    sub: "uk",
    pm: "P12",
    status: "In Progress",
    rag: "G",
    phase: "Build",
    start: "2026-02-02",
    end: "2026-07-28",
    budget: 215_000,
    actual: 121_400,
    committed: 4_500,
    progress: 56,
    priority: 67,
    billable: false,
    tasksOpen: 7,
    tasksTotal: 22,
    risksOpen: 1,
  },
  {
    id: "PRJ-2055",
    code: "CS-Renewals",
    name: "Renewals Automation MVP",
    portfolio: "PF-006",
    programme: "PG-006",
    sub: "us",
    pm: "P09",
    status: "In Progress",
    rag: "A",
    phase: "Discovery",
    start: "2026-04-21",
    end: "2026-12-05",
    budget: 295_000,
    actual: 34_500,
    committed: 0,
    progress: 12,
    priority: 59,
    billable: false,
    tasksOpen: 5,
    tasksTotal: 22,
    risksOpen: 1,
  },
  {
    id: "PRJ-2056",
    code: "OTC-Wave3",
    name: "OTC Wave 3 — South Hub",
    portfolio: "PF-001",
    programme: "PG-001",
    sub: "us",
    pm: "P02",
    status: "Not Started",
    rag: "G",
    phase: "Planning",
    start: "2026-07-06",
    end: "2027-04-30",
    budget: 720_000,
    actual: 0,
    committed: 0,
    progress: 0,
    priority: 80,
    billable: true,
    tasksOpen: 0,
    tasksTotal: 0,
    risksOpen: 0,
  },
];

// Phases per project (we'll use this for Gantt of one project)
const phases: Record<string, Phase[]> = {
  "PRJ-2041": [
    {
      id: "PH-1",
      name: "Discovery",
      start: "2026-02-12",
      end: "2026-03-13",
      status: "Completed",
      gate: "Passed",
    },
    {
      id: "PH-2",
      name: "Design",
      start: "2026-03-09",
      end: "2026-04-22",
      status: "Completed",
      gate: "Passed",
    },
    {
      id: "PH-3",
      name: "Build",
      start: "2026-04-15",
      end: "2026-07-10",
      status: "In Progress",
      gate: "Pending",
    },
    {
      id: "PH-4",
      name: "UAT",
      start: "2026-07-01",
      end: "2026-08-22",
      status: "Not Started",
      gate: "—",
    },
    {
      id: "PH-5",
      name: "Go-Live",
      start: "2026-08-19",
      end: "2026-09-10",
      status: "Not Started",
      gate: "—",
    },
    {
      id: "PH-6",
      name: "Hypercare",
      start: "2026-09-05",
      end: "2026-09-30",
      status: "Not Started",
      gate: "—",
    },
  ],
};

const milestones: Milestone[] = [
  {
    id: "M-101",
    project: "PRJ-2041",
    name: "Discovery Sign-off",
    planned: "2026-03-13",
    actual: "2026-03-15",
    variance: 2,
    status: "Achieved",
  },
  {
    id: "M-102",
    project: "PRJ-2041",
    name: "Solution Design Approved",
    planned: "2026-04-22",
    actual: "2026-04-22",
    variance: 0,
    status: "Achieved",
  },
  {
    id: "M-103",
    project: "PRJ-2041",
    name: "Code Freeze — Build",
    planned: "2026-07-10",
    actual: null,
    variance: null,
    status: "Upcoming",
  },
  {
    id: "M-104",
    project: "PRJ-2041",
    name: "UAT Entry Gate",
    planned: "2026-07-01",
    actual: null,
    variance: null,
    status: "Upcoming",
  },
  {
    id: "M-105",
    project: "PRJ-2041",
    name: "Go-Live",
    planned: "2026-09-01",
    actual: null,
    variance: null,
    status: "Upcoming",
  },
  {
    id: "M-201",
    project: "PRJ-2043",
    name: "UAT Sign-off",
    planned: "2026-05-10",
    actual: null,
    variance: 12,
    status: "Overdue",
  },
  {
    id: "M-202",
    project: "PRJ-2045",
    name: "Customer UAT Start",
    planned: "2026-05-04",
    actual: null,
    variance: 6,
    status: "Overdue",
  },
];

// Tasks (used by Kanban, task list)
const taskColumns: TaskColumn[] = [
  { id: "backlog", name: "Backlog" },
  { id: "todo", name: "To Do" },
  { id: "doing", name: "In Progress" },
  { id: "review", name: "In Review" },
  { id: "done", name: "Done" },
];

const tasks: BoardTask[] = [
  {
    id: "T-3041",
    code: "OTC-211",
    project: "PRJ-2041",
    title: "Migrate sales order custom forms to v6 schema",
    assignee: "P05",
    priority: "High",
    status: "doing",
    due: "2026-05-22",
    est: 16,
    points: 5,
    sprint: "SPR-09",
    deps: ["T-3038"],
  },
  {
    id: "T-3042",
    code: "OTC-212",
    project: "PRJ-2041",
    title: "Build deposit application UE script & test harness",
    assignee: "P05",
    priority: "High",
    status: "doing",
    due: "2026-05-26",
    est: 24,
    points: 8,
    sprint: "SPR-09",
    deps: [],
  },
  {
    id: "T-3043",
    code: "OTC-213",
    project: "PRJ-2041",
    title: "Customer hierarchy mapping — Tier 1 accounts",
    assignee: "P06",
    priority: "Medium",
    status: "review",
    due: "2026-05-20",
    est: 12,
    points: 3,
    sprint: "SPR-09",
    deps: [],
  },
  {
    id: "T-3044",
    code: "OTC-214",
    project: "PRJ-2041",
    title: "Build invoice approval SuiteFlow with conditional split",
    assignee: "P05",
    priority: "High",
    status: "todo",
    due: "2026-05-28",
    est: 18,
    points: 5,
    sprint: "SPR-09",
    deps: ["T-3042"],
  },
  {
    id: "T-3045",
    code: "OTC-215",
    project: "PRJ-2041",
    title: "Define ARM revenue plan template — recurring SaaS",
    assignee: "P03",
    priority: "High",
    status: "doing",
    due: "2026-05-29",
    est: 20,
    points: 5,
    sprint: "SPR-09",
    deps: [],
  },
  {
    id: "T-3046",
    code: "OTC-216",
    project: "PRJ-2041",
    title: "Saved search: aging A/R by sales region",
    assignee: "P10",
    priority: "Low",
    status: "backlog",
    due: "2026-06-10",
    est: 6,
    points: 2,
    sprint: null,
    deps: [],
  },
  {
    id: "T-3047",
    code: "OTC-217",
    project: "PRJ-2041",
    title: "UAT script library — order-to-cash happy path",
    assignee: "P07",
    priority: "Medium",
    status: "todo",
    due: "2026-06-04",
    est: 10,
    points: 3,
    sprint: "SPR-09",
    deps: [],
  },
  {
    id: "T-3048",
    code: "OTC-218",
    project: "PRJ-2041",
    title: "Workbook: contribution margin by line item",
    assignee: "P13",
    priority: "Medium",
    status: "review",
    due: "2026-05-21",
    est: 14,
    points: 5,
    sprint: "SPR-09",
    deps: [],
  },
  {
    id: "T-3049",
    code: "OTC-219",
    project: "PRJ-2041",
    title: "Cutover plan v1 — sequence, owners, rollback",
    assignee: "P02",
    priority: "High",
    status: "doing",
    due: "2026-06-12",
    est: 12,
    points: 5,
    sprint: "SPR-10",
    deps: [],
  },
  {
    id: "T-3050",
    code: "OTC-220",
    project: "PRJ-2041",
    title: "Resolve performance regression — saved search 47ms→",
    assignee: "P04",
    priority: "High",
    status: "doing",
    due: "2026-05-23",
    est: 8,
    points: 3,
    sprint: "SPR-09",
    deps: [],
  },
  {
    id: "T-3051",
    code: "OTC-221",
    project: "PRJ-2041",
    title: "Permission matrix audit — finance roles",
    assignee: "P12",
    priority: "Medium",
    status: "done",
    due: "2026-05-15",
    est: 6,
    points: 2,
    sprint: "SPR-08",
    deps: [],
  },
  {
    id: "T-3052",
    code: "OTC-222",
    project: "PRJ-2041",
    title: "Deploy SDF project to Sandbox-B, smoke test",
    assignee: "P04",
    priority: "High",
    status: "done",
    due: "2026-05-14",
    est: 4,
    points: 2,
    sprint: "SPR-08",
    deps: [],
  },
  {
    id: "T-3053",
    code: "OTC-223",
    project: "PRJ-2041",
    title: "Update RAID log entries — UAT environment",
    assignee: "P02",
    priority: "Low",
    status: "done",
    due: "2026-05-13",
    est: 2,
    points: 1,
    sprint: "SPR-08",
    deps: [],
  },
  {
    id: "T-3054",
    code: "OTC-224",
    project: "PRJ-2041",
    title: "Training pack: end-user OTC walkthrough",
    assignee: "P09",
    priority: "Medium",
    status: "backlog",
    due: "2026-06-25",
    est: 18,
    points: 5,
    sprint: null,
    deps: [],
  },
  {
    id: "T-3055",
    code: "OTC-225",
    project: "PRJ-2041",
    title: "Set up integration cert for boundary partner",
    assignee: "P08",
    priority: "Medium",
    status: "todo",
    due: "2026-05-30",
    est: 6,
    points: 3,
    sprint: "SPR-09",
    deps: [],
  },
  {
    id: "T-3056",
    code: "OTC-226",
    project: "PRJ-2041",
    title: "Confirm tax engine mapping with Avalara contact",
    assignee: "P03",
    priority: "Medium",
    status: "review",
    due: "2026-05-22",
    est: 4,
    points: 2,
    sprint: "SPR-09",
    deps: [],
  },
  {
    id: "T-3057",
    code: "OTC-227",
    project: "PRJ-2041",
    title: "Risk: open data quality items in customer master",
    assignee: "P02",
    priority: "High",
    status: "todo",
    due: "2026-05-26",
    est: 10,
    points: 3,
    sprint: "SPR-09",
    deps: [],
  },
  {
    id: "T-3058",
    code: "OTC-228",
    project: "PRJ-2041",
    title: "Dashboard layout review — exec stakeholders",
    assignee: "P09",
    priority: "Low",
    status: "backlog",
    due: "2026-06-18",
    est: 4,
    points: 1,
    sprint: null,
    deps: [],
  },
];

const sprints: Sprint[] = [
  {
    id: "SPR-08",
    project: "PRJ-2041",
    name: "OTC Sprint 8",
    start: "2026-04-27",
    end: "2026-05-10",
    capacity: 240,
    committed: 218,
    completed: 218,
    status: "Completed",
  },
  {
    id: "SPR-09",
    project: "PRJ-2041",
    name: "OTC Sprint 9",
    start: "2026-05-11",
    end: "2026-05-24",
    capacity: 240,
    committed: 232,
    completed: 168,
    status: "Active",
  },
  {
    id: "SPR-10",
    project: "PRJ-2041",
    name: "OTC Sprint 10",
    start: "2026-05-25",
    end: "2026-06-07",
    capacity: 240,
    committed: 196,
    completed: 0,
    status: "Planning",
  },
];

// Resource allocations -- by week
const weeks: string[] = [
  "2026-05-04",
  "2026-05-11",
  "2026-05-18",
  "2026-05-25",
  "2026-06-01",
  "2026-06-08",
  "2026-06-15",
  "2026-06-22",
  "2026-06-29",
  "2026-07-06",
  "2026-07-13",
  "2026-07-20",
  "2026-07-27",
];

// utilisation per resource per week (0..130)
const utilisation: Record<string, number[]> = {
  P01: [60, 70, 80, 80, 85, 85, 85, 90, 90, 75, 70, 60, 55],
  P02: [100, 110, 115, 115, 110, 105, 105, 100, 95, 90, 90, 85, 80],
  P03: [120, 125, 125, 120, 105, 100, 90, 85, 80, 80, 75, 70, 65],
  P04: [90, 95, 100, 100, 95, 90, 85, 90, 85, 80, 70, 70, 65],
  P05: [100, 100, 105, 110, 105, 100, 100, 95, 90, 90, 85, 80, 75],
  P06: [70, 80, 90, 95, 95, 90, 85, 80, 80, 80, 75, 70, 60],
  P07: [55, 65, 80, 90, 95, 100, 100, 100, 95, 80, 70, 60, 40],
  P08: [70, 75, 80, 80, 80, 80, 75, 70, 65, 60, 55, 55, 50],
  P09: [55, 60, 65, 70, 70, 75, 75, 75, 70, 70, 65, 65, 60],
  P10: [60, 70, 80, 80, 75, 75, 70, 65, 65, 55, 50, 50, 45],
  P11: [40, 45, 45, 50, 50, 50, 55, 55, 60, 60, 60, 55, 55],
  P12: [70, 75, 80, 80, 80, 75, 75, 70, 70, 65, 60, 55, 50],
  P13: [85, 90, 90, 90, 85, 80, 75, 75, 70, 65, 60, 55, 50],
  P14: [65, 70, 80, 85, 90, 90, 90, 90, 80, 75, 70, 65, 55],
};

const risks: Risk[] = [
  {
    id: "R-401",
    project: "PRJ-2043",
    title: "ARM rev plan migration breaks legacy contracts",
    category: "Technical",
    prob: 4,
    impact: 5,
    score: 20,
    status: "High",
    owner: "P03",
    mitigation: "Run side-by-side recognition for one fiscal period",
    raised: "2026-03-12",
  },
  {
    id: "R-402",
    project: "PRJ-2041",
    title: "Data quality in customer master ",
    category: "Data",
    prob: 4,
    impact: 4,
    score: 16,
    status: "High",
    owner: "P02",
    mitigation: "Master data cleanse sprint scheduled (SPR-9/10)",
    raised: "2026-04-02",
  },
  {
    id: "R-403",
    project: "PRJ-2045",
    title: "UAT participant availability over Singapore holidays",
    category: "Schedule",
    prob: 3,
    impact: 4,
    score: 12,
    status: "Medium",
    owner: "P02",
    mitigation: "Coordinate alt resources with NTT SG team",
    raised: "2026-04-18",
  },
  {
    id: "R-404",
    project: "PRJ-2041",
    title: "Tax engine API latency degrades order entry",
    category: "Technical",
    prob: 3,
    impact: 4,
    score: 12,
    status: "Medium",
    owner: "P08",
    mitigation: "Add response cache + circuit-breaker fallback",
    raised: "2026-04-22",
  },
  {
    id: "R-405",
    project: "PRJ-2043",
    title: "Finance Owner key resource on extended leave",
    category: "Resource",
    prob: 4,
    impact: 3,
    score: 12,
    status: "Medium",
    owner: "P12",
    mitigation: "Deputy resource shadow for 2 weeks",
    raised: "2026-05-01",
  },
  {
    id: "R-406",
    project: "PRJ-2044",
    title: "Cross-subsidiary GL mapping ambiguity",
    category: "Functional",
    prob: 3,
    impact: 3,
    score: 9,
    status: "Medium",
    owner: "P14",
    mitigation: "Workshop with finance controllers scheduled wk 22",
    raised: "2026-04-30",
  },
  {
    id: "R-407",
    project: "PRJ-2048",
    title: "Mobile push notification platform deprecation",
    category: "Technical",
    prob: 2,
    impact: 3,
    score: 6,
    status: "Low",
    owner: "P04",
    mitigation: "Move to FCM v1 in next sprint",
    raised: "2026-04-12",
  },
  {
    id: "R-408",
    project: "PRJ-2049",
    title: "iOS App Store review timeline uncertain",
    category: "External",
    prob: 3,
    impact: 2,
    score: 6,
    status: "Low",
    owner: "P04",
    mitigation: "Plan TestFlight rollout 4 weeks ahead of GA",
    raised: "2026-04-25",
  },
  {
    id: "R-409",
    project: "PRJ-2047",
    title: "HMRC schema change in Q3 2026",
    category: "Regulatory",
    prob: 2,
    impact: 4,
    score: 8,
    status: "Medium",
    owner: "P12",
    mitigation: "Monitor consultation; flagged with policy lead",
    raised: "2026-04-09",
  },
];

const issues: Issue[] = [
  {
    id: "I-901",
    project: "PRJ-2041",
    title: "Saved search timeout on Customer Aging > 90 days",
    severity: "High",
    status: "Open",
    owner: "P04",
    raised: "2026-05-08",
  },
  {
    id: "I-902",
    project: "PRJ-2043",
    title: "Recognition pattern returns negative on credit memo",
    severity: "Critical",
    status: "Triage",
    owner: "P03",
    raised: "2026-05-12",
  },
  {
    id: "I-903",
    project: "PRJ-2045",
    title: "UAT Sandbox refreshed; lost test data set",
    severity: "Medium",
    status: "Resolved",
    owner: "P07",
    raised: "2026-05-02",
  },
  {
    id: "I-904",
    project: "PRJ-2041",
    title: "Approver list missing for invoice > $25k",
    severity: "High",
    status: "Open",
    owner: "P02",
    raised: "2026-05-13",
  },
  {
    id: "I-905",
    project: "PRJ-2048",
    title: "OAuth token rotation breaks portal SSO",
    severity: "High",
    status: "Open",
    owner: "P08",
    raised: "2026-05-09",
  },
  {
    id: "I-906",
    project: "PRJ-2044",
    title: "Intercompany elimination posting wrong sign",
    severity: "Critical",
    status: "Open",
    owner: "P14",
    raised: "2026-05-14",
  },
];

const changes: Change[] = [
  {
    id: "CR-2026-018",
    project: "PRJ-2041",
    title: "Add EU credit note suffix to invoice number",
    cost: 8400,
    days: 5,
    status: "Approved",
    requester: "P03",
    submitted: "2026-04-12",
  },
  {
    id: "CR-2026-019",
    project: "PRJ-2043",
    title: "Extend UAT by 2 weeks for ARM regression",
    cost: 32500,
    days: 14,
    status: "Under Review",
    requester: "P03",
    submitted: "2026-05-09",
  },
  {
    id: "CR-2026-020",
    project: "PRJ-2045",
    title: "Include APAC tax engine in cutover",
    cost: 18900,
    days: 7,
    status: "Approved",
    requester: "P02",
    submitted: "2026-04-30",
  },
  {
    id: "CR-2026-021",
    project: "PRJ-2041",
    title: "Reduce scope: deprecate legacy commission report",
    cost: -22000,
    days: -4,
    status: "Implemented",
    requester: "P02",
    submitted: "2026-03-22",
  },
  {
    id: "CR-2026-022",
    project: "PRJ-2048",
    title: "Add multi-language support to portal MVP",
    cost: 41200,
    days: 12,
    status: "Submitted",
    requester: "P09",
    submitted: "2026-05-12",
  },
  {
    id: "CR-2026-023",
    project: "PRJ-2047",
    title: "Add VAT MOSS reporting variants",
    cost: 14500,
    days: 6,
    status: "Approved",
    requester: "P12",
    submitted: "2026-04-21",
  },
  {
    id: "CR-2026-024",
    project: "PRJ-2044",
    title: "Defer France subsidiary to Wave 2",
    cost: -68000,
    days: -30,
    status: "Rejected",
    requester: "P14",
    submitted: "2026-04-18",
  },
];

const decisions: Decision[] = [
  {
    id: "D-201",
    project: "PRJ-2041",
    date: "2026-05-08",
    text: "Adopt SuiteScript 2.1 for all new UE/CS scripts; legacy 2.0 scripts to be refactored opportunistically.",
    owner: "P04",
    linked: ["T-3050"],
  },
  {
    id: "D-202",
    project: "PRJ-2043",
    date: "2026-05-04",
    text: "Phase Go-Live broken into two waves — Tier 1 customers first, then Tier 2 after 2 weeks of stability.",
    owner: "P03",
    linked: [],
  },
  {
    id: "D-203",
    project: "PRJ-2045",
    date: "2026-04-27",
    text: "UAT will be conducted in shared sandbox SB-APAC2; refresh schedule weekly Sundays 02:00 SGT.",
    owner: "P02",
    linked: [],
  },
  {
    id: "D-204",
    project: "PRJ-2041",
    date: "2026-04-15",
    text: "Customer hierarchy mapping owned by Finance; Engineering provides extract scripts.",
    owner: "P06",
    linked: ["T-3043"],
  },
];

const assumptions: Assumption[] = [
  {
    id: "A-101",
    project: "PRJ-2041",
    text: "Avalara connection remains rate-limited to 50 req/min during launch month",
    owner: "P08",
    valid: "2026-09-30",
  },
  {
    id: "A-102",
    project: "PRJ-2043",
    text: "No new GL accounts required for ARM cutover — existing chart sufficient",
    owner: "P03",
    valid: "2026-06-30",
  },
  {
    id: "A-103",
    project: "PRJ-2045",
    text: "Translation files for SG locale delivered by translation vendor by wk 24",
    owner: "P02",
    valid: "2026-06-15",
  },
];

// Budget breakdown for one project
const budgetLines: Record<string, BudgetLine[]> = {
  "PRJ-2041": [
    {
      id: "BL-1",
      cat: "Labour",
      planned: 420_000,
      committed: 18_000,
      actual: 312_800,
      ytd: 312_800,
    },
    {
      id: "BL-2",
      cat: "Vendor / Subcontractor",
      planned: 145_000,
      committed: 42_500,
      actual: 64_400,
      ytd: 64_400,
    },
    {
      id: "BL-3",
      cat: "Materials",
      planned: 35_000,
      committed: 8_000,
      actual: 12_800,
      ytd: 12_800,
    },
    {
      id: "BL-4",
      cat: "Overhead",
      planned: 80_000,
      committed: 20_000,
      actual: 31_900,
      ytd: 31_900,
    },
  ],
};

// Timesheet entries (PM approval queue)
const timesheets: Timesheet[] = [
  {
    id: "TS-7011",
    resource: "P05",
    week: "May 11 – May 17",
    project: "PRJ-2041",
    total: 41.5,
    billable: 36.0,
    status: "Pending",
    submitted: "2026-05-18",
  },
  {
    id: "TS-7012",
    resource: "P05",
    week: "May 4 – May 10",
    project: "PRJ-2041",
    total: 40.0,
    billable: 40.0,
    status: "Approved",
    submitted: "2026-05-11",
  },
  {
    id: "TS-7013",
    resource: "P06",
    week: "May 11 – May 17",
    project: "PRJ-2041",
    total: 38.0,
    billable: 30.5,
    status: "Pending",
    submitted: "2026-05-18",
  },
  {
    id: "TS-7014",
    resource: "P07",
    week: "May 11 – May 17",
    project: "PRJ-2041",
    total: 40.0,
    billable: 32.0,
    status: "Pending",
    submitted: "2026-05-19",
  },
  {
    id: "TS-7015",
    resource: "P10",
    week: "May 11 – May 17",
    project: "PRJ-2041",
    total: 37.5,
    billable: 24.0,
    status: "Rejected",
    submitted: "2026-05-18",
  },
  {
    id: "TS-7016",
    resource: "P03",
    week: "May 11 – May 17",
    project: "PRJ-2043",
    total: 42.0,
    billable: 40.0,
    status: "Pending",
    submitted: "2026-05-19",
  },
  {
    id: "TS-7017",
    resource: "P04",
    week: "May 11 – May 17",
    project: "PRJ-2049",
    total: 40.0,
    billable: 18.0,
    status: "Pending",
    submitted: "2026-05-19",
  },
  {
    id: "TS-7018",
    resource: "P08",
    week: "May 11 – May 17",
    project: "PRJ-2041",
    total: 40.0,
    billable: 35.0,
    status: "Approved",
    submitted: "2026-05-18",
  },
];

// Notes/activity for a project
const notes: Note[] = [
  {
    id: "N-901",
    project: "PRJ-2041",
    author: "P02",
    at: "2026-05-20T09:42:00",
    text: "Heads up @P05 — the new UE script needs a re-test against the deposit application. I’ll flag on standup.",
    kind: "note",
  },
  {
    id: "N-902",
    project: "PRJ-2041",
    author: "system",
    at: "2026-05-20T08:00:00",
    text: "Budget threshold passed: 75% consumed — alerted PM and Finance Owner.",
    kind: "system",
  },
  {
    id: "N-903",
    project: "PRJ-2041",
    author: "P03",
    at: "2026-05-19T17:12:00",
    text: "ARM revenue plan template signed off by Finance. Promoting to test.",
    kind: "note",
  },
  {
    id: "N-904",
    project: "PRJ-2041",
    author: "P04",
    at: "2026-05-19T14:25:00",
    text: "Resolved performance regression on the OTC saved search. Was a missing column index. PR #428 deployed.",
    kind: "note",
  },
  {
    id: "N-905",
    project: "PRJ-2041",
    author: "system",
    at: "2026-05-19T08:40:00",
    text: 'Phase Gate "Design → Build" approved by Portfolio Manager.',
    kind: "system",
  },
  {
    id: "N-906",
    project: "PRJ-2041",
    author: "P07",
    at: "2026-05-18T11:08:00",
    text: "UAT entry checklist v0.3 attached. @P02 — please review the gate questions before Thursday.",
    kind: "note",
  },
];

// Templates
const templates: Template[] = [
  {
    id: "TPL-01",
    name: "NetSuite Implementation — Standard",
    phases: 6,
    tasks: 184,
    owner: "P01",
    updated: "2026-04-22",
  },
  {
    id: "TPL-02",
    name: "OTC Wave Migration",
    phases: 5,
    tasks: 142,
    owner: "P02",
    updated: "2026-05-02",
  },
  {
    id: "TPL-03",
    name: "P2P Migration",
    phases: 5,
    tasks: 128,
    owner: "P06",
    updated: "2026-04-29",
  },
  {
    id: "TPL-04",
    name: "ARM Implementation",
    phases: 4,
    tasks: 86,
    owner: "P03",
    updated: "2026-04-15",
  },
  {
    id: "TPL-05",
    name: "Subsidiary Roll-out — APAC",
    phases: 6,
    tasks: 160,
    owner: "P02",
    updated: "2026-04-30",
  },
  {
    id: "TPL-06",
    name: "Discovery Only",
    phases: 2,
    tasks: 28,
    owner: "P01",
    updated: "2026-03-10",
  },
];

export const PPMData = {
  subsidiaries,
  people,
  portfolios,
  programmes,
  projects,
  phases,
  milestones,
  taskColumns,
  tasks,
  sprints,
  weeks,
  utilisation,
  risks,
  issues,
  changes,
  decisions,
  assumptions,
  budgetLines,
  timesheets,
  notes,
  templates,
};

export type PPMDataShape = typeof PPMData;
