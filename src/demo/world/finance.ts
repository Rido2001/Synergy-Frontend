// Money in the demo world: monthly revenue and cost per project (the GL), sales orders with billing
// schedules, invoices and payments, purchase orders, purchase / invoice requests and expense reports.
import { TODAY, addDays, countWorkingDays, firstOfMonth, lastOfMonth, maxIso, minIso, monthKey, monthsBetween } from "../clock";
import { between } from "../rng";
import type { Ref } from "./base";
import { STATUS, type Project, type Task } from "./projects";

export interface ProjectMonth {
  projectId: string;
  /** "2026-03". */
  month: string;
  /** WBS revenue phased by working days (only the elapsed part of the current month). */
  plan: number;
  /** GL income tagged to the project. */
  revenue: number;
  /** GL cost of sales tagged to the project (third-party cost). */
  cogs: number;
}

export interface BillingSplit {
  id: string;
  /** "Split N of M". */
  n: number;
  of: number;
  date: string;
  pct: number;
  amount: number;
  status: "Open" | "Requested" | "Invoiced";
  invoiceId?: string;
  requestId?: string;
  /** Milestone the split bills on ("Advance payment" for the first). */
  schedule: string;
}

export interface SoLine {
  id: string;
  line: number;
  item: Ref;
  description: string;
  activityCodeId: string;
  qty: number;
  rate: number;
  amount: number;
  /** Resold third-party items: purchase requests can be raised against them. */
  vendorId?: string;
  agent: boolean;
  departmentId: string;
  splits: BillingSplit[];
}

export interface SalesOrder {
  id: string;
  ref: string;
  projectId: string;
  customerId: string;
  date: string;
  lines: SoLine[];
}

export interface Invoice {
  id: string;
  ref: string;
  projectId: string;
  customerId: string;
  soId: string;
  date: string;
  dueDate: string;
  /** Net of VAT. */
  amount: number;
  tax: number;
  /** Amount received (gross). */
  paid: number;
  paidOn?: string;
}

export interface PurchaseOrder {
  id: string;
  ref: string;
  projectId: string;
  vendorId: string;
  date: string;
  amount: number;
  billed: number;
  description: string;
}

export interface PurchaseRequest {
  id: string;
  ref: string;
  projectId: string;
  date: string;
  comment: string;
  amount: number;
  status: "Pending" | "Completed";
  createdById: string;
  lastModified: string;
  lines: { soLineId: string; qty: number; rate: number; amount: number }[];
}

export interface InvoiceRequest {
  id: string;
  ref: string;
  projectId: string;
  soId: string;
  date: string;
  comment: string;
  splitIds: string[];
  requestedById: string;
}

export interface ExpenseLine {
  id: string;
  categoryId: string;
  departmentId: string;
  amount: number;
  memo: string;
}

export interface ExpenseReport {
  id: string;
  ref: string;
  employeeId: string;
  projectId: string;
  date: string;
  currency: string;
  purpose: string;
  /** 1 Pending Approval · 2 Approved · 3 Rejected (APPROVAL_STATUSES). */
  statusId: 1 | 2 | 3;
  rejectReason: string;
  lines: ExpenseLine[];
  attachments: Ref[];
  approverId?: string;
  decidedOn?: string;
}

export const VAT = 0.15;

/** Plan per month: contract phased evenly over the working days of [start, end]. */
export function planByMonth(p: Project, upTo: string = TODAY): Map<string, number> {
  const out = new Map<string, number>();
  if (!p.contract) return out;
  const total = countWorkingDays(p.start, p.end);
  for (const mk of monthsBetween(monthKey(p.start), monthKey(minIso(p.end, upTo)))) {
    const from = maxIso(p.start, firstOfMonth(mk));
    const to = minIso(minIso(p.end, lastOfMonth(mk)), upTo);
    out.set(mk, (p.contract * countWorkingDays(from, to)) / total);
  }
  return out;
}

export function buildProjectMonths(projects: Project[]): ProjectMonth[] {
  const out: ProjectMonth[] = [];
  for (const p of projects) {
    if (p.start > TODAY) continue;
    const plan = planByMonth(p);
    const months = [...plan.keys()];
    const finished = p.end < TODAY || p.statusId === STATUS.CLOSED;
    const planTotal = [...plan.values()].reduce((s, v) => s + v, 0);
    const revenueTarget = p.contract ? (finished ? p.contract : planTotal * p.perf) : 0;
    const costTarget = p.budget * p.consumed;
    const noise = months.map((m) => between(`${p.id}-${m}-rev`, 0.82, 1.18));
    const costNoise = months.map((m) => between(`${p.id}-${m}-cost`, 0.7, 1.3));
    const weights = months.map((m, i) => (plan.get(m) ?? 0) * noise[i]);
    const costWeights = months.map((m, i) => ((plan.get(m) ?? 0) || countWorkingDays(maxIso(p.start, firstOfMonth(m)), minIso(TODAY, lastOfMonth(m)))) * costNoise[i]);
    const wSum = weights.reduce((s, v) => s + v, 0) || 1;
    const cSum = costWeights.reduce((s, v) => s + v, 0) || 1;
    months.forEach((m, i) => {
      out.push({
        projectId: p.id,
        month: m,
        plan: Math.round(plan.get(m) ?? 0),
        revenue: Math.round((revenueTarget * weights[i]) / wSum),
        cogs: Math.round((costTarget * costWeights[i]) / cSum),
      });
    });
  }
  return out;
}

const LINE_MIX: Record<string, [string, string, string, number, boolean][]> = {
  // [item, description, activity code, share, resold]
  implementation: [
    ["Professional Services - Implementation", "Implementation services as per SOW", "1", 0.7, false],
    ["Software Licences - Subscription", "Annual software subscription (resold)", "2", 0.18, true],
    ["Training Services", "End-user and administrator training", "5", 0.07, false],
    ["Support & Maintenance - Year 1", "First-year support after go-live", "6", 0.05, false],
  ],
  consulting: [
    ["Professional Services - Consulting", "Advisory services as per SOW", "1", 0.9, false],
    ["Travel & Expenses - Fixed Fee", "Fixed fee for travel and expenses", "7", 0.1, false],
  ],
  managed: [["Managed Backup Service - Annual", "Managed backup service, 12 months", "6", 1, false]],
};

/** Projects with one invoice still unpaid past its due date: days overdue today (receivables aging). */
const OVERDUE_DAYS: Record<string, number> = { "201": 96, "203": 38, "204": 12, "206": 24, "210": 63, "214": 31, "215": 57, "218": 75, "219": 8 };
/** Government clients pay on 45 days. */
const TERMS: Record<string, number> = { "3001": 45, "3002": 45 };

export function buildBilling(projects: Project[], tasks: Task[]): {
  salesOrders: SalesOrder[];
  invoices: Invoice[];
  purchaseOrders: PurchaseOrder[];
  purchaseRequests: PurchaseRequest[];
  invoiceRequests: InvoiceRequest[];
} {
  const salesOrders: SalesOrder[] = [];
  const invoices: Invoice[] = [];
  const purchaseOrders: PurchaseOrder[] = [];
  let soSeq = 6100;
  let invSeq = 20400;
  let poSeq = 3300;

  for (const p of projects) {
    if (!p.contract || !p.customerId) continue;
    const mix = p.template === "managed" ? LINE_MIX.managed : p.classificationId === "3" ? LINE_MIX.consulting : LINE_MIX.implementation;
    const milestones = tasks.filter((t) => t.projectId === p.id && t.kind === "milestone").sort((a, b) => a.end.localeCompare(b.end));
    const soDate = addDays(p.created, 5);
    // Billing schedule: 20% advance, the rest spread over the milestones (monthly for managed services).
    const schedule: { label: string; date: string; pct: number; done: boolean }[] = [];
    if (p.template === "managed") {
      for (const mk of monthsBetween(monthKey(p.start), monthKey(p.end))) {
        const date = lastOfMonth(mk);
        schedule.push({ label: `Service fee ${mk}`, date, pct: 100 / 12, done: date < TODAY });
      }
    } else {
      schedule.push({ label: "Advance payment", date: soDate, pct: 20, done: soDate < TODAY && p.statusId !== STATUS.AWARDED && p.statusId !== STATUS.PENDING });
      const each = 80 / Math.max(1, milestones.length);
      milestones.forEach((m) => schedule.push({ label: m.name, date: m.end, pct: each, done: m.status === "COMPLETE" }));
    }
    soSeq += 1;
    const so: SalesOrder = { id: String(soSeq), ref: `SO-${soSeq}`, projectId: p.id, customerId: p.customerId, date: soDate, lines: [] };
    mix.forEach(([item, description, activityCodeId, share, resold], i) => {
      const amount = Math.round(p.contract * share);
      const line: SoLine = {
        id: `${so.id}-${i + 1}`,
        line: i + 1,
        item: { id: String(400 + Number(activityCodeId) * 10 + i), name: item },
        description,
        activityCodeId,
        qty: 1,
        rate: amount,
        amount,
        vendorId: resold ? "2004" : undefined,
        agent: resold,
        departmentId: p.departmentIds[0],
        splits: schedule.map((s, n) => ({
          id: `${so.id}-${i + 1}-${n + 1}`,
          n: n + 1,
          of: schedule.length,
          date: s.date,
          pct: Math.round(s.pct * 100) / 100,
          amount: Math.round((amount * s.pct) / 100),
          status: s.done ? "Invoiced" : "Open",
          schedule: s.label,
        })),
      };
      so.lines.push(line);
    });
    salesOrders.push(so);

    // One invoice per invoiced schedule step, covering every line's split.
    schedule.forEach((s, n) => {
      if (!s.done) return;
      invSeq += 1;
      const splits = so.lines.map((l) => l.splits[n]);
      const amount = splits.reduce((sum, x) => sum + x.amount, 0);
      const date = maxIso(s.date, so.date);
      const inv: Invoice = {
        id: String(invSeq),
        ref: `INV-${invSeq}`,
        projectId: p.id,
        customerId: p.customerId as string,
        soId: so.id,
        date,
        dueDate: addDays(date, TERMS[p.customerId as string] ?? 30),
        amount,
        tax: Math.round(amount * VAT),
        paid: 0,
      };
      splits.forEach((x) => (x.invoiceId = inv.id));
      invoices.push(inv);
    });
    // Paid 18–45 days after the invoice date; invoices not yet paid by today stay open.
    const mine = invoices.filter((i) => i.projectId === p.id);
    mine.forEach((inv) => {
      const paidOn = addDays(inv.date, Math.round(between(`${inv.id}-pay`, 18, 45)));
      if (paidOn < TODAY) {
        inv.paid = inv.amount + inv.tax;
        inv.paidOn = paidOn;
      }
    });
    const late = OVERDUE_DAYS[p.id];
    const due = mine.filter((i) => i.dueDate < TODAY).at(-1);
    if (late && due) {
      const terms = TERMS[p.customerId] ?? 30;
      due.dueDate = addDays(TODAY, -late);
      due.date = addDays(due.dueDate, -terms);
      due.paid = 0;
      due.paidOn = undefined;
    }

    // Resold licences are bought on a purchase order; open POs are the project's committed cost.
    const resold = so.lines.find((l) => l.agent);
    if (resold && p.start <= TODAY) {
      poSeq += 1;
      const cost = Math.round(resold.amount * 0.72);
      purchaseOrders.push({ id: String(poSeq), ref: `PO-${poSeq}`, projectId: p.id, vendorId: "2004", date: addDays(p.start, 20), amount: cost, billed: cost, description: "Software subscription" });
    }
    if (p.committed > 0) {
      poSeq += 1;
      const vendor = p.departmentIds[0] === "102" ? "2001" : p.departmentIds[0] === "104" ? "2003" : "2002";
      purchaseOrders.push({ id: String(poSeq), ref: `PO-${poSeq}`, projectId: p.id, vendorId: vendor, date: addDays(TODAY, -40), amount: p.committed, billed: 0, description: "Subcontracted specialist services" });
    }
  }

  // Purchase and invoice requests raised from the portal.
  const so201 = salesOrders.find((s) => s.projectId === "201");
  const so206 = salesOrders.find((s) => s.projectId === "206");
  const so202 = salesOrders.find((s) => s.projectId === "202");
  const purchaseRequests: PurchaseRequest[] = [];
  const lic = (so?: SalesOrder) => so?.lines.find((l) => l.agent);
  const l201 = lic(so201);
  const l206 = lic(so206);
  if (l201) {
    purchaseRequests.push(
      { id: "8801", ref: "PR-0045", projectId: "201", date: "2026-03-22", comment: "Licences for the production tenant.", amount: Math.round(l201.amount * 0.72), status: "Completed", createdById: "1004", lastModified: "2026-03-25", lines: [{ soLineId: l201.id, qty: 1, rate: Math.round(l201.amount * 0.72), amount: Math.round(l201.amount * 0.72) }] },
      { id: "8812", ref: "PR-0052", projectId: "201", date: "2026-11-11", comment: "Extra sandbox licences for UAT, as agreed in the steering meeting.", amount: 38_000, status: "Pending", createdById: "1004", lastModified: "2026-11-11", lines: [{ soLineId: l201.id, qty: 0.05, rate: Math.round(l201.amount * 0.72), amount: 38_000 }] },
    );
  }
  if (l206) {
    purchaseRequests.push({ id: "8809", ref: "PR-0049", projectId: "206", date: "2026-10-30", comment: "Migration tooling subscription for waves 2 and 3.", amount: 64_500, status: "Pending", createdById: "1011", lastModified: "2026-10-30", lines: [{ soLineId: l206.id, qty: 0.07, rate: Math.round(l206.amount * 0.72), amount: 64_500 }] });
  }

  const invoiceRequests: InvoiceRequest[] = [];
  // Claims Platform: the latest milestone was requested for invoicing but not yet invoiced.
  if (so202) {
    const n = so202.lines[0].splits.findIndex((s) => s.status === "Open");
    if (n > 0) {
      const ids = so202.lines.map((l) => l.splits[n].id);
      so202.lines.forEach((l) => {
        l.splits[n].status = "Requested";
        l.splits[n].requestId = "8903";
      });
      invoiceRequests.push({ id: "8903", ref: "IR-0031", projectId: "202", soId: so202.id, date: "2026-11-10", comment: "Milestone signed by the client on 9 Nov - delivery note attached.", splitIds: ids, requestedById: "1004" });
    }
  }

  return { salesOrders, invoices, purchaseOrders, purchaseRequests, invoiceRequests };
}

const er = (
  id: string, ref: string, employeeId: string, projectId: string, date: string, purpose: string,
  statusId: 1 | 2 | 3, lines: [string, number, string][], extra: Partial<ExpenseReport> = {},
): ExpenseReport => ({
  id, ref, employeeId, projectId, date, currency: "SAR", purpose, statusId, rejectReason: "",
  lines: lines.map(([categoryId, amount, memo], i) => ({ id: `${id}-${i + 1}`, categoryId, departmentId: "", amount, memo })),
  attachments: [{ id: `f-${id}`, name: `${ref} receipt.pdf` }],
  ...extra,
});

export function buildExpenses(): ExpenseReport[] {
  return [
    er("9101", "ER-1101", "1005", "201", "2026-10-08", "Client workshop travel - Riyadh to Jeddah", 2, [["801", 1450, "Return flight"], ["802", 1200, "Hotel, 2 nights"], ["805", 300, "Per diem, 2 days"]], { approverId: "1004", decidedOn: "2026-10-12" }),
    er("9123", "ER-1123", "1005", "202", "2026-11-05", "Claims workshop - team lunch", 3, [["803", 640, "Lunch for 8 workshop attendees"]], { approverId: "1004", decidedOn: "2026-11-09", rejectReason: "Please attach the itemised receipt - card slips are not accepted." }),
    er("9132", "ER-1132", "1005", "201", "2026-11-16", "Taxi to client site", 1, [["804", 95, "Taxi, office to client HQ"]]),
    er("9130", "ER-1130", "1022", "201", "2026-11-12", "Data centre site visit", 1, [["804", 180, "Taxi and parking"], ["805", 300, "Per diem, 2 days"]]),
    er("9131", "ER-1131", "1023", "202", "2026-11-15", "Printing UAT test packs", 1, [["808", 420, "Test scripts, 6 sets"]]),
    er("9128", "ER-1128", "1004", "201", "2026-11-10", "Steering committee dinner with the client", 1, [["803", 1850, "Dinner, 9 guests"]]),
    er("9119", "ER-1119", "1026", "206", "2026-10-28", "Cloud summit registration", 2, [["807", 2400, "Conference pass"]], { approverId: "1011", decidedOn: "2026-11-01" }),
    er("9125", "ER-1125", "1034", "218", "2026-11-03", "Device testing lab - test phones", 1, [["807", 3200, "Two test handsets"]]),
    er("9110", "ER-1110", "1029", "210", "2026-10-14", "Travel to the client's DR site", 2, [["801", 980, "Return flight"], ["802", 600, "Hotel, 1 night"]], { approverId: "1012", decidedOn: "2026-10-18" }),
    er("9098", "ER-1098", "1025", "203", "2026-09-21", "Data cleansing workshop", 2, [["803", 380, "Workshop refreshments"]], { approverId: "1004", decidedOn: "2026-09-24" }),
    er("9104", "ER-1104", "1027", "208", "2026-10-02", "Backup appliance courier", 3, [["804", 220, "Courier to client site"]], { approverId: "1011", decidedOn: "2026-10-06", rejectReason: "Courier costs are billed to the client - please raise them on the vendor bill." }),
    er("9115", "ER-1115", "1032", "214", "2026-10-20", "SOC tooling licence (monthly)", 2, [["807", 1100, "Analyst tool, October"]], { approverId: "1013", decidedOn: "2026-10-22" }),
    er("9127", "ER-1127", "1035", "219", "2026-11-11", "User research participant vouchers", 1, [["803", 900, "Vouchers for 12 participants"]]),
    er("9086", "ER-1086", "1033", "217", "2026-08-30", "Visa for the auditor visit", 2, [["806", 650, "Business visa"]], { approverId: "1013", decidedOn: "2026-09-02" }),
  ];
}
