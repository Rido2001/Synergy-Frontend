import { isNonWorkingDay, startOfWorkWeek } from "@/lib/workweek";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChartGantt,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleAlert,
  CornerDownRight,
  Copy,
  Diamond,
  GripVertical,
  IndentDecrease,
  IndentIncrease,
  Info,
  Keyboard,
  Link2,
  Loader2,
  MoreHorizontal,
  Paperclip,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Card, Empty, ConfirmDialog } from "@/components/ui-kit";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PredecessorModal, linkLabel, type Link } from "@/components/PredecessorModal";
import { AdditionalDetailsModal } from "@/components/AdditionalDetailsModal";
import { allocationPercent, allocationSpan, type ResourceLine } from "@/components/ResourceLinesEditor";
import { RESOURCE_TYPES } from "@/lib/allocation-data";
import { outsideWindow } from "@/lib/allocation-holidays";


export type Row = {
  uid: string;
  name: string;
  duration: number;
  start: string;
  level: number;
  predecessors: Link[];
  notes?: string;
  /** ISO dates (yyyy-mm-dd), captured in Additional Details. */
  baselineStart?: string;
  baselineEnd?: string;
  /** Resource lines, each with its own resource type (captured in Additional Details). */
  resources?: ResourceLine[];
  /** Native nonbillabletask; billing item is required on resource lines when false. */
  isNonBillable?: boolean;
  /** Actual hours logged on the saved task; a task with time can't be removed. */
  actualHours?: number;
};


export type SubmittedRow = Row & {
  /** Computed finish date (ISO), as shown in the grid. */
  end?: string;
  parentId: string | null;
  parentName: string | null;
  isSummaryTask: boolean;
  isMilestone: boolean;
};


/** Stable fingerprint of a row, so unchanged rows can be skipped on submit. */
function rowSignature(r: SubmittedRow): string {
  return JSON.stringify({
    name: r.name.trim(),
    duration: r.duration,
    start: r.start,
    level: r.level,
    parentId: r.parentId,
    isSummaryTask: r.isSummaryTask,
    isMilestone: r.isMilestone,
    notes: r.notes ?? "",
    baselineStart: r.baselineStart ?? "",
    baselineEnd: r.baselineEnd ?? "",
    resources: (r.resources ?? []).map(({ key: _key, ...rest }) => rest),
    isNonBillable: !!r.isNonBillable,
    predecessors: [...r.predecessors]
      .map((p) => `${p.id}:${p.type}:${p.lag}`)
      .sort(),
  });
}

const uid = () => Math.random().toString(36).slice(2, 9);

function today() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(iso: string, n: number) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}


/** Weekends are non-working days; which days those are comes from the locale. */
function isWeekend(iso: string) {
  return isNonWorkingDay(iso);
}

/** Snap a date onto a working day, moving in `dir` direction. */
function snapWork(iso: string, dir: 1 | -1 = 1) {
  let x = iso;
  let guard = 0;
  while (x && isWeekend(x) && guard++ < 10) x = addDays(x, dir);
  return x;
}

/** Add `n` working days (negative moves backwards). */
function addWorkDays(iso: string, n: number) {
  if (!iso) return "";
  const step: 1 | -1 = n < 0 ? -1 : 1;
  let x = snapWork(iso, step);
  let left = Math.abs(Math.round(n));
  let guard = 0;
  while (left > 0 && guard++ < 5000) {
    x = addDays(x, step);
    while (isWeekend(x)) x = addDays(x, step);
    left--;
  }
  return x;
}

/** Signed number of working-day steps from a to b. */
function workDays(a: string, b: string) {
  if (!a || !b) return 0;
  let x = snapWork(a, 1);
  const y = snapWork(b, 1);
  if (x === y) return 0;
  const step: 1 | -1 = y > x ? 1 : -1;
  let n = 0;
  let guard = 0;
  while (x !== y && guard++ < 5000) {
    x = addWorkDays(x, step);
    n += step;
  }
  return n;
}

function maxDate(a: string, b: string) {
  return !a ? b : !b ? a : a > b ? a : b;
}

/** Indexes of every row nested under row `i`. */
function childrenOfRow(rows: Row[], i: number) {
  const cur = rows[i];
  const out: number[] = [];
  if (!cur) return out;
  for (let j = i + 1; j < rows.length && (rows[j]?.level ?? -1) > cur.level; j++) out.push(j);
  return out;
}

/** Computed schedule: dependency driven starts, summaries roll up their children. */
function computeSchedule(rows: Row[]) {
  const finishOf = (start: string, duration: number) =>
    addWorkDays(start, duration === 0 ? 0 : Math.max(0, duration - 1));

  const out = rows.map((r) => ({
    start: r.start,
    finish: finishOf(r.start, r.duration),
    duration: r.duration,
  }));
  const byId = new Map(rows.map((r, i) => [r.uid, i]));

  // Resolve dependency constraints (a few passes handles chained links).
  for (let pass = 0; pass < rows.length + 2; pass++) {
    let changed = false;
    rows.forEach((r, i) => {
      if (!r.predecessors.length) return;
      const span = r.duration === 0 ? 0 : Math.max(0, r.duration - 1);
      let start = r.start;
      for (const link of r.predecessors) {
        const pi = byId.get(link.id);
        const p = pi === undefined ? undefined : out[pi];
        if (!p) continue;
        let candidate: string;
        if (link.type === "FS") candidate = addWorkDays(p.finish, 1 + link.lag);
        else if (link.type === "SS") candidate = addWorkDays(p.start, link.lag);
        else if (link.type === "FF") candidate = addWorkDays(p.finish, link.lag - span);
        else candidate = addWorkDays(p.start, link.lag - span);
        start = maxDate(start, candidate);
      }
      if (start && out[i] && out[i]!.start !== start) {
        out[i] = { start, finish: finishOf(start, r.duration), duration: r.duration };
        changed = true;
      }
    });
    if (!changed) break;
  }

  for (let i = rows.length - 1; i >= 0; i--) {
    const kids = childrenOfRow(rows, i);
    if (!kids.length) continue;
    const starts = kids.map((k) => out[k]?.start ?? "").sort();
    const ends = kids.map((k) => out[k]?.finish ?? "").sort();
    const first = starts[0] ?? "";
    const last = ends[ends.length - 1] ?? "";
    out[i] = { start: first, finish: last, duration: workDays(first, last) + 1 };
  }
  return out;
}


function fmt(iso: string) {
  if (!iso) return "—";
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "2-digit",
  });
}

/** Whole days from ISO date `a` to `b`. */
function dayDiff(a: string, b: string) {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);
}

/** Geometry of the read-only timeline column: one horizontal pixel scale shared by the header and every row. */
type Timeline = {
  origin: string;
  dayW: number;
  width: number;
  months: { key: string; label: string; left: number; width: number }[];
  ticks: { key: string; label: string; left: number; off: boolean }[];
  /** Non-working-day shading and month dividers, drawn once as an SVG and reused by every row. */
  background: string;
};

function buildTimeline(dates: { start: string; finish: string }[]): Timeline | null {
  const starts = dates.map((d) => d.start).filter(Boolean).sort();
  const ends = dates.map((d) => d.finish || d.start).filter(Boolean).sort();
  const first = starts[0];
  const last = ends[ends.length - 1];
  if (!first || !last) return null;
  const origin = startOfWorkWeek(first);
  const days = dayDiff(origin, addDays(last, 7)) + 1;
  // Zoom out as the plan gets longer so the timeline stays scrollable.
  const dayW = days <= 70 ? 24 : days <= 200 ? 12 : 5;
  const width = days * dayW;

  const months: Timeline["months"] = [];
  const ticks: Timeline["ticks"] = [];
  const rects: string[] = [];
  for (let i = 0; i < days; i++) {
    const iso = addDays(origin, i);
    const x = i * dayW;
    const off = isNonWorkingDay(iso);
    if (off) rects.push(`<rect x='${x}' width='${dayW}' height='10' fill='rgba(127,127,127,0.13)'/>`);
    if (i === 0 || iso.endsWith("-01")) {
      if (i > 0) rects.push(`<rect x='${x}' width='1' height='10' fill='rgba(127,127,127,0.4)'/>`);
      const prev = months[months.length - 1];
      if (prev) prev.width = x - prev.left;
      months.push({
        key: iso,
        label: new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", month: "short", year: "2-digit" }),
        left: x,
        width: width - x,
      });
    }
    // Every day when there's room, otherwise the first day of each work week.
    if (dayW >= 24 || startOfWorkWeek(iso) === iso) {
      ticks.push({ key: iso, label: String(Number(iso.slice(8))), left: x, off: dayW >= 24 && off });
    }
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='10' viewBox='0 0 ${width} 10' preserveAspectRatio='none'>${rects.join("")}</svg>`;
  return { origin, dayW, width, months, ticks, background: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` };
}

function newRow(level = 0, start = today()): Row {
  return { uid: uid(), name: "", duration: 1, start: snapWork(start), level, predecessors: [] };
}

const SEED_IDS = ["seed-1", "seed-2", "seed-3"];
const SEED: Row[] = [
  { uid: SEED_IDS[0]!, name: "Discovery", duration: 1, start: today(), level: 0, predecessors: [] },
  { uid: SEED_IDS[1]!, name: "Stakeholder interviews", duration: 5, start: today(), level: 1, predecessors: [] },
  { uid: SEED_IDS[2]!, name: "Requirements signed off", duration: 0, start: addDays(today(), 5), level: 1, predecessors: [{ id: SEED_IDS[1]!, type: "FS", lag: 0 }] },
];

/** Enrich rows with their parent task (id + name) based on indentation level. */
function withParents(list: Row[]): SubmittedRow[] {
  const parents: (Row | undefined)[] = list.map((r, i) => {
    if (r.level === 0) return undefined;
    for (let j = i - 1; j >= 0; j--) {
      if ((list[j]?.level ?? -1) === r.level - 1) return list[j];
    }
    return undefined;
  });
  // Send what the grid shows: rolled-up summaries and predecessor-driven starts.
  const sched = computeSchedule(list);
  return list.map((r, i) => {
    const next = list[i + 1];
    const summary = !!next && next.level > r.level;
    const c = sched[i];
    return {
      ...r,
      start: c?.start || r.start,
      end: c?.finish || c?.start || r.start,
      duration: summary && c ? c.duration : r.duration,
      // Baselines default to the task's own start/finish until set in Additional Details.
      baselineStart: r.baselineStart || c?.start || r.start,
      baselineEnd: r.baselineEnd || c?.finish || "",
      // Allocation % is derived: the line's estimated work as a share of the task's duration.
      ...(r.resources && {
        resources: r.resources.map((l) => ({ ...l, allocation: allocationPercent(l.estimatedWork, r.duration) })),
      }),
      parentId: parents[i]?.uid ?? null,
      parentName: parents[i]?.name ?? null,
      isSummaryTask: summary,
      isMilestone: !summary && r.duration === 0,
    };
  });
}

/** The last saved state: raw rows (for Discard), enriched rows (to send deletions) and signatures (to diff). */
type Saved = { rows: Row[]; enriched: SubmittedRow[]; sigs: Map<string, string> };
function snapshot(rows: Row[]): Saved {
  const enriched = withParents(rows);
  return { rows, enriched, sigs: new Map(enriched.map((r) => [r.uid, rowSignature(r)])) };
}

const SHORTCUTS: [string, string][] = [
  ["Enter", "New task below"],
  ["Tab / Shift+Tab", "Indent / outdent"],
  ["↑ / ↓", "Previous / next row"],
  ["Alt+↑ / Alt+↓", "Move row with its subtasks"],
  ["Alt+P", "Add a subtask"],
  ["Alt+T / S / M", "Make task / summary / milestone"],
  ["Alt+D", "Duplicate row"],
  ["Ctrl+Z / Ctrl+Y", "Undo / redo"],
  ["Backspace", "Remove a row with no name"],
  ["Esc", "Close the row"],
];

const FILTERS = [
  { id: "all", label: "All" },
  { id: "summary", label: "Summary" },
  { id: "task", label: "Tasks" },
  { id: "milestone", label: "Milestones" },
] as const;

/** Undo history depth. */
const HISTORY_MAX = 100;
/** Longest a task (not a summary or milestone) may run, in working days: 52 weeks. */
const MAX_TASK_DAYS = 260;
const MAX_TASK_TEXT = `A task can run up to ${MAX_TASK_DAYS} days (52 weeks)`;

export function ScheduleBuilder({
  projectId = "",
  onSubmit,
  initialRows,
  loading = false,
  onDirtyChange,
  resourcesReadOnly = false,
}: {
  projectId?: string;
  /** Only the Project Manager assigns resources: for anyone else resource lines are view-only (the backend keeps the saved ones). */
  resourcesReadOnly?: boolean;
  initialRows?: Row[];
  loading?: boolean;
  /** Told whenever the grid gains or loses unsaved changes. */
  onDirtyChange?: (dirty: boolean) => void;
  onSubmit?: (data: {
    projectId: string;
    rows: SubmittedRow[];
    deleted: SubmittedRow[];
    /** Every task uid in grid order, so the PM's sequence survives the save. */
    order: string[];
  }) => void | Promise<void>;
}) {
  const [rows, setRowsState] = useState<Row[]>(initialRows ?? SEED);
  /** Latest rows, so guarded updates always check against the current grid. */
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  /** Rows as loaded / last saved: submit sends only what changed, and anything missing is deleted. */
  const [saved, setSaved] = useState<Saved>(() => snapshot(initialRows ?? SEED));
  /** Undo / redo stacks of whole-grid states. */
  const past = useRef<Row[][]>([]);
  const future = useRef<Row[][]>([]);
  /** Consecutive edits with the same tag (typing in one cell) collapse into one undo step. */
  const lastTag = useRef<string | null>(null);
  const [, setHistoryTick] = useState(0);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const [picker, setPicker] = useState<{ index: number } | null>(null);
  /** Row whose Additional Details modal is open, and which section to show first. */
  const [details, setDetails] = useState<{ uid: string; focus: "notes" | "resources" } | null>(null);

  const [confirmRemove, setConfirmRemove] = useState<{ index: number; name: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: "error" | "info" } | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<"all" | "summary" | "task" | "milestone">("all");
  const [submitting, setSubmitting] = useState(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Snapshot the loaded rows so submit can send only changed/added/removed ones.
  useEffect(() => {
    setSaved(snapshot(initialRows ?? SEED));
  }, [initialRows]);


  /** Transient banner explaining why an edit was blocked ("error") or adjusted ("info"). */
  const flag = (text: string, tone: "error" | "info" = "error") => {
    setNotice({ text, tone });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 6000);
  };

  /**
   * Every grid change goes through here. A task with resources can't become a summary task
   * or a milestone (indent, outdent, drag & drop, kind switch, 0 duration, row removal…),
   * so any change that would turn one into either is refused with an explanation.
   */
  const setRows = (update: Row[] | ((rs: Row[]) => Row[]), tag?: string) => {
    const current = rowsRef.current;
    const next = typeof update === "function" ? update(current) : update;
    const blockedIn = (list: Row[]) =>
      new Set(
        list
          .filter(
            (r, i) =>
              !!r.resources?.length &&
              (r.duration === 0 || (list[i + 1]?.level ?? -1) > r.level),
          )
          .map((r) => r.uid),
      );
    // Only refuse rows that newly become a summary/milestone, so loaded data never locks the grid.
    const before = blockedIn(current);
    const offender = next.find((r) => blockedIn(next).has(r.uid) && !before.has(r.uid));
    if (offender) {
      const wouldBe =
        offender.duration === 0 ? "a milestone" : "a summary task";
      flag(
        `"${offender.name || "This task"}" has resources, so it can't become ${wouldBe}. ${resourcesReadOnly ? "Ask the project manager to remove its resources first." : "Remove its resources in Additional Details first."}`,
      );
      return;
    }
    commit(next, tag);
  };

  /** Apply a grid state and record the previous one for undo. */
  const commit = (next: Row[], tag?: string) => {
    const current = rowsRef.current;
    if (next === current) return;
    if (!tag || tag !== lastTag.current) {
      past.current = [...past.current.slice(-(HISTORY_MAX - 1)), current];
    }
    future.current = [];
    lastTag.current = tag ?? null;
    rowsRef.current = next;
    setRowsState(next);
  };

  /** Step through the undo history (restored states were valid, so the resource guard is skipped). */
  const travel = (dir: -1 | 1) => {
    const from = dir === -1 ? past : future;
    const to = dir === -1 ? future : past;
    const target = from.current[from.current.length - 1];
    if (!target) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, rowsRef.current];
    lastTag.current = null;
    rowsRef.current = target;
    setRowsState(target);
    setHistoryTick((t) => t + 1);
  };
  const undo = () => travel(-1);
  const redo = () => travel(1);

  /** Ctrl+Z / Ctrl+Y from any cell, or from the page when focus was lost (e.g. the focused row was removed). */
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== "z" && k !== "y") return;
      const t = e.target as Node;
      if (t !== document.body && !rootRef.current?.contains(t)) return;
      e.preventDefault();
      travel(k === "y" || e.shiftKey ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** Block new rows while existing ones have unresolved validation errors. */
  const guardAdd = () => {
    if (errorCount > 0) {
      const missing = issues
        .map((list, i) =>
          list.some((x) => x.level === "error") ? wbs[i] : null,
        )
        .filter(Boolean);
      flag(
        `Fix ${errorCount} error${errorCount > 1 ? "s" : ""} first (row${
          missing.length > 1 ? "s" : ""
        } ${missing.join(", ")}) before adding another task.`,
      );
      return false;
    }
    return true;
  };

  /** A row is a summary when the next row is indented deeper. */
  const isSummary = (i: number) => {
    const next = rows[i + 1];
    const cur = rows[i];
    return !!next && !!cur && next.level > cur.level;
  };

  const childrenOf = (i: number) => childrenOfRow(rows, i);




  /** Rows hidden because an ancestor summary is collapsed. */
  const hiddenRows = useMemo(() => {
    const hidden = new Set<string>();
    const stack: number[] = [];
    rows.forEach((r, i) => {
      while (stack.length && (rows[stack[stack.length - 1]!]?.level ?? -1) >= r.level) stack.pop();
      if (stack.some((j) => collapsed.has(rows[j]?.uid ?? ""))) hidden.add(r.uid);
      stack.push(i);
    });
    return hidden;
  }, [rows, collapsed]);


  const computed = useMemo(() => computeSchedule(rows), [rows]);

  /** Read-only Gantt column at the end of the grid; scaled over every row so collapsing/filtering doesn't rescale it. */
  const [showTimeline, setShowTimeline] = useState(false);
  const timeline = useMemo(() => (showTimeline ? buildTimeline(computed) : null), [showTimeline, computed]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const timelineHeadRef = useRef<HTMLTableCellElement>(null);
  // When the timeline opens, scroll it into view beside the pinned ID / name columns.
  useEffect(() => {
    const box = scrollRef.current;
    const head = timelineHeadRef.current;
    if (!showTimeline || !box || !head) return;
    const pinned = box.querySelector<HTMLElement>("thead .col-name");
    const pinnedRight = pinned && getComputedStyle(pinned).position === "sticky" ? pinned.offsetLeft + pinned.offsetWidth : 0;
    box.scrollTo({ left: head.offsetLeft - pinnedRight, behavior: "smooth" });
  }, [showTimeline]);

  const wbs = useMemo(() => rows.map((_, i) => String(i + 1)), [rows]);

  /** Outline (WBS) number per row from its indent level, e.g. 1, 1.1, 1.2, 2, 2.1, 2.1.1.
   *  Computed over all rows, so collapsing or filtering never renumbers what's visible. */
  const wbsCodes = useMemo(() => {
    const counters: number[] = [];
    return rows.map((r) => {
      counters.length = r.level + 1;
      for (let k = 0; k < r.level; k++) if (!counters[k]) counters[k] = 1; // indent jumped a level
      counters[r.level] = (counters[r.level] ?? 0) + 1;
      return counters.join(".");
    });
  }, [rows]);

  /** For each row: which tasks already depend on it, and the chain that proves it. */
  const successorPaths = useMemo(() => {
    const label = (i: number) => `${i + 1} ${rows[i]?.name || "(untitled task)"}`;
    const map: Record<string, Record<string, string[]>> = {};
    rows.forEach((root, ri) => {
      const paths: Record<string, string[]> = {};
      const queue: { id: string; path: string[] }[] = [{ id: root.uid, path: [label(ri)] }];
      const seen = new Set([root.uid]);
      while (queue.length) {
        const cur = queue.shift()!;
        rows.forEach((r, i) => {
          if (seen.has(r.uid)) return;
          if (!r.predecessors.some((l) => l.id === cur.id)) return;
          seen.add(r.uid);
          const path = [...cur.path, label(i)];
          paths[r.uid] = path;
          queue.push({ id: r.uid, path });
        });
      }
      map[root.uid] = paths;
    });
    return map;
  }, [rows]);


  /** Real-time validation for every row: blocking errors and advisory warnings. */
  const issues = useMemo(() => {
    const byId = new Map(rows.map((r, i) => [r.uid, i]));
    return rows.map((r, i) => {
      const list: { level: "error" | "warn"; text: string }[] = [];
      const c = computed[i];
      const next = rows[i + 1];
      const summary = !!next && next.level > r.level;
      const milestone = !summary && r.duration === 0;

      if (!r.name.trim()) list.push({ level: "error", text: "Task name is required." });
      if (r.name.length > 120)
        list.push({ level: "error", text: "Task name must be 120 characters or fewer." });
      if (!Number.isFinite(r.duration) || r.duration < 0)
        list.push({ level: "error", text: "Duration must be 0 or more days." });
      if (!r.start) list.push({ level: "error", text: "A start date is required." });
      if (!summary && r.duration > MAX_TASK_DAYS)
        list.push({ level: "error", text: `${MAX_TASK_TEXT}; this one runs ${r.duration}. Shorten it or split it into several tasks before saving.` });

      if (c && c.start !== r.start && r.predecessors.length) {
        const shift = workDays(r.start, c.start);
        list.push({
          level: "warn",
          text: `Start moved ${Math.abs(shift)} day${Math.abs(shift) === 1 ? "" : "s"} to ${fmt(c.start)} — driven by a predecessor. Pick a later date to delay it manually.`,
        });
      }
      if (r.predecessors.some((l) => !byId.has(l.id)))
        list.push({ level: "error", text: "A linked predecessor no longer exists — reselect it." });
      // Only subtasks (not summary tasks or milestones) may be predecessors.
      const linksToNonTask = r.predecessors.some((l) => {
        const j = byId.get(l.id);
        if (j === undefined) return false;
        const linked = rows[j]!;
        const linkedIsSummary = (rows[j + 1]?.level ?? -1) > linked.level;
        return linkedIsSummary || linked.duration === 0;
      });
      if (linksToNonTask)
        list.push({
          level: "error",
          text: "Predecessors can only be subtasks — remove links to summary tasks or milestones.",
        });
      if (summary && r.predecessors.length)
        list.push({
          level: "warn",
          text: "Summary tasks organise work — put dependencies on the leaf tasks underneath.",
        });
      // Allocations can't start before or end after the task (e.g. after it is shortened or moved).
      const span = !summary && !milestone ? allocationSpan(r.resources) : null;
      if (span && c && outsideWindow(span.start, span.end, { start: c.start, end: c.finish }))
        list.push({
          level: "error",
          text: `Allocations run ${fmt(span.start)} – ${fmt(span.end)}, outside the task's ${fmt(c.start)} – ${fmt(c.finish)}. Adjust the resource dates.`,
        });
      return list;
    });
  }, [rows, computed]);

  const errorCount = issues.reduce((t, l) => t + l.filter((x) => x.level === "error").length, 0);
  const warnCount = issues.reduce((t, l) => t + l.filter((x) => x.level === "warn").length, 0);
  const nameMissing = (i: number) => !rows[i]?.name.trim();

  /** `tag` groups repeated edits of one cell (e.g. typing a name) into a single undo step. */
  const patch = (i: number, p: Partial<Row>, tag?: string) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)), tag);

  const focusRow = (id: string) =>
    requestAnimationFrame(() => inputs.current[id]?.focus());

  /** Insert a new row after row `i`: inside a summary it becomes its first subtask, otherwise a sibling. */
  const insertRow = (i: number, opts: { child?: boolean; duration?: number } = {}) => {
    if (!guardAdd()) return;
    const prev = rows[i];
    if (opts.child && prev?.duration === 0) {
      flag("A milestone can't have children — add the subtask under a real task instead.");
      return;
    }
    const nested = !!prev && (opts.child || isSummary(i));
    const level = prev ? prev.level + (nested ? 1 : 0) : 0;
    const start = !prev ? today() : nested ? prev.start : addWorkDays(prev.start, Math.max(1, prev.duration));
    const row: Row = { ...newRow(level, start), duration: opts.duration ?? 1 };
    setRows((rs) => [...rs.slice(0, i + 1), row, ...rs.slice(i + 1)]);
    if (prev && collapsed.has(prev.uid)) {
      setCollapsed((c) => {
        const next = new Set(c);
        next.delete(prev.uid);
        return next;
      });
    }
    if (filter !== "all") setFilter("all");
    setActive(row.uid);
    focusRow(row.uid);
  };
  const insertAfter = (i: number) => insertRow(i);
  /** A milestone (0-duration) row; milestones can sit at any level but never have children. */
  const insertMilestoneAfter = (i: number) => insertRow(i, { duration: 0 });
  const insertChild = (i: number) => insertRow(i, { child: true });

  /** Start / end typed in Additional Details, applied only if they differ from the row's dates. */
  const dateSpan = (i: number, start: string, end: string): Partial<Row> => {
    const row = rows[i];
    const c = computed[i];
    if (!row || isSummary(i) || row.duration === 0 || !start || !end || end < start) return {};
    if (start === (c?.start || row.start) && end === c?.finish) return {};
    const s = snapWork(start);
    const e = snapWork(end, -1);
    const days = Math.max(1, workDays(s, e) + 1);
    if (days > MAX_TASK_DAYS) flag(`${MAX_TASK_TEXT}, so it now finishes ${fmt(addWorkDays(s, MAX_TASK_DAYS - 1))}.`, "info");
    return { start: s, duration: Math.min(MAX_TASK_DAYS, days) };
  };

  const removeRow = (i: number) => {
    const kids = childrenOf(i);
    setRows((rs) => rs.filter((_, j) => j !== i && !kids.includes(j)));
    setConfirmRemove(null);
    setActive(null);
  };

  const closeRow = (i: number) => {
    const r = rows[i];
    if (r && !r.name.trim()) {
      setRows((rs) => rs.filter((_, j) => j !== i));
    }
    setActive(null);
  };

  const askRemove = (i: number) => {
    const r = rows[i];
    if (!r) return;
    // Tasks with actual time logged (the row itself or anything under it) can't be deleted.
    const withTime = [i, ...childrenOf(i)].map((j) => rows[j]).filter((x) => (x?.actualHours ?? 0) > 0);
    if (withTime.length) {
      flag(
        withTime.length === 1 && withTime[0] === r
          ? `"${r.name || "This task"}" has actual time logged, so it can't be removed.`
          : `"${r.name || "This task"}" can't be removed: ${withTime.map((x) => `"${x!.name}"`).join(", ")} ${withTime.length === 1 ? "has" : "have"} actual time logged.`,
      );
      return;
    }
    setConfirmRemove({
      index: i,
      name: r.name || `Row ${wbs[i]}`,
    });
  };

  /** Moving a summary shifts its whole branch by the same number of days. */
  const shiftBranch = (i: number, iso: string) => {
    const cur = rows[i];
    if (!cur || !iso) return;
    const delta = workDays(computed[i]?.start || cur.start, iso);
    if (!delta) return;
    const kids = childrenOf(i);
    setRows((rs) =>
      rs.map((r, j) =>
        j === i || kids.includes(j) ? { ...r, start: addWorkDays(r.start, delta) } : r,
      ),
    );
  };

  /** Milestones can be children but can't have children. */
  const setDuration = (i: number, duration: number) => {
    if (!Number.isFinite(duration)) return;
    if (duration < 0) {
      flag("Duration can't be negative — use 0 for a milestone.");
      return;
    }
    const d = Math.max(0, duration);
    if (d === 0 && isSummary(i)) {
      flag("A summary task can't be a milestone — it rolls up its subtasks.");
      return;
    }
    if (isSummary(i)) {
      const start = computed[i]?.start || rows[i]?.start || "";
      setFinish(i, addWorkDays(start, Math.max(1, d) - 1));
      return;
    }
    if (d > MAX_TASK_DAYS) flag(`${MAX_TASK_TEXT}, so the duration was set to ${MAX_TASK_DAYS}.`, "info");
    patch(i, { duration: Math.min(d, MAX_TASK_DAYS) }, `duration:${rows[i]?.uid}`);
  };

  /** Editing the finish date keeps the start and re-derives the duration. */
  function setFinish(i: number, iso: string) {
    const cur = rows[i];
    if (!cur || !iso) return;
    if (isSummary(i)) {
      // stretch or shrink the last child so the branch ends on the new date
      const kids = childrenOf(i);
      const last = kids.reduce(
        (best, k) => ((computed[k]?.finish ?? "") > (computed[best]?.finish ?? "") ? k : best),
        kids[0] ?? -1,
      );
      if (last >= 0) setFinish(last, iso);
      return;
    }
    const start = computed[i]?.start || cur.start;
    const days = workDays(start, iso) + 1;
    if (days < 1) {
      flag(`Finish can't be before the start date (${fmt(start)}).`);
      return;
    }
    if (cur.duration === 0) {
      flag("Milestones have no duration — move the start date instead.");
      return;
    }
    if (days > MAX_TASK_DAYS) flag(`${MAX_TASK_TEXT}, so the finish was set to ${fmt(addWorkDays(start, MAX_TASK_DAYS - 1))}.`, "info");
    patch(i, { duration: Math.min(days, MAX_TASK_DAYS) });
  }

  const indent = (i: number, dir: 1 | -1) => {
    const cur = rows[i];
    const prev = rows[i - 1];
    if (!cur) return;
    if (dir === -1 && cur.level === 0) {
      flag(`"${cur.name || "This task"}" is already at the top level.`);
      return;
    }
    if (dir === 1 && !prev) {
      flag("The first row can't be indented — it has no summary task above it.");
      return;
    }
    // a milestone can't have children, so nothing can be indented under a milestone
    if (dir === 1 && prev?.duration === 0 && prev.level >= cur.level) {
      flag("A milestone can't have children — indent under a real task instead.");
      return;
    }
    const next =
      dir === 1
        ? Math.min((prev?.level ?? 0) + 1, cur.level + 1)
        : Math.max(0, cur.level - 1);
    const delta = next - cur.level;
    if (!delta) {
      if (dir === 1)
        flag(
          `"${cur.name || "This task"}" can't be indented further — it's already a subtask of "${
            prev?.name || `row ${wbs[i - 1] ?? ""}`
          }".`,
        );
      return;
    }
    const kids = childrenOf(i);
    setRows((rs) =>
      rs.map((r, j) => (j === i || kids.includes(j) ? { ...r, level: r.level + delta } : r)),
    );
    setActive(cur.uid);
  };


  /** Turn a row into a summary/parent task by indenting the row below it. */
  const makeParent = (i: number) => {
    const cur = rows[i];
    if (!cur) return;
    if (cur.duration === 0) {
      flag("A milestone can't have children — give it a duration first.");
      return;
    }
    if (isSummary(i)) {
      flag(`"${cur.name || "This task"}" is already a summary task.`);
      return;
    }
    const nextRow = rows[i + 1];
    if (nextRow && nextRow.duration !== 0 && nextRow.level <= cur.level) {
      indent(i + 1, 1);
      setActive(nextRow.uid);
      focusRow(nextRow.uid);
      return;
    }
    if (!guardAdd()) return;
    const child = newRow(cur.level + 1, cur.start);
    setRows((rs) => [...rs.slice(0, i + 1), child, ...rs.slice(i + 1)]);
    setActive(child.uid);
    focusRow(child.uid);
  };

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const cur = rows[i];
    const mod = e.altKey || e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (e.key === "Escape") {
      e.preventDefault();
      (e.target as HTMLElement).blur();
      closeRow(i);
    } else if (mod && k === "p") {
      e.preventDefault();
      makeParent(i);
    } else if (mod && (k === "s" || k === "t" || k === "m")) {
      e.preventDefault();
      setKind(i, k === "s" ? "summary" : k === "t" ? "task" : "milestone");
    } else if (mod && k === "d") {
      e.preventDefault();
      duplicateRow(i);
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      moveBranch(i, e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      insertAfter(i);
    } else if (e.key === "Tab") {
      e.preventDefault();
      indent(i, e.shiftKey ? -1 : 1);
    } else if (e.key === "Backspace" && cur && !cur.name && rows.length > 1) {
      e.preventDefault();
      askRemove(i);
    } else if (e.key === "ArrowDown" && rows[i + 1]) {
      e.preventDefault();
      focusRow(rows[i + 1]!.uid);
    } else if (e.key === "ArrowUp" && rows[i - 1]) {
      e.preventDefault();
      focusRow(rows[i - 1]!.uid);
    }
  };


  type RowKind = "summary" | "task" | "milestone";
  const kindOf = (i: number): RowKind =>
    isSummary(i) ? "summary" : (rows[i]?.duration ?? 1) === 0 ? "milestone" : "task";

  /** Explicitly switch a row between summary, task and milestone. */
  const setKind = (i: number, kind: RowKind) => {
    const cur = rows[i];
    if (!cur || kind === kindOf(i)) return;
    if (kind === "milestone") {
      if (isSummary(i)) {
        flag("Outdent its subtasks first — a summary task can't become a milestone.");
        return;
      }
      patch(i, { duration: 0 });
      return;
    }
    if (kind === "task") {
      if (isSummary(i)) {
        // promote every child out of this summary so it becomes a plain task
        const kids = childrenOf(i);
        setRows((rs) =>
          rs.map((r, j) => (kids.includes(j) ? { ...r, level: Math.max(0, r.level - 1) } : r)),
        );
        return;
      }
      patch(i, { duration: 1 });
      return;
    }
    // summary
    if (cur.duration === 0) {
      patch(i, { duration: 1 });
      requestAnimationFrame(() => makeParent(i));
      return;
    }
    makeParent(i);
  };

  /** Move a row and its whole branch above/below the neighbouring branch. */
  const moveBranch = (i: number, dir: 1 | -1) => {
    const cur = rows[i];
    if (!cur) return;
    const block = [i, ...childrenOf(i)];
    const size = block.length;
    if (dir === -1) {
      let j = i - 1;
      while (j >= 0 && (rows[j]?.level ?? 0) > cur.level) j--;
      if (j < 0 || (rows[j]?.level ?? 0) !== cur.level) {
        flag("This row is already first in its group.");
        return;
      }
      setRows((rs) => {
        const b = rs.slice(i, i + size);
        const rest = [...rs.slice(0, i), ...rs.slice(i + size)];
        return [...rest.slice(0, j), ...b, ...rest.slice(j)];
      });
    } else {
      const k = i + size;
      const nextRow = rows[k];
      if (!nextRow || nextRow.level < cur.level) {
        flag("This row is already last in its group.");
        return;
      }
      const nextSize = 1 + childrenOf(k).length;
      setRows((rs) => {
        const b = rs.slice(i, i + size);
        const rest = [...rs.slice(0, i), ...rs.slice(i + size)];
        const at = i + nextSize;
        return [...rest.slice(0, at), ...b, ...rest.slice(at)];
      });
    }
  };

  const duplicateRow = (i: number) => {
    if (!guardAdd()) return;
    const block = [i, ...childrenOf(i)];
    // Copies are new tasks: no logged time, and resources don't keep the original's allocation ids.
    const copies = block.map((j) => ({
      ...rows[j]!,
      uid: uid(),
      predecessors: [],
      actualHours: 0,
      // View-only users can't assign resources, so their copies start with none.
      resources: resourcesReadOnly ? [] : (rows[j]!.resources ?? []).map(({ allocationId: _allocationId, ...line }) => ({ ...line, key: uid() })),
    }));
    const firstCopyUid = copies[0]?.uid;
    setRows((rs) => {
      const at = i + block.length;
      return [...rs.slice(0, at), ...copies, ...rs.slice(at)];
    });
    if (firstCopyUid) {
      setActive(firstCopyUid);
      focusRow(firstCopyUid);
    }
  };

  // ---- drag & drop reordering / re-parenting -------------------------------
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ uid: string; mode: "before" | "child" | "after" } | null>(
    null,
  );

  const dropMode = (e: React.DragEvent, target: number): "before" | "child" | "after" => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - box.top) / Math.max(1, box.height);
    void target;
    if (y < 0.3) return "before";
    if (y > 0.7) return "after";
    return "child";
  };

  const onRowDragOver = (e: React.DragEvent, i: number) => {
    if (drag === null) return;
    const from = rows.findIndex((r) => r.uid === drag);
    if (from < 0) return;
    const block = new Set([from, ...childrenOf(from)]);
    if (block.has(i)) {
      setDrop(null);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDrop({ uid: rows[i]!.uid, mode: dropMode(e, i) });
  };

  const applyDrop = (fromUid: string, targetUid: string, mode: "before" | "child" | "after") => {
    const from = rows.findIndex((r) => r.uid === fromUid);
    const target = rows.findIndex((r) => r.uid === targetUid);
    const moved = rows[from];
    const onto = rows[target];
    if (from < 0 || target < 0 || !moved || !onto) return;
    const block = [from, ...childrenOf(from)];
    if (block.includes(target)) {
      flag("A task can't be moved inside its own branch.");
      return;
    }
    if (mode === "child" && onto.duration === 0 && childrenOf(target).length === 0) {
      flag("A milestone can't have children — drop above or below it instead.");
      return;
    }

    const size = block.length;
    const blockRows = rows.slice(from, from + size);
    const rest = [...rows.slice(0, from), ...rows.slice(from + size)];
    const t = rest.findIndex((r) => r.uid === targetUid);
    let insertAt = mode === "before" ? t : t + 1;
    if (mode === "after") {
      let j = t + 1;
      while (j < rest.length && (rest[j]?.level ?? -1) > onto.level) j++;
      insertAt = j;
    }

    const newLevel = mode === "child" ? onto.level + 1 : onto.level;
    const delta = newLevel - moved.level;
    const shifted = blockRows.map((r) => ({ ...r, level: Math.max(0, r.level + delta) }));
    setRows([...rest.slice(0, insertAt), ...shifted, ...rest.slice(insertAt)]);
    setActive(fromUid);
  };


  const milestones = rows.filter((r, i) => r.duration === 0 && !isSummary(i)).length;
  const summaries = rows.filter((_, i) => isSummary(i)).length;

  /** What Save would send: new/changed rows, and saved rows that are no longer in the grid. */
  const pending = useMemo(() => {
    const ids = new Set(rows.map((r) => r.uid));
    return {
      changed: withParents(rows).filter((r) => saved.sigs.get(r.uid) !== rowSignature(r)),
      removed: saved.enriched.filter((r) => !ids.has(r.uid)),
      // A pure move (same parent) changes no row signature, so the sequence is compared on its own.
      orderChanged: rows.map((r) => r.uid).join() !== saved.rows.map((r) => r.uid).join(),
    };
  }, [rows, saved]);
  const dirtyCount = pending.changed.length + pending.removed.length + (pending.orderChanged ? 1 : 0);
  const dirty = dirtyCount > 0;

  useEffect(() => {
    onDirtyChange?.(dirty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

  // Warn before closing or reloading the tab with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const activeIndex = rows.findIndex((r) => r.uid === active);
  /** Toolbar inserts go after the active row, or at the end of the grid. */
  const anchor = activeIndex >= 0 ? activeIndex : rows.length - 1;
  const addBlocked = errorCount > 0 ? `Fix ${errorCount} error${errorCount > 1 ? "s" : ""} first` : undefined;
  const anchorHint =
    addBlocked ?? (rows[anchor] ? `Adds after row ${wbs[anchor]} ${rows[anchor]?.name || "(untitled)"}` : undefined);

  /** Discard every unsaved edit (undoable). */
  const discard = () => {
    commit(saved.rows);
    setActive(null);
    toast("Changes discarded", { action: { label: "Undo", onClick: undo } });
  };

  const askClear = () => {
    setMoreOpen(false);
    const withTime = rows.filter((r) => (r.actualHours ?? 0) > 0);
    if (withTime.length) {
      flag(
        `The schedule can't be cleared: ${withTime.map((x) => `"${x.name}"`).join(", ")} ${
          withTime.length === 1 ? "has" : "have"
        } actual time logged. Remove the other tasks one by one instead.`,
      );
      return;
    }
    setConfirmClear(true);
  };

  /** Move to the next row with an error (or warning), revealing it if it's collapsed or filtered out. */
  const jumpToIssue = (level: "error" | "warn") => {
    const hits = issues.flatMap((l, i) => (l.some((x) => x.level === level) ? [i] : []));
    if (!hits.length) return;
    const i = hits.find((j) => j > activeIndex) ?? hits[0]!;
    const r = rows[i]!;
    if (hiddenRows.has(r.uid) || (filter !== "all" && kindOf(i) !== filter)) {
      setCollapsed(new Set());
      setFilter("all");
    }
    setActive(r.uid);
    focusRow(r.uid);
  };

  /** Row whose "more actions" menu is open. */
  const [menuFor, setMenuFor] = useState<string | null>(null);

  /** Floating action bar under the active row: hidden with ✕ until another row is selected, and
   *  flipped above the row when there's no room below it inside the grid's scroll box. When there's
   *  no room above either (a grid of one or two rows), the scroll box grows by `barRoom` px to fit it. */
  const [barHidden, setBarHidden] = useState(false);
  const [barUp, setBarUp] = useState(false);
  const [barRoom, setBarRoom] = useState(0);
  useEffect(() => setBarHidden(false), [active]);
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (!box || !active || barHidden) {
      setBarRoom(0);
      return;
    }
    const measure = () => {
      const row = box.querySelector<HTMLElement>("tbody tr.is-active");
      if (!row) return setBarRoom(0);
      const r = row.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const head = box.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      // The page's sticky save bar also covers the bottom of the viewport.
      const saveTop = rootRef.current?.querySelector(".sched-savebar")?.getBoundingClientRect().top ?? Infinity;
      const bottom = Math.min(b.bottom, saveTop, window.innerHeight);
      // Below the last row the bar would always overflow the grid's scroll box (and be clipped).
      const last = !row.nextElementSibling;
      const up = (last || r.bottom + 44 > bottom) && r.top - 44 > b.top + head;
      setBarUp(up);
      // Shown below: how far it would run past the end of the table (measured against the table, not
      // the box, so the added padding doesn't feed back into the next measurement).
      const barHeight = row.querySelector<HTMLElement>(".row-actions-float")?.offsetHeight ?? 36;
      const tableBottom = box.querySelector("table")?.getBoundingClientRect().bottom ?? r.bottom;
      setBarRoom(up ? 0 : Math.max(0, Math.ceil(r.bottom + barHeight + 4 - tableBottom)));
    };
    measure();
    // Capture phase catches both the grid's own scrolling and the page's.
    window.addEventListener("scroll", measure, { capture: true, passive: true });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure, { capture: true });
      window.removeEventListener("resize", measure);
    };
  }, [active, rows, filter, collapsed, showTimeline, barHidden]);
  const [moreOpen, setMoreOpen] = useState(false);
  const menu = (fn: () => void) => () => {
    setMenuFor(null);
    fn();
  };

  const handleSubmit = async () => {
    if (errorCount > 0) return;
    const { changed, removed, orderChanged } = pending;
    const current = rows;

    setSubmitting(true);
    try {
      if (onSubmit) await onSubmit({ projectId, rows: changed, deleted: removed, order: current.map((r) => r.uid) });
      // The submitted state becomes the new baseline.
      setSaved(snapshot(current));
      toast.success(
        changed.length || removed.length ? "Schedule saved" : orderChanged ? "Task order saved" : "No changes to save",
        {
          description:
            changed.length || removed.length
              ? `${changed.length} task${changed.length === 1 ? "" : "s"} updated${
                  removed.length ? ` · ${removed.length} removed` : ""
                }.`
              : orderChanged
                ? "Tasks will open in this order."
                : "Everything is already up to date.",
        },
      );
    } catch (err) {
      toast.error("Could not save schedule", {
        description: err instanceof Error ? err.message : "Please try again.",
      });
      throw err;
    } finally {
      setSubmitting(false);
    }
  };


  return (
    <>
      <div className="sched-builder" ref={rootRef}>
        <Card pad={false} style={{ position: "relative" }}>
          {(loading || submitting) && (
            <div className="sched-loading" role="status" aria-live="polite">
              <Loader2 className="spin" size={22} />
              <span>{submitting ? "Saving schedule…" : "Loading tasks…"}</span>
            </div>
          )}

          <div className="list-toolbar sched-toolbar-main">
            <span className="sched-toolbar-label">Add</span>
            <button className="btn sm" disabled={!!addBlocked} title={anchorHint} onClick={() => insertAfter(anchor)}>
              <Plus size={13} /> Task
            </button>
            <button
              className="btn sm"
              disabled={!!addBlocked || rows.length === 0}
              title={addBlocked ?? (rows[anchor] ? `Adds a subtask under row ${wbs[anchor]}` : undefined)}
              onClick={() => insertChild(anchor)}
            >
              <IndentIncrease size={13} /> Subtask
            </button>
            <button className="btn sm" disabled={!!addBlocked} title={anchorHint} onClick={() => insertMilestoneAfter(anchor)}>
              <Diamond size={12} /> Milestone
            </button>

            <span className="sched-toolbar-sep" aria-hidden="true" />

            <div className="sched-filter" role="group" aria-label="Show rows">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`filter-chip${filter === f.id ? " is-active" : ""}`}
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              className="icon-btn sm"
              title="Expand all"
              aria-label="Expand all"
              onClick={() => setCollapsed(new Set())}
              disabled={filter !== "all" || collapsed.size === 0}
            >
              <ChevronsUpDown size={15} />
            </button>
            <button
              className="icon-btn sm"
              title="Collapse all"
              aria-label="Collapse all"
              onClick={() => setCollapsed(new Set(rows.filter((_, i) => isSummary(i)).map((r) => r.uid)))}
              disabled={filter !== "all" || summaries === 0}
            >
              <ChevronsDownUp size={15} />
            </button>
            <button
              className={`icon-btn sm${showTimeline ? " active" : ""}`}
              title={showTimeline ? "Hide timeline" : "Show timeline"}
              aria-label="Timeline"
              aria-pressed={showTimeline}
              onClick={() => setShowTimeline((v) => !v)}
              disabled={rows.length === 0}
            >
              <ChartGantt size={15} />
            </button>

            <span className="spacer" />

            <button className="icon-btn sm" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!past.current.length} onClick={undo}>
              <Undo2 size={15} />
            </button>
            <button className="icon-btn sm" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!future.current.length} onClick={redo}>
              <Redo2 size={15} />
            </button>
            <Popover>
              <PopoverTrigger asChild>
                <button className="icon-btn sm" title="Keyboard shortcuts" aria-label="Keyboard shortcuts">
                  <Keyboard size={15} />
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 p-3 z-[60]">
                <div className="sched-shortcuts-title">Keyboard shortcuts</div>
                <dl className="sched-shortcuts">
                  {SHORTCUTS.map(([k, label]) => (
                    <div key={k}>
                      <dt>
                        <span className="kbd">{k}</span>
                      </dt>
                      <dd>{label}</dd>
                    </div>
                  ))}
                </dl>
                <div className="sched-shortcuts-foot">Durations are in working days · 0 days makes a milestone.</div>
              </PopoverContent>
            </Popover>
            <Popover open={moreOpen} onOpenChange={setMoreOpen}>
              <PopoverTrigger asChild>
                <button className="icon-btn sm" title="More" aria-label="More schedule actions">
                  <MoreHorizontal size={15} />
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-56 p-1 z-[60]">
                <MenuItem icon={Trash2} label="Clear schedule…" danger onSelect={askClear} />
              </PopoverContent>
            </Popover>
          </div>

          {notice && (
            <div className={`notice-bar ${notice.tone}`} role="status">
              {notice.tone === "info" ? <Info size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}
              <span>{notice.text}</span>
              <span className="spacer" />
              <button className="icon-btn sm" onClick={() => setNotice(null)} aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          )}

          {rows.length === 0 ? (
            <Empty
              title="No tasks yet"
              sub="Add a first task, then press Enter for the next one and Tab to nest it."
              action={
                <button className="btn primary sm" onClick={() => insertAfter(-1)}>
                  <Plus size={13} /> Add first task
                </button>
              }
            />
          ) : (
            <div className="sched-table-scroll" ref={scrollRef} style={barRoom ? { paddingBottom: barRoom } : undefined}>
            <table className="table compact sched-grid">

              <thead>
                <tr>
                  <th className="col-id">
                    # <span className="wbs-code">WBS</span>
                  </th>
                  <th style={{ minWidth: 300 }} className="col-name">Task name</th>
                  <th style={{ width: 100, minWidth: 100 }} className="num">
                    Duration
                  </th>
                  <th style={{ width: 140, minWidth: 140 }}>Start</th>
                  <th style={{ width: 130, minWidth: 130 }}>Finish</th>
                  <th style={{ width: 160, minWidth: 160 }}>Predecessors</th>
                  <th style={{ width: 180, minWidth: 180 }}>Resource</th>
                  {timeline && (
                    <th ref={timelineHeadRef} className="col-timeline" style={{ width: timeline.width, minWidth: timeline.width }}>
                      <span className="sr-only">Timeline</span>
                      <div className="sched-tl-head" style={{ width: timeline.width }} aria-hidden="true">
                        <div className="sched-tl-months">
                          {timeline.months.map((m) => (
                            <span key={m.key} style={{ left: m.left, width: m.width }}>
                              {m.label}
                            </span>
                          ))}
                        </div>
                        <div className="sched-tl-days">
                          {timeline.ticks.map((t) => (
                            <span key={t.key} className={t.off ? "is-off" : undefined} style={{ left: t.left, width: timeline.dayW >= 24 ? timeline.dayW : undefined }}>
                              {t.label}
                            </span>
                          ))}
                        </div>
                      </div>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const summary = isSummary(i);
                  const milestone = !summary && r.duration === 0;
                  const c = computed[i] ?? {
                    start: r.start,
                    finish: r.start,
                    duration: r.duration,
                  };

                  // Hierarchy collapse + quick filter visibility.
                  if (filter === "all" ? hiddenRows.has(r.uid) : kindOf(i) !== filter) {
                    return null;
                  }
                  const isCollapsed = collapsed.has(r.uid);
                  const rowIssues = issues[i] ?? [];
                  const hasError = rowIssues.some((x) => x.level === "error");
                  const driven = !summary && r.predecessors.length > 0 && c.start !== r.start;
                  const issuesId = `sched-issues-${r.uid}`;

                  return (
                    <tr
                      key={r.uid}
                      onFocusCapture={() => setActive(r.uid)}
                      onMouseDown={() => {
                        setActive(r.uid);
                        // Clicking the row again brings back a bar hidden with ✕.
                        setBarHidden(false);
                      }}
                      onDragOver={(e) => onRowDragOver(e, i)}
                      onDragLeave={() => setDrop((d) => (d?.uid === r.uid ? null : d))}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (drag && drop?.uid === r.uid) applyDrop(drag, r.uid, drop.mode);
                        setDrag(null);
                        setDrop(null);
                      }}
                      className={[
                        hasError ? "has-error" : "",
                        active === r.uid ? "is-active" : "",
                        drag === r.uid ? "is-dragging" : "",
                        drop?.uid === r.uid ? `drop-${drop.mode}` : "",
                        milestone ? "is-milestone" : "",
                        summary ? "is-summary" : "",
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined}
                    >
                      <td className="col-id mono-tnum">
                        <span
                          className="drag-handle"
                          draggable
                          role="button"
                          tabIndex={-1}
                          aria-label={`Drag row ${wbs[i]} to move or re-parent it`}
                          title="Drag to move · drop on the middle of a task to make it a subtask"
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", r.uid);
                            setDrag(r.uid);
                            setActive(r.uid);
                          }}
                          onDragEnd={() => {
                            setDrag(null);
                            setDrop(null);
                          }}
                        >
                          <GripVertical size={13} />
                        </span>
                        <span className="row-num">{wbs[i]}</span>
                        <span className="wbs-code" title={`WBS ${wbsCodes[i]}`}>
                          {wbsCodes[i]}
                        </span>
                      </td>
                      <td
                        className={`col-name${r.level > 0 ? " is-indented" : ""}`}
                        style={{ paddingLeft: 12 + r.level * 26 }}
                        data-level={r.level}
                      >
                        {r.level > 0 && (
                          <span className="hierarchy-guides" aria-hidden="true">
                            {Array.from({ length: r.level }, (_, depth) => (
                              <span
                                key={depth}
                                className={`hierarchy-guide${depth === r.level - 1 ? " is-current" : ""}`}
                                style={{ left: 20 + depth * 26 }}
                              />
                            ))}
                          </span>
                        )}
                        <div className="schedule-name-editor">
                          {summary ? (
                            <button
                              className="caret-btn"
                              aria-label={isCollapsed ? "Expand subtasks" : "Collapse subtasks"}
                              aria-expanded={!isCollapsed}
                              title={isCollapsed ? "Expand" : "Collapse"}
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                setCollapsed((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(r.uid)) next.delete(r.uid);
                                  else next.add(r.uid);
                                  return next;
                                });
                              }}
                            >
                              <span className={isCollapsed ? "caret caret-c" : "caret"} />
                            </button>
                          ) : milestone ? (
                            <span className="caret-spacer ms-glyph" title="Milestone">
                              <Diamond size={11} aria-hidden="true" />
                            </span>
                          ) : (
                            <span className="caret-spacer" />
                          )}

                          <input
                            ref={(el) => {
                              inputs.current[r.uid] = el;
                            }}
                            className={`inp bare${nameMissing(i) ? " is-required" : ""}`}
                            placeholder={
                              summary ? "Summary task" : milestone ? "Milestone name" : "Task name"
                            }
                            value={r.name}
                            style={{ fontWeight: summary ? 600 : 400, width: "100%", minWidth: 0 }}
                            aria-invalid={nameMissing(i)}
                            aria-describedby={rowIssues.length ? issuesId : undefined}
                            onKeyDown={(e) => onKey(e, i)}
                            onChange={(e) => patch(i, { name: e.target.value.slice(0, 120) }, `name:${r.uid}`)}
                          />
                          {rowIssues.length > 0 && (
                            <Popover>
                              <PopoverTrigger asChild>
                                <button
                                  type="button"
                                  className={`issue-btn ${hasError ? "error" : "warn"}`}
                                  aria-label={`${rowIssues.length} issue${rowIssues.length > 1 ? "s" : ""} on this row`}
                                  title={rowIssues.map((x) => x.text).join("\n")}
                                >
                                  {hasError ? <AlertTriangle size={14} /> : <CircleAlert size={14} />}
                                </button>
                              </PopoverTrigger>
                              <PopoverContent align="end" className="w-80 p-2 z-[60]">
                                <ul className="issue-list">
                                  {rowIssues.map((x, k) => (
                                    <li key={k} className={x.level}>
                                      {x.level === "error" ? <AlertTriangle size={13} /> : <CircleAlert size={13} />}
                                      <span>{x.text}</span>
                                    </li>
                                  ))}
                                </ul>
                              </PopoverContent>
                            </Popover>
                          )}
                          <span id={issuesId} className="sr-only">
                            {rowIssues.map((x) => x.text).join(" ")}
                          </span>
                        </div>
                        {active === r.uid && drag === null && !barHidden && (
                          <div
                            className={`row-actions-float${barUp ? " is-up" : ""}`}
                            role="toolbar"
                            aria-label={`Actions for row ${wbs[i]}`}
                            // Keep focus in the row's input while clicking actions.
                            onMouseDown={(e) => e.preventDefault()}
                          >
                            <button type="button" className="btn ghost sm" disabled={!!addBlocked} title={addBlocked ?? "Insert a task below (Enter)"} onClick={() => insertAfter(i)}>
                              <Plus size={14} /> Task
                            </button>
                            {!milestone && (
                              <button type="button" className="btn ghost sm" disabled={!!addBlocked} title={addBlocked ?? "Add a subtask (Alt+P)"} onClick={() => insertChild(i)}>
                                <CornerDownRight size={14} /> Subtask
                              </button>
                            )}
                            <button type="button" className="btn ghost sm" disabled={!!addBlocked} title={addBlocked ?? "Insert a milestone below"} onClick={() => insertMilestoneAfter(i)}>
                              <Diamond size={12} /> Milestone
                            </button>
                            <span className="row-actions-sep" />
                            <button type="button" className="btn ghost sm" title="Outdent (Shift+Tab)" onClick={() => indent(i, -1)}>
                              <IndentDecrease size={14} /> Outdent
                            </button>
                            <button type="button" className="btn ghost sm" title="Indent (Tab)" onClick={() => indent(i, 1)}>
                              <IndentIncrease size={14} /> Indent
                            </button>
                            <span className="row-actions-sep" />
                            <button
                              type="button"
                              className={`btn ghost sm${r.notes?.trim() ? " has-notes" : ""}`}
                              title="Notes, dates and resources"
                              onClick={() => setDetails({ uid: r.uid, focus: "notes" })}
                            >
                              <Paperclip size={14} /> Details
                            </button>
                            <Popover open={menuFor === r.uid} onOpenChange={(o) => setMenuFor(o ? r.uid : null)}>
                              <PopoverTrigger asChild>
                                <button type="button" className="btn ghost sm" title="Duplicate or move" aria-label="More actions">
                                  <MoreHorizontal size={14} />
                                </button>
                              </PopoverTrigger>
                              <PopoverContent align="start" className="w-56 p-1 z-[60]">
                                <MenuItem icon={Copy} label="Duplicate" kbd="Alt+D" onSelect={menu(() => duplicateRow(i))} />
                                <MenuItem icon={ArrowUp} label="Move up" kbd="Alt+↑" onSelect={menu(() => moveBranch(i, -1))} />
                                <MenuItem icon={ArrowDown} label="Move down" kbd="Alt+↓" onSelect={menu(() => moveBranch(i, 1))} />
                              </PopoverContent>
                            </Popover>
                            <span className="row-actions-sep" />
                            <button type="button" className="btn ghost sm danger" onClick={() => askRemove(i)}>
                              <Trash2 size={14} /> Remove
                            </button>
                            <button type="button" className="btn ghost sm" title="Hide (Esc)" aria-label="Hide row actions" onClick={() => setBarHidden(true)}>
                              <X size={14} />
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="num">
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <input
                            className={`inp bare num-inp${summary ? " is-derived" : ""}`}
                            type="number"
                            min={0}
                            max={summary ? undefined : MAX_TASK_DAYS}
                            value={summary ? c.duration : r.duration}
                            title={summary ? "Rolled up from subtasks · changing it stretches the last subtask" : undefined}
                            onKeyDown={(e) => onKey(e, i)}
                            onChange={(e) => setDuration(i, Number(e.target.value))}
                          />
                          <span className="muted text-xs">d</span>
                        </div>
                      </td>
                      <td>
                        <div className="date-cell">
                        <input
                          className={`inp bare${summary || driven ? " is-derived" : ""}`}
                          type="date"
                          value={c.start || r.start}
                          title={
                            summary
                              ? "Earliest subtask start · changing it moves the whole branch"
                              : r.predecessors.length
                                ? "Driven by predecessors — a later date can be set manually"
                                : undefined
                          }
                          onChange={(e) => {
                            const v = e.target.value;
                            if (!v) return;
                            if (summary) {
                              shiftBranch(i, v);
                              return;
                            }
                            patch(i, { start: snapWork(v) });
                            if (r.predecessors.length && v < (c.start || v))
                              flag(
                                "That date is earlier than the predecessor constraint — the schedule keeps the driving date.",
                              );
                          }}
                        />
                        {driven && (
                          <Link2
                            size={12}
                            className="driven-icon"
                            aria-label="Start driven by a predecessor"
                          />
                        )}
                        </div>
                      </td>
                      <td>
                        <input
                          className={`inp bare${summary ? " is-derived" : ""}`}
                          type="date"
                          value={c.finish}
                          min={c.start}
                          title={summary ? "Latest subtask finish · changing it stretches the last subtask" : undefined}
                          onChange={(e) =>
                            milestone
                              ? patch(i, { start: snapWork(e.target.value) })
                              : setFinish(i, e.target.value)
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`cell-btn${r.predecessors.length ? "" : " empty"}`}
                          onClick={() => setPicker({ index: i })}
                        >
                          {r.predecessors.length
                            ? r.predecessors
                                .map((l) =>
                                  linkLabel(l, wbs[rows.findIndex((x) => x.uid === l.id)] ?? "?"),
                                )
                                .join(", ")
                            : "Add…"}
                        </button>
                      </td>
                      <td>
                        {summary || milestone ? (
                          <span className="muted" title="Resources can only be added to tasks">
                            —
                          </span>
                        ) : (
                          <button
                            type="button"
                            className={`cell-btn${r.resources?.length ? "" : " empty"}`}
                            title={r.resources
                              ?.map(
                                (x) =>
                                  `${x.resource?.name ?? "?"}: ${
                                    RESOURCE_TYPES.find((t) => t.id === (x.resourceType || "1"))?.name ?? ""
                                  }`,
                              )
                              .join(", ")}
                            onClick={() => setDetails({ uid: r.uid, focus: "resources" })}
                          >
                            {r.resources?.length
                              ? r.resources.map((x) => x.resource?.name ?? "?").join(", ")
                              : "Add…"}
                          </button>
                        )}
                      </td>
                      {timeline && (
                        <td className="col-timeline">
                          <div className="gantt-track sched-tl-track" style={{ backgroundImage: timeline.background }}>
                            {c.start &&
                              (() => {
                                const finish = c.finish || c.start;
                                const left = dayDiff(timeline.origin, c.start) * timeline.dayW;
                                const label = `${r.name || "(untitled)"}: ${fmt(c.start)}${milestone ? "" : ` – ${fmt(finish)} · ${c.duration}d`}`;
                                return milestone ? (
                                  <span
                                    className="gantt-milestone"
                                    role="img"
                                    aria-label={label}
                                    title={label}
                                    style={{ left: left + timeline.dayW / 2 - 5 }}
                                  />
                                ) : (
                                  <span
                                    className={`gantt-bar${summary ? " summary" : ""}`}
                                    role="img"
                                    aria-label={label}
                                    title={label}
                                    style={{ left: left + 1, width: (dayDiff(c.start, finish) + 1) * timeline.dayW - 2 }}
                                  />
                                );
                              })()}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
        </Card>

        <div className="sched-savebar" role="region" aria-label="Save schedule">
          <span className={`sched-save-state${dirty ? " is-dirty" : ""}`}>
            <span className="dot" aria-hidden="true" />
            {dirty ? `${dirtyCount} unsaved change${dirtyCount === 1 ? "" : "s"}` : "All changes saved"}
          </span>
          {errorCount > 0 && (
            <button type="button" className="issue-chip error" title="Go to the next error" onClick={() => jumpToIssue("error")}>
              <AlertTriangle size={13} />
              {errorCount} error{errorCount > 1 ? "s" : ""}
            </button>
          )}
          {warnCount > 0 && (
            <button type="button" className="issue-chip warn" title="Go to the next warning" onClick={() => jumpToIssue("warn")}>
              <CircleAlert size={13} />
              {warnCount} warning{warnCount > 1 ? "s" : ""}
            </button>
          )}
          <span className="muted text-xs sched-stats">
            {rows.length} rows · {summaries} summary · {milestones} milestones
          </span>
          <span className="spacer" />
          <button className="btn" disabled={!dirty || submitting} onClick={discard}>
            Discard
          </button>
          <button
            className="btn primary"
            onClick={handleSubmit}
            disabled={!dirty || errorCount > 0 || submitting}
            title={errorCount ? "Fix the highlighted scheduling errors first" : !dirty ? "No changes to save" : undefined}
          >
            {submitting && <Loader2 className="spin" size={16} />}
            {submitting ? "Saving…" : "Save schedule"}
          </button>
        </div>
      </div>

      {(() => {
        const idx = rows.findIndex((r) => r.uid === details?.uid);
        const r = rows[idx];
        const c = computed[idx];
        return (
          <AdditionalDetailsModal
            key={details?.uid ?? "details-none"}
            open={!!r}
            taskName={r?.name}
            projectId={projectId}
            focus={details?.focus ?? "notes"}
            // Resources only apply to normal tasks (not summary tasks or milestones).
            showResources={idx >= 0 && !isSummary(idx) && r?.duration !== 0}
            resourcesReadOnly={resourcesReadOnly}
            maxDays={MAX_TASK_DAYS}
            value={{
              notes: r?.notes ?? "",
              start: c?.start || r?.start || "",
              end: c?.finish || c?.start || r?.start || "",
              baselineStart: r?.baselineStart || c?.start || r?.start || "",
              baselineEnd: r?.baselineEnd || c?.finish || "",
              resources: r?.resources ?? [],
              isNonBillable: !!r?.isNonBillable,
            }}
            onClose={() => setDetails(null)}
            onApply={({ start, end, ...details }) => {
              // Only on save: the Start / End typed in the form apply (resources must sit inside them).
              if (idx >= 0) patch(idx, { ...details, ...dateSpan(idx, start, end) });
              setDetails(null);
            }}
          />
        );
      })()}

      <PredecessorModal

        open={!!picker}
        subtitle={picker ? rows[picker.index]?.name || `Row ${wbs[picker.index] ?? ""}` : undefined}
        options={
          !picker
            ? []
            : rows
                .map((r, j) => ({ r, j }))
                // Only subtasks can be predecessors (not summary tasks or milestones).
                .filter(({ j }) => j !== picker.index && kindOf(j) === "task")
                .map(({ r, j }) => ({
                  id: r.uid,
                  label: r.name || "(untitled task)",
                  wbs: wbs[j] ?? "",
                }))
        }
        value={picker ? (rows[picker.index]?.predecessors ?? []) : []}
        blocked={
          picker ? (successorPaths[rows[picker.index]?.uid ?? ""] ?? {}) : {}
        }
        onClose={() => setPicker(null)}
        onApply={(links) => {
          if (picker) patch(picker.index, { predecessors: links });
          setPicker(null);
        }}
      />

      <ConfirmDialog
        open={!!confirmRemove}
        title="Remove task?"
        message={
          confirmRemove
            ? `Are you sure you want to remove "${confirmRemove.name}"?` +
              (childrenOf(confirmRemove.index).length
                ? ` Its ${childrenOf(confirmRemove.index).length} subtask(s) will also be removed.`
                : "")
            : ""
        }
        confirmLabel="Remove"
        onClose={() => setConfirmRemove(null)}
        onConfirm={() => confirmRemove && removeRow(confirmRemove.index)}
      />

      <ConfirmDialog
        open={confirmClear}
        title="Clear schedule?"
        message="This removes every task from the grid. Nothing changes in NetSuite until you save, and Undo (Ctrl+Z) brings the rows back."
        confirmLabel="Clear all"
        danger
        onClose={() => setConfirmClear(false)}
        onConfirm={() => {
          setRows([]);
          setActive(null);
          setConfirmClear(false);
        }}
      />

    </>
  );
}

/** One entry in a row or toolbar popover menu. */
function MenuItem({
  icon: Icon,
  label,
  kbd,
  danger = false,
  onSelect,
}: {
  icon: typeof Plus;
  label: string;
  kbd?: string;
  danger?: boolean;
  onSelect: () => void;
}) {
  return (
    <button type="button" className={`cmd-item sched-menu-item${danger ? " danger" : ""}`} onClick={onSelect}>
      <Icon size={14} aria-hidden="true" />
      <span>{label}</span>
      {kbd && <span className="meta">{kbd}</span>}
    </button>
  );
}
