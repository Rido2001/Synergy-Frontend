// Governance records of the demo world: risks, issues, change requests, project files, the activity
// log, closure requests and lessons learned.
import { TODAY, addDays } from "../clock";
import { between, pick } from "../rng";
import { STATUS, type Project, type Task, type Allocation } from "./projects";

export type RiskStatus = "Open" | "Monitoring" | "Closed" | "Occured";
export type IssueStatus = "Open" | "In Progress" | "Resolved" | "Closed";
export type Severity = "Critical" | "High" | "Medium" | "Low";

export interface Risk {
  id: string;
  ref: string;
  projectId: string;
  categoryId: string;
  description: string;
  likelihood: number;
  impact: number;
  status: RiskStatus;
  ownerId: string;
  raisedById: string;
  raised: string;
  mitigation: string;
  contingency: string;
  comments: string;
  inactive: boolean;
}

export interface Issue {
  id: string;
  ref: string;
  projectId: string;
  linkedRiskId: string;
  categoryId: string;
  description: string;
  severity: Severity;
  status: IssueStatus;
  escalated: boolean;
  ownerId: string;
  raisedById: string;
  raised: string;
  target: string;
  resolved: string;
  businessImpact: string;
  resolutionPlan: string;
  comments: string;
}

export type CrStatus = "draft" | "pendingAM" | "pendingSD" | "approved" | "rejected";

export interface CrHistory {
  date: string;
  approverId: string;
  role: "Account Manager" | "Sales Director" | "Project Manager";
  status: "Submitted" | "Approved" | "Rejected" | "Resubmitted";
  notes: string;
}

export interface ChangeRequest {
  id: string;
  ref: string;
  projectId: string;
  title: string;
  description: string;
  impact: { scope: string; schedule: string; cost: string; quality: string };
  status: CrStatus;
  raisedById: string;
  raisedOn: string;
  history: CrHistory[];
  attachments: { id: string; name: string }[];
}

export interface ProjectFile {
  id: string;
  projectId: string;
  name: string;
  category: string;
  uploadedById: string;
  uploaded: string;
  /** From the source opportunity: listed, not removable. */
  opportunity?: boolean;
}

export type ActivityType = "project" | "task" | "allocation" | "risk" | "issue" | "change_request" | "file" | "closure";

export interface ActivityEntry {
  id: string;
  projectId: string;
  date: string;
  /** Null for NetSuite / automated changes. */
  actorId: string | null;
  source: "portal" | "netsuite" | "automated";
  recordType: ActivityType;
  action: "create" | "update" | "delete";
  recordName: string;
  changes: { field: string; from: string; to: string }[];
}

export interface Lessons {
  classificationId: string;
  wentWell: string;
  improve: string;
  recommendation: string;
}

export interface Closure {
  projectId: string;
  type: "closure" | "conditional" | "extension";
  status: "pending" | "approved" | "rejected";
  submittedOn: string;
  submittedById: string;
  /** Grace period / extension in months (conditional and extension requests). */
  months?: number;
  reason: string;
  /** Checks flagged at submission: taskAndMilestones · billing · collection · timesheetsAndExpenses. */
  flagged: string[];
  decidedOn?: string;
  decidedById?: string;
  remarks?: string;
  /** Grace period end, for conditionally closed projects. */
  expiry?: string;
  extensions: number;
  signedDocId?: string;
  lessons?: Lessons;
}

// ---- Risks ----

const RISK_LIBRARY: [string, string, string, string][] = [
  // [category, description, mitigation, contingency]
  ["1", "Integration with the client's legacy system may need more custom work than estimated.", "Run a technical spike on the riskiest interface first.", "Phase the interface into a later release."],
  ["2", "A key specialist is shared with another project in the same weeks.", "Agree a booking plan with the department leader.", "Bring in a subcontractor for the overlap."],
  ["8", "Client sign-offs are slower than the plan assumes.", "Agree sign-off dates in the steering committee.", "Escalate to the client sponsor after 5 working days."],
  ["6", "Third-party licences or hardware arrive late.", "Order at contract signature; track weekly with the vendor.", "Use the vendor's trial tenant for build and test."],
  ["3", "Testing window is compressed by the fixed go-live date.", "Start test preparation during build.", "Move low-priority scenarios to hypercare."],
  ["5", "Requirements keep growing after design sign-off.", "Route every new requirement through a change request.", "Defer extras to phase 2."],
  ["7", "New regulatory guidance may change the scope.", "Review the guidance with the client's compliance team.", "Add a change request once the impact is known."],
  ["4", "Exchange-rate changes raise the cost of resold licences.", "Fix the purchase price with the distributor.", "Absorb up to 3% from contingency."],
];

const RISK_STATUSES: RiskStatus[] = ["Open", "Open", "Monitoring", "Open", "Closed", "Monitoring"];

export function buildRisks(projects: Project[], allocations: Allocation[]): Risk[] {
  const out: Risk[] = [];
  let seq = 100;
  const add = (r: Omit<Risk, "id" | "ref" | "inactive" | "comments"> & Partial<Risk>) => {
    seq += 1;
    out.push({ id: String(4000 + seq), ref: `RSK-0${seq}`, inactive: false, comments: "", ...r });
  };
  // The showcase project, written by hand.
  add({ projectId: "201", categoryId: "1", description: "The bank's legacy core system may not support real-time posting, forcing a batch design.", likelihood: 4, impact: 4, status: "Open", ownerId: "1024", raisedById: "1004", raised: "2026-04-12", mitigation: "Prototype the posting API with the bank's integration team by 1 December.", contingency: "Fall back to 15-minute batch posting for go-live." });
  add({ projectId: "201", categoryId: "2", description: "The business analyst is shared with the Claims Platform project during UAT preparation.", likelihood: 3, impact: 3, status: "Monitoring", ownerId: "1004", raisedById: "1004", raised: "2026-06-03", mitigation: "Weekly booking review with the ERP department leader.", contingency: "Second analyst from the Data & Analytics team." });
  add({ projectId: "201", categoryId: "8", description: "The bank's data owners are slow to approve the vendor master cleansing.", likelihood: 4, impact: 3, status: "Open", ownerId: "1006", raisedById: "1005", raised: "2026-10-27", mitigation: "Account manager to agree a sign-off date with the bank's COO office.", contingency: "Load the cleansed customer master first and the vendor master after go-live." });
  add({ projectId: "201", categoryId: "7", description: "The central bank's audit window in January may freeze production changes.", likelihood: 2, impact: 5, status: "Open", ownerId: "1007", raisedById: "1004", raised: "2026-09-14", mitigation: "Confirm the freeze dates with the bank's compliance office.", contingency: "Move the go-live cutover to the first weekend of February." });
  add({ projectId: "201", categoryId: "6", description: "Licence delivery from the distributor was delayed.", likelihood: 2, impact: 2, status: "Closed", ownerId: "1004", raisedById: "1004", raised: "2026-03-18", mitigation: "Licences ordered at contract signature.", contingency: "Use the trial tenant for configuration." });
  add({ projectId: "206", categoryId: "8", description: "Commercial terms for migration wave 3 are not signed yet.", likelihood: 3, impact: 4, status: "Open", ownerId: "1008", raisedById: "1011", raised: "2026-10-05", mitigation: "Sales director to close the wave 3 amendment by month end.", contingency: "Pause wave 3 planning; keep the team on wave 2." });
  add({ projectId: "210", categoryId: "3", description: "Source systems change during the build, so pipelines must be reworked.", likelihood: 5, impact: 3, status: "Occured", ownerId: "1012", raisedById: "1012", raised: "2026-05-20", mitigation: "Freeze source schemas with the bank's IT team.", contingency: "Extra data engineer from December." });

  // Two or three more per active project, from the library.
  for (const p of projects) {
    if (p.template === "presales" || p.template === "internal" || p.statusId === STATUS.PENDING || p.statusId === STATUS.AWARDED) continue;
    const count = p.id === "201" ? 0 : 2 + Math.floor(between(`${p.id}-nrisk`, 0, 2));
    const team = allocations.filter((a) => a.projectId === p.id && a.resourceType === "1").map((a) => a.resourceId);
    for (let i = 0; i < count; i += 1) {
      const [categoryId, description, mitigation, contingency] = RISK_LIBRARY[(Number(p.id) * 3 + i * 5) % RISK_LIBRARY.length];
      const closedProject = [1, 23].includes(p.statusId);
      add({
        projectId: p.id,
        categoryId,
        description,
        likelihood: 1 + Math.floor(between(`${p.id}-${i}-l`, 0, 5)),
        impact: 1 + Math.floor(between(`${p.id}-${i}-i`, 0, 5)),
        status: closedProject ? "Closed" : pick(`${p.id}-${i}-st`, RISK_STATUSES),
        ownerId: i === 0 ? p.pmId : pick(`${p.id}-${i}-own`, team.length ? team : [p.pmId]),
        raisedById: p.pmId,
        raised: addDays(p.start, 10 + i * 25),
        mitigation,
        contingency,
      });
    }
  }
  // A department leader and the sales director own a few, so their owner-only registers aren't empty.
  const r = out.find((x) => x.projectId === "214" && x.status !== "Closed");
  if (r) r.ownerId = "1020";
  return out;
}

// ---- Issues ----

export function buildIssues(): Issue[] {
  const out: Issue[] = [];
  let seq = 200;
  const add = (i: Omit<Issue, "id" | "ref" | "comments" | "resolved" | "linkedRiskId"> & Partial<Issue>) => {
    seq += 1;
    out.push({ id: String(5000 + seq), ref: `ISS-0${seq}`, comments: "", resolved: "", linkedRiskId: "", ...i });
  };
  add({ projectId: "201", categoryId: "1", description: "Vendor master data has 1,240 duplicate records, blocking trial load 3.", severity: "High", status: "In Progress", escalated: false, ownerId: "1025", raisedById: "1005", raised: "2026-11-02", target: "2026-11-20", businessImpact: "Delays the final migration rehearsal by one week.", resolutionPlan: "Run the de-duplication rules agreed with the bank; manual review of 180 edge cases." });
  add({ projectId: "201", categoryId: "1", description: "The test environment was unavailable for 3 days after the bank's network change.", severity: "Critical", status: "Open", escalated: true, ownerId: "1004", raisedById: "1022", raised: "2026-11-08", target: "2026-11-12", businessImpact: "UAT cannot start until the environment is stable; the go-live date is at risk.", resolutionPlan: "Bank IT to restore the firewall rules; daily environment health check." });
  add({ projectId: "201", categoryId: "5", description: "The payroll interface specification changed after design sign-off.", severity: "Medium", status: "Resolved", escalated: false, ownerId: "1024", raisedById: "1004", raised: "2026-09-21", target: "2026-10-30", resolved: "2026-10-29", businessImpact: "Two days of rework on the interface mapping.", resolutionPlan: "Updated mapping agreed and signed by the client." });
  add({ projectId: "210", categoryId: "3", description: "Two source systems changed their schemas mid-build; 14 pipelines need rework.", severity: "Critical", status: "In Progress", escalated: true, ownerId: "1012", raisedById: "1029", raised: "2026-10-12", target: "2026-11-15", businessImpact: "Dashboards milestone slips by 8 weeks; revenue recognition is behind plan.", resolutionPlan: "Schema freeze agreed; extra engineer from December." });
  add({ projectId: "214", categoryId: "6", description: "SIEM vendor support tickets are taking more than 5 days to answer.", severity: "High", status: "Open", escalated: true, ownerId: "1013", raisedById: "1032", raised: "2026-10-20", target: "2026-11-05", businessImpact: "Log source onboarding is stalled for 3 critical systems.", resolutionPlan: "Escalated to the vendor's regional manager." });
  add({ projectId: "218", categoryId: "1", description: "App store review rejected the iOS build over a privacy label.", severity: "High", status: "In Progress", escalated: false, ownerId: "1036", raisedById: "1036", raised: "2026-11-09", target: "2026-11-23", businessImpact: "The pilot launch slips by up to two weeks.", resolutionPlan: "Update the privacy manifest and resubmit." });
  add({ projectId: "206", categoryId: "2", description: "The client's network team is unavailable for wave 2 cutover weekends.", severity: "Medium", status: "Open", escalated: false, ownerId: "1011", raisedById: "1026", raised: "2026-11-01", target: "2026-11-26", businessImpact: "Cutover moves to a weekday maintenance window.", resolutionPlan: "Agree an on-call rota with the client." });
  add({ projectId: "202", categoryId: "8", description: "Claims SMEs are not attending the testing sessions.", severity: "Low", status: "Open", escalated: false, ownerId: "1023", raisedById: "1005", raised: "2026-11-10", target: "2026-11-30", businessImpact: "Some test scenarios lack business sign-off.", resolutionPlan: "PM to raise attendance at the steering meeting." });
  add({ projectId: "203", categoryId: "4", description: "Data cleansing needed 30% more effort than estimated.", severity: "High", status: "Closed", escalated: false, ownerId: "1004", raisedById: "1022", raised: "2026-08-02", target: "2026-09-30", resolved: "2026-09-28", businessImpact: "Project over budget by about SAR 40,000.", resolutionPlan: "Change request CR-0024 raised for the extra effort." });
  add({ projectId: "201", categoryId: "2", description: "Two ERP consultants are needed on UAT support and the Claims project in the same weeks.", severity: "Medium", status: "Open", escalated: false, ownerId: "1007", raisedById: "1004", raised: "2026-11-11", target: "2026-11-24", businessImpact: "UAT support could be thin in the first week of December.", resolutionPlan: "Department leader to rebalance bookings across the ERP team." });
  add({ projectId: "206", categoryId: "8", description: "The client's procurement team has not issued the PO for migration wave 3.", severity: "High", status: "In Progress", escalated: true, ownerId: "1008", raisedById: "1011", raised: "2026-11-05", target: "2026-11-19", businessImpact: "Wave 3 can't be scheduled until the PO arrives.", resolutionPlan: "Sales director to meet the client's procurement head this week." });
  add({ projectId: "215", categoryId: "8", description: "Client's HR feed is missing leaver dates for 300 users.", severity: "Medium", status: "Open", escalated: false, ownerId: "1033", raisedById: "1033", raised: "2026-11-04", target: "2026-11-25", businessImpact: "Automated de-provisioning can't be tested.", resolutionPlan: "Client HR to supply the missing dates." });
  return out;
}

// ---- Change requests ----

const cr = (
  id: string, ref: string, projectId: string, title: string, description: string,
  impact: ChangeRequest["impact"], status: CrStatus, raisedById: string, raisedOn: string, history: CrHistory[],
): ChangeRequest => ({ id, ref, projectId, title, description, impact, status, raisedById, raisedOn, history, attachments: [{ id: `f-${id}`, name: `${ref} impact assessment.pdf` }] });

export function buildChangeRequests(): ChangeRequest[] {
  return [
    cr("6012", "CR-0012", "201", "Add Arabic invoice templates", "The bank needs bilingual invoice and statement templates for its corporate customers.",
      { scope: "4 new templates", schedule: "+5 working days in build", cost: "SAR 85,000", quality: "No impact" }, "approved", "1004", "2026-07-08",
      [{ date: "2026-07-08", approverId: "1004", role: "Project Manager", status: "Submitted", notes: "" }, { date: "2026-07-14", approverId: "1006", role: "Account Manager", status: "Approved", notes: "Client confirmed the budget." }, { date: "2026-07-20", approverId: "1008", role: "Sales Director", status: "Approved", notes: "Approved." }]),
    cr("6015", "CR-0015", "201", "Additional branch reporting pack", "Twelve extra branch-level reports requested by the bank's retail division.",
      { scope: "12 reports", schedule: "+8 working days", cost: "SAR 140,000", quality: "No impact" }, "pendingSD", "1004", "2026-11-03",
      [{ date: "2026-11-03", approverId: "1004", role: "Project Manager", status: "Submitted", notes: "" }, { date: "2026-11-08", approverId: "1006", role: "Account Manager", status: "Approved", notes: "Commercials agreed with the client's retail head." }]),
    cr("6016", "CR-0016", "201", "Extend hypercare by 4 weeks", "The bank asks for four more weeks of hypercare to cover the first quarter-end close.",
      { scope: "Hypercare +4 weeks", schedule: "Project end +4 weeks", cost: "SAR 96,000", quality: "Better support at quarter end" }, "pendingAM", "1004", "2026-11-14",
      [{ date: "2026-11-14", approverId: "1004", role: "Project Manager", status: "Submitted", notes: "" }]),
    cr("6017", "CR-0017", "201", "Mobile approvals for purchase requisitions", "Approvers want to approve requisitions from their phones.",
      { scope: "Mobile approval flow", schedule: "To be assessed", cost: "To be assessed", quality: "" }, "draft", "1004", "2026-11-16", []),
    cr("6019", "CR-0019", "202", "Integrate fraud-check service", "Call the client's fraud-scoring service at claim registration.",
      { scope: "1 new integration", schedule: "+10 working days", cost: "SAR 120,000", quality: "Higher fraud detection" }, "rejected", "1004", "2026-10-14",
      [{ date: "2026-10-14", approverId: "1004", role: "Project Manager", status: "Submitted", notes: "" }, { date: "2026-10-21", approverId: "1006", role: "Account Manager", status: "Rejected", notes: "Out of scope for phase 1 - propose it in the phase 2 opportunity." }]),
    cr("6024", "CR-0024", "203", "Additional data-cleansing effort", "Recover the extra cleansing effort for the legacy finance data.",
      { scope: "Data cleansing +30%", schedule: "No impact", cost: "SAR 120,000", quality: "Cleaner opening balances" }, "pendingSD", "1004", "2026-10-26",
      [{ date: "2026-10-26", approverId: "1004", role: "Project Manager", status: "Submitted", notes: "" }, { date: "2026-11-02", approverId: "1006", role: "Account Manager", status: "Approved", notes: "Client accepted 50% of the cost; see the attached email." }]),
    cr("6020", "CR-0020", "206", "Add the DR site to migration wave 3", "Include the disaster-recovery site in the last migration wave.",
      { scope: "+18 servers", schedule: "+3 weeks for wave 3", cost: "SAR 310,000", quality: "Full DR coverage" }, "pendingAM", "1011", "2026-11-11",
      [{ date: "2026-11-11", approverId: "1011", role: "Project Manager", status: "Submitted", notes: "" }]),
    cr("6021", "CR-0021", "214", "Extend log retention to 12 months", "The regulator now expects 12 months of searchable security logs.",
      { scope: "Storage and archive tier", schedule: "+2 weeks", cost: "SAR 175,000", quality: "Regulatory compliance" }, "pendingSD", "1013", "2026-10-28",
      [{ date: "2026-10-28", approverId: "1013", role: "Project Manager", status: "Submitted", notes: "" }, { date: "2026-11-04", approverId: "1015", role: "Account Manager", status: "Approved", notes: "Client PO expected next week." }]),
    cr("6022", "CR-0022", "215", "Privileged access management module", "Add vaulting and session recording for 120 privileged accounts.",
      { scope: "New PAM module", schedule: "+6 weeks", cost: "SAR 260,000", quality: "Closes 2 audit findings" }, "pendingAM", "1013", "2026-11-12",
      [{ date: "2026-11-12", approverId: "1013", role: "Project Manager", status: "Submitted", notes: "" }]),
    cr("6018", "CR-0018", "210", "Add a finance data mart", "Finance reporting layer on top of the warehouse.",
      { scope: "1 data mart, 6 reports", schedule: "+4 weeks", cost: "SAR 180,000", quality: "No impact" }, "approved", "1012", "2026-06-15",
      [{ date: "2026-06-15", approverId: "1012", role: "Project Manager", status: "Submitted", notes: "" }, { date: "2026-06-18", approverId: "1006", role: "Account Manager", status: "Approved", notes: "" }, { date: "2026-06-24", approverId: "1008", role: "Sales Director", status: "Approved", notes: "" }]),
    cr("6023", "CR-0023", "218", "Arabic language support in the mobile app", "Full right-to-left Arabic version of the patient app.",
      { scope: "RTL layouts, translations", schedule: "+3 weeks", cost: "SAR 150,000", quality: "Accessibility for all patients" }, "approved", "1014", "2026-05-10",
      [{ date: "2026-05-10", approverId: "1014", role: "Project Manager", status: "Submitted", notes: "" }, { date: "2026-05-13", approverId: "1016", role: "Account Manager", status: "Approved", notes: "" }, { date: "2026-05-19", approverId: "1008", role: "Sales Director", status: "Approved", notes: "" }]),
    cr("6025", "CR-0025", "219", "Online payment gateway", "Let citizens pay municipal fees inside the portal.",
      { scope: "Payment gateway integration", schedule: "+4 weeks", cost: "SAR 210,000", quality: "No impact" }, "pendingAM", "1014", "2026-11-13",
      [{ date: "2026-11-13", approverId: "1014", role: "Project Manager", status: "Submitted", notes: "" }]),
  ];
}

// ---- Files ----

export function buildFiles(projects: Project[]): ProjectFile[] {
  const out: ProjectFile[] = [];
  let seq = 7000;
  const add = (f: Omit<ProjectFile, "id">) => {
    seq += 1;
    out.push({ id: String(seq), ...f });
  };
  for (const p of projects) {
    if (p.customerId) {
      add({ projectId: p.id, name: "Technical Proposal.pdf", category: "Opportunity", uploadedById: p.amId || p.pmId, uploaded: addDays(p.created, -20), opportunity: true });
      add({ projectId: p.id, name: "Commercial Proposal.pdf", category: "Opportunity", uploadedById: p.amId || p.pmId, uploaded: addDays(p.created, -18), opportunity: true });
    }
    if (p.start > TODAY) continue;
    add({ projectId: p.id, name: "Signed Contract.pdf", category: "Contract", uploadedById: p.pmId, uploaded: addDays(p.created, 4) });
    add({ projectId: p.id, name: "Project Plan.xlsx", category: "Project Plan", uploadedById: p.pmId, uploaded: addDays(p.start, 6) });
  }
  const p201 = [
    ["Delivery Note - Design Sign-off.pdf", "Delivery Note", "2026-06-24"],
    ["Acceptance Certificate - Design.pdf", "Acceptance Certificate", "2026-06-25"],
    ["Progress Report - October 2026.docx", "Progress Report", "2026-11-02"],
    ["Steering Committee Minutes - 3 Nov.docx", "Meeting Minutes", "2026-11-04"],
    ["Customer Timesheet - October.pdf", "Proof of Delivery", "2026-11-05"],
  ];
  p201.forEach(([name, category, uploaded]) => add({ projectId: "201", name, category, uploadedById: "1004", uploaded }));
  for (const id of ["209", "216", "222", "205", "221", "213", "217", "204"]) {
    const p = projects.find((x) => x.id === id);
    if (p) add({ projectId: id, name: "Project Closure Report - signed.pdf", category: "Signed Closure Report", uploadedById: p.pmId, uploaded: addDays(p.end, 10) });
  }
  return out;
}

// ---- Activity log ----

export function buildActivity(projects: Project[], tasks: Task[], risks: Risk[], issues: Issue[], crs: ChangeRequest[], files: ProjectFile[]): ActivityEntry[] {
  const out: ActivityEntry[] = [];
  let seq = 0;
  const add = (e: Omit<ActivityEntry, "id">) => {
    seq += 1;
    out.push({ id: String(seq), ...e });
  };
  for (const p of projects) {
    const quietAfter = p.stale ? "2026-10-29" : TODAY;
    add({ projectId: p.id, date: p.created, actorId: null, source: "netsuite", recordType: "project", action: "create", recordName: `${p.ref} ${p.name}`, changes: [] });
    for (const t of tasks.filter((x) => x.projectId === p.id && x.kind !== "summary")) {
      if (t.status === "COMPLETE" && t.actualEnd && t.actualEnd <= quietAfter) {
        add({ projectId: p.id, date: t.actualEnd, actorId: p.pmId, source: "portal", recordType: "task", action: "update", recordName: t.name, changes: [{ field: "Status", from: "In Progress", to: "Completed" }, { field: "% complete", from: "90%", to: "100%" }] });
      } else if (t.status === "PROGRESS" && t.start <= quietAfter) {
        add({ projectId: p.id, date: t.start, actorId: p.pmId, source: "portal", recordType: "task", action: "update", recordName: t.name, changes: [{ field: "Status", from: "Not Started", to: "In Progress" }] });
      }
    }
    for (const r of risks.filter((x) => x.projectId === p.id && x.raised <= quietAfter)) {
      add({ projectId: p.id, date: r.raised, actorId: r.raisedById, source: "portal", recordType: "risk", action: "create", recordName: `${r.ref} ${r.description.slice(0, 48)}…`, changes: [] });
    }
    for (const i of issues.filter((x) => x.projectId === p.id && x.raised <= quietAfter)) {
      add({ projectId: p.id, date: i.raised, actorId: i.raisedById, source: "portal", recordType: "issue", action: "create", recordName: `${i.ref} ${i.description.slice(0, 48)}…`, changes: [] });
      if (i.escalated) add({ projectId: p.id, date: addDays(i.raised, 2), actorId: p.pmId, source: "portal", recordType: "issue", action: "update", recordName: i.ref, changes: [{ field: "Escalated", from: "No", to: "Yes" }] });
    }
    for (const c of crs.filter((x) => x.projectId === p.id)) {
      for (const h of c.history) {
        add({ projectId: p.id, date: h.date, actorId: h.approverId, source: "portal", recordType: "change_request", action: h.status === "Submitted" ? "create" : "update", recordName: `${c.ref} ${c.title}`, changes: h.status === "Submitted" ? [] : [{ field: "Status", from: `Pending Approval - ${h.role}`, to: h.status }] });
      }
    }
    for (const f of files.filter((x) => x.projectId === p.id && !x.opportunity && x.uploaded <= quietAfter)) {
      add({ projectId: p.id, date: f.uploaded, actorId: f.uploadedById, source: "portal", recordType: "file", action: "create", recordName: f.name, changes: [{ field: "Category", from: "", to: f.category }] });
    }
  }
  add({ projectId: "201", date: "2026-11-15", actorId: null, source: "automated", recordType: "allocation", action: "update", recordName: "Priya Menon - User acceptance testing", changes: [{ field: "Allocated hours", from: "160", to: "176" }] });
  add({ projectId: "201", date: "2026-11-17", actorId: "1004", source: "portal", recordType: "project", action: "update", recordName: "PRJ-1041 Core Banking ERP Rollout", changes: [{ field: "Projected end date", from: "11/02/2027", to: "25/02/2027" }] });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

// ---- Closure requests and lessons ----

export function buildClosures(): Closure[] {
  return [
    {
      projectId: "213", type: "closure", status: "pending", submittedOn: "2026-11-12", submittedById: "1012",
      reason: "All dashboards accepted. The final invoice was issued on 5 November and payment is expected in December.",
      flagged: ["collection"], extensions: 0,
      lessons: { classificationId: "1", wentWell: "Early prototype dashboards got users engaged.", improve: "Data access requests took six weeks.", recommendation: "Request source-system access during contracting." },
    },
    {
      projectId: "217", type: "conditional", status: "pending", submittedOn: "2026-11-10", submittedById: "1013", months: 6,
      reason: "The client's QSA audit is booked for March 2027; two remediation items sit with the client.",
      flagged: [], extensions: 0,
      lessons: { classificationId: "6", wentWell: "Weekly evidence reviews kept the audit file complete.", improve: "Client owners for remediation items were named late.", recommendation: "Name an owner for every control in the kick-off." },
    },
    {
      projectId: "204", type: "closure", status: "rejected", submittedOn: "2026-10-20", submittedById: "1004", decidedOn: "2026-10-27", decidedById: "1002",
      reason: "Portal live since September; client accepted the handover.", flagged: ["collection"], extensions: 0,
      remarks: "The signed closure report is missing the client's stamp, and the last invoice is still unpaid. Please re-upload the report and resubmit.",
      lessons: { classificationId: "3", wentWell: "Reusable supplier-onboarding flow.", improve: "Integration testing started late.", recommendation: "Plan integration test data in the design phase." },
    },
    {
      projectId: "205", type: "conditional", status: "approved", submittedOn: "2026-06-08", submittedById: "1004", months: 6, decidedOn: "2026-06-12", decidedById: "1002",
      reason: "The payroll parallel run continues until December.", flagged: [], expiry: "2026-12-12", extensions: 0,
      lessons: { classificationId: "1", wentWell: "Self-service adoption reached 85% in the first month.", improve: "Payroll parallel run was planned too short.", recommendation: "Plan at least three payroll cycles in parallel." },
    },
    {
      projectId: "221", type: "conditional", status: "approved", submittedOn: "2026-09-10", submittedById: "1014", months: 6, decidedOn: "2026-09-15", decidedById: "1002",
      reason: "Accessibility certification by the client's auditor is due in Q1.", flagged: [], expiry: "2027-03-15", extensions: 0,
      lessons: { classificationId: "2", wentWell: "Fortnightly demos kept stakeholders aligned.", improve: "Content migration was underestimated.", recommendation: "Size content work separately from development." },
    },
    {
      projectId: "209", type: "closure", status: "approved", submittedOn: "2026-07-12", submittedById: "1011", decidedOn: "2026-07-14", decidedById: "1002",
      reason: "All sites cut over; client acceptance received.", flagged: [], extensions: 0,
      lessons: { classificationId: "4", wentWell: "Pre-staged hardware cut site downtime to 2 hours.", improve: "Switch delivery slipped two weeks.", recommendation: "Order network hardware at contract signature." },
    },
    {
      projectId: "216", type: "closure", status: "approved", submittedOn: "2026-04-14", submittedById: "1013", decidedOn: "2026-04-15", decidedById: "1002",
      reason: "Assessment report accepted.", flagged: [], extensions: 0,
      lessons: { classificationId: "3", wentWell: "Automated scanning covered 100% of assets.", improve: "Interview scheduling took too long.", recommendation: "Book interviews in the kick-off meeting." },
    },
    {
      projectId: "222", type: "closure", status: "approved", submittedOn: "2026-05-18", submittedById: "1014", decidedOn: "2026-05-19", decidedById: "1002",
      reason: "WCAG 2.2 AA audit passed.", flagged: [], extensions: 0,
      lessons: { classificationId: "3", wentWell: "Design tokens made fixes fast.", improve: "Third-party widgets failed the audit.", recommendation: "Check third-party components for accessibility up front." },
    },
  ];
}
