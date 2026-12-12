import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronUp,
  CalendarRange,
  Columns2,
  LocateFixed,
  Minus,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { computeCriticalPath } from "@/lib/gantt-critical-path";
import { holidayName, isNonWorkingDay, startOfWorkWeek, workingDaysBetween } from "@/lib/workweek";
import type {
  BarVariant,
  GanttBar,
  GanttColumn,
  GanttDependency,
  GanttLegendItem,
  GanttRow,
  GanttRowKind,
} from "@/components/gantt/types";
import { MultiSelect } from "@/components/gantt/MultiSelect";

export type {
  BarVariant,
  GanttBar,
  GanttBadge,
  GanttColumn,
  GanttDependency,
  GanttDependencyType,
  GanttLegendItem,
  GanttRow,
  GanttRowKind,
} from "@/components/gantt/types";


const MONTH_W = 128;
const MIN_W = 72;
const DAY_MIN_W = 64;
const MAX_W = 320;
const STEP_W = 32;
const DAY_MS = 86_400_000;
const BUFFER_COLS = 0;
const MIN_BAR_W = 32;
const INLINE_LABEL_MIN_W = 112;

export type TimelineScale = "day" | "week" | "month";

/** Optional clamp of the visible horizon (ISO dates). */
export type TimeRange = { from?: string | undefined; to?: string | undefined };

type Timeline = {
  startISO: string;
  startDate: Date;
  startIndex: number;
  months: number;
  days: number;
  monthLabels: string[];
};

/** `columns` can exceed the data range: trailing columns are added so the grid fills the viewport. */
type TimelineGeometry = { scale: TimelineScale; columnW: number; tl: Timeline; columns: number };

/** Fallback row height per depth, for rows that carry no kind. */
const DEFAULT_ROW_HEIGHTS = [56, 44, 36];
/** Row height per row kind: phases get room for their bracket, resource lanes stay compact. */
const KIND_ROW_HEIGHTS: Record<GanttRowKind, number> = { summary: 44, task: 38, milestone: 38, resource: 32 };
const DEFAULT_VARIANTS: BarVariant[] = ["solid", "soft", "rail"];
/** Colour slot per depth when the data carries no colour information. */
const DEFAULT_DEPTH_COLORS = ["kind-summary", "kind-task", "role-1"];
/** Status label (lowercased) -> colour slot. */
const DEFAULT_STATUS_COLORS: Record<string, string> = {
  complete: "st-done",
  completed: "st-done",
  done: "st-done",
  "in progress": "st-active",
  active: "st-active",
  ongoing: "st-active",
  "at risk": "st-risk",
  blocked: "st-risk",
  late: "st-risk",
  planned: "st-planned",
  "not started": "st-planned",
  upcoming: "st-planned",
};
const ROLE_SLOTS = 5;

/** Stable hash so the same text always lands on the same role colour. */
export function roleColorToken(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return `role-${(h % ROLE_SLOTS) + 1}`;
}

const HEAD_H = 52;
const HEAD_TOP_H = 22;
/** Name column width: wider when it also carries the status, narrower on phones. */
const NAME_W = 264;
const NAME_W_SOLO = 320;
const NAME_W_NARROW = 184;

const toISODate = (d: Date) => d.toISOString().slice(0, 10);
const addDaysISO = (iso: string, n: number) => toISODate(new Date(Date.parse(iso + "T00:00:00Z") + n * DAY_MS));

/** Today as the viewer's local calendar date (ISO), not the UTC one. */
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtLongDate(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Subscribes to a media query; false until the browser answers. */
function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

/** Derive the plan horizon from every bar (and its baseline) in the dataset, optionally clamped to a range.
 *  The horizon is trimmed to the active scale so no empty leading/trailing columns show:
 *  month view snaps to whole months, week view to whole work weeks, day view to exact days. */
export function computeTimeline(
  rows: GanttRow[],
  range?: TimeRange,
  scale: TimelineScale = "month",
): Timeline {
  const all = rows.flatMap((r) => r.bars ?? []);
  // Baselines can sit outside the plan; keep them on the grid too.
  const starts = all.flatMap((b) => (b.baseline ? [b.start, b.baseline.start] : [b.start]));
  const ends = all.flatMap((b) => (b.baseline ? [b.end, b.baseline.end] : [b.end]));
  const firstStart = range?.from || [...starts].sort()[0] || "2026-01-01";
  const lastEnd = range?.to || [...ends].sort().reverse()[0] || firstStart;
  const safeEnd = lastEnd < firstStart ? firstStart : lastEnd;

  let startDate = new Date(firstStart + "T00:00:00Z");
  if (scale === "month") {
    startDate = new Date(`${firstStart.slice(0, 7)}-01T00:00:00Z`);
  } else if (scale === "week") {
    startDate = new Date(startOfWorkWeek(firstStart) + "T00:00:00Z");
  }
  const startISO = startDate.toISOString().slice(0, 10);

  const e = new Date(safeEnd + "T00:00:00Z");
  const months =
    (e.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
    (e.getUTCMonth() - startDate.getUTCMonth()) +
    1;
  const monthLabels = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + i, 1));
    return (
      d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) +
      " " +
      String(d.getUTCFullYear()).slice(2)
    );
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
    startISO,
    startDate,
    startIndex: startDate.getUTCFullYear() * 12 + startDate.getUTCMonth(),
    months,
    days: Math.max(1, days),
    monthLabels,
  };
}


const EMPTY_TL = computeTimeline([]);
const ZoomCtx = createContext<TimelineGeometry>({ scale: "month", columnW: MONTH_W, tl: EMPTY_TL, columns: 1 });
const useTimelineGeometry = () => useContext(ZoomCtx);

/** Fractional month offset from timeline start. */
function pos(iso: string, tl: Timeline, inclusiveEnd = false) {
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

function xForDate(iso: string, g: TimelineGeometry, inclusiveEnd = false) {
  const bufferOffset = BUFFER_COLS * g.columnW;
  if (g.scale === "month") return pos(iso, g.tl, inclusiveEnd) * g.columnW + bufferOffset;
  const divisor = g.scale === "week" ? 7 : 1;
  return (dayOffset(iso, g.tl, inclusiveEnd) / divisor) * g.columnW + bufferOffset;
}

function columnCountFor(scale: TimelineScale, tl: Timeline) {
  const base = scale === "month" ? tl.months : scale === "week" ? Math.ceil(tl.days / 7) : tl.days;
  return base + BUFFER_COLS * 2;
}

/** Breathing space between the grid lines and the bar itself. */
const BAR_INSET = 4;

function band(from: string, to: string, g: TimelineGeometry) {
  const left = xForDate(from, g) + BAR_INSET;
  return { left, width: Math.max(xForDate(to, g, true) - left - BAR_INSET, MIN_BAR_W) };
}

/** Schedule variance in working days: current finish vs baseline finish (positive = later). */
function varianceDays(bar: GanttBar): number | null {
  if (!bar.baseline) return null;
  const plan = bar.end;
  const base = bar.baseline.end;
  if (plan === base) return 0;
  return plan > base
    ? workingDaysBetween(addDaysISO(base, 1), plan).length
    : -workingDaysBetween(addDaysISO(plan, 1), base).length;
}

/** Thin grey baseline bar under the main bar; a red hatched segment marks any overrun past the baseline end, plus a variance pill (+Nd late / −Nd early, in working days). */
function BaselineAndVariance({ bar }: { bar: GanttBar }) {
  const geometry = useTimelineGeometry();
  if (!bar.baseline) return null;
  const base = band(bar.baseline.start, bar.baseline.end, geometry);
  const main = band(bar.start, bar.end, geometry);
  const variance = varianceDays(bar);
  const pillLeft = Math.max(main.left + main.width, base.left + base.width) + 6;
  const overrunFrom = addDaysISO(bar.baseline.end, 1);
  const overrun = variance !== null && variance > 0 && overrunFrom <= bar.end ? band(overrunFrom, bar.end, geometry) : null;
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute z-10 h-[6px] rounded-full border border-card"
        style={{ left: base.left, width: base.width, bottom: 4, background: "var(--baseline)" }}
      />
      {overrun && overrun.width > 0 && (
        <div
          aria-hidden
          className="baseline-variance pointer-events-none absolute z-10 h-[6px] rounded-r-full border border-card"
          style={{ left: overrun.left, width: overrun.width, bottom: 4 }}
        />
      )}
      {variance !== null && variance !== 0 && (
        <span
          className="pointer-events-none absolute z-20 whitespace-nowrap rounded-sm bg-card/90 px-1 py-px text-[11px] font-bold tabular-nums"
          style={{
            left: pillLeft,
            top: "50%",
            transform: "translateY(-50%)",
            color: variance > 0 ? "var(--st-risk-ink)" : "var(--st-active)",
          }}
        >
          {variance > 0 ? `+${variance}d` : `−${Math.abs(variance)}d`}
        </span>
      )}
    </>
  );
}

/** A rounded planning-tool connector that travels through row gutters. */
function dependencyPath(
  x1: number,
  y1: number,
  routeX: number,
  channelY: number,
  approachX: number,
  y2: number,
  x2: number,
) {
  return [
    `M ${x1} ${y1}`,
    `H ${routeX}`,
    `V ${channelY}`,
    `H ${approachX}`,
    `V ${y2}`,
    `H ${x2}`,
  ].join(" ");
}

/** Today marker offset, or null when outside the drawn columns (including trailing fill columns). */
function todayOffset(g: TimelineGeometry) {
  const iso = todayISO();
  const days = dayOffset(iso, g.tl);
  if (days < 0) return null;
  const x = xForDate(iso, g);
  return x <= g.columns * g.columnW ? x : null;
}

/** Teal pill marking the current day/week/month in the header; it keeps the column's own label. */
function TodayPill({ children }: { children: React.ReactNode }) {
  return (
    <span
      title="Today"
      className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums text-[var(--today-pill-ink)]"
      style={{ background: "var(--today-pill)" }}
    >
      {children}
    </span>
  );
}

/** Two-tier timeline header: years (month view) or months (week/day view) on top, per-column labels below. */
function TimelineHeader({
  scale,
  columnCount,
  columnW,
  tl,
  hoverCol,
  stickyLeft,
}: {
  scale: TimelineScale;
  columnCount: number;
  columnW: number;
  tl: Timeline;
  hoverCol: number | null;
  /** Left offset the top-tier labels stick to (the width of the frozen task grid). */
  stickyLeft: number;
}) {
  const colDates = useMemo(
    () =>
      Array.from({ length: columnCount }, (_, i) => {
        const d = new Date(tl.startDate);
        if (scale === "month") d.setUTCMonth(d.getUTCMonth() + i);
        else d.setUTCDate(d.getUTCDate() + i * (scale === "week" ? 7 : 1));
        return d;
      }),
    [scale, columnCount, tl],
  );

  const spans = useMemo(() => {
    const out: { key: number; label: string; cols: number }[] = [];
    for (const d of colDates) {
      const key = scale === "month" ? d.getUTCFullYear() : d.getUTCFullYear() * 12 + d.getUTCMonth();
      const last = out[out.length - 1];
      if (last && last.key === key) last.cols += 1;
      else
        out.push({
          key,
          label:
            scale === "month"
              ? String(d.getUTCFullYear())
              : d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }),
          cols: 1,
        });
    }
    return out;
  }, [colDates, scale]);

  const todayCol = useMemo(() => {
    const t = Date.parse(todayISO() + "T00:00:00Z");
    const now = new Date(t);
    return colDates.findIndex((d) => {
      const s = d.getTime();
      if (scale === "day") return s === t;
      if (scale === "week") return t >= s && t < s + 7 * DAY_MS;
      return d.getUTCFullYear() === now.getUTCFullYear() && d.getUTCMonth() === now.getUTCMonth();
    });
  }, [colDates, scale]);

  return (
    <div className="select-none bg-[var(--panel)]" style={{ height: HEAD_H, width: columnCount * columnW }}>
      {/* top tier */}
      <div className="flex border-b border-[var(--grid-line)]" style={{ height: HEAD_TOP_H }}>
        {spans.map((s, si) => (
          <div
            key={si}
            className="flex shrink-0 items-center overflow-clip border-r border-[var(--grid-line)]"
            style={{ width: s.cols * columnW }}
          >
            <span
              className="sticky whitespace-nowrap px-2 text-[11px] font-semibold text-foreground"
              style={{ left: stickyLeft }}
            >
              {s.label}
            </span>
          </div>
        ))}
      </div>
      {/* bottom tier: per-column labels */}
      <div className="flex" style={{ height: HEAD_H - HEAD_TOP_H }}>
        {colDates.map((d, i) => {
          const iso = toISODate(d);
          const off = scale === "day" && isNonWorkingDay(iso);
          const label =
            scale === "month"
              ? d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })
              : scale === "week"
                ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
                : `${d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${d.getUTCDate()}`;
          return (
            <div
              key={i}
              title={off ? (holidayName(iso) ?? "Non-working day") : undefined}
              className={`flex shrink-0 items-center justify-center overflow-hidden border-r border-[var(--grid-line)] ${
                i === hoverCol ? "bg-[var(--column-hover)]" : off ? "bg-[var(--nonworking)]" : ""
              }`}
              style={{ width: columnW }}
            >
              {i === todayCol ? (
                <TodayPill>{label}</TodayPill>
              ) : (
                <span
                  className={`whitespace-nowrap text-[11px] font-medium tabular-nums ${
                    off ? "text-muted-foreground/70" : "text-muted-foreground"
                  }`}
                >
                  {label}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Column lines, non-working days, the hovered column and the today line — drawn once behind every row. */
function TimelineBackdrop({ left, height, hoverCol }: { left: number; height: number; hoverCol: number | null }) {
  const g = useTimelineGeometry();
  const todayX = todayOffset(g);
  const offCols = useMemo(() => {
    if (g.scale !== "day") return [];
    const out: number[] = [];
    for (let i = 0; i < g.columns; i++) {
      if (isNonWorkingDay(toISODate(new Date(g.tl.startDate.getTime() + i * DAY_MS)))) out.push(i);
    }
    return out;
  }, [g.scale, g.columns, g.tl]);

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute top-0"
      style={{
        left,
        height,
        width: g.columns * g.columnW,
        backgroundImage: "linear-gradient(to left, var(--grid-line) 1px, transparent 1px)",
        backgroundSize: `${g.columnW}px 100%`,
      }}
    >
      {offCols.map((i) => (
        <div
          key={i}
          className="absolute inset-y-0 bg-[var(--nonworking)]"
          style={{ left: i * g.columnW, width: g.columnW }}
        />
      ))}
      {hoverCol !== null && (
        <div
          className="absolute inset-y-0 bg-[var(--column-hover)]"
          style={{ left: hoverCol * g.columnW, width: g.columnW }}
        />
      )}
      {todayX !== null && (
        <div className="absolute inset-y-0 w-px" style={{ left: todayX, background: "var(--today)", opacity: 0.55 }} />
      )}
    </div>
  );
}


/* ---------------------------------------------------------------- tree ---- */

type Node = { row: GanttRow; depth: number; children: Node[] };

function buildTree(rows: GanttRow[]): Node[] {
  const byId = new Map<string, Node>();
  rows.forEach((row) => byId.set(row.id, { row, depth: 0, children: [] }));
  const roots: Node[] = [];
  rows.forEach((row) => {
    const node = byId.get(row.id)!;
    const parent = row.parentId ? byId.get(row.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  });
  const setDepth = (n: Node, d: number) => {
    n.depth = d;
    n.children.forEach((c) => setDepth(c, d + 1));
  };
  roots.forEach((r) => setDepth(r, 0));
  return roots;
}

/** Bars of a node, or a single derived span covering all descendants. */
function nodeBars(node: Node): GanttBar[] {
  if (node.row.bars?.length) return node.row.bars;
  const all = collectBars(node);
  if (!all.length) return [];
  const start = [...all.map((b) => b.start)].sort()[0]!;
  const end = [...all.map((b) => b.end)].sort().reverse()[0]!;
  return [
    {
      start,
      end,
      label: node.row.label,
    },
  ];
}


function collectBars(node: Node): GanttBar[] {
  return [...(node.row.bars ?? []), ...node.children.flatMap(collectBars)];
}

/* -------------------------------------------------------------- search ---- */



function searchHaystack(row: GanttRow) {
  return [row.label, row.meta, row.badge?.text, row.chip, row.searchText]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/* --------------------------------------------------------------- pieces ---- */

type RowKind = GanttRowKind;

/** Row type: the row's own kind, then the bar kind, then the summary/milestone flags. */
function kindOf(row: GanttRow): RowKind | undefined {
  if (row.kind) return row.kind;
  const explicit = row.bars?.[0]?.kind;
  if (explicit) return explicit;
  if (row.isMilestones) return "milestone";
  if (row.isSummaryTask) return "summary";
  if (row.isMilestones !== undefined || row.isSummaryTask !== undefined) return "task";
  return undefined;
}

function Swatch({ token, variant, shape }: { token: string; variant: BarVariant; shape?: "diamond" | undefined }) {
  if (shape === "diamond")
    return <span className="size-2.5 rotate-45 rounded-[1px]" style={{ background: `var(--${token})` }} />;
  if (token === "baseline")
    return <span className="h-[6px] w-4 rounded-full" style={{ background: "var(--baseline)" }} />;
  if (token === "critical")
    return <span className="h-2.5 w-4 rounded-sm bg-card" style={{ boxShadow: "0 0 0 2px var(--critical)" }} />;
  if (variant === "rail")
    return (
      <span
        className="h-2.5 w-4 rounded-sm"
        style={{ background: `var(--${token}-bg)`, boxShadow: `inset 3px 0 0 0 var(--${token})` }}
      />
    );
  return <span className="size-2.5 rounded-full" style={{ background: `var(--${token})` }} />;
}

/** Floating detail card for the hovered or focused bar. Fixed-positioned so the scroll area never clips it. */
function HoverCard({
  anchor,
  children,
}: {
  anchor: { x: number; top: number; bottom: number };
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const gap = 8;
    const pad = 8;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.min(Math.max(pad, anchor.x - w / 2), window.innerWidth - w - pad);
    const below = anchor.bottom + gap;
    const top = below + h <= window.innerHeight - pad ? below : Math.max(pad, anchor.top - gap - h);
    setPlace({ left, top });
  }, [anchor]);
  return (
    <div
      ref={ref}
      role="tooltip"
      className={`pointer-events-none fixed z-[60] w-max max-w-[320px] rounded-lg border border-[var(--grid-strong)] bg-card px-3 py-2.5 text-[12px] text-foreground shadow-[var(--shadow-panel)] transition-opacity duration-150 motion-reduce:transition-none ${
        place ? "opacity-100" : "opacity-0"
      }`}
      style={place ?? { left: -9999, top: 0 }}
    >
      {children}
    </div>
  );
}

function Bar({
  bar,
  variant,
  token,
  expandable,
  expanded,
  onToggle,
  rowKind,
  critical = false,
  showBaseline = true,
  nativeTitle = true,
}: {
  bar: GanttBar;
  variant: BarVariant;
  token: string;
  expandable: boolean;
  expanded: boolean;
  onToggle: () => void;
  rowKind?: RowKind | undefined;
  /** On the critical path — outlined in the critical colour. */
  critical?: boolean;
  /** When false, baseline bars and the space they reserve are hidden. */
  showBaseline?: boolean;
  /** Use the browser tooltip; off when the chart shows its own hover card. */
  nativeTitle?: boolean;
}) {
  const criticalRing = critical ? { boxShadow: "0 0 0 2px var(--critical)" } : {};
  const geometry = useTimelineGeometry();
  const geo = band(bar.start, bar.end, geometry);
  const hasBaseline = showBaseline && !!bar.baseline;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const label = bar.label ?? "";
  const showMeta = !!bar.meta && geo.width > 180;
  const showOutsideLabel = !!label && geo.width < INLINE_LABEL_MIN_W;

  /** Resolve explicit colours. `textColor` / `backgroundColor` win over the legacy `color` shorthand. */
  const explicitText = bar.textColor ?? bar.color;
  const explicitBg = bar.backgroundColor ?? bar.color;
  const accent = explicitText ?? `var(--${token})`;
  /** Derived backgrounds are now mixed with the surface so they remain readable (not 16% transparent). */
  const tint = bar.backgroundColor
    ? bar.backgroundColor
    : bar.color
      ? `color-mix(in oklab, ${bar.color} 32%, var(--surface))`
      : `var(--${token}-bg)`;
  const edge = bar.backgroundColor
    ? bar.backgroundColor
    : bar.color
      ? `color-mix(in oklab, ${bar.color} 60%, transparent)`
      : undefined;

  /** `data-gantt-bar` marks the element the hover card anchors to. */
  const shared = {
    "data-gantt-bar": "",
    ...(nativeTitle ? { title: bar.title ?? [label, bar.meta].filter(Boolean).join(" — ") } : {}),
  };

  const kind = bar.kind ?? rowKind;
  const isSummary = kind === "summary" || (!kind && expandable);
  /** Only real milestones are diamonds; short tasks keep a bar (band() enforces MIN_BAR_W, label beside it). */
  const isMilestone = kind === "milestone";
  const progress = typeof bar.progress === "number" ? Math.min(100, Math.max(0, bar.progress)) : undefined;
  const progressLabel = progress !== undefined ? `${Math.round(progress)}%` : null;

  if (isMilestone) {
    /** The row's rendered width (incl. buffer and viewport-fill columns), the space geo.left is measured in. */
    const contentW = geometry.columns * geometry.columnW;
    /** Near the right edge, put the name before the diamond so it stays inside the chart. */
    const flipLabel = geo.left > contentW - 232;

    return (
      <div
        className="pointer-events-none absolute inset-y-0 z-20 flex items-center"
        style={
          flipLabel
            ? { right: contentW - (geo.left + 10), width: "max-content" }
            : { left: geo.left, width: geo.width }
        }
        {...shared}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expandable ? expanded : undefined}
          className={`pointer-events-auto flex items-center gap-1.5 pr-1 ${flipLabel ? "flex-row-reverse" : ""}`}
        >
          <span
            className="size-3.5 shrink-0 rotate-45 rounded-[1px] border"
            style={{ background: accent, borderColor: edge ?? `var(--${token})`, ...criticalRing }}
          />
          {label && (
            <span
              className="max-w-[200px] truncate whitespace-nowrap text-[12px] font-medium"
              style={{ color: accent }}
            >
              {label}
            </span>
          )}
          {bar.meta && (
            <span className="whitespace-nowrap text-[11px] text-muted-foreground">{bar.meta}</span>
          )}
        </button>
      </div>
    );
  }

  if (isSummary) {
    const summaryBg = explicitBg ?? "var(--kind-summary)";
    const summaryProgress = explicitBg
      ? `color-mix(in oklab, ${explicitBg} 72%, var(--foreground))`
      : "var(--kind-summary-progress)";

    /** Classic bracket: thin bar with downward-pointing ends, label above. */
    return (
      <>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expandable ? expanded : undefined}
          className={`absolute inset-y-[2px] z-20 flex flex-col justify-center text-left${
            hasBaseline ? " pb-[10px]" : ""
          }`}
          {...shared}
          style={geo}
        >
          <span className="flex min-w-0 items-center gap-1.5 px-0.5">
            {expandable && <Chevron className="size-3.5 shrink-0" style={{ color: summaryBg }} />}
            {!showOutsideLabel && (
              <span
                className="min-w-0 truncate text-[12px] font-semibold"
                style={{ color: summaryBg }}
              >
                {label}
              </span>
            )}
            {progressLabel && (
              <span
                className="ml-auto shrink-0 text-[11px] font-bold tabular-nums"
                style={{ color: summaryBg }}
              >
                {progressLabel}
              </span>
            )}
          </span>
          <span className="relative mt-0.5 block h-[6px] rounded-[2px]" style={{ background: summaryBg, ...criticalRing }}>
            {progress !== undefined && progress > 0 && (
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 rounded-l-[2px]"
                style={{ width: `${progress}%`, background: summaryProgress }}
              />
            )}
            <span
              aria-hidden
              className="absolute left-0 top-full h-0 w-0 border-x-[6px] border-t-[7px] border-x-transparent"
              style={{ borderTopColor: summaryBg }}
            />
            <span
              aria-hidden
              className="absolute right-0 top-full h-0 w-0 border-x-[6px] border-t-[7px] border-x-transparent"
              style={{ borderTopColor: summaryBg }}
            />
          </span>
          {/* reserves the height of the downward-pointing ends so the bracket centres properly */}
          <span aria-hidden className="block h-[7px]" />
        </button>
        {showOutsideLabel && (
          <span
            className="pointer-events-none absolute z-20 max-w-56 truncate whitespace-nowrap bg-card/90 px-1.5 py-0.5 text-[12px] font-semibold text-foreground"
            style={{ left: geo.left + geo.width + 5, top: "50%", transform: "translateY(-50%)" }}
          >
            {label}{progressLabel ? ` · ${progressLabel}` : ""}
          </span>
        )}
      </>
    );
  }

  if (variant === "rail") {
    return (
      <>
        <div
          className="absolute inset-y-[4px] z-20 flex min-w-0 items-center gap-1.5 overflow-hidden rounded-sm pl-1.5 pr-2"
          {...shared}
          style={{
            ...geo,
            background: tint,
            boxShadow: critical
              ? `0 0 0 2px var(--critical), inset 3px 0 0 0 ${accent}`
              : `inset 3px 0 0 0 ${accent}`,
          }}
        >
          <span className="size-2 shrink-0 rounded-full" style={{ background: accent }} />
          {!showOutsideLabel && (
            <span className="truncate text-[12px] font-medium" style={{ color: accent }}>
              {label}
            </span>
          )}
          {showMeta && (
            <span className="ml-auto truncate text-[11px] text-muted-foreground">{bar.meta}</span>
          )}
        </div>
        {showOutsideLabel && (
          <span
            className="pointer-events-none absolute z-20 max-w-48 truncate whitespace-nowrap rounded-sm bg-card/90 px-1.5 py-0.5 text-[12px] font-semibold shadow-sm"
            style={{ left: geo.left + geo.width + 5, top: "50%", color: accent, transform: "translateY(-50%)" }}
          >
            {label}
          </span>
        )}
      </>
    );
  }

  if (variant === "solid") {
    const solidBg = bar.backgroundColor ?? accent;
    const solidInk = bar.textColor ?? `var(--${token}-ink, var(--bg))`;
    return (
      <>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expandable ? expanded : undefined}
        className={`absolute z-20 flex items-center gap-2 rounded-md border px-2 text-left transition-[filter] hover:brightness-110 ${hasBaseline ? "top-[5px] bottom-[15px]" : "inset-y-[6px]"}`}
        {...shared}
        style={{ ...geo, background: solidBg, borderColor: bar.backgroundColor ?? `var(--${token}-border, ${accent})`, ...criticalRing }}
      >
        {expandable && <Chevron className="size-3.5 shrink-0" style={{ color: solidInk }} />}
        {!showOutsideLabel && (
          <span className="min-w-0 truncate text-[12px] font-bold uppercase tracking-wide" style={{ color: solidInk }}>
            {label}
          </span>
        )}
        {progress !== undefined && (
          <span className="h-1.5 min-w-6 flex-1 overflow-hidden rounded-full" style={{ background: `color-mix(in oklab, ${solidInk} 25%, transparent)` }}>
            <span
              className="block h-full rounded-full"
              style={{ width: `${progress}%`, background: solidInk }}
            />
          </span>
        )}
        {progressLabel && (
          <span className="shrink-0 text-[11px] font-bold tabular-nums" style={{ color: solidInk }}>
            {progressLabel}
          </span>
        )}
        {bar.meta && (
          <span className="ml-auto shrink-0 text-[12px] opacity-80" style={{ color: solidInk }}>
            {bar.meta}
          </span>
        )}
      </button>
      {showOutsideLabel && (
        <span
          className="pointer-events-none absolute z-20 max-w-56 truncate whitespace-nowrap rounded-sm bg-card/90 px-1.5 py-0.5 text-[12px] font-bold uppercase shadow-sm"
          style={{ left: geo.left + geo.width + 5, top: "50%", color: accent, transform: "translateY(-50%)" }}
        >
          {label}
        </span>
      )}
      </>
    );
  }

  const taskBg = explicitBg ?? `var(--${token}, var(--kind-task))`;
  const taskProgress = explicitBg
    ? `color-mix(in oklab, ${explicitBg} 72%, var(--foreground))`
    : token === "kind-task"
      ? "var(--kind-task-progress)"
      : `color-mix(in oklab, var(--${token}) 72%, var(--foreground))`;
  const taskInk = bar.textColor ?? `var(--${token}-ink, var(--kind-task-ink))`;

  return (
    <>
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expandable ? expanded : undefined}
      className={`absolute z-20 flex items-center overflow-hidden rounded-md border text-left transition-[filter] hover:brightness-[0.98] ${hasBaseline ? "top-[5px] bottom-[15px]" : "inset-y-[6px]"}`}
      {...shared}
      style={{
        ...geo,
        background: taskBg,
        borderColor: explicitBg ? edge : `var(--${token}-border, var(--kind-task-border))`,
        ...criticalRing,
        color: taskInk,
      }}
    >
      {progress !== undefined && progress > 0 && (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 rounded-l-[5px]"
          style={{ width: `${progress}%`, background: taskProgress }}
        />
      )}
      <span className="relative z-10 flex min-w-0 flex-1 items-center gap-2 px-2">
        {expandable && <Chevron className="size-3 shrink-0" style={{ color: taskInk }} />}
        {!showOutsideLabel && (
          <span className="min-w-0 truncate text-[12px] font-semibold" style={{ color: taskInk }}>
            {label}
          </span>
        )}
        {progressLabel && (
          <span className="ml-auto shrink-0 text-[11px] font-bold tabular-nums" style={{ color: taskInk }}>
            {progressLabel}
          </span>
        )}
      </span>
    </button>
    {showOutsideLabel && (
      <span
        className="pointer-events-none absolute z-20 max-w-56 truncate whitespace-nowrap bg-card/90 px-1.5 py-0.5 text-[12px] font-semibold text-foreground"
        style={{ left: geo.left + geo.width + 5, top: "50%", transform: "translateY(-50%)" }}
      >
          {label}{progressLabel ? ` · ${progressLabel}` : ""}
      </span>
    )}
    </>
  );
}

/* ------------------------------------------------------------- component ---- */

/** How much of the task list sits beside the timeline. */
type GridMode = "grid" | "name" | "hidden";

export type GanttChartProps = {
  /** Flat rows; hierarchy is derived from `parentId`. */
  rows: GanttRow[];
  /** Timeline granularity the chart opens with. */
  defaultScale?: TimelineScale;
  /** Initial clamp of the visible horizon (ISO dates). */
  defaultRange?: TimeRange;
  /** Expand every collapsible row on first render. */
  defaultExpandAll?: boolean;
  /** Label of the left column. */
  labelColumnTitle?: string;
  /** Extra left-grid columns after the name (desktop only; togglable in the toolbar). */
  columns?: GanttColumn[];
  /** Placeholder for the search input. Pass null to hide search. */
  searchPlaceholder?: string | null;
  /** Legend entries shown in the footer. */
  legend?: GanttLegendItem[];
  /** Dependency arrows between rows. */
  dependencies?: GanttDependency[];
  /** Whether dependency arrows are visible. Defaults to true and can be toggled in the chart toolbar. */
  showDependencies?: boolean;
  /** Highlight the critical path (zero-float tasks). Defaults to false; togglable in the toolbar. */
  showCriticalPath?: boolean;
  /** Draw baseline bars and schedule variance. Defaults to true; togglable in the toolbar. */
  showBaseline?: boolean;
  /** Row height per depth level for rows without a kind; last value repeats for deeper levels. */
  rowHeights?: number[];
  /** Bar treatment per depth level; last value repeats for deeper levels. */
  barVariants?: BarVariant[];
  /** Fallback colour slot when nothing else resolves. */
  defaultColorToken?: string;
  /** Colour slot per depth level; last value repeats for deeper levels. */
  depthColorTokens?: string[];
  /** Maps a status label (badge text, case-insensitive) to a colour slot. */
  statusColors?: Record<string, string>;
  /** Full control: return a colour slot for a row, or undefined to fall back. */
  colorFor?: (ctx: { row: GanttRow; depth: number; status?: string }) => string | undefined;

  /** Fired when a left-column row is clicked. */
  onRowClick?: (ctx: GanttRowClickContext) => void;
  /** Fired when a timeline bar is clicked. */
  onBarClick?: (ctx: GanttBarClickContext) => void;
  /** Replace the left-column cell for any row. Return undefined to keep the default. */
  renderRow?: (ctx: GanttRowRenderContext) => React.ReactNode;
  /** Replace a timeline bar. Return undefined to keep the default. */
  renderBar?: (ctx: GanttBarRenderContext) => React.ReactNode;
  /** Content of the card shown when a bar is hovered or focused. Without it the browser tooltip is used. */
  renderTooltip?: (ctx: GanttTooltipContext) => React.ReactNode;
  /** Max height of the scrollable body; the header stays pinned inside it. */
  maxBodyHeight?: string;
  className?: string;
  emptyMessage?: string;
};

export type GanttRowClickContext = {
  row: GanttRow;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
};

export type GanttBarClickContext = {
  row: GanttRow;
  depth: number;
  bar: GanttBar;
  index: number;
};

export type GanttTooltipContext = {
  row: GanttRow;
  depth: number;
  bar: GanttBar;
};

/** Everything a custom left-column renderer needs. */
export type GanttRowRenderContext = {
  row: GanttRow;
  depth: number;
  expanded: boolean;
  hasChildren: boolean;
  toggle: () => void;
  /** Height of the row in px; the chart already reserves this space. */
  height: number;
  colorToken: string;
  defaultContent: React.ReactNode;
};

/** Everything a custom bar renderer needs. Position absolutely with `rect`. */
export type GanttBarRenderContext = {
  row: GanttRow;
  depth: number;
  bar: GanttBar;
  index: number;
  variant: BarVariant;
  colorToken: string;
  expanded: boolean;
  hasChildren: boolean;
  toggle: () => void;
  /** Pixel offset and width of the bar inside the row track. */
  rect: { left: number; width: number };
  height: number;
  geometry: { scale: TimelineScale; columnW: number; tl: Timeline };
  defaultContent: React.ReactNode;
};

type TipState = {
  key: string;
  row: GanttRow;
  depth: number;
  bar: GanttBar;
  /** The bar element; a focus card follows it when the area scrolls. */
  el: HTMLElement;
  via: "pointer" | "focus";
  anchor: { x: number; top: number; bottom: number };
};

/** Label of the grid toggle, by the mode it switches to. */
const GRID_MODE_ACTION: Record<GridMode, string> = {
  grid: "Show the task grid",
  name: "Show task names only",
  hidden: "Hide the task list",
};

export function GanttChart({
  rows,
  defaultScale = "month",
  defaultRange,
  defaultExpandAll = false,
  labelColumnTitle = "Name",
  columns = [],
  searchPlaceholder = "Search…",
  legend,
  dependencies = [],
  showDependencies = true,
  showCriticalPath = false,
  showBaseline = true,
  rowHeights = DEFAULT_ROW_HEIGHTS,
  barVariants = DEFAULT_VARIANTS,
  defaultColorToken = "band-proj",
  depthColorTokens = DEFAULT_DEPTH_COLORS,
  statusColors,
  colorFor,

  onRowClick,
  onBarClick,
  renderRow,
  renderBar,
  renderTooltip,
  maxBodyHeight,
  className = "",
  emptyMessage = "No rows match your search.",
}: GanttChartProps) {
  const dependencyMarkerId = `gantt-arrow-${useId().replaceAll(":", "")}`;
  const [scale, setScale] = useState<TimelineScale>(defaultScale);
  const fullTl = useMemo(() => computeTimeline(rows, undefined, scale), [rows, scale]);
  const [range, setRange] = useState<TimeRange>(defaultRange ?? {});
  const tl = useMemo(() => computeTimeline(rows, range, scale), [rows, range, scale]);
  const fullFrom = fullTl.startISO;
  const fullTo = new Date(fullTl.startDate.getTime() + fullTl.days * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const rangeActive = !!(range.from || range.to);

  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dependenciesVisible, setDependenciesVisible] = useState(showDependencies);
  const [criticalPathVisible, setCriticalPathVisible] = useState(showCriticalPath);
  const [baselineVisible, setBaselineVisible] = useState(showBaseline);
  const [resourcesVisible, setResourcesVisible] = useState(true);
  const [groupFilter, setGroupFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);

  useEffect(() => setDependenciesVisible(showDependencies), [showDependencies]);
  useEffect(() => setCriticalPathVisible(showCriticalPath), [showCriticalPath]);
  useEffect(() => setBaselineVisible(showBaseline), [showBaseline]);

  const hasResourceRows = useMemo(() => rows.some((r) => kindOf(r) === "resource"), [rows]);
  /** Rows on screen: resource lanes drop out when hidden (the horizon still uses every row). */
  const shownRows = useMemo(
    () => (resourcesVisible ? rows : rows.filter((r) => kindOf(r) !== "resource")),
    [rows, resourcesVisible],
  );
  const tree = useMemo(() => buildTree(shownRows), [shownRows]);

  /** Whether any bar carries baseline data — controls the baseline checkbox. */
  const hasBaselineData = useMemo(
    () => rows.some((r) => r.bars?.some((b) => !!b.baseline)),
    [rows],
  );

  /** Rows with zero total float — delaying any of them delays the plan end. */
  const criticalRows = useMemo(
    () => (criticalPathVisible ? computeCriticalPath(rows, dependencies) : new Set<string>()),
    [criticalPathVisible, rows, dependencies],
  );

  const q = query.trim().toLowerCase();

  /** Top-level rows act as the "project" facet. */
  const groupOptions = useMemo(() => tree.map((n) => ({ id: n.row.id, label: n.row.label })), [tree]);
  /** Status colour lookup: built-in map, overridable per chart. */
  const statusMap = useMemo(() => {
    const m: Record<string, string> = { ...DEFAULT_STATUS_COLORS };
    Object.entries(statusColors ?? {}).forEach(([k, v]) => (m[k.toLowerCase()] = v));
    return m;
  }, [statusColors]);
  const statusTokenFor = (text?: string) => (text ? statusMap[text.toLowerCase()] : undefined);
  /** Status facet derived from row badges. */
  const statusOptions = useMemo(() => {
    const set = new Map<string, string>();
    rows.forEach((r) => {
      if (r.badge?.text) set.set(r.badge.text, statusMap[r.badge.text.toLowerCase()] ?? "");
    });
    return [...set].map(([label, colorToken]) => ({ label, colorToken }));
  }, [rows, statusMap]);

  const filtersActive =
    !!q || groupFilter.length > 0 || statusFilter.length > 0 || !!(range.from || range.to);
  const activeFilterCount =
    groupFilter.length + statusFilter.length + (range.from || range.to ? 1 : 0);


  const clearFilters = () => {
    setQuery("");
    setGroupFilter([]);
    setStatusFilter([]);
    setRange({});
  };

  /** Rows to keep when filtering: matches, their ancestors and their descendants. */
  const { visible, forcedOpen } = useMemo(() => {
    const anyFilter = !!q || groupFilter.length > 0 || statusFilter.length > 0;
    if (!anyFilter) return { visible: null as Set<string> | null, forcedOpen: new Set<string>() };
    const keep = new Set<string>();
    const opened = new Set<string>();
    const keepAll = (n: Node) => {
      keep.add(n.row.id);
      n.children.forEach(keepAll);
    };
    const matches = (row: GanttRow) =>
      (!q || searchHaystack(row).includes(q)) &&
      (statusFilter.length === 0 || (!!row.badge?.text && statusFilter.includes(row.badge.text)));
    const walk = (n: Node, ancestors: string[]): boolean => {
      const self = matches(n.row);
      if (self) {
        keepAll(n);
        ancestors.forEach((a) => {
          keep.add(a);
          opened.add(a);
        });
        return true;
      }
      let child = false;
      n.children.forEach((c) => {
        if (walk(c, [...ancestors, n.row.id])) child = true;
      });
      if (child) {
        keep.add(n.row.id);
        opened.add(n.row.id);
      }
      return child;
    };
    tree
      .filter((n) => groupFilter.length === 0 || groupFilter.includes(n.row.id))
      .forEach((n) => walk(n, []));
    return { visible: keep, forcedOpen: opened };
  }, [q, tree, groupFilter, statusFilter]);


  /** Open state comes from every row (not just the shown ones) so hiding resource lanes keeps it. */
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const next: Record<string, boolean> = {};
    const walk = (n: Node) => {
      next[n.row.id] = defaultExpandAll || (n.row.defaultOpen ?? n.depth === 0);
      n.children.forEach(walk);
    };
    buildTree(rows).forEach(walk);
    setOpen(next);
  }, [rows, defaultExpandAll]);

  const isOpen = (id: string) => forcedOpen.has(id) || !!open[id];

  /** Rows that can open or close, for Expand all / Collapse all. */
  const parentIds = useMemo(() => {
    const out: string[] = [];
    const walk = (n: Node) => {
      if (n.children.length) out.push(n.row.id);
      n.children.forEach(walk);
    };
    tree.forEach(walk);
    return out;
  }, [tree]);
  const allOpen = parentIds.length > 0 && parentIds.every((id) => isOpen(id));
  const toggleAll = () =>
    setOpen((o) => {
      const next = { ...o };
      parentIds.forEach((id) => (next[id] = !allOpen));
      return next;
    });


  /* ------------------------------------------------------ left grid ---- */

  const isNarrow = useMediaQuery("(max-width: 767px)");
  /** The full grid opens only where it leaves the timeline enough room. */
  const [gridMode, setGridMode] = useState<GridMode>(() =>
    typeof window !== "undefined" && window.matchMedia("(min-width: 1680px)").matches ? "grid" : "name",
  );
  /** Phones and charts without extra columns only switch between names and hidden. */
  const canShowColumns = !isNarrow && columns.length > 0;
  const shownGridMode: GridMode = gridMode === "grid" && !canShowColumns ? "name" : gridMode;
  const nextGridMode: GridMode =
    shownGridMode === "grid" ? "name" : shownGridMode === "name" ? "hidden" : canShowColumns ? "grid" : "name";
  const showColumns = shownGridMode === "grid";
  /** Edge handle: names ⇄ full grid (status, dates, progress); from hidden it brings the names back.
   *  Without extra columns (phones, charts with none) it shows / hides the list instead. */
  const handleTarget: GridMode =
    shownGridMode === "hidden" || shownGridMode === "grid" ? "name" : canShowColumns ? "grid" : "hidden";
  const handleExpands = handleTarget === "grid" || shownGridMode === "hidden";
  const handleLabel =
    shownGridMode === "hidden"
      ? "Show task list"
      : shownGridMode === "grid"
        ? "Hide task details"
        : canShowColumns
          ? "Show task details (status, dates, progress)"
          : "Hide task list";
  const nameW = isNarrow ? NAME_W_NARROW : showColumns ? NAME_W : NAME_W_SOLO;
  const gridW =
    shownGridMode === "hidden" ? 0 : nameW + (showColumns ? columns.reduce((sum, c) => sum + c.width, 0) : 0);


  const [manualW, setManualW] = useState<number | null>(null);
  const [fitW, setFitW] = useState(MONTH_W);

  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; left: number; y: number; top: number } | null>(null);
  const movedRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [hoverCol, setHoverCol] = useState<number | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);

  /** Width of the timeline viewport (scroll area minus the frozen grid); trailing columns fill it. */
  const [viewportW, setViewportW] = useState(0);

  /** Auto-fit columns to the available timeline width. */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = entry.contentRect.width - gridW;
      if (w > 0) {
        const count = columnCountFor(scale, tl) || 1;
        setFitW(w / count);
        setViewportW(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [gridW, scale, tl]);

  const baseMinW = scale === "day" ? DAY_MIN_W : MIN_W;
  // Day and week columns sit at their minimum width by default (widened with
  // the slider or Ctrl+wheel; "Fit" stretches to fill again). Month columns
  // keep stretching to fill the viewport so no blank space is left on the right.
  const monthScale = scale === "month";
  const minW = monthScale ? Math.max(baseMinW, fitW) : baseMinW;
  const maxW = Math.max(MAX_W, minW);
  const monthW = Math.max(minW, manualW ?? (monthScale ? fitW : baseMinW));
  const setMonthW = (v: number | ((w: number) => number)) =>
    setManualW((prev) => {
      const next = typeof v === "function" ? v(prev ?? fitW) : v;
      return Math.max(minW, Math.min(maxW, next));
    });

  /** Ctrl/⌘ + wheel zooms this chart only, anchored on the cursor. */
  const zoomRef = useRef({ monthW, minW, fitW, gridW });
  zoomRef.current = { monthW, minW, fitW, gridW };
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const { monthW: cur, minW: lo, fitW: fit, gridW: frozen } = zoomRef.current;
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const next = Math.max(lo, Math.min(Math.max(MAX_W, lo), cur * Math.exp(-dy * 0.0015)));
      if (next === cur) return;
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left - frozen + el.scrollLeft;
      setManualW(next);
      requestAnimationFrame(() => {
        el.scrollLeft += px * (next / (cur || fit) - 1);
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);



  /** True only when the pointer sits over the timeline (not the frozen grid or a scrollbar). */
  const insideTimeline = (e: React.PointerEvent) => {
    const el = scrollRef.current;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (
      e.clientX >= r.left + gridW &&
      e.clientX <= r.left + el.clientWidth &&
      e.clientY >= r.top &&
      e.clientY <= r.top + el.clientHeight
    );
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const el = scrollRef.current;
    if (!el || !insideTimeline(e)) return;
    movedRef.current = false;
    dragRef.current = { x: e.clientX, left: el.scrollLeft, y: e.clientY, top: el.scrollTop };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const el = scrollRef.current;
    const d = dragRef.current;
    if (!el || !d) return;
    if (!insideTimeline(e)) {
      endDrag(e);
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!movedRef.current && Math.hypot(dx, dy) > 4) {
      movedRef.current = true;
      setDragging(true);
      setTip(null);
    }
    if (movedRef.current) {
      e.preventDefault();
      el.scrollLeft = d.left - dx;
      el.scrollTop = d.top - dy;
    }
  };

  const endDrag = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    const el = scrollRef.current;
    if (el?.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    setTimeout(() => {
      movedRef.current = false;
    }, 0);
  };

  const toggle = (id: string) => setOpen((o) => ({ ...o, [id]: !isOpen(id) }));

  // Add trailing columns so the grid always fills the viewport (no blank space on the right).
  const dataColumns = columnCountFor(scale, tl);
  const columnCount = Math.max(dataColumns, Math.ceil(viewportW / monthW) || 0);
  const width = columnCount * monthW;
  const geometry: TimelineGeometry = { scale, columnW: monthW, tl, columns: columnCount };
  const todayX = todayOffset(geometry);

  /** Bring today into view: centred after a scale switch or the Today button. */
  const centerNonce = useRef(0);
  const [centerTick, setCenterTick] = useState(0);
  const centerToday = () => {
    centerNonce.current += 1;
    setCenterTick(centerNonce.current);
  };
  useEffect(() => {
    if (!centerTick) return;
    const el = scrollRef.current;
    if (!el || todayX === null) return;
    const id = requestAnimationFrame(() => {
      el.scrollTo({ left: Math.max(0, todayX - (el.clientWidth - gridW) / 2), behavior: "smooth" });
    });
    return () => cancelAnimationFrame(id);
  }, [centerTick, todayX, monthW, scale, gridW]);

  /** Open on today (a quarter in from the left) when the plan covers it; otherwise on the plan start. */
  const openedOnTodayRef = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (openedOnTodayRef.current || !el || !viewportW) return;
    openedOnTodayRef.current = true;
    if (todayX !== null) el.scrollLeft = Math.max(0, todayX - viewportW * 0.25);
  }, [viewportW, todayX]);



  const heightFor = (n: Node) => {
    const kind = kindOf(n.row);
    return kind ? KIND_ROW_HEIGHTS[kind] : (rowHeights[Math.min(n.depth, rowHeights.length - 1)] ?? 34);
  };
  const variantFor = (d: number) => barVariants[Math.min(d, barVariants.length - 1)] ?? "rail";
  /** Colour by task type: summary, milestone, task or resource (not by status). */
  const kindTokenFor = (row: GanttRow) => {
    const kind = kindOf(row);
    return kind ? `kind-${kind}` : undefined;
  };
  const tokenFor = (row: GanttRow, depth: number) =>
    colorFor?.({ row, depth, ...(row.badge?.text ? { status: row.badge.text } : {}) }) ??
    kindTokenFor(row) ??
    (depth >= depthColorTokens.length - 1 && depthColorTokens.length >= 3
      ? roleColorToken(row.meta ?? row.label)
      : depthColorTokens[Math.min(depth, depthColorTokens.length - 1)]) ??
    defaultColorToken;


  const shown = (n: Node) => !visible || visible.has(n.row.id);
  /** Filter by the active search. */
  const visibleNodes = (nodes: Node[]) => nodes.filter(shown);
  const rootNodes = visibleNodes(tree);

  const flatVisibleNodes = useMemo(() => {
    const result: Node[] = [];
    const walk = (nodes: Node[]) => {
      visibleNodes(nodes).forEach((node) => {
        result.push(node);
        if (isOpen(node.row.id)) walk(node.children);
      });
    };
    walk(tree);
    return result;
  }, [tree, visible, open, forcedOpen]);

  const dependencyLines = useMemo(() => {
    const positions = new Map<string, { top: number; height: number; y: number; bar: GanttBar }>();
    let top = 0;
    flatVisibleNodes.forEach((node) => {
      const height = heightFor(node);
      const firstBar = nodeBars(node)[0];
      if (firstBar) positions.set(node.row.id, { top, height, y: top + height / 2, bar: firstBar });
      top += height;
    });

    return dependencies.flatMap((dependency, index) => {
      const from = positions.get(dependency.fromRowId);
      const to = positions.get(dependency.toRowId);
      if (!from || !to) return [];
      const fromRect = band(from.bar.start, from.bar.end, geometry);
      const toRect = band(to.bar.start, to.bar.end, geometry);
      const fromUsesStart = dependency.type === "SS" || dependency.type === "SF";
      const toUsesStart = dependency.type === "FS" || dependency.type === "SS";
      const x1 = fromUsesStart ? fromRect.left : fromRect.left + fromRect.width;
      const x2 = toUsesStart ? toRect.left : toRect.left + toRect.width;
      const sourceDirection = fromUsesStart ? -1 : 1;
      const targetDirection = toUsesStart ? 1 : -1;
      const approachX = Math.min(Math.max(x2 - targetDirection * 10, 4), width - 4);
      const firstIndex = flatVisibleNodes.findIndex((node) => node.row.id === dependency.fromRowId);
      const secondIndex = flatVisibleNodes.findIndex((node) => node.row.id === dependency.toRowId);
      const low = Math.min(firstIndex, secondIndex);
      const high = Math.max(firstIndex, secondIndex);
      const crossedRects = flatVisibleNodes.slice(low, high + 1).flatMap((node) =>
        nodeBars(node).map((bar) => band(bar.start, bar.end, geometry)),
      );
      const leftEdge = Math.min(x1, approachX, ...crossedRects.map((rect) => rect.left));
      const rightEdge = Math.max(x1, approachX, ...crossedRects.map((rect) => rect.left + rect.width));
      const idealLeft = leftEdge - 14;
      const idealRight = rightEdge + 14;
      const roomLeft = idealLeft >= 8;
      const roomRight = idealRight <= width - 8;
      // keep the elbow inside the visible canvas: when there is no room on the
      // exit side (task flush against an edge), route around the other side
      const routeX =
        sourceDirection === 1
          ? roomRight
            ? idealRight
            : roomLeft
              ? idealLeft
              : Math.max(8, Math.min(idealRight, width - 8))
          : roomLeft
            ? idealLeft
            : roomRight
              ? idealRight
              : 8;
      const sourceAbove = from.y < to.y;
      const channelY = sourceAbove ? to.top - 2 : to.top + to.height + 2;
       const labelX = Math.min(Math.max(routeX + (approachX - routeX) / 2, 10), width - 10);
       const labelY = channelY - 3;
      return [{
        ...dependency,
        key: dependency.id ?? `${dependency.fromRowId}-${dependency.toRowId}-${dependency.type}-${index}`,
        x1,
        x2,
        y1: from.y,
        y2: to.y,
        routeX,
        approachX,
        channelY,
         labelX,
         labelY,
      }];
    });
  }, [dependencies, flatVisibleNodes, geometry]);

  const rowsHeight = flatVisibleNodes.reduce((sum, node) => sum + heightFor(node), 0);

  /** Footer summary: work items and the planned window (resource lanes and baselines excluded). */
  const planSummary = useMemo(() => {
    let tasks = 0;
    let milestones = 0;
    let start = "";
    let end = "";
    rows.forEach((r) => {
      const kind = kindOf(r);
      if (kind === "resource") return;
      if (kind === "milestone") milestones += 1;
      else if (kind !== "summary") tasks += 1;
      r.bars?.forEach((b) => {
        if (!start || b.start < start) start = b.start;
        if (!end || b.end > end) end = b.end;
      });
    });
    return { tasks, milestones, start, end };
  }, [rows]);


  /* -------------------------------------------------------- hover card -- */

  /** Show the card for the bar under `target` (a pointer or focus event inside a row track). */
  const showTipFor = (
    target: EventTarget,
    row: GanttRow,
    depth: number,
    bars: GanttBar[],
    pointerX: number | null,
  ) => {
    if (!renderTooltip || movedRef.current) return;
    const holder = (target as HTMLElement).closest?.("[data-bar-index]") as HTMLElement | null;
    const barEl = (target as HTMLElement).closest?.("[data-gantt-bar]") as HTMLElement | null;
    const bar = holder ? bars[Number(holder.dataset["barIndex"])] : undefined;
    if (!holder || !barEl || !bar) {
      setTip(null);
      return;
    }
    const key = `${row.id}:${holder.dataset["barIndex"]}`;
    const r = barEl.getBoundingClientRect();
    setTip((prev) =>
      prev && prev.key === key
        ? prev
        : {
            key,
            row,
            depth,
            bar,
            el: barEl,
            via: pointerX === null ? "focus" : "pointer",
            anchor: { x: pointerX ?? r.left + r.width / 2, top: r.top, bottom: r.bottom },
          },
    );
  };

  /** A card never outlives its bar: close it when rows, expansion or the scale change. */
  useEffect(() => setTip(null), [shownRows, open, scale]);

  /** Scrolling moves bars under a pointer card (drop it); a focus card follows its bar. */
  const onBodyScroll = () =>
    setTip((prev) => {
      if (!prev || prev.via === "pointer") return null;
      const r = prev.el.getBoundingClientRect();
      return { ...prev, anchor: { x: r.left + r.width / 2, top: r.top, bottom: r.bottom } };
    });


  /* ------------------------------------------------------------ renderers -- */

  const renderRows = (nodes: Node[]): React.ReactNode =>
    visibleNodes(nodes).map((n) => {
      const { row, depth } = n;
      const kind = kindOf(row);
      const h = heightFor(n);
      const token = tokenFor(row, depth);
      const hasChildren = n.children.length > 0;
      const expanded = isOpen(row.id);
      const Chevron = expanded ? ChevronDown : ChevronRight;
      const bars = nodeBars(n);
      const statusToken = statusTokenFor(row.badge?.text) ?? token;
      /** In grid mode the page's columns carry the status; with names only it rides in the name cell,
       *  except on phones where the name needs the room (status stays in the hover card and the filter). */
      const showBadge = !!row.badge && !showColumns && !isNarrow;

      const nameCls =
        kind === "summary"
          ? "text-[13px] font-semibold text-foreground"
          : kind === "resource"
            ? "text-[12px] text-muted-foreground"
            : kind
              ? "text-[13px] text-foreground"
              : depth === 0
                ? "text-[14px] font-bold tracking-tight"
                : "text-[13px] font-medium";
      const surface = kind === "summary" || (!kind && depth === 0) ? "bg-[var(--panel)]" : "bg-card";
      const borderCls = kind === "summary" || (!kind && depth === 0) ? "border-[var(--grid-strong)]" : "border-[var(--grid-line)]";

      const inner = (
        <>
          {hasChildren ? (
            <Chevron aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <span aria-hidden className="w-3.5 shrink-0" />
          )}
          {kind === "milestone" && (
            <span
              aria-hidden
              className="size-2 shrink-0 rotate-45 rounded-[1px]"
              style={{ background: "var(--kind-milestone)" }}
            />
          )}
          {row.chip && (
            <span
              className="shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] font-semibold"
              style={{ background: `var(--${token}-bg)`, color: `var(--${token}-ink, var(--${token}))` }}
            >
              {row.chip}
            </span>
          )}
          <span className={`min-w-0 truncate ${nameCls}`}>{row.label}</span>
          {showBadge ? (
            <span
              className="ml-auto shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{
                background: `var(--${statusToken}-bg)`,
                color: `var(--${statusToken}-ink, var(--${statusToken}))`,
              }}
            >
              {row.badge!.text}
            </span>
          ) : (
            row.meta &&
            (!row.badge || kind === "resource") && (
              <span className="ml-auto shrink-0 truncate text-[11px] tabular-nums text-muted-foreground">
                {row.meta}
              </span>
            )
          )}
        </>
      );
      const padding = { paddingLeft: 10 + depth * 16, paddingRight: 10 };
      const activate = () => {
        onRowClick?.({ row, depth, hasChildren, expanded });
        if (hasChildren) toggle(row.id);
      };
      const interactive = hasChildren || !!onRowClick;
      const defaultContent = interactive ? (
        <button
          type="button"
          onClick={activate}
          aria-expanded={hasChildren ? expanded : undefined}
          title={row.label}
          className="flex h-full w-full items-center gap-2 overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
          style={padding}
        >
          {inner}
        </button>
      ) : (
        <div className="flex h-full items-center gap-2 overflow-hidden" style={padding} title={row.label}>
          {inner}
        </div>
      );

      const customRow = renderRow?.({
        row,
        depth,
        expanded,
        hasChildren,
        toggle: () => toggle(row.id),
        height: h,
        colorToken: token,
        defaultContent,
      });

      return (
        <Fragment key={row.id}>
          <div className={`group flex border-b ${borderCls}`} style={{ height: h }}>
            {gridW > 0 && (
              <div
                className={`sticky left-[-1px] z-40 flex shrink-0 border-r border-[var(--grid-strong)] transition-colors duration-150 group-hover:bg-[var(--row-hover)] ${surface}`}
                style={{ width: gridW }}
              >
                <div className="h-full min-w-0 shrink-0" style={{ width: nameW }}>
                  {customRow ?? defaultContent}
                </div>
                {showColumns &&
                  columns.map((c) => (
                    <div
                      key={c.id}
                      className="flex shrink-0 items-center overflow-hidden border-l border-[var(--grid-line)] px-2 text-[12px] tabular-nums text-foreground"
                      style={{
                        width: c.width,
                        justifyContent: c.align === "right" ? "flex-end" : c.align === "center" ? "center" : "flex-start",
                      }}
                    >
                      {c.render(row, depth)}
                    </div>
                  ))}
              </div>
            )}
            <div
              className={`relative shrink-0 cursor-grab select-none overflow-hidden transition-colors duration-150 group-hover:bg-[var(--row-hover-track)] ${
                kind === "summary" ? "bg-[var(--row-tint)]" : ""
              }`}
              style={{ width }}
              onMouseOver={(e) => showTipFor(e.target, row, depth, bars, e.clientX)}
              onMouseLeave={() => setTip(null)}
              onFocus={(e) => showTipFor(e.target, row, depth, bars, null)}
              onBlur={() => setTip(null)}
            >
              {bars.map((b, i) => {
                const variant = b.variant ?? variantFor(depth);
                const onToggle = () => {
                  if (movedRef.current) return;
                  onBarClick?.({ row, depth, bar: b, index: i });
                  if (hasChildren) toggle(row.id);
                };
                const barContent = (
                  <Bar
                    bar={b}
                    token={token}
                    variant={variant}
                    expandable={hasChildren}
                    expanded={expanded}
                    onToggle={onToggle}
                    rowKind={kind}
                    critical={criticalRows.has(row.id)}
                    showBaseline={baselineVisible}
                    nativeTitle={!renderTooltip}
                  />
                );

                const custom = renderBar?.({
                  row,
                  depth,
                  bar: b,
                  index: i,
                  variant,
                  colorToken: token,
                  expanded,
                  hasChildren,
                  toggle: onToggle,
                  rect: band(b.start, b.end, geometry),
                  height: h,
                  geometry,
                  defaultContent: barContent,
                });
                return (
                  <div key={b.id ?? `${row.id}-${i}`} className="contents" data-bar-index={i}>
                    {baselineVisible && b.baseline && <BaselineAndVariance bar={b} />}
                    {custom ?? barContent}
                  </div>
                );
              })}
            </div>
          </div>
          {expanded && renderRows(n.children)}
        </Fragment>
      );
    });

  const legendItems = [
    ...(legend ?? []).filter(
      (l) =>
        (baselineVisible || l.colorToken !== "baseline") &&
        (resourcesVisible || l.colorToken !== "kind-resource"),
    ),
    ...(criticalPathVisible ? [{ label: "Critical path", colorToken: "critical" } as GanttLegendItem] : []),
  ];

  const segBtn = (active: boolean) =>
    `rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
      active ? "bg-card text-foreground shadow-[var(--shadow-panel)]" : "text-muted-foreground hover:text-foreground"
    }`;
  const optionCls =
    "flex cursor-pointer select-none items-center gap-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground";

  return (
    <ZoomCtx.Provider value={geometry}>
      <div
        className={`gantt-chart overflow-hidden rounded-xl border border-[var(--grid-strong)] bg-card shadow-[var(--shadow-panel)] ${className}`}
      >
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--grid-strong)] bg-[var(--panel)] px-3 py-2">
          {searchPlaceholder !== null && (
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label="Search rows"
                className="h-8 w-full rounded-lg bg-[var(--panel-2)] pl-8 pr-7 text-[12px] outline-none transition-shadow placeholder:text-muted-foreground focus:ring-1 focus:ring-[var(--st-active)]"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={filtersOpen}
            className={`ml-auto flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              filtersOpen || filtersActive
                ? "bg-[var(--panel-2)] text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <SlidersHorizontal className="size-3.5" />
            Filters
            {activeFilterCount > 0 && (
              <span
                className="grid min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold text-[var(--band-proj-ink)]"
                style={{ background: "var(--st-active)" }}
              >
                {activeFilterCount}
              </span>
            )}
            {filtersOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>

          <button
            type="button"
            onClick={centerToday}
            disabled={todayX === null}
            title={todayX === null ? "Today is outside this plan" : "Scroll to today"}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-[var(--panel-2)] hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <LocateFixed className="size-3.5" />
            Today
          </button>

          <div className="flex items-center gap-1 rounded-lg bg-[var(--panel-2)] p-0.5">
            {(["day", "week", "month"] as TimelineScale[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setScale(s);
                  setManualW(null);
                  centerToday();
                }}
                aria-pressed={scale === s}
                className={segBtn(scale === s)}
              >
                {s}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[var(--panel-2)] p-0.5">
            <button
              type="button"
              aria-label="Decrease column width"
              disabled={monthW <= minW}
              onClick={() => setMonthW((w) => Math.max(minW, w - STEP_W))}
              className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-40"
            >
              <Minus className="size-3.5" />
            </button>
            <input
              type="range"
              aria-label="Column width"
              min={minW}
              max={maxW}
              step={8}
              value={monthW}
              onChange={(e) => setMonthW(Number(e.target.value))}
              className="hidden h-1 w-24 cursor-pointer accent-[var(--st-active)] sm:block"
            />
            <button
              type="button"
              aria-label="Increase column width"
              disabled={monthW >= maxW}
              onClick={() => setMonthW((w) => Math.min(maxW, w + STEP_W))}
              className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-40"
            >
              <Plus className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setManualW(null)}
              className="rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
            >
              Fit
            </button>
          </div>

          <button
            type="button"
            onClick={() => setGridMode(nextGridMode)}
            aria-label={GRID_MODE_ACTION[nextGridMode]}
            title={GRID_MODE_ACTION[nextGridMode]}
            className={`grid size-8 place-items-center rounded-lg transition-colors ${
              shownGridMode !== "hidden"
                ? "bg-[var(--panel-2)] text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Columns2 className="size-4" />
          </button>
        </div>

        {/* Display options: critical path / baseline / dependency arrows / resource lanes */}
        {(dependencies.length > 0 || hasBaselineData || hasResourceRows) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[var(--grid-strong)] bg-[var(--panel)] px-3 py-1.5">
            {dependencies.length > 0 && (
              <label className={optionCls}>
                <input
                  type="checkbox"
                  checked={criticalPathVisible}
                  onChange={(e) => setCriticalPathVisible(e.target.checked)}
                  className="size-3.5 shrink-0 accent-[var(--critical)]"
                />
                Critical path
              </label>
            )}
            {hasBaselineData && (
              <label className={optionCls}>
                <input
                  type="checkbox"
                  checked={baselineVisible}
                  onChange={(e) => setBaselineVisible(e.target.checked)}
                  className="size-3.5 shrink-0 accent-[var(--st-active)]"
                />
                Baseline
              </label>
            )}
            {dependencies.length > 0 && (
              <label className={optionCls}>
                <input
                  type="checkbox"
                  checked={dependenciesVisible}
                  onChange={(e) => setDependenciesVisible(e.target.checked)}
                  className="size-3.5 shrink-0 accent-[var(--st-active)]"
                />
                Dependencies
              </label>
            )}
            {hasResourceRows && (
              <label className={optionCls}>
                <input
                  type="checkbox"
                  checked={resourcesVisible}
                  onChange={(e) => setResourcesVisible(e.target.checked)}
                  className="size-3.5 shrink-0 accent-[var(--st-active)]"
                />
                Resources
              </label>
            )}
          </div>
        )}

        {/* Filters panel */}
        {filtersOpen && (
          <div className="grid gap-3 border-b border-[var(--grid-strong)] bg-[var(--panel-2)] px-3 py-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
            {groupOptions.length > 1 && (
              <MultiSelect
                label={labelColumnTitle.split("/")[0]?.trim() || "Group"}
                options={groupOptions.map((g) => ({ value: g.id, label: g.label }))}
                selected={groupFilter}
                onChange={setGroupFilter}
              />
            )}

            {statusOptions.length > 0 && (
              <MultiSelect
                label="Status"
                options={statusOptions.map((s) => ({
                  value: s.label,
                  label: s.label,
                  colorToken: s.colorToken || undefined,
                }))}
                selected={statusFilter}
                onChange={setStatusFilter}
              />
            )}


            <div className="min-w-0">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                Date range
              </p>
              <div className="flex items-center gap-1 rounded-lg border border-[var(--grid-strong)] bg-card px-1.5 py-1 text-[11px] text-muted-foreground">
                <CalendarRange className="size-3.5" />
                <input
                  type="date"
                  aria-label="Range start"
                  value={range.from ?? fullFrom}
                  min={fullFrom}
                  max={range.to ?? fullTo}
                  onChange={(e) => setRange((r) => ({ ...r, from: e.target.value || undefined }))}
                  className="w-[110px] bg-transparent text-[11px] tabular-nums text-foreground outline-none"
                />
                <span className="opacity-60">→</span>
                <input
                  type="date"
                  aria-label="Range end"
                  value={range.to ?? fullTo}
                  min={range.from ?? fullFrom}
                  max={fullTo}
                  onChange={(e) => setRange((r) => ({ ...r, to: e.target.value || undefined }))}
                  className="w-[110px] bg-transparent text-[11px] tabular-nums text-foreground outline-none"
                />
                {rangeActive && (
                  <button
                    type="button"
                    onClick={() => setRange({})}
                    className="rounded-md px-1.5 py-0.5 font-medium transition-colors hover:bg-[var(--panel-2)] hover:text-foreground"
                  >
                    All
                  </button>
                )}
              </div>
            </div>

            {filtersActive && (
              <div className="sm:col-span-2 lg:col-span-3">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="rounded-lg border border-[var(--grid-strong)] bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  Clear all filters
                </button>
              </div>
            )}
          </div>
        )}


        <div className="relative">
        {/* One scroll area: the header stays pinned on top, the task grid stays pinned on the left. */}
        <div
          ref={scrollRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={endDrag}
          onScroll={onBodyScroll}
          onMouseMove={(e) => {
            const el = scrollRef.current;
            if (!el) return;
            const r = el.getBoundingClientRect();
            const x = e.clientX - r.left - gridW + el.scrollLeft;
            const col = e.clientX - r.left < gridW ? -1 : Math.floor(x / monthW);
            setHoverCol(col >= 0 && col < columnCount ? col : null);
          }}
          onMouseLeave={() => setHoverCol(null)}
          className={`overflow-auto overscroll-contain ${dragging ? "cursor-grabbing" : ""}`}
          style={{
            ...(maxBodyHeight ? { maxHeight: maxBodyHeight } : {}),
            scrollPaddingTop: HEAD_H,
            scrollPaddingLeft: gridW,
          }}
        >
          <div className="relative" style={{ width: gridW + width, minWidth: "100%" }}>
            {/* header */}
            <div
              className="sticky top-0 z-50 flex border-b border-[var(--grid-strong)] bg-[var(--panel)]"
              style={{ height: HEAD_H }}
            >
              {gridW > 0 && (
                <div
                  className="sticky left-[-1px] z-10 flex shrink-0 border-r border-[var(--grid-strong)] bg-[var(--panel)]"
                  style={{ width: gridW }}
                >
                  <div className="flex shrink-0 items-center justify-between gap-2 px-3" style={{ width: nameW }}>
                    <span className="truncate text-[11px] font-semibold text-muted-foreground">
                      {labelColumnTitle}
                    </span>
                    {parentIds.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleAll}
                        title={allOpen ? "Collapse all" : "Expand all"}
                        className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-[var(--panel-2)] hover:text-foreground"
                      >
                        {allOpen ? <ChevronsDownUp className="size-3.5" /> : <ChevronsUpDown className="size-3.5" />}
                        {allOpen ? "Collapse" : "Expand"}
                      </button>
                    )}
                  </div>
                  {showColumns &&
                    columns.map((c) => (
                      <div
                        key={c.id}
                        className="flex shrink-0 items-center border-l border-[var(--grid-line)] px-2 text-[11px] font-semibold text-muted-foreground"
                        style={{
                          width: c.width,
                          justifyContent: c.align === "right" ? "flex-end" : c.align === "center" ? "center" : "flex-start",
                        }}
                      >
                        {c.header}
                      </div>
                    ))}
                </div>
              )}
              <TimelineHeader
                scale={scale}
                columnCount={columnCount}
                columnW={monthW}
                tl={tl}
                hoverCol={hoverCol}
                stickyLeft={gridW}
              />
            </div>

            {/* rows */}
            {rootNodes.length ? (
              <div className="relative" style={{ height: rowsHeight }}>
                <TimelineBackdrop left={gridW} height={rowsHeight} hoverCol={hoverCol} />
                {renderRows(tree)}
                {dependenciesVisible && dependencyLines.length > 0 && (
                  <svg
                    aria-label="Task dependencies"
                    className="pointer-events-none absolute top-0 z-10 overflow-visible"
                    style={{ left: gridW }}
                    width={width}
                    height={rowsHeight}
                  >
                    <defs>
                      <marker
                        id={dependencyMarkerId}
                        viewBox="0 0 10 10"
                         markerWidth="6"
                         markerHeight="6"
                        refX="9"
                        refY="5"
                        orient="auto"
                        markerUnits="userSpaceOnUse"
                      >
                         <path d="M 0 0 L 10 5 L 0 10 Z" fill="var(--dependency-arrow)" />
                      </marker>
                    </defs>
                    {dependencyLines.map((line) => (
                      <g key={line.key}>
                        <path
                          d={dependencyPath(
                            line.x1,
                            line.y1,
                            line.routeX,
                            line.channelY,
                            line.approachX,
                            line.y2,
                            line.x2,
                          )}
                          fill="none"
                          stroke="var(--dependency-line)"
                           strokeWidth="1.5"
                           strokeLinecap="round"
                           strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                          markerEnd={`url(#${dependencyMarkerId})`}
                        />
                      </g>
                    ))}
                  </svg>
                )}
                {dependenciesVisible && dependencyLines.length > 0 && (
                  <svg
                    aria-hidden
                    className="pointer-events-none absolute top-0 z-30 overflow-visible"
                    style={{ left: gridW }}
                    width={width}
                    height={rowsHeight}
                  >
                    {dependencyLines.map((line) => (
                      <text
                        key={`label-${line.key}`}
                        x={line.labelX}
                        y={line.labelY}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="600"
                        fill="var(--dependency-line)"
                        stroke="var(--surface)"
                        strokeWidth="3"
                        paintOrder="stroke"
                      >
                        {line.type}
                      </text>
                    ))}
                  </svg>
                )}
              </div>
            ) : (
              <div
                className="sticky left-0 px-4 py-8 text-center text-[12px] text-muted-foreground"
                style={{ width: viewportW + gridW || "100%" }}
              >
                {emptyMessage}
              </div>
            )}
          </div>
        </div>

        {/* Handle on the task list's right edge, centred on the visible body: opens / closes the detail columns. */}
        <button
          type="button"
          onClick={() => setGridMode(handleTarget)}
          onPointerDown={(e) => e.stopPropagation()}
          aria-expanded={!handleExpands}
          aria-label={handleLabel}
          title={handleLabel}
          className="absolute top-1/2 z-[55] grid size-6 place-items-center rounded-full border border-[var(--grid-strong)] bg-card text-muted-foreground shadow-[var(--shadow-panel)] transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          style={{ left: gridW, transform: shownGridMode === "hidden" ? "translate(0, -50%)" : "translate(-50%, -50%)" }}
        >
          {handleExpands ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
        </button>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--grid-strong)] bg-[var(--panel)] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-medium text-muted-foreground">
            {legendItems.map((l) => (
              <span key={l.label} className="flex items-center gap-1.5">
                <Swatch token={l.colorToken ?? defaultColorToken} variant={l.variant ?? "solid"} shape={l.shape} />
                {l.label}
              </span>
            ))}
          </div>
          {planSummary.start && (
            <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
              {planSummary.tasks} task{planSummary.tasks === 1 ? "" : "s"}
              {planSummary.milestones > 0 &&
                ` · ${planSummary.milestones} milestone${planSummary.milestones === 1 ? "" : "s"}`}
              {` · ${fmtLongDate(planSummary.start)} – ${fmtLongDate(planSummary.end)}`}
            </span>
          )}
        </div>

        {tip && renderTooltip && (
          <HoverCard anchor={tip.anchor}>{renderTooltip({ row: tip.row, depth: tip.depth, bar: tip.bar })}</HoverCard>
        )}
      </div>
    </ZoomCtx.Provider>
  );
}

export default GanttChart;
