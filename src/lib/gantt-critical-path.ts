import type { GanttDependency, GanttRow } from "@/components/gantt/types";
import { isNonWorkingDay } from "@/lib/workweek";

const DAY_MS = 86_400_000;

type CpmNode = {
  /** Scheduled start, in working days from the plan start. */
  start: number;
  /** Duration in working days (0 for milestones). */
  dur: number;
};

/**
 * Working-day numbering for a date window: `startOf(iso)` is the index of the first working day on or
 * after the date, `finishOf(iso)` the index just past the last working day on or before it. A weekend
 * or holiday between two linked tasks is therefore no slack.
 */
function workingDayIndex(from: string, to: string) {
  const index = new Map<string, number>();
  let n = 0;
  for (let t = Date.parse(from + "T00:00:00Z"); t <= Date.parse(to + "T00:00:00Z"); t += DAY_MS) {
    const iso = new Date(t).toISOString().slice(0, 10);
    index.set(iso, n); // a non-working day shares the index of the next working day
    if (!isNonWorkingDay(iso)) n += 1;
  }
  return {
    startOf: (iso: string) => index.get(iso) ?? 0,
    finishOf: (iso: string) => {
      const i = index.get(iso) ?? 0;
      return isNonWorkingDay(iso) ? i : i + 1;
    },
  };
}

/**
 * Critical Path Method over the chart's rows and dependency links, in working days
 * (the NetSuite work calendar). Returns the ids of rows with zero total float —
 * delaying any of them delays the end of the plan. Supports FS, SS, FF and SF links.
 * Only work items take part: summary rows (roll-ups) and resource lanes are skipped.
 */
export function computeCriticalPath(rows: GanttRow[], dependencies: GanttDependency[]): Set<string> {
  const work: { id: string; start: string; end: string; milestone: boolean }[] = [];
  rows.forEach((r) => {
    const bar = r.bars?.[0];
    if (!bar || Number.isNaN(Date.parse(bar.start)) || Number.isNaN(Date.parse(bar.end))) return;
    const kind = r.kind ?? bar.kind ?? (r.isMilestones ? "milestone" : r.isSummaryTask ? "summary" : "task");
    if (kind === "summary" || kind === "resource") return;
    work.push({ id: r.id, start: bar.start, end: bar.end, milestone: kind === "milestone" });
  });
  if (!work.length) return new Set();

  const from = work.map((w) => w.start).sort()[0]!;
  const to = work.map((w) => w.end).sort().reverse()[0]!;
  const wd = workingDayIndex(from, to);
  const nodes = new Map<string, CpmNode>();
  work.forEach((w) => {
    // A milestone is a point at the start of its day; a task runs to the end of its last day.
    if (w.milestone) nodes.set(w.id, { start: wd.startOf(w.start), dur: 0 });
    else {
      const start = wd.startOf(w.start);
      nodes.set(w.id, { start, dur: Math.max(0, wd.finishOf(w.end) - start) });
    }
  });

  const links = dependencies.filter((d) => nodes.has(d.fromRowId) && nodes.has(d.toRowId));
  if (!nodes.size || !links.length) return new Set();

  /** Earliest start/finish, floored at the scheduled dates. */
  const ES = new Map<string, number>();
  const EF = new Map<string, number>();
  nodes.forEach((n, id) => {
    ES.set(id, n.start);
    EF.set(id, n.start + n.dur);
  });

  // Forward pass — iterate to a fixpoint so link order does not matter.
  for (let iter = 0; iter < nodes.size; iter++) {
    let changed = false;
    links.forEach((l) => {
      const b = l.toRowId;
      const nb = nodes.get(b)!;
      const esA = ES.get(l.fromRowId)!;
      const efA = EF.get(l.fromRowId)!;
      let esB = ES.get(b)!;
      if (l.type === "FS") esB = Math.max(esB, efA);
      else if (l.type === "SS") esB = Math.max(esB, esA);
      else if (l.type === "FF") esB = Math.max(esB, efA - nb.dur);
      else esB = Math.max(esB, esA - nb.dur); // SF
      if (esB !== ES.get(b)) {
        ES.set(b, esB);
        EF.set(b, esB + nb.dur);
        changed = true;
      }
    });
    if (!changed) break;
  }

  const projectEF = Math.max(...EF.values());

  /** Latest start/finish, capped at the plan end. */
  const LF = new Map<string, number>();
  const LS = new Map<string, number>();
  nodes.forEach((n, id) => {
    LF.set(id, projectEF);
    LS.set(id, projectEF - n.dur);
  });

  // Backward pass.
  for (let iter = 0; iter < nodes.size; iter++) {
    let changed = false;
    links.forEach((l) => {
      const a = l.fromRowId;
      const na = nodes.get(a)!;
      const lsB = LS.get(l.toRowId)!;
      const lfB = LF.get(l.toRowId)!;
      let lfA = LF.get(a)!;
      if (l.type === "FS") lfA = Math.min(lfA, lsB);
      else if (l.type === "SS") lfA = Math.min(lfA, lsB + na.dur);
      else if (l.type === "FF") lfA = Math.min(lfA, lfB);
      else lfA = Math.min(lfA, lfB + na.dur); // SF
      if (lfA !== LF.get(a)) {
        LF.set(a, lfA);
        LS.set(a, lfA - na.dur);
        changed = true;
      }
    });
    if (!changed) break;
  }

  const critical = new Set<string>();
  nodes.forEach((_, id) => {
    if (LS.get(id)! - ES.get(id)! <= 0.01) critical.add(id);
  });
  return critical;
}
