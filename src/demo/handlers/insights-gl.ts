// The company ledger behind the finance pages. Project revenue and cost come from the world's
// W.projectMonths (so they match every dashboard); the rest of the P&L is generated here, built
// once and deterministic: payroll and overheads by department, support revenue invoiced without
// a project, other income / expense, the data-migration clearing accounts (9999992 / 9999993) and
// the FY2026 NetSuite budget by account, department and month.
import type { ExecPnlTotals, NamedRef, PnlAccountType } from "@/lib/data-api";
import {
  MONTH_NAMES,
  TODAY,
  addDays,
  countWorkingDays,
  firstOfMonth,
  lastOfMonth,
  minIso,
  monthsBetween,
} from "../clock";
import { between } from "../rng";
import { W, customer, department, employedOn, planByMonth, project, type Project } from "../world";
import { CURRENT, pct, sum } from "./insights-core";

export interface Account {
  id: string;
  name: string;
  type: PnlAccountType;
}

const acct = (id: string, name: string, type: PnlAccountType): Account => ({
  id,
  name: `${id} ${name}`,
  type,
});
export const ACCOUNTS: Account[] = [
  acct("4010", "Professional Services Revenue", "Income"),
  acct("4020", "Software Licence Revenue", "Income"),
  acct("4030", "Managed Services Revenue", "Income"),
  acct("4040", "Training Revenue", "Income"),
  acct("4050", "Support & Maintenance Revenue", "Income"),
  acct("5010", "Subcontractor Costs", "COGS"),
  acct("5020", "Software Licences for Resale", "COGS"),
  acct("5030", "Outsourced Project Staff", "COGS"),
  acct("5040", "Project Travel & Expenses", "COGS"),
  acct("6010", "Salaries & Wages", "Expense"),
  acct("6020", "Housing & Transport Allowances", "Expense"),
  acct("6030", "GOSI & Medical Insurance", "Expense"),
  acct("6100", "Office Rent", "Expense"),
  acct("6110", "Utilities & Facilities", "Expense"),
  acct("6200", "IT & Software Subscriptions", "Expense"),
  acct("6300", "Travel & Entertainment", "Expense"),
  acct("6400", "Training & Certification", "Expense"),
  acct("6500", "Marketing & Events", "Expense"),
  acct("6600", "Professional & Legal Fees", "Expense"),
  acct("6700", "Recruitment", "Expense"),
  acct("6800", "Depreciation", "Expense"),
  acct("7010", "Interest Income", "OthIncome"),
  acct("8010", "Bank Charges", "OthExpense"),
  acct("8020", "Foreign Exchange Loss", "OthExpense"),
  acct("8030", "Zakat", "OthExpense"),
  acct("9999992", "Migration Clearing - AR", "Income"),
  acct("9999993", "Migration Clearing - AP", "COGS"),
];
export const MIGRATION_ACCOUNTS = ["9999992", "9999993"];
const ACCOUNT = new Map(ACCOUNTS.map((a) => [a.id, a]));
export const accountOf = (id: string) => ACCOUNT.get(id) as Account;

/** One posting line, P&L-positive (income as a positive credit, cost as a positive debit). */
export interface GlLine {
  id: string;
  ref: string;
  type: string;
  date: string;
  month: string;
  account: string;
  department: string;
  subsidiary: string;
  /** Project the line is tagged to (line entity). */
  projectId?: string;
  /** Customer of a line without a project (unlinked revenue). */
  customerId?: string;
  entity: string;
  memo: string;
  amount: number;
}

export interface BudgetLine {
  account: string;
  department: string;
  subsidiary: string;
  month: string;
  amount: number;
}

export interface UntaggedInvoice {
  id: string;
  ref: string;
  date: string;
  customer: string;
  amount: number;
}

const GL_FROM = "2025-06";
export const FISCAL_YEAR = { name: "FY 2026", from: "2026-01", to: "2026-12" };
export const BUDGET_CATEGORY = { id: "1", name: "FY2026 Approved Budget" };
const YESTERDAY = addDays(TODAY, -1);
/** The open month is posted up to today: its share of the month's working days. */
const OPEN_SHARE =
  countWorkingDays(firstOfMonth(CURRENT), TODAY) /
  countWorkingDays(firstOfMonth(CURRENT), lastOfMonth(CURRENT));
const monthName = (m: string) => `${MONTH_NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const postedOn = (m: string, day = lastOfMonth(m)) => minIso(day, YESTERDAY);

/** Integer amounts proportional to the weights, adding up exactly to `amount`. */
function split(amount: number, weights: [string, number][]): [string, number][] {
  const total = sum(weights.map(([, w]) => w)) || 1;
  const out = weights.map(([k, w]): [string, number] => [k, Math.round((amount * w) / total)]);
  out[0][1] += amount - sum(out.map(([, a]) => a));
  return out.filter(([, a]) => a !== 0);
}

// ---- Project revenue and cost ----

const INCOME_FOR_CODE: Record<string, string> = {
  "1": "4010",
  "2": "4020",
  "5": "4040",
  "6": "4050",
  "7": "4010",
};

/** Income accounts by the project's sales order mix (managed services bill a monthly fee). */
function incomeMix(p: Project): [string, number][] {
  const lines = W.salesOrders.find((s) => s.projectId === p.id)?.lines ?? [];
  if (p.template === "managed") return [["4030", 1]];
  return lines.length
    ? lines.map((l) => [INCOME_FOR_CODE[l.activityCodeId] ?? "4010", l.amount])
    : [["4010", 1]];
}

/** Cost accounts: resold licences where the project resells software; the rest outsourced staff,
 *  subcontractors and travel. */
const costMix = (p: Project): [string, number][] =>
  W.salesOrders.some((s) => s.projectId === p.id && s.lines.some((l) => l.agent))
    ? [
        ["5030", 48],
        ["5010", 22],
        ["5020", 22],
        ["5040", 8],
      ]
    : [
        ["5030", 58],
        ["5010", 32],
        ["5040", 10],
      ];

const COST_MEMO: Record<string, string> = {
  "5010": "Subcontracted specialist services",
  "5020": "Software subscription for resale",
  "5030": "Outsourced consultants per timesheet",
  "5040": "Project travel and accommodation",
};

const projectEntity = (p: Project) =>
  `${customer(p.customerId)?.name ?? "Versos"} : ${p.ref} ${p.name}`;

// ---- Payroll and overheads ----

const monthlyCost = (title: string) =>
  /Executive/.test(title)
    ? 62_000
    : /^Head of|Director/.test(title)
      ? 33_000
      : /Senior|Lead|Architect|Manager/.test(title)
        ? 21_000
        : 14_000;
const PAYROLL: [string, number][] = [
  ["6010", 62],
  ["6020", 25],
  ["6030", 13],
];
const deptSub = (deptId: string) => (deptId === "105" ? "2" : "1");

/** Payroll cost per department and subsidiary for a month (people employed mid-month). */
function payroll(m: string): Map<string, number> {
  const day = minIso(`${m}-15`, TODAY);
  const out = new Map<string, number>();
  for (const e of W.employees.filter((x) => employedOn(x.id, day))) {
    const key = `${e.departmentId}|${e.subsidiaryId}`;
    out.set(key, (out.get(key) ?? 0) + monthlyCost(e.jobTitle));
  }
  return out;
}

interface Overhead {
  account: string;
  department: string;
  subsidiary: string;
  base: number;
  /** Budget ÷ base. */
  budget: number;
  entity: string;
  type: string;
  memo: string;
}
const oh = (
  account: string,
  department: string,
  subsidiary: string,
  base: number,
  budget: number,
  entity: string,
  type: string,
  memo: string,
): Overhead => ({ account, department, subsidiary, base, budget, entity, type, memo });
const DELIVERY = ["101", "102", "103", "104", "105"];
const OVERHEADS: Overhead[] = [
  oh("6100", "108", "1", 62_000, 1, "Granite Real Estate Co.", "Bill", "Riyadh office rent"),
  oh("6100", "108", "2", 24_000, 1, "Red Sea Properties", "Bill", "Jeddah office rent"),
  oh(
    "6110",
    "108",
    "1",
    11_000,
    1.05,
    "National Utilities Co.",
    "Bill",
    "Electricity, water and cleaning",
  ),
  oh(
    "6110",
    "108",
    "2",
    4_500,
    1.05,
    "National Utilities Co.",
    "Bill",
    "Electricity, water and cleaning",
  ),
  oh(
    "6200",
    "108",
    "1",
    26_000,
    0.95,
    "CloudStack Subscriptions",
    "Bill",
    "Microsoft 365, NetSuite and security tools",
  ),
  oh("6300", "107", "1", 14_000, 0.9, "", "Expense Report", "Client visits and entertainment"),
  oh("6300", "109", "1", 9_000, 0.9, "", "Expense Report", "Executive travel"),
  oh("6400", "106", "1", 2_000, 1.1, "PMI Saudi Chapter", "Bill", "PMP certification"),
  oh(
    "6500",
    "107",
    "1",
    24_000,
    1.4,
    "Gulf Events & Exhibitions",
    "Bill",
    "Digital campaigns and events",
  ),
  oh(
    "6600",
    "108",
    "1",
    18_000,
    0.7,
    "Barakah Audit & Advisory",
    "Bill",
    "Legal and advisory retainer",
  ),
  oh("6700", "108", "1", 3_500, 0.4, "TalentBridge Recruitment", "Bill", "Job boards"),
  oh("6800", "108", "1", 15_000, 1, "", "Journal", "Monthly depreciation"),
  oh(
    "7010",
    "108",
    "1",
    13_000,
    0.85,
    "Gulf Crescent Bank",
    "Journal",
    "Interest on time deposits",
  ),
  oh("8010", "108", "1", 4_000, 1, "Gulf Crescent Bank", "Journal", "Bank and transfer charges"),
  oh("8030", "109", "1", 16_000, 1, "", "Journal", "Zakat provision"),
  ...DELIVERY.flatMap((d) => [
    oh("6300", d, deptSub(d), 7_000, 0.85, "", "Expense Report", "Business travel"),
    oh(
      "6400",
      d,
      deptSub(d),
      3_500,
      1.15,
      "Learning Tree Arabia",
      "Bill",
      "Vendor certification courses",
    ),
    oh(
      "6200",
      d,
      deptSub(d),
      2_500,
      1,
      "CloudStack Subscriptions",
      "Bill",
      "Development and test licences",
    ),
  ]),
];
/** One-off postings [account, department, month, actual, budget]. */
const ONE_OFFS: [string, string, string, number, number][] = [
  ["6600", "108", "2026-03", 65_000, 60_000],
  ["6600", "108", "2026-09", 55_000, 0],
  ["6700", "108", "2026-02", 22_000, 20_000],
  ["6700", "108", "2026-09", 48_000, 0],
  ["6500", "107", "2026-05", 55_000, 60_000],
  ["6500", "107", "2026-10", 70_000, 90_000],
  ["8020", "108", "2026-04", 6_400, 0],
  ["8020", "108", "2026-08", 3_900, 0],
];

// ---- Revenue without a project ----

interface Contract {
  customerId: string;
  department: string;
  account: string;
  monthly: number;
  from: string;
  /** Months billed per invoice, in advance. */
  billing: number;
}
const CONTRACTS: Contract[] = [
  {
    customerId: "3003",
    department: "101",
    account: "4050",
    monthly: 28_000,
    from: "2025-10",
    billing: 12,
  },
  {
    customerId: "3001",
    department: "103",
    account: "4050",
    monthly: 18_500,
    from: "2026-01",
    billing: 3,
  },
  {
    customerId: "3010",
    department: "102",
    account: "4050",
    monthly: 12_000,
    from: "2025-12",
    billing: 3,
  },
];
/** One-off sales invoiced to the customer without a project [customer, department, account, month, amount, memo]. */
const ONE_OFF_SALES: [string, string, string, string, number, string][] = [
  ["3006", "104", "4020", "2026-06", 140_000, "SIEM licence true-up"],
  ["3009", "105", "4040", "2026-09", 46_000, "UX training workshop"],
];

// ---- Build ----

interface Ledger {
  lines: GlLine[];
  budget: BudgetLine[];
  untagged: UntaggedInvoice[];
}
let built: Ledger | null = null;

export function ledger(): Ledger {
  if (built) return built;
  const lines: GlLine[] = [];
  const budget = new Map<string, BudgetLine>();
  let seq = 70000;
  const tx = (prefix: string, type: string, date: string) => {
    seq += 1;
    const id = String(seq);
    return { id, ref: `${prefix}-${id}`, type, date, month: date.slice(0, 7) };
  };
  const post = (t: ReturnType<typeof tx>, l: Omit<GlLine, keyof ReturnType<typeof tx>>) => {
    if (l.amount) lines.push({ ...t, ...l });
  };
  const plan = (account: string, dept: string, sub: string, month: string, amount: number) => {
    const key = `${account}|${dept}|${sub}|${month}`;
    const b = budget.get(key) ?? { account, department: dept, subsidiary: sub, month, amount: 0 };
    b.amount += amount;
    budget.set(key, b);
  };
  const months = monthsBetween(GL_FROM, CURRENT);
  const fyMonths = monthsBetween(FISCAL_YEAR.from, FISCAL_YEAR.to);
  const share = (m: string) => (m === CURRENT ? OPEN_SHARE : 1);

  // Projects: revenue recognition journals and cost bills per project-month
  for (const pm of W.projectMonths) {
    const p = project(pm.projectId) as Project;
    const base = {
      department: p.departmentIds[0],
      subsidiary: p.subsidiaryId,
      projectId: p.id,
      entity: projectEntity(p),
    };
    const rev = tx("JV", "Journal", postedOn(pm.month));
    for (const [account, amount] of split(pm.revenue, incomeMix(p)))
      post(rev, { ...base, account, amount, memo: `Revenue recognition ${monthName(pm.month)}` });
    const bill = tx("BILL", "Bill", postedOn(pm.month, `${pm.month}-24`));
    for (const [account, amount] of split(pm.cogs, costMix(p)))
      post(bill, { ...base, account, amount, memo: COST_MEMO[account] });
  }

  // Budget revenue and cost per project department: the WBS plan of the year, by account
  const REVENUE_FACTOR: Record<string, number> = {
    "101": 1,
    "102": 0.97,
    "103": 1,
    "104": 0.98,
    "105": 1,
  };
  const COST_FACTOR: Record<string, number> = {
    "101": 1.04,
    "102": 0.97,
    "103": 1,
    "104": 1.06,
    "105": 0.95,
  };
  const costRatio = (dept: string) => {
    const rows = W.projectMonths.filter(
      (m) => m.month >= FISCAL_YEAR.from && project(m.projectId)?.departmentIds[0] === dept,
    );
    return (
      (sum(rows.map((r) => r.cogs)) / (sum(rows.map((r) => r.revenue)) || 1)) * COST_FACTOR[dept]
    );
  };
  for (const p of W.projects.filter((x) => x.contract > 0)) {
    const dept = p.departmentIds[0];
    const full = planByMonth(p, "2099-12-31");
    for (const m of fyMonths) {
      const revenue =
        (full.get(m) ?? 0) * REVENUE_FACTOR[dept] * between(`bud-${dept}-${m}`, 0.97, 1.03);
      if (!revenue) continue;
      for (const [account, amount] of split(Math.round(revenue), incomeMix(p)))
        plan(account, dept, p.subsidiaryId, m, amount);
      for (const [account, amount] of split(Math.round(revenue * costRatio(dept)), costMix(p)))
        plan(account, dept, p.subsidiaryId, m, amount);
    }
  }

  // Support contracts and one-off sales invoiced without a project
  const untagged: UntaggedInvoice[] = [];
  let invSeq = 20480;
  const invoice = (customerId: string, date: string, net: number) => {
    invSeq += 1;
    untagged.push({
      id: `9${invSeq}`,
      ref: `INV-${invSeq}`,
      date,
      customer: customer(customerId)?.name ?? "",
      amount: Math.round(net * 1.15),
    });
  };
  for (const c of CONTRACTS) {
    const cust = customer(c.customerId);
    const sub = cust?.subsidiaryId ?? "1";
    for (const m of monthsBetween(c.from, CURRENT)) {
      const t = tx("JV", "Journal", postedOn(m));
      post(t, {
        account: c.account,
        department: c.department,
        subsidiary: sub,
        customerId: c.customerId,
        entity: cust?.name ?? "",
        amount: Math.round(c.monthly * share(m)),
        memo: "Support & maintenance - deferred revenue release",
      });
      if ((monthsBetween(c.from, m).length - 1) % c.billing === 0)
        invoice(c.customerId, `${m}-05`, c.monthly * c.billing);
    }
    for (const m of fyMonths.filter((x) => x >= c.from))
      plan(c.account, c.department, sub, m, c.monthly);
  }
  for (const [customerId, dept, account, m, amount, memo] of ONE_OFF_SALES) {
    const cust = customer(customerId);
    const t = tx("INV", "Invoice", `${m}-12`);
    post(t, {
      account,
      department: dept,
      subsidiary: cust?.subsidiaryId ?? "1",
      customerId,
      entity: cust?.name ?? "",
      amount,
      memo,
    });
    invoice(customerId, `${m}-12`, amount);
    plan(account, dept, cust?.subsidiaryId ?? "1", m, Math.round(amount * 0.9));
  }
  invSeq += 1;
  untagged.push({
    id: `9${invSeq}`,
    ref: `INV-${invSeq}`,
    date: "2026-08-20",
    customer: "Versos Jeddah Branch (intercompany)",
    amount: 230_000,
  });

  // Payroll, overheads and other income / expense
  for (const m of months) {
    const pay = tx("JV", "Journal", postedOn(m, `${m}-25`));
    for (const [key, cost] of payroll(m)) {
      const [dept, sub] = key.split("|");
      const amount = Math.round(cost * share(m) * between(`pay-${key}-${m}`, 0.99, 1.02));
      for (const [account, a] of split(amount, PAYROLL))
        post(pay, {
          account,
          department: dept,
          subsidiary: sub,
          entity: "",
          amount: a,
          memo: `Payroll ${monthName(m)}`,
        });
    }
    for (const o of OVERHEADS) {
      const day =
        o.type === "Expense Report"
          ? `${m}-${String(Math.round(between(`ohd-${o.account}-${o.department}-${m}`, 3, 26))).padStart(2, "0")}`
          : lastOfMonth(m);
      const t = tx(
        o.type === "Bill" ? "BILL" : o.type === "Journal" ? "JV" : "ER",
        o.type,
        postedOn(m, day),
      );
      post(t, {
        account: o.account,
        department: o.department,
        subsidiary: o.subsidiary,
        entity: o.entity,
        memo: o.memo,
        amount: Math.round(
          o.base *
            share(m) *
            between(`oh-${o.account}-${o.department}-${o.subsidiary}-${m}`, 0.85, 1.15),
        ),
      });
    }
  }
  for (const m of fyMonths) {
    for (const [key, cost] of payroll(m))
      for (const [account, a] of split(Math.round(cost * 1.015), PAYROLL))
        plan(account, key.split("|")[0], key.split("|")[1], m, a);
    for (const o of OVERHEADS)
      plan(o.account, o.department, o.subsidiary, m, Math.round(o.base * o.budget));
  }
  for (const [account, dept, m, actual, planned] of ONE_OFFS) {
    const o = OVERHEADS.find((x) => x.account === account && x.department === dept);
    const memo =
      account === "6600"
        ? "External audit and Zakat advisory"
        : account === "6700"
          ? "Agency placement fee"
          : account === "6500"
            ? "Exhibition stand"
            : "Revaluation of USD payables";
    post(
      tx(account === "8020" ? "JV" : "BILL", account === "8020" ? "Journal" : "Bill", postedOn(m)),
      {
        account,
        department: dept,
        subsidiary: "1",
        entity: o?.entity ?? "",
        memo,
        amount: actual,
      },
    );
    if (planned) plan(account, dept, "1", m, planned);
  }

  // Data migration (Sep 2026): open AR / AP loaded through the clearing accounts and reversed;
  // one customer's and one vendor's reversal is still missing
  const CLEARING: [string, string, number, number][] = [
    ["9999992", "3002", 412_300, 0],
    ["9999992", "3005", 268_750, 0],
    ["9999992", "3008", 593_400, 18_975],
    ["9999992", "3001", 187_450, 0],
    ["9999993", "2002", 156_800, 0],
    ["9999993", "2003", 98_400, 4_860],
    ["9999993", "2004", 214_600, 0],
  ];
  const load = tx("JV", "Journal", "2026-09-14");
  const reverse = tx("JV", "Journal", "2026-09-15");
  for (const [account, entityId, amount, left] of CLEARING) {
    const entity = customer(entityId)?.name ?? W.vendors.find((v) => v.id === entityId)?.name ?? "";
    const base = {
      account,
      department: "108",
      subsidiary: "1",
      entity,
      customerId: account === "9999992" ? entityId : undefined,
    };
    post(load, {
      ...base,
      amount,
      memo: `Data migration - open ${account === "9999992" ? "AR" : "AP"} loaded`,
    });
    post(reverse, { ...base, amount: left - amount, memo: "Data migration - clearing reversed" });
  }

  built = {
    lines,
    budget: [...budget.values()].map((b) => ({ ...b, amount: Math.round(b.amount / 100) * 100 })),
    untagged,
  };
  return built;
}

// ---- Reading the ledger ----

export interface GlScope {
  from: string;
  to: string;
  subsidiary?: string;
  departments?: string[];
  /** Only lines tagged to these projects (a project-level filter). */
  projectIds?: Set<string> | null;
}

export const glLines = (s: GlScope) =>
  ledger().lines.filter(
    (l) =>
      l.month >= s.from &&
      l.month <= s.to &&
      (!s.subsidiary || l.subsidiary === s.subsidiary) &&
      (!s.departments?.length || s.departments.includes(l.department)) &&
      (!s.projectIds || (!!l.projectId && s.projectIds.has(l.projectId))),
  );

export interface Pnl {
  revenue: number;
  cogs: number;
  opex: number;
  otherIncome: number;
  otherExpense: number;
}
export const emptyPnl = (): Pnl => ({
  revenue: 0,
  cogs: 0,
  opex: 0,
  otherIncome: 0,
  otherExpense: 0,
});
const PNL_KEY: Record<PnlAccountType, keyof Pnl> = {
  Income: "revenue",
  COGS: "cogs",
  Expense: "opex",
  OthIncome: "otherIncome",
  OthExpense: "otherExpense",
};
export const addPnl = (t: Pnl, account: string, amount: number) =>
  (t[PNL_KEY[accountOf(account).type]] += amount);

export function finishPnl(t: Pnl): ExecPnlTotals {
  const gp = t.revenue - t.cogs;
  return {
    ...t,
    grossProfit: gp,
    gpPct: pct(gp, t.revenue),
    net: gp - t.opex + t.otherIncome - t.otherExpense,
  };
}

export const pnlOf = (lines: { account: string; amount: number }[]) => {
  const t = emptyPnl();
  lines.forEach((l) => addPnl(t, l.account, l.amount));
  return t;
};

/** Project-related departments get a row of their own; the rest are combined as Other departments. */
export function departmentGroup(id: string): NamedRef & { key: string } {
  if (!id) return { key: "0", id: "", name: "Unassigned" };
  const d = department(id);
  return d?.projectRelated
    ? { key: id, id, name: d.name }
    : { key: "other", id: "", name: "Other departments" };
}

/** Income in the period posted to customers without a project (migration clearing left out). */
export function unlinkedRevenue(s: GlScope & { customer?: string }) {
  const byCustomer = new Map<string, number>();
  for (const l of glLines({ ...s, projectIds: null }))
    if (
      l.customerId &&
      !l.projectId &&
      accountOf(l.account).type === "Income" &&
      !MIGRATION_ACCOUNTS.includes(l.account) &&
      (!s.customer || l.customerId === s.customer)
    )
      byCustomer.set(l.customerId, (byCustomer.get(l.customerId) ?? 0) + l.amount);
  const customers = [...byCustomer.entries()]
    .map(([id, amount]) => {
      const c = customer(id);
      return {
        id,
        name: c?.name ?? "",
        domain: c?.domain ?? { id: "", name: "Uncategorised" },
        subDomain: c?.subDomain ?? { id: "", name: "Uncategorised" },
        amount,
      };
    })
    .sort((a, b) => b.amount - a.amount);
  return { customers, total: sum(customers.map((c) => c.amount)) };
}
