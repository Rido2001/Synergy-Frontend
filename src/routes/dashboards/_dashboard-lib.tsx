// Shared view helpers for the role dashboards (PMO / Project Manager / Project Resource):
// status tags, a "by status" bar breakdown, and a tiny sparkline. Kept co-located with
// the dashboards since these are presentation concerns specific to them.
import { createContext, useContext, type ReactNode } from "react";
import { useIsFetching, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { AlertCircle, RefreshCw } from "lucide-react";
import { Tag, type TagColor } from "@/components/data-display/Tag";
import { Bar, type BarColor } from "@/components/data-display/ProgressBar";
import { PPMData } from "@/lib/ppm-data";
import { getRoleDashboard, type DashboardProjectRow, type RoleDashboardSection } from "@/lib/data-api";
import type { RagValue } from "@/components/data-display/RagDot";

/** Shared cap for dashboard table/grid panels — beyond this the panel body scrolls vertically
 *  (sticky `.table` headers stay pinned). Keeps every dashboard table a consistent height. */
export const DASHBOARD_TABLE_MAX_H = 420;
/** Taller cap for the main table of a report page (exec/PMO) where the table is the content. */
export const REPORT_TABLE_MAX_H = 560;

// ---- Query keys + Refresh -----------------------------------------------------

/** Query-key prefixes of the role dashboards. App.tsx gives them a 2-minute staleTime; the
 *  Refresh button invalidates them. */
export const DASHBOARD_QUERY_KEYS = [
  "role-dashboard",
  "dashboard-projects",
  "dashboard-approvals",
  "dashboard-schedule-summary",
  "dashboard-closure-queues",
  "dashboard-risks-issues",
  "dashboard-my-work",
  "am-overdue-invoices",
  "dashboard-delivery",
  "dept-utilization",
  "dept-time-summary",
  "portfolio-summary",
  "portfolio-priorities",
  "portfolio-capacity",
  "sales-director-clients",
  "resource-heatmap",
] as const;

/** Header action that reloads every role-dashboard query from NetSuite. On a page that loads its
 *  panels through useRoleDashboardBundle, only the bundle refetches (one request) and re-seeds
 *  the panels; elsewhere each query refetches. */
export function DashboardRefresh() {
  const qc = useQueryClient();
  const fetching = useIsFetching({ predicate: (q) => DASHBOARD_QUERY_KEYS.includes(q.queryKey[0] as never) }) > 0;
  const refresh = () => {
    const bundled = qc.getQueryCache().findAll({ queryKey: ["role-dashboard"], type: "active" }).length > 0;
    DASHBOARD_QUERY_KEYS.forEach((key) => {
      // With a bundle, the panels' own queries are only marked stale; the bundle re-seeds them
      const refetchType = bundled && key !== "role-dashboard" ? "none" : "active";
      void qc.invalidateQueries({ queryKey: [key], refetchType });
    });
  };
  return (
    <button type="button" className="btn" disabled={fetching} onClick={refresh} title="Reload from NetSuite">
      <RefreshCw size={13} className={fetching ? "animate-spin motion-reduce:animate-none" : undefined} />
      <span className="hidden sm:inline">Refresh</span>
    </button>
  );
}

/** A date / count that is past due: red, with an icon and screen-reader text so the status isn't
 *  carried by colour alone. Renders children plainly when not overdue. */
export function OverdueText({ overdue, children, label = "overdue" }: { overdue: boolean; children: ReactNode; label?: string }) {
  if (!overdue) return <>{children}</>;
  return (
    <span className="inline-flex items-center gap-1 text-red">
      <AlertCircle size={12} aria-hidden className="shrink-0" />
      {children}
      <span className="sr-only"> ({label})</span>
    </span>
  );
}

// ---- Combined load (GET_ROLE_DASHBOARD) -----------------------------------------

/** False while a page's combined request is in flight: panels wait for it rather than firing their
 *  own requests in parallel. True on pages without a bundle. */
const BundleReadyContext = createContext(true);
export const RoleDashboardBundleProvider = BundleReadyContext.Provider;
export function useBundleReady(): boolean {
  return useContext(BundleReadyContext);
}

/**
 * Loads a role dashboard's panels in one Suitelet execution and seeds each panel's own query
 * (`keys[section]`) with its section, so the panels' useQuery calls find fresh data and don't
 * fetch. A section that failed or was deferred is left unseeded and its panel fetches it with its
 * own action. Returns `ready` for RoleDashboardBundleProvider / the panels' `enabled`, and
 * `truncated` when a section's search stopped at its row cap.
 */
export function useRoleDashboardBundle(
  keys: Partial<Record<RoleDashboardSection, QueryKey>>,
  params?: Record<string, string | number | undefined>,
): { ready: boolean; truncated: boolean } {
  const qc = useQueryClient();
  const sections = Object.keys(keys) as RoleDashboardSection[];
  const q = useQuery({
    queryKey: ["role-dashboard", sections.join(","), params ?? {}],
    queryFn: async () => {
      const res = await getRoleDashboard(sections, params);
      sections.forEach((s) => {
        const env = res[s];
        if (!env || env.deferred) return;
        if (env.statusCode === 200) qc.setQueryData(keys[s]!, env.data);
        // GET_PROJECT_DETAILS_FOR_DASHBOARD answers 404 when the caller has no active projects
        else if (s === "projects" && env.statusCode === 404) qc.setQueryData(keys[s]!, []);
      });
      return sections.some((s) => res[s]?.truncated);
    },
    enabled: sections.length > 0,
    retry: 0,
  });
  // Not ready while fetching too: on a revisit with stale data the bundle refetches, and the panels
  // must wait for it instead of refetching one by one
  return { ready: sections.length === 0 || (!q.isPending && !q.isFetching), truncated: q.data === true };
}

// ---- Budget-derived health (GET_PROJECT_DETAILS_FOR_DASHBOARD has no RAG field) --------

/** Budget consumption as a percent, or null when there is no approved budget to measure against. */
export function consumedPct(p: DashboardProjectRow): number | null {
  const approved = p.approvedBudget ?? 0;
  if (approved <= 0) return null;
  return (((p.actualBudget ?? 0) + (p.committedBudget ?? 0)) / approved) * 100;
}

/** RAG health from budget consumption: ≥90% Red, ≥75% Amber, else Green; null when no budget. */
export function budgetRag(p: DashboardProjectRow): RagValue | null {
  const c = consumedPct(p);
  if (c == null) return null;
  return c >= 90 ? "R" : c >= 75 ? "A" : "G";
}

// ---- Status / priority tags ---------------------------------------------------

const TASK_STATUS_COLOR: Record<string, TagColor> = {
  backlog: "slate",
  todo: "blue",
  doing: "amber",
  review: "violet",
  done: "green",
};

export function taskStatusName(id: string): string {
  return PPMData.taskColumns.find((c) => c.id === id)?.name ?? id;
}

export function TaskStatusTag({ status }: { status: string }) {
  return <Tag color={TASK_STATUS_COLOR[status] ?? "slate"}>{taskStatusName(status)}</Tag>;
}

const PRIORITY_COLOR: Record<string, TagColor> = { High: "red", Medium: "amber", Low: "slate" };

export function PriorityTag({ priority }: { priority: string }) {
  return (
    <Tag color={PRIORITY_COLOR[priority] ?? "slate"} dot>
      {priority}
    </Tag>
  );
}

const PROJECT_STATUS_COLOR: Record<string, TagColor> = {
  "In Progress": "blue",
  Awarded: "green",
  Closed: "slate",
  "Not Awarded": "red",
  Pending: "amber",
  Planning: "violet",
  "On Hold": "amber",
  Submitted: "accent",
  "Not Started": "slate",
  "Pending PMO Approval - Closure": "amber",
  "PMO Rejected": "red",
  "Pending PMO Approval - Conditional Closure": "amber",
  "Conditionally Closed": "pink",
};

export function ProjectStatusTag({ status }: { status: string }) {
  return <Tag color={PROJECT_STATUS_COLOR[status] ?? "slate"}>{status}</Tag>;
}

/** CSS-var colour for a project status (for charts/legends). Mirrors PROJECT_STATUS_COLOR. */
const TAG_COLOR_VAR: Record<TagColor, string> = {
  slate: "var(--slate)",
  green: "var(--green)",
  amber: "var(--amber)",
  red: "var(--red)",
  blue: "var(--blue)",
  violet: "var(--violet)",
  pink: "var(--pink)",
  accent: "var(--accent)",
};

export function projectStatusColorVar(status: string): string {
  const tone = PROJECT_STATUS_COLOR[status];
  return tone ? TAG_COLOR_VAR[tone] : "var(--text-3)";
}

const MILESTONE_STATUS_COLOR: Record<string, TagColor> = {
  Achieved: "green",
  Upcoming: "blue",
  Overdue: "red",
};

export function MilestoneStatusTag({ status }: { status: string }) {
  return <Tag color={MILESTONE_STATUS_COLOR[status] ?? "slate"}>{status}</Tag>;
}

// Canonical backend task statuses (from GET_PROJECT_TASKS via mapTaskApiItems).
const WORK_STATUS_COLOR: Record<string, TagColor> = {
  "Not Started": "slate",
  "In Progress": "amber",
  Completed: "green",
};

export function WorkStatusTag({ status }: { status: string }) {
  return <Tag color={WORK_STATUS_COLOR[status] ?? "slate"}>{status}</Tag>;
}

// ---- "By status" bar breakdown ------------------------------------------------

export interface BreakdownItem {
  label: ReactNode;
  value: number;
  color?: BarColor;
}

/** Vertical list of labelled progress bars, each scaled to `total`. */
export function BreakdownBars({ items, total }: { items: BreakdownItem[]; total: number }) {
  if (total <= 0) return <div className="py-2 text-xs text-text-3">No data.</div>;
  return (
    <div className="flex flex-col gap-2.5">
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="w-24 shrink-0 truncate text-xs text-text-2">{it.label}</div>
          <Bar value={it.value} max={total} color={it.color} thin className="flex-1" />
          <span className="mono-tnum w-6 shrink-0 text-right text-xs font-semibold text-text-1">
            {it.value}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---- Sparkline ----------------------------------------------------------------

/** Minimal inline-SVG sparkline; optionally marks one index with a dot. */
export function Sparkline({
  values,
  highlight,
  width = 180,
  height = 40,
  fluid = false,
  ariaLabel = "Trend",
}: {
  values: number[];
  highlight?: number;
  width?: number;
  height?: number;
  /** Stretch to the container width (the viewBox keeps `width` as its drawing width). */
  fluid?: boolean;
  /** What the line shows, for screen readers ("Weekly utilisation trend"). */
  ariaLabel?: string;
}) {
  if (values.length === 0) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const pad = 4;
  const x = (i: number) => pad + (i / Math.max(1, values.length - 1)) * (width - pad * 2);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg
      width={fluid ? "100%" : width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio={fluid ? "none" : undefined}
      role="img"
      aria-label={ariaLabel}
    >
      <polyline
        points={points}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      {highlight != null && highlight >= 0 && highlight < values.length && (
        <circle cx={x(highlight)} cy={y(values[highlight])} r="3" fill="var(--accent)" />
      )}
    </svg>
  );
}

// ---- Generic donut + legend ---------------------------------------------------

export interface DonutSegment {
  label: string;
  value: number;
  /** CSS color, e.g. "var(--green)". */
  color: string;
}

/** Generic donut chart (SVG), generalized from `RagDonut`. Renders a hollow ring when empty. */
export function Donut({
  segments,
  size = 120,
  caption,
  ariaLabel,
}: {
  segments: DonutSegment[];
  size?: number;
  caption?: ReactNode;
  /** Defaults to the segment breakdown, e.g. "Not Started 3, In Progress 5, Completed 2". */
  ariaLabel?: string;
}) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  const C = 2 * Math.PI * 36;
  let offset = 0;
  const label = ariaLabel ?? segments.map((s) => `${s.label} ${s.value}`).join(", ");
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={label} className="shrink-0">
      <circle cx="50" cy="50" r="36" fill="none" stroke="var(--bg-muted)" strokeWidth="14" />
      {total > 0 &&
        segments.map((s, i) => {
          if (!s.value) return null;
          const len = (s.value / total) * C;
          const el = (
            <circle
              key={i}
              cx="50"
              cy="50"
              r="36"
              fill="none"
              stroke={s.color}
              strokeWidth="14"
              strokeDasharray={`${len} ${C - len}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 50 50)"
            />
          );
          offset += len;
          return el;
        })}
      <text x="50" y="48" textAnchor="middle" fontSize="18" fontWeight="600" fill="var(--text)">
        {total}
      </text>
      {caption != null && (
        <text x="50" y="62" textAnchor="middle" fontSize="9" fill="var(--text-3)">
          {caption}
        </text>
      )}
    </svg>
  );
}

/** Horizontal bar chart: one labelled, coloured bar per segment (scaled to the max value). */
export function StatusBarChart({ segments }: { segments: DonutSegment[] }) {
  const max = Math.max(1, ...segments.map((s) => s.value));
  return (
    <div className="flex flex-col gap-2.5">
      {segments.map((s, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="w-28 shrink-0 truncate text-xs text-text-2">{s.label}</div>
          <span className="bar flex-1">
            <i style={{ width: `${(s.value / max) * 100}%`, background: s.color }} />
          </span>
          <span className="mono-tnum w-6 shrink-0 text-right text-xs font-semibold text-text-1">{s.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Legend rows for a set of donut segments: swatch · label · count · percent. */
export function LegendList({ segments }: { segments: DonutSegment[] }) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  return (
    <div className="flex-1 space-y-1.5">
      {segments.map((s, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
          <span className="text-sm">{s.label}</span>
          <span className="flex-1" />
          <span className="mono-tnum text-sm font-semibold">{s.value}</span>
          <span className="text-xs text-text-3">·</span>
          <span className="mono-tnum text-xs text-text-3">
            {total > 0 ? Math.round((s.value / total) * 100) : 0}%
          </span>
        </div>
      ))}
    </div>
  );
}
