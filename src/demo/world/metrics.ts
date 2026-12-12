// Shared money and time figures, so every dashboard and insight page shows the same numbers for the
// same project. Rules follow the backend (dashboard_utils / exec_utils / project_costs).
import { TODAY, daysBetween, monthKey } from "../clock";
import { W, type Invoice, type LineStatus, type Project } from "./index";

export type Rag = "G" | "A" | "R";

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const inMonths = (m: string, from?: string, to?: string) => (!from || m >= monthKey(from)) && (!to || m <= monthKey(to));

/** Approved = WBS cost estimate; Actual = GL cost to date; Committed = open purchase orders. */
export function budgetOf(p: Project): { approved: number; actual: number; committed: number } {
  return {
    approved: p.budget,
    actual: sum(W.projectMonths.filter((m) => m.projectId === p.id).map((m) => m.cogs)),
    committed: sum(W.purchaseOrders.filter((po) => po.projectId === p.id).map((po) => po.amount - po.billed)),
  };
}

/** (actual + committed) ÷ approved, in %; null without a budget. */
export function consumedPct(p: Project): number | null {
  const b = budgetOf(p);
  return b.approved ? ((b.actual + b.committed) / b.approved) * 100 : null;
}

/** ≥90% red, ≥75% amber, else green (dashboard_utils budget RAG). */
export const budgetRag = (pct: number | null): Rag | null => (pct == null ? null : pct >= 90 ? "R" : pct >= 75 ? "A" : "G");

/** Revenue-vs-plan variance %: ≥ −5 green, ≥ −15 amber, else red. */
export const revenueRag = (varPct: number | null): Rag | null => (varPct == null ? null : varPct >= -5 ? "G" : varPct >= -15 ? "A" : "R");

/** Schedule: red when past the planned end and not closed; else forecast − baseline ≤5d green, ≤15d amber. */
export function scheduleRag(p: Project): Rag | null {
  if (p.statusId === 1) return null;
  if (p.end < TODAY && ![20, 22, 23].includes(p.statusId)) return "R";
  const slip = daysBetween(p.baselineEnd, p.forecastEnd);
  return slip <= 5 ? "G" : slip <= 15 ? "A" : "R";
}

export const worst = (...rags: (Rag | null)[]): Rag | null =>
  rags.includes("R") ? "R" : rags.includes("A") ? "A" : rags.includes("G") ? "G" : null;

/** GL revenue / cost / phased plan for a project between two dates (months inclusive). */
export const revenueOf = (p: Project, from?: string, to?: string) => sum(W.projectMonths.filter((m) => m.projectId === p.id && inMonths(m.month, from, to)).map((m) => m.revenue));
export const cogsOf = (p: Project, from?: string, to?: string) => sum(W.projectMonths.filter((m) => m.projectId === p.id && inMonths(m.month, from, to)).map((m) => m.cogs));
export const planOf = (p: Project, from?: string, to?: string) => sum(W.projectMonths.filter((m) => m.projectId === p.id && inMonths(m.month, from, to)).map((m) => m.plan));

export const invoicesOf = (p: Project) => W.invoices.filter((i) => i.projectId === p.id);
/** Still to collect, gross. */
export const openAmount = (i: Invoice) => i.amount + i.tax - i.paid;
export const isOverdue = (i: Invoice) => openAmount(i) > 0 && i.dueDate < TODAY;
export const daysOverdue = (i: Invoice) => (isOverdue(i) ? daysBetween(i.dueDate, TODAY) : 0);

/** Hours an employee logged between two dates, optionally only lines in the given statuses. */
export function hoursLogged(empId: string, from: string, to: string, statuses?: LineStatus[], projectId?: string): number {
  let total = 0;
  for (const line of W.timeLines) {
    if (line.employeeId !== empId) continue;
    if (statuses && !statuses.includes(line.status)) continue;
    if (projectId && line.projectId !== projectId) continue;
    if (line.month < monthKey(from) || line.month > monthKey(to)) continue;
    for (const [day, e] of Object.entries(line.entries)) if (day >= from && day <= to) total += e.hours;
  }
  return total;
}
