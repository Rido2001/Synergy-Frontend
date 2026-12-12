// Project budget: the native WBS record (mirrors the sales-order lines), the approved cost lines and
// cost per activity code. SAVE_PROJECT_WBS edits it like post_utils.saveProjectWbs.
import type { BudgetActivityLine, BudgetLine, ProjectWbs } from "@/lib/data-api";
import { between } from "../rng";
import { W, refOf, type Project } from "../world";
import { budgetOf } from "../world/metrics";
import { notFound, projectRef, scopedProject, writeBlocked } from "./projects-common";
import { fail, ok, type HandlerMap } from "./types";

interface WbsEntry {
  name: string;
  activityCodeId: string;
  cost: number;
  revenue: number;
}

/** Est. cost of each sales-order line: resold items at the purchase price (72%, as finance.ts buys
 *  them), the rest of the approved budget split by amount. Fixed at load: later WBS edits don't touch it. */
export const SO_LINE_COST = new Map<string, number>();
for (const so of W.salesOrders) {
  const budget = W.projects.find((p) => p.id === so.projectId)?.budget ?? 0;
  const own = so.lines.filter((l) => !l.agent);
  let pool = budget;
  for (const l of so.lines.filter((x) => x.agent)) {
    SO_LINE_COST.set(l.id, Math.round(l.amount * 0.72));
    pool -= Math.round(l.amount * 0.72);
  }
  const total = own.reduce((s, l) => s + l.amount, 0) || 1;
  let given = 0;
  own.forEach((l, i) => {
    const c = i === own.length - 1 ? pool - given : Math.round((pool * l.amount) / total);
    given += c;
    SO_LINE_COST.set(l.id, c);
  });
}

/** WBS lines per project; null = the project has no WBS record yet. */
const store = new Map<string, WbsEntry[] | null>();

function wbsOf(p: Project): WbsEntry[] | null {
  if (!store.has(p.id)) {
    const lines = W.salesOrders.filter((s) => s.projectId === p.id).flatMap((s) => s.lines);
    store.set(
      p.id,
      lines.length
        ? lines.map((l) => ({ name: l.description, activityCodeId: l.activityCodeId, cost: SO_LINE_COST.get(l.id) ?? 0, revenue: l.amount }))
        : p.budget
          ? [{ name: p.name, activityCodeId: "8", cost: p.budget, revenue: 0 }]
          : null,
    );
  }
  return store.get(p.id) ?? null;
}

const activityRef = (id: string) => refOf(W.activityCodes.find((a) => a.id === id));
const wbsIdOf = (p: Project) => String(Number(p.id) + 5000);

/** budgetLinesError in post_utils: the first problem with the lines sent, or "". */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function linesError(lines: any[]): string {
  if (!lines.length) return "Add at least one budget line.";
  const names = new Set<string>();
  for (const l of lines) {
    const name = String(l.name ?? "").trim();
    if (!name) return "Every line needs a name.";
    if (name.length >= 300) return "Line names must be under 300 characters.";
    if (names.has(name.toLowerCase())) return `"${name}" is used on more than one line. Line names must be unique.`;
    names.add(name.toLowerCase());
    if (!String(l.activityCode ?? "").trim()) return "Every line needs an activity code.";
    if (![l.cost, l.revenue].every((v) => v !== "" && v !== null && Number.isFinite(Number(v)) && Number(v) >= 0)) {
      return "Estimated cost and revenue must be 0 or more.";
    }
  }
  return "";
}

const hasIndex = (l: { index?: unknown }) => l.index !== undefined && l.index !== null && l.index !== "";

export const projectBudget: HandlerMap = {
  GET_BUDGET_LINES: ({ params, session }) => {
    if (!params.projectId) return ok([]);
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    return ok(
      (wbsOf(p) ?? []).map((l) => {
        const profit = l.revenue - l.cost;
        return {
          project: projectRef(p),
          activityCode: activityRef(l.activityCodeId),
          name: l.name,
          cost: l.cost,
          revenue: l.revenue,
          profit,
          margin: l.revenue > 0 ? (profit / l.revenue) * 100 : 0,
        } satisfies BudgetLine;
      }),
    );
  },

  // Approved = WBS cost; actual (GL) is split over the activities by their budget; open POs sit on the
  // largest line. Totals equal the project header (budgetOf).
  GET_BUDGET_PER_ACTIVITY_CODE: ({ params, session }) => {
    if (!params.projectId) return ok([]);
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    const rows = new Map<string, BudgetActivityLine>();
    for (const l of wbsOf(p) ?? []) {
      const row = rows.get(l.activityCodeId) ?? { activityCode: activityRef(l.activityCodeId), approved: 0, actual: 0, committed: 0 };
      row.approved += l.cost;
      rows.set(l.activityCodeId, row);
    }
    const list = [...rows.values()];
    if (!list.length) return ok([]);
    const { actual, committed } = budgetOf(p);
    const weights = list.map((r) => r.approved * between(`${p.id}-${r.activityCode.id}-actual`, 0.85, 1.15));
    const sum = weights.reduce((s, w) => s + w, 0) || 1;
    let given = 0;
    list.forEach((r, i) => {
      r.actual = i === list.length - 1 ? actual - given : Math.round((actual * weights[i]) / sum);
      given += r.actual;
    });
    list.reduce((a, b) => (b.approved > a.approved ? b : a)).committed = committed;
    return ok(list);
  },

  GET_PROJECT_WBS: ({ params, session }) => {
    if (!params.projectId) return fail("No project found.");
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    const lines = wbsOf(p);
    const data: ProjectWbs = lines
      ? {
          wbsId: wbsIdOf(p),
          lineCount: lines.length,
          lines: lines.map((l, index) => ({ index, name: l.name, activityCode: activityRef(l.activityCodeId), cost: l.cost, revenue: l.revenue })),
        }
      : { wbsId: null, lineCount: 0, lines: [] };
    return ok(data);
  },

  SAVE_PROJECT_WBS: ({ body, session }) => {
    if (!body.projectId) return fail("No project found.");
    const p = scopedProject(session, String(body.projectId));
    if (!p) return notFound("Project");
    const blocked = writeBlocked(p, "budget");
    if (blocked) return blocked;
    const input = Array.isArray(body.lines) ? body.lines : [];
    const error = linesError(input);
    if (error) return fail(error);

    const existing = wbsOf(p) ?? [];
    const created = !wbsOf(p);
    const stale =
      existing.length !== Number(body.lineCount || 0) ||
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      input.some((l: any) => hasIndex(l) && existing[Number(l.index)]?.name !== l.originalName);
    if (stale) return fail("The budget changed since you opened it. Reload the page and make your changes again.", 409);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const toEntry = (l: any): WbsEntry => ({
      name: String(l.name).trim(),
      activityCodeId: String(l.activityCode),
      cost: Math.round(Number(l.cost) * 100) / 100,
      revenue: Math.round(Number(l.revenue) * 100) / 100,
    });
    // Edits stay in place, lines left out are removed, new lines go last.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const edits = new Map<number, WbsEntry>(input.filter(hasIndex).map((l: any) => [Number(l.index), toEntry(l)]));
    const next = [
      ...existing.flatMap((_, i) => (edits.has(i) ? [edits.get(i)!] : [])),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...input.filter((l: any) => !hasIndex(l)).map(toEntry),
    ];
    if (!created && JSON.stringify(next) === JSON.stringify(existing)) return { statusCode: 200, message: "No budget changes to save." };

    store.set(p.id, next);
    // The approved budget and contract value are the WBS cost and revenue estimates.
    p.budget = next.reduce((s, l) => s + l.cost, 0);
    p.contract = next.reduce((s, l) => s + l.revenue, 0);
    return { statusCode: 200, message: created ? "Budget created." : "Budget updated." };
  },
};
