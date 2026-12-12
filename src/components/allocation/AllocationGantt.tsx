import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { PersonAvatar } from "@/components/allocation/PersonAvatar";
import type { AssignmentActions } from "@/components/allocation/useAssignmentActions";
import {
  PRIORITY_TOKEN,
  type AllocationAssignment,
  type AllocationResource,
  type AllocationTask,
} from "@/lib/allocation-data";
import { isNonWorkingDay } from "@/lib/workweek";
import { outsideWindow, windowMessage } from "@/lib/allocation-holidays";
import { allocationPctFor, type AllocationLoad } from "@/lib/allocation-load";
import { ymd } from "@/lib/heatmap";
import { fmtDate } from "@/lib/utils";

/* ------------------------------------------------------------- geometry -- */

const DAY_MS = 86_400_000;
const MIN_W = 72;
const MAX_W = 320;
const STEP_W = 32;
const BUFFER_COLS = 0;
/** Shortest readable bar; sub-day spans at month scale would otherwise be a few px. */
const MIN_BAR_W = 26;
/** Below this width a bar shows no label (the text would render as an empty sliver). */
const LABEL_MIN_W = 56;

export type Scale = "day" | "week" | "month";

type Timeline = {
  startDate: Date;
  startIndex: number;
  months: number;
  days: number;
  monthLabels: string[];
};

function computeTimeline(spans: { start: string; end: string }[], scale: Scale): Timeline {
  const first = [...spans.map((s) => s.start)].sort()[0] ?? "2026-01-01";
  const last = [...spans.map((s) => s.end)].sort().reverse()[0] ?? first;

  let startDate = new Date(first + "T00:00:00Z");
  if (scale === "month") startDate = new Date(`${first.slice(0, 7)}-01T00:00:00Z`);
  else if (scale === "week") {
    const dow = (startDate.getUTCDay() + 6) % 7;
    startDate = new Date(startDate.getTime() - dow * DAY_MS);
  }

  const e = new Date(last + "T00:00:00Z");
  const months =
    (e.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
    (e.getUTCMonth() - startDate.getUTCMonth()) +
    1;
  const monthLabels = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + i, 1));
    return d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  });

  let days: number;
  if (scale === "month") {
    const end = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + months, 1));
    days = Math.round((end.getTime() - startDate.getTime()) / DAY_MS);
  } else {
    days = Math.round((e.getTime() - startDate.getTime()) / DAY_MS) + 1;
    if (scale === "week") days = Math.ceil(days / 7) * 7;
  }

  return {
    startDate,
    startIndex: startDate.getUTCFullYear() * 12 + startDate.getUTCMonth(),
    months,
    days: Math.max(1, days),
    monthLabels,
  };
}

function monthPos(iso: string, tl: Timeline, inclusiveEnd = false) {
  const d = new Date(iso + "T00:00:00Z");
  const idx = d.getUTCFullYear() * 12 + d.getUTCMonth() - tl.startIndex;
  const dim = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const day = d.getUTCDate() - (inclusiveEnd ? 0 : 1);
  return idx + day / dim;
}

function dayOffset(iso: string, tl: Timeline, inclusiveEnd = false) {
  const d = new Date(iso + "T00:00:00Z");
  return (d.getTime() - tl.startDate.getTime()) / DAY_MS + (inclusiveEnd ? 1 : 0);
}

function xFor(iso: string, tl: Timeline, scale: Scale, columnW: number, inclusiveEnd = false) {
  const buffer = BUFFER_COLS * columnW;
  if (scale === "month") return monthPos(iso, tl, inclusiveEnd) * columnW + buffer;
  const perCol = scale === "week" ? 7 : 1;
  return (dayOffset(iso, tl, inclusiveEnd) / perCol) * columnW + buffer;
}

function columnCount(tl: Timeline, scale: Scale) {
  const inner = scale === "month" ? tl.months : scale === "week" ? Math.ceil(tl.days / 7) : tl.days;
  return inner + BUFFER_COLS * 2;
}

function toISO(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** Shift an ISO date by `delta` columns at the current scale. */
function shiftISO(iso: string, delta: number, scale: Scale) {
  const d = new Date(iso + "T00:00:00Z");
  if (scale === "month") {
    const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta, 1));
    const dim = new Date(
      Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
    ).getUTCDate();
    target.setUTCDate(Math.min(d.getUTCDate(), dim));
    return toISO(target);
  }
  const span = scale === "week" ? 7 : 1;
  return toISO(new Date(d.getTime() + delta * span * DAY_MS));
}

/** Days from ISO date a to ISO date b (negative when b is earlier). */
function isoDayDiff(a: string, b: string) {
  return Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / DAY_MS);
}

/** Push a date off a weekend or holiday, forward for starts and backward for ends. */
function toWorkingDay(iso: string, dir: 1 | -1) {
  let d = new Date(iso + "T00:00:00Z");
  while (isNonWorkingDay(toISO(d))) d = new Date(d.getTime() + dir * DAY_MS);
  return toISO(d);
}

/** ISO-8601 week number of a UTC date. */
function isoWeek(d: Date) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 3 - ((t.getUTCDay() + 6) % 7));
  const jan4 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t.getTime() - jan4.getTime()) / DAY_MS - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
}

/**
 * New dates for an assignment moved (or, with `mode: "end"`, resized) by `delta` columns,
 * kept inside the window of `win` (the task it's on or over).
 */
function shiftSpan(
  span: { start: string; end: string },
  mode: "move" | "start" | "end",
  delta: number,
  scale: Scale,
  win: { start: string; end: string } | undefined,
) {
  if (delta === 0) return span;
  if (mode === "move") {
    let start = shiftISO(span.start, delta, scale);
    let end = shiftISO(span.end, delta, scale);
    if (scale === "day" && isNonWorkingDay(start)) {
      const shifted = toWorkingDay(start, delta < 0 ? -1 : 1);
      const days = isoDayDiff(start, shifted);
      start = shifted;
      end = shiftISO(end, days, "day");
    }
    // Slide the whole bar back inside the task rather than letting it hang over an edge.
    if (win && start < win.start) {
      end = shiftISO(end, isoDayDiff(start, win.start), "day");
      start = win.start;
    } else if (win && end > win.end) {
      start = shiftISO(start, isoDayDiff(end, win.end), "day");
      end = win.end;
    }
    return { start, end };
  }
  if (mode === "start") {
    let start = shiftISO(span.start, delta, scale);
    if (win && start < win.start) start = win.start;
    return { start: start > span.end ? span.end : start, end: span.end };
  }
  let end = shiftISO(span.end, delta, scale);
  if (win && end > win.end) end = win.end;
  return { start: span.start, end: end < span.start ? span.start : end };
}

type DragState = {
  id: string;
  mode: "move" | "start" | "end";
  originX: number;
  start: string;
  end: string;
  delta: number;
  moved: boolean;
  overTaskId?: string;
};

/* ---------------------------------------------------------------- props -- */

export type AllocationGanttProps = {
  /** Tasks after the page's filters. */
  tasks: AllocationTask[];
  resources: AllocationResource[];
  assignments: AllocationAssignment[];
  load: AllocationLoad;
  actions: AssignmentActions;
  /** Loaded date window (ISO, inclusive); the timeline always covers it. */
  window?: { start: string; end: string };
  scale: Scale;
  /** Zoom steps from the auto-fit column width (0 = fit). */
  zoomStep: number;
  showLabels: boolean;
  maxBodyHeight?: string;
};

const LEFT_W = 300;
const LEFT_W_NARROW = 160;
/** Gap between the Task / person column and the first timeline column. */
const GUTTER_W = 12;
const HEAD_H = 46;
const ROW_H = 34;

/* ------------------------------------------------------------ component -- */

export function AllocationGantt({
  tasks,
  resources,
  assignments,
  load,
  actions,
  window: loadedWindow,
  scale,
  zoomStep,
  showLabels,
  maxBodyHeight = "65vh",
}: AllocationGanttProps) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [drag, setDrag] = useState<DragState | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // --- pan (drag to scroll) inside the timeline, both axes ---
  const panRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [panning, setPanning] = useState(false);

  const insideTimeline = (e: React.PointerEvent) => {
    const el = scrollRef.current;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (
      e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
    );
  };

  const onPanDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const el = scrollRef.current;
    if (!el || !insideTimeline(e)) return;
    // never hijack bar drag / resize / buttons
    if ((e.target as HTMLElement).closest("[data-no-pan],button,input,select,a")) return;
    panRef.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
  };

  const onPanMove = (e: React.PointerEvent) => {
    const el = scrollRef.current;
    const d = panRef.current;
    if (!el || !d) return;
    if (!insideTimeline(e)) {
      endPan();
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!panning && Math.hypot(dx, dy) <= 4) return;
    if (!panning) setPanning(true);
    e.preventDefault();
    el.scrollLeft = d.left - dx;
    el.scrollTop = d.top - dy;
  };

  const endPan = () => {
    if (!panRef.current) return;
    panRef.current = null;
    setPanning(false);
  };

  const byResource = useMemo(() => new Map(resources.map((r) => [r.id, r] as const)), [resources]);
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t] as const)), [tasks]);

  const byTask = useMemo(() => {
    const map = new Map<string, AllocationAssignment[]>();
    tasks.forEach((t) => map.set(t.id, []));
    assignments.forEach((a) => map.get(a.taskId)?.push(a));
    return map;
  }, [tasks, assignments]);

  /** Group filtered tasks by project so the board reads project → task → resources. */
  const groups = useMemo(() => {
    const map = new Map<string, AllocationTask[]>();
    tasks.forEach((t) => map.set(t.project, [...(map.get(t.project) ?? []), t]));
    return [...map.entries()];
  }, [tasks]);

  const tl = useMemo(() => {
    const visibleIds = new Set(tasks.map((t) => t.id));
    return computeTimeline(
      [
        ...(loadedWindow ? [loadedWindow] : []),
        ...tasks,
        ...assignments.filter((a) => visibleIds.has(a.taskId)),
      ],
      scale,
    );
  }, [tasks, assignments, scale, loadedWindow]);

  const cols = columnCount(tl, scale);
  const innerCols = cols - BUFFER_COLS * 2;

  /** Available width of the scroll viewport, used to stretch the grid over blank space. */
  const [availW, setAvailW] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setAvailW(entry?.contentRect.width ?? 0));
    ro.observe(el);
    setAvailW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const leftW = showLabels ? (availW && availW < 640 ? LEFT_W_NARROW : LEFT_W) : 0;
  /** Breathing room between the Task / person column and the timeline; bars scroll under it. */
  const gutterW = showLabels ? GUTTER_W : 0;
  /** Everything pinned on the left: the column plus its gutter. */
  const frozenW = leftW + gutterW;

  /** Columns fit the free space at the scale's base width, then the zoom steps apply. */
  const columnW = useMemo(() => {
    const base = scale === "month" ? 128 : scale === "week" ? 96 : MIN_W;
    const usable = Math.max(0, availW - frozenW - 1);
    const fit = usable && cols ? Math.min(MAX_W, Math.max(base, Math.floor(usable / cols))) : base;
    return Math.min(MAX_W, Math.max(MIN_W, fit + zoomStep * STEP_W));
  }, [scale, availW, frozenW, cols, zoomStep]);
  const gridW = cols * columnW;

  // Today marker: a line through the body and a pill in the header, when today is on the timeline.
  const today = ymd(new Date());
  const todayStart = xFor(today, tl, scale, columnW);
  const todayX = todayStart + (xFor(today, tl, scale, columnW, true) - todayStart) / 2;
  const showToday = todayX >= 0 && todayX <= gridW;
  const todayCol = showToday ? Math.floor(todayStart / columnW) : -1;

  // Bring today into view once, when the board first has a width.
  const scrolledRef = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (scrolledRef.current || !el || !availW) return;
    scrolledRef.current = true;
    if (showToday) el.scrollLeft = Math.max(0, todayX - (availW - frozenW) * 0.25);
  }, [availW, showToday, todayX, frozenW]);

  const weekendCols = useMemo(() => {
    const set = new Set<number>();
    if (scale !== "day") return set;
    for (let i = 0; i < innerCols; i++) {
      if (isNonWorkingDay(toISO(new Date(tl.startDate.getTime() + i * DAY_MS)))) set.add(i + BUFFER_COLS);
    }
    return set;
  }, [scale, innerCols, tl]);

  const nameOf = (a: AllocationAssignment) => byResource.get(a.resourceId)?.name ?? a.resourceName ?? "Unknown";

  /** Live (possibly dragged) dates for an assignment, kept inside the window of the task it's on (or over). */
  function spanOf(a: AllocationAssignment) {
    if (!drag || drag.id !== a.id || drag.delta === 0) return { start: a.start, end: a.end };
    const win = byId.get(drag.mode === "move" ? (drag.overTaskId ?? a.taskId) : a.taskId);
    return shiftSpan({ start: drag.start, end: drag.end }, drag.mode, drag.delta, scale, win);
  }

  function beginDrag(e: React.PointerEvent, a: AllocationAssignment, mode: DragState["mode"]) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({
      id: a.id,
      mode,
      originX: e.clientX,
      start: a.start,
      end: a.end,
      delta: 0,
      moved: false,
      overTaskId: a.taskId,
    });
  }

  function moveDrag(e: React.PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.originX;
    const delta = Math.round(dx / columnW);
    let overTaskId = drag.overTaskId;
    if (drag.mode === "move") {
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      overTaskId = el?.closest<HTMLElement>("[data-task-id]")?.dataset["taskId"] ?? overTaskId;
    }
    const moved = drag.moved || Math.abs(dx) > 3;
    if (delta !== drag.delta || moved !== drag.moved || overTaskId !== drag.overTaskId)
      setDrag({ ...drag, delta, moved, ...(overTaskId ? { overTaskId } : {}) });
  }

  /** Save new dates (and maybe a new task) through the shared commit path, with Undo. */
  function commit(a: AllocationAssignment, next: { start: string; end: string }, targetTaskId: string) {
    const target = byId.get(targetTaskId);
    // A bar longer than the target task can't fit inside it.
    if (target && outsideWindow(next.start, next.end, target)) {
      toast.error(`${nameOf(a)} doesn't fit “${target.name}”. ${windowMessage(target, fmtDate)}`);
      return;
    }
    const message =
      targetTaskId !== a.taskId
        ? `${nameOf(a)} moved to “${target?.name ?? "task"}”`
        : `${nameOf(a)} rescheduled to ${fmtDate(next.start)} – ${fmtDate(next.end)}`;
    void actions.commitUpdate({ ...a, ...next, taskId: targetTaskId }, a, message);
  }

  function endDrag(a: AllocationAssignment) {
    // Read-only: no drag was started, a click just opens the view-only editor
    if (actions.readOnly) return actions.openEdit(a);
    if (!drag || drag.id !== a.id) return;
    const next = spanOf(a);
    const targetTaskId = drag.mode === "move" ? (drag.overTaskId ?? a.taskId) : a.taskId;
    const changed = next.start !== a.start || next.end !== a.end || targetTaskId !== a.taskId;
    const wasDrag = drag.moved;
    setDrag(null);
    if (changed) commit(a, next, targetTaskId);
    else if (!wasDrag) actions.openEdit(a);
  }

  /** ←/→ move a focused bar one column; with Shift they resize its end. */
  function onBarKey(e: React.KeyboardEvent, a: AllocationAssignment) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      actions.openEdit(a);
      return;
    }
    if (actions.readOnly) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const delta = e.key === "ArrowLeft" ? -1 : 1;
    const next = shiftSpan(a, e.shiftKey ? "end" : "move", delta, scale, byId.get(a.taskId));
    if (next.start !== a.start || next.end !== a.end) commit(a, next, a.taskId);
  }

  /** Column label: month, week number + start date, or day depending on scale. */
  function colLabel(i: number) {
    const idx = i - BUFFER_COLS;
    if (idx < 0 || idx >= cols - BUFFER_COLS * 2) return { top: "", bottom: "" };
    if (scale === "month") return { top: "", bottom: tl.monthLabels[idx] ?? "" };
    if (scale === "week") {
      const d = new Date(tl.startDate.getTime() + idx * 7 * DAY_MS);
      return {
        top: `W${isoWeek(d)}`,
        bottom: d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }),
      };
    }
    const d = new Date(tl.startDate.getTime() + idx * DAY_MS);
    return {
      top: d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }),
      bottom: d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }),
    };
  }

  const allOpen = tasks.every((t) => open[t.id] !== false);
  const toggleAll = () => setOpen(Object.fromEntries(tasks.map((t) => [t.id, !allOpen])));
  const leftCell = "sticky left-0 z-10 flex shrink-0 items-center border-r border-[var(--grid-strong)]";
  /** The gutter cell after the column, in the row's own background. */
  const gutter = (bg: string) =>
    gutterW > 0 && <div aria-hidden className={`sticky z-10 shrink-0 ${bg}`} style={{ left: leftW, width: gutterW }} />;

  return (
    <>
      <div
        ref={scrollRef}
        className={`overflow-auto ${panning ? "cursor-grabbing select-none" : "cursor-grab"}`}
        style={{ maxHeight: maxBodyHeight }}
        onPointerDown={onPanDown}
        onPointerMove={onPanMove}
        onPointerUp={endPan}
        onPointerLeave={endPan}
        onPointerCancel={endPan}
      >
        <div className="relative" style={{ width: frozenW + gridW, minWidth: "100%" }}>
          {/* header */}
          <div
            className="sticky top-0 z-20 flex border-b border-[var(--grid-strong)] bg-[var(--panel-2)]"
            style={{ height: HEAD_H }}
          >
            {showLabels && (
              <div
                className={`${leftCell} items-end justify-between gap-2 bg-[var(--panel-2)] px-3 pb-1.5`}
                style={{ width: leftW }}
              >
                <span className="truncate text-[11px] font-semibold text-muted-foreground">Task / person</span>
                {tasks.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleAll}
                    className="shrink-0 rounded px-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    {allOpen ? "Collapse all" : "Expand all"}
                  </button>
                )}
              </div>
            )}
            {gutter("bg-[var(--panel-2)]")}
            <div className="relative flex" style={{ width: gridW }}>
              {Array.from({ length: cols }, (_, i) => {
                const l = colLabel(i);
                const isToday = i === todayCol;
                return (
                  <div
                    key={i}
                    className="flex shrink-0 flex-col justify-end border-r border-[var(--grid-line)] px-2 pb-1.5"
                    style={{ width: columnW }}
                  >
                    <span className="text-[10.5px] font-medium text-muted-foreground">{l.top}</span>
                    <span
                      className={`truncate text-[12px] font-semibold ${isToday ? "text-[var(--accent)]" : ""}`}
                    >
                      {l.bottom}
                    </span>
                  </div>
                );
              })}
              {showToday && (
                <span
                  className="pointer-events-none absolute top-1 -translate-x-1/2 rounded-full bg-[var(--accent)] px-1.5 text-[10px] font-semibold leading-4 text-[var(--accent-fg)]"
                  style={{ left: todayX }}
                >
                  Today
                </span>
              )}
            </div>
          </div>

          {showToday && (
            <div
              aria-hidden
              className="pointer-events-none absolute bottom-0 z-[5] w-0.5 bg-[var(--accent)] opacity-60"
              style={{ top: HEAD_H, left: frozenW + todayX - 1 }}
            />
          )}

          {/* body */}
          {groups.length === 0 && (
            <p className="px-3 py-10 text-center text-[12.5px] text-muted-foreground">
              No tasks match the current view and filters.
            </p>
          )}

          {groups.map(([project, projectTasks]) => (
            <div key={project}>
              {/* project band */}
              <div className="flex border-b border-[var(--grid-line)]" style={{ height: ROW_H }}>
                {showLabels && (
                  <div className={`${leftCell} bg-[var(--bg-muted)] px-3`} style={{ width: leftW }}>
                    <span className="truncate text-[12px] font-bold uppercase tracking-wide">{project}</span>
                  </div>
                )}
                {gutter("bg-[var(--bg-muted)]")}
                <div className="relative bg-[var(--bg-muted)]" style={{ width: gridW }}>
                  <Grid cols={cols} columnW={columnW} weekendCols={weekendCols} />
                </div>
              </div>

              {projectTasks.map((task) => {
                const rows = byTask.get(task.id) ?? [];
                const isOpen = open[task.id] !== false;
                const token = PRIORITY_TOKEN[task.priority];
                const left = xFor(task.start, tl, scale, columnW);
                const width = Math.max(xFor(task.end, tl, scale, columnW, true) - left, MIN_BAR_W);
                const dropTarget = drag?.moved && drag.mode === "move" && drag.overTaskId === task.id;

                return (
                  <div key={task.id}>
                    {/* task row — click to collapse/expand */}
                    <div className="flex border-b border-[var(--grid-line)]" style={{ height: ROW_H }}>
                      {showLabels && (
                        <div className={`${leftCell} gap-1.5 bg-card px-3`} style={{ width: leftW }}>
                          <button
                            type="button"
                            onClick={() => setOpen((o) => ({ ...o, [task.id]: !isOpen }))}
                            aria-expanded={isOpen}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            {isOpen ? (
                              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                            )}
                            <span className="truncate text-[12.5px] font-semibold">{task.name}</span>
                            <span
                              className="ml-auto flex shrink-0 items-center gap-0.5 text-[11px] tabular-nums text-muted-foreground"
                              title={`${rows.length} assigned`}
                            >
                              <Users className="size-3" aria-hidden />
                              {rows.length}
                            </span>
                          </button>
                          {!actions.readOnly && (
                            <button
                              type="button"
                              onClick={() => actions.openNew(task)}
                              aria-label={`Assign someone to ${task.name}`}
                              title="Assign someone"
                              className="grid size-6 shrink-0 place-items-center rounded border border-[var(--grid-strong)] text-muted-foreground hover:bg-[var(--bg-hover)] hover:text-foreground"
                            >
                              <Plus className="size-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                      {gutter("bg-card")}
                      <div
                        className={`relative ${dropTarget ? "bg-[var(--accent-soft)]" : ""}`}
                        style={{ width: gridW }}
                        data-task-id={task.id}
                      >
                        <Grid cols={cols} columnW={columnW} weekendCols={weekendCols} />
                        <button
                          type="button"
                          onClick={() => setOpen((o) => ({ ...o, [task.id]: !isOpen }))}
                          title={`${task.name} — ${task.priority} priority · ${fmtDate(task.start)} – ${fmtDate(task.end)}`}
                          className="absolute inset-y-[4px] flex items-center justify-center gap-2 overflow-hidden rounded-[4px] px-2"
                          style={{
                            left,
                            width,
                            background: `var(--${token}-bg)`,
                            boxShadow: `inset 0 0 0 1px var(--${token})`,
                          }}
                        >
                          {width >= LABEL_MIN_W && (
                            <span className="truncate text-[11.5px] font-bold" style={{ color: `var(--${token})` }}>
                              {task.name}
                            </span>
                          )}
                        </button>
                        {width < LABEL_MIN_W && (
                          <span
                            className="pointer-events-none absolute inset-y-0 flex items-center whitespace-nowrap text-[11.5px] font-bold text-[var(--text-3)]"
                            style={{ left: left + width + 6 }}
                          >
                            {task.name}
                          </span>
                        )}
                      </div>
                    </div>

                    {isOpen &&
                      rows.map((a) => {
                        const name = nameOf(a);
                        const pct = allocationPctFor(a, task);
                        const span = spanOf(a);
                        const isDragging = drag?.id === a.id;
                        const over = load.overbooked.get(a.id);
                        const soft = a.allocationType === "2";
                        const isSaving = actions.savingIds.includes(a.id);
                        const l = xFor(span.start, tl, scale, columnW);
                        const w = Math.max(xFor(span.end, tl, scale, columnW, true) - l, MIN_BAR_W);
                        const ink = over ? "var(--amber)" : "var(--res-ink)";
                        const label = `${name} · ${pct}%`;
                        return (
                          <div key={a.id} className="flex border-b border-[var(--grid-line)]" style={{ height: ROW_H }}>
                            {showLabels && (
                              <div
                                className={`${leftCell} gap-2 bg-[var(--bg-subtle)] pl-7 pr-3`}
                                style={{ width: leftW }}
                              >
                                <PersonAvatar name={name} />
                                <span className="min-w-0 flex-1 truncate text-[12px]">{name}</span>
                                {over && (
                                  <AlertTriangle
                                    className="size-3.5 shrink-0 text-[var(--amber)]"
                                    aria-label={`Overbooked: ${over.pct}%`}
                                  />
                                )}
                                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{pct}%</span>
                              </div>
                            )}
                            {gutter("bg-[var(--bg-subtle)]")}
                            <div
                              className={`relative ${dropTarget ? "bg-[var(--accent-soft)]" : "bg-[var(--bg-subtle)]"}`}
                              style={{ width: gridW }}
                              data-task-id={task.id}
                            >
                              <Grid cols={cols} columnW={columnW} weekendCols={weekendCols} />
                              <div
                                role="button"
                                tabIndex={0}
                                data-no-pan
                                onPointerDown={(e) => {
                                  if (isSaving || actions.readOnly) return;
                                  beginDrag(e, a, "move");
                                }}
                                onPointerMove={moveDrag}
                                onPointerUp={() => endDrag(a)}
                                onPointerCancel={() => setDrag(null)}
                                onKeyDown={(e) => !isSaving && onBarKey(e, a)}
                                aria-label={`${label}, ${soft ? "soft" : "hard"} allocation, ${fmtDate(a.start)} to ${fmtDate(a.end)}${
                                  over ? `, overbooked at ${over.pct}% in the week of ${over.week}` : ""
                                }`}
                                title={
                                  isSaving
                                    ? `Saving ${name}…`
                                    : `${label} · ${soft ? "Soft" : "Hard"} · ${fmtDate(a.start)} – ${fmtDate(a.end)}${
                                        over ? `\n${name} is at ${over.pct}% in the week of ${over.week}` : ""
                                      }${actions.readOnly ? "" : "\nDrag to move, drag edges to resize, or focus and use ←/→ (Shift to resize)"}`
                                }
                                aria-busy={isSaving}
                                className={`group absolute inset-y-[6px] flex touch-none select-none items-center justify-center gap-1 overflow-hidden rounded-[4px] px-2.5 outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 ${
                                  isSaving ? "cursor-progress opacity-70" : actions.readOnly ? "cursor-pointer" : isDragging ? "cursor-grabbing opacity-90" : "cursor-grab"
                                }`}
                                style={{
                                  left: l,
                                  width: w,
                                  background: soft
                                    ? "repeating-linear-gradient(135deg, var(--res-bg) 0 6px, transparent 6px 10px)"
                                    : "var(--res-bg)",
                                  border: `${over || isDragging ? 2 : 1}px ${soft ? "dashed" : "solid"} ${
                                    over ? "var(--amber)" : "var(--res-border)"
                                  }`,
                                  color: ink,
                                }}
                              >
                                {isSaving && (
                                  <span className="pointer-events-none absolute inset-0 animate-pulse rounded-[4px] bg-[var(--res-border)]/45" />
                                )}
                                {!actions.readOnly && <ResizeHandle side="left" onPointerDown={(e) => !isSaving && beginDrag(e, a, "start")} />}
                                {isSaving ? (
                                  <Loader2 className="relative h-3 w-3 shrink-0 animate-spin" />
                                ) : (
                                  over && w >= LABEL_MIN_W && <AlertTriangle className="relative size-3 shrink-0" aria-hidden />
                                )}
                                {w >= LABEL_MIN_W && (
                                  <span className="relative truncate text-[11px] font-medium">{label}</span>
                                )}
                                {!actions.readOnly && <ResizeHandle side="right" onPointerDown={(e) => !isSaving && beginDrag(e, a, "end")} />}
                              </div>
                              {w < LABEL_MIN_W && (
                                <span
                                  className="pointer-events-none absolute inset-y-0 flex items-center whitespace-nowrap text-[11px] font-medium text-[var(--text-3)]"
                                  style={{ left: l + w + 6 }}
                                >
                                  {label}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}

                    {isOpen && rows.length === 0 && (
                      <div className="flex border-b border-[var(--grid-line)]" style={{ height: ROW_H }}>
                        {showLabels && (
                          <div
                            className={`${leftCell} bg-[var(--bg-subtle)] pl-7 pr-3 text-[11.5px] text-muted-foreground`}
                            style={{ width: leftW }}
                          >
                            No one assigned yet
                          </div>
                        )}
                        {gutter("bg-[var(--bg-subtle)]")}
                        <div
                          className={`relative ${dropTarget ? "bg-[var(--accent-soft)]" : "bg-[var(--bg-subtle)]"}`}
                          style={{ width: gridW }}
                          data-task-id={task.id}
                        >
                          <Grid cols={cols} columnW={columnW} weekendCols={weekendCols} />
                          {!actions.readOnly && (
                            <button
                              type="button"
                              onClick={() => actions.openNew(task)}
                              className="absolute inset-y-[6px] flex items-center justify-center gap-1 overflow-hidden whitespace-nowrap rounded-[4px] border border-dashed border-[var(--grid-strong)] px-2 text-[11px] leading-none text-muted-foreground hover:border-[var(--accent)] hover:text-[var(--accent)]"
                              style={{ left, width }}
                            >
                              <Plus className="size-3 shrink-0" />
                              <span className="truncate">Assign someone</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <Legend />
    </>
  );
}

function ResizeHandle({
  side,
  onPointerDown,
}: {
  side: "left" | "right";
  onPointerDown: (e: React.PointerEvent) => void;
}) {
  return (
    <span
      data-no-pan
      aria-hidden
      onPointerDown={onPointerDown}
      className={`absolute inset-y-0 ${side === "left" ? "left-0" : "right-0"} flex w-2.5 cursor-ew-resize items-center justify-center`}
    >
      <span className="h-3 w-[2px] rounded-full bg-current opacity-0 transition-opacity group-hover:opacity-50 group-focus-visible:opacity-50" />
    </span>
  );
}

function Legend() {
  const swatch = "inline-block h-3 w-5 rounded-[3px]";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[var(--grid-line)] bg-[var(--panel-2)] px-3 py-2 text-[11.5px] text-muted-foreground">
      {(["High", "Medium", "Low"] as const).map((p) => (
        <span key={p} className="flex items-center gap-1.5">
          <span
            className={swatch}
            style={{ background: `var(--${PRIORITY_TOKEN[p]}-bg)`, boxShadow: `inset 0 0 0 1px var(--${PRIORITY_TOKEN[p]})` }}
          />
          {p} priority
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span className={swatch} style={{ background: "var(--res-bg)", border: "1px solid var(--res-border)" }} />
        Hard
      </span>
      <span className="flex items-center gap-1.5">
        <span
          className={swatch}
          style={{
            background: "repeating-linear-gradient(135deg, var(--res-bg) 0 4px, transparent 4px 7px)",
            border: "1px dashed var(--res-border)",
          }}
        />
        Soft
      </span>
      <span className="flex items-center gap-1.5 text-[var(--amber)]">
        <AlertTriangle className="size-3.5" aria-hidden />
        Over 100% in a week
      </span>
      <span className="flex items-center gap-1.5">
        <span className={swatch} style={{ background: "var(--bg-muted)" }} />
        Non-working day
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-3 w-0.5 bg-[var(--accent)]" />
        Today
      </span>
      <span className="ml-auto hidden lg:inline">Drag bars to reschedule · drag edges to resize · ←/→ on a focused bar</span>
    </div>
  );
}

function Grid({
  cols,
  columnW,
  weekendCols,
}: {
  cols: number;
  columnW: number;
  weekendCols?: Set<number>;
}) {
  return (
    <div className="pointer-events-none absolute inset-0">
      {Array.from({ length: cols }, (_, i) => (
        <div
          key={i}
          className="absolute inset-y-0 border-r border-[var(--grid-line)]"
          style={{
            left: i * columnW,
            width: columnW,
            background: weekendCols?.has(i) ? "var(--bg-muted)" : undefined,
          }}
        />
      ))}
    </div>
  );
}
