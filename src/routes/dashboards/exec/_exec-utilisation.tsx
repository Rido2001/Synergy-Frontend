import { X } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "@/components/chrome/EmptyState";
import { Tag } from "@/components/data-display/Tag";
import { getExecLoggedTime, type ExecLoggedTime, type ExecUtilisation, type NamedRef, type UtilBreakdown, type UtilBucket } from "@/lib/data-api";
import { cn } from "@/lib/utils";
import { EXEC_THRESHOLDS, monthLabel, useExecQuery } from "./_exec-lib";

// Utilisation building blocks shared by the Resource Utilisation page and the department detail:
// everything is logged (submitted: pending + approved) time, in days and % of capacity
// (working days from the NetSuite work calendar x 8). Billable = project tasks not flagged
// non-billable; pre-sales and administrative time are always non-billable.

export const HOURS_PER_DAY = 8;

/** Versos's administrative time types, in their order; any other admin item follows. */
const ADMIN_TYPES = ["Internal Training", "External Training", "Mentoring", "Sick Leave", "Vacation", "Travel", "Admin Time"];

export const EMPTY_BREAKDOWN: UtilBreakdown = { billableProject: 0, nonBillableProject: 0, presales: 0, admin: {} };

export const toDays = (hours: number) => Math.round(((hours || 0) / HOURS_PER_DAY) * 10) / 10;
export const fmtDays = (hours: number) => `${toDays(hours).toLocaleString("en-US")}d`;
export const pctOf = (hours: number, capacity: number) => (capacity ? Math.round(((hours || 0) / capacity) * 100) : 0);

/** The single utilisation scheme: Under < 60, Optimal 60–100, Over > 100 (Idle = nothing logged). */
export function bucketOf(pct: number): UtilBucket {
  if (pct <= 0) return "idle";
  if (pct < EXEC_THRESHOLDS.utilisation.low) return "under";
  if (pct <= EXEC_THRESHOLDS.utilisation.high) return "optimal";
  return "over";
}

export const BUCKET_META: Record<UtilBucket, { label: string; color: "slate" | "blue" | "green" | "red" }> = {
  idle: { label: "Idle", color: "slate" },
  under: { label: "Under", color: "blue" },
  optimal: { label: "Optimal", color: "green" },
  over: { label: "Over", color: "red" },
};

function adminTotal(b: UtilBreakdown) {
  return Object.values(b.admin).reduce((a, h) => a + h, 0);
}

export function totalsOf(b: UtilBreakdown) {
  const billable = b.billableProject;
  const nonBillable = b.nonBillableProject + b.presales + adminTotal(b);
  return { billable, nonBillable, total: billable + nonBillable };
}

/** Admin types to list: Versos's seven, then anything else found in the data. */
export function adminTypesOf(b: UtilBreakdown | undefined): string[] {
  const other = Object.keys(b?.admin ?? {}).filter((t) => !ADMIN_TYPES.includes(t)).sort();
  return [...ADMIN_TYPES, ...other];
}

/** Admin items reported as categories of their own (the client's breakdown); the rest is Admin. */
const VACATION_ITEMS = ["Vacation"];
const TRAINING_ITEMS = ["Internal Training", "External Training"];

/** Logged time in the client's five categories: billable; non-billable work (project tasks flagged
 *  non-billable, and pre-sales); vacation; training; other administrative time (sick leave, travel,
 *  mentoring, admin…). They add up to the total logged. */
export function categoriesOf(b: UtilBreakdown) {
  const sum = (items: string[]) => items.reduce((a, t) => a + (b.admin[t] ?? 0), 0);
  const vacation = sum(VACATION_ITEMS);
  const training = sum(TRAINING_ITEMS);
  return {
    billable: b.billableProject,
    nonBillable: b.nonBillableProject + b.presales,
    vacation,
    training,
    admin: adminTotal(b) - vacation - training,
  };
}

export type UtilCategory = keyof ReturnType<typeof categoriesOf>;

// ---- Composition bar -------------------------------------------------------------

/** The five categories of logged time, in stacking order. */
export const SEGMENTS: { key: UtilCategory; label: string; color: string; hours: (b: UtilBreakdown) => number }[] = [
  { key: "billable", label: "Billable", color: "var(--green)", hours: (b) => categoriesOf(b).billable },
  { key: "nonBillable", label: "Non-billable", color: "var(--blue)", hours: (b) => categoriesOf(b).nonBillable },
  { key: "vacation", label: "Vacation", color: "var(--amber)", hours: (b) => categoriesOf(b).vacation },
  { key: "training", label: "Training", color: "var(--violet)", hours: (b) => categoriesOf(b).training },
  { key: "admin", label: "Admin", color: "var(--slate)", hours: (b) => categoriesOf(b).admin },
];

const segmentColor = (key: UtilCategory) => SEGMENTS.find((s) => s.key === key)!.color;

export function SegmentLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-3">
      {SEGMENTS.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3 w-px bg-text-2" />
        100% capacity
      </span>
    </div>
  );
}

/** Logged time as one stacked bar against capacity. `scaleMax` (%) is the bar's full width, so rows
 *  share a scale; the 100% marker shows where capacity ends and the optimal band (60–100%) is tinted. */
export function CompositionBar({ breakdown, capacity, scaleMax = 120, height = 12 }: { breakdown: UtilBreakdown; capacity: number; scaleMax?: number; height?: number }) {
  const at = (pct: number) => `${Math.min(100, (pct / scaleMax) * 100)}%`;
  const { low, high } = EXEC_THRESHOLDS.utilisation;
  return (
    <div className="relative w-full rounded-[3px] bg-bg-subtle" style={{ height }}>
      <div
        className="absolute inset-y-0"
        style={{ left: at(low), width: `calc(${at(high)} - ${at(low)})`, background: "color-mix(in srgb, var(--green) 14%, transparent)" }}
      />
      <div className="absolute inset-y-0 left-0 flex overflow-hidden rounded-[3px]" style={{ width: "100%" }}>
        {SEGMENTS.map((s) => {
          const pct = capacity ? (s.hours(breakdown) / capacity) * 100 : 0;
          return pct > 0 ? <div key={s.key} title={`${s.label}: ${fmtDays(s.hours(breakdown))} · ${Math.round(pct)}%`} style={{ width: at(pct), background: s.color }} /> : null;
        })}
      </div>
      <div className="absolute -inset-y-1 w-px bg-text-2" style={{ left: at(100) }} />
    </div>
  );
}

// ---- Category tree ---------------------------------------------------------------

type TreeRow = { key: string; label: string; depth: number; hours: number; strong?: boolean; color?: string };

/** Total › Billable (Actual projects, Pre-sales) › Non-billable (Actual projects, Pre-sales) ›
 *  Vacation › Training (each type) › Admin (each other type). Pre-sales is never billable, so that
 *  line is always 0. */
function treeRows(b: UtilBreakdown, adminTypes: string[]): TreeRow[] {
  const t = totalsOf(b);
  const c = categoriesOf(b);
  const otherAdmin = adminTypes.filter((type) => !VACATION_ITEMS.includes(type) && !TRAINING_ITEMS.includes(type));
  const item = (type: string) => ({ key: `admin-${type}`, label: type, depth: 1, hours: b.admin[type] ?? 0 });
  return [
    { key: "total", label: "Total logged", depth: 0, hours: t.total, strong: true },
    { key: "billable", label: "Billable", depth: 0, hours: c.billable, strong: true, color: segmentColor("billable") },
    { key: "billable-project", label: "Actual projects", depth: 1, hours: b.billableProject },
    { key: "billable-presales", label: "Pre-sales", depth: 1, hours: 0 },
    { key: "nonbillable", label: "Non-billable", depth: 0, hours: c.nonBillable, strong: true, color: segmentColor("nonBillable") },
    { key: "nonbillable-project", label: "Actual projects", depth: 1, hours: b.nonBillableProject },
    { key: "nonbillable-presales", label: "Pre-sales", depth: 1, hours: b.presales },
    { key: "vacation", label: "Vacation", depth: 0, hours: c.vacation, strong: true, color: segmentColor("vacation") },
    { key: "training", label: "Training", depth: 0, hours: c.training, strong: true, color: segmentColor("training") },
    ...TRAINING_ITEMS.map(item),
    { key: "admin", label: "Administrative time", depth: 0, hours: c.admin, strong: true, color: segmentColor("admin") },
    ...otherAdmin.map(item),
  ];
}

export function BreakdownTree({ breakdown, capacity, adminTypes }: { breakdown: UtilBreakdown; capacity: number; adminTypes: string[] }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Category</th>
          <th className="num">Days</th>
          <th className="num">% of capacity</th>
        </tr>
      </thead>
      <tbody>
        {treeRows(breakdown, adminTypes).map((r) => (
          <tr key={r.key} className={cn(r.strong && "strong", r.depth === 0 && "bg-bg-subtle")}>
            <td style={{ paddingLeft: 14 + r.depth * 20 }}>
              <span className="inline-flex items-center gap-2">
                {r.color && <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: r.color }} />}
                {r.label}
              </span>
            </td>
            <td className={cn("num mono-tnum", !r.hours && "text-text-3")}>{toDays(r.hours)}</td>
            <td className={cn("num mono-tnum", !r.hours && "text-text-3")}>{pctOf(r.hours, capacity)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---- Composition list (department / resource level) --------------------------------

export interface UtilEntity {
  id: string;
  name: string;
  sub: string;
  capacity: number;
  breakdown: UtilBreakdown;
}

/** One row per department or resource: logged days and %, the composition bar and the band.
 *  Departments expand into their category tree (and `onDrill`, a link to their resources); resources
 *  call `onOpen` (the logged-time drill-down). */
export function CompositionList({
  rows,
  adminTypes,
  expandable,
  onOpen,
  onDrill,
  emptyLabel,
}: {
  rows: UtilEntity[];
  adminTypes: string[];
  expandable?: boolean;
  onOpen?: (row: UtilEntity) => void;
  onDrill?: (row: UtilEntity) => void;
  emptyLabel: string;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (!rows.length) return <EmptyState title={emptyLabel} />;

  const sorted = [...rows].sort((a, b) => pctOf(totalsOf(b.breakdown).total, b.capacity) - pctOf(totalsOf(a.breakdown).total, a.capacity));
  const maxPct = Math.max(120, ...sorted.map((r) => pctOf(totalsOf(r.breakdown).total, r.capacity)));

  return (
    <table className="table wrap">
      <thead>
        <tr>
          <th style={{ width: "26%" }}>Name</th>
          <th>Logged time vs capacity</th>
          <th className="num">Capacity</th>
          <th className="num">Logged</th>
          <th className="num">Billable</th>
          <th className="num">Utilisation</th>
          <th>Band</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => {
          const t = totalsOf(r.breakdown);
          const pct = pctOf(t.total, r.capacity);
          const band = BUCKET_META[bucketOf(pct)];
          const isOpen = !!open[r.id];
          const activate = () => (expandable ? setOpen((o) => ({ ...o, [r.id]: !o[r.id] })) : onOpen?.(r));
          return (
            <Fragment key={r.id}>
              <tr
                className="cursor-pointer"
                tabIndex={0}
                aria-expanded={expandable ? isOpen : undefined}
                onClick={activate}
                onKeyDown={(e) => {
                  if (e.key === "Enter") activate();
                }}
              >
                <td>
                  <div className="strong">
                    {expandable && <span className="text-text-3">{isOpen ? "▾ " : "▸ "}</span>}
                    {r.name}
                  </div>
                  <div className="muted text-xs">{r.sub}</div>
                </td>
                <td style={{ minWidth: 200 }}>
                  <CompositionBar breakdown={r.breakdown} capacity={r.capacity} scaleMax={maxPct} />
                </td>
                <td className="num mono-tnum text-text-3">{toDays(r.capacity)}</td>
                <td className="num mono-tnum">{toDays(t.total)}</td>
                <td className="num mono-tnum">
                  {toDays(t.billable)} <span className="text-text-3">· {pctOf(t.billable, r.capacity)}%</span>
                </td>
                <td className="num mono-tnum strong">{pct}%</td>
                <td>
                  <Tag color={band.color}>{band.label}</Tag>
                </td>
              </tr>
              {expandable && isOpen && (
                <tr>
                  <td colSpan={7} style={{ padding: "4px 0 12px 24px", background: "var(--bg-subtle)" }}>
                    <BreakdownTree breakdown={r.breakdown} capacity={r.capacity} adminTypes={adminTypes} />
                    {onDrill && r.id && (
                      <button type="button" className="btn sm mt-2" onClick={() => onDrill(r)}>
                        View {r.name}&rsquo;s resources
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

// ---- Resource drill-down: logged time, not allocations -----------------------------

/** Months YYYY-MM from `from` to `to` inclusive. */
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  if (!from || !to) return out;
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** A resource's logged time for the period, by category (the same figures as their row), with links
 *  to their monthly timesheets. Portalled to <body> so the exec pages' reveal animation can't
 *  override its centring transform. */
export function LoggedTimeModal({
  resource,
  department,
  capacity,
  breakdown,
  from,
  to,
  onClose,
}: {
  resource: { id: string; name: string; jobTitle?: string };
  department?: NamedRef;
  capacity: number;
  breakdown: UtilBreakdown;
  from: string;
  to: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const t = totalsOf(breakdown);
  const c = categoriesOf(breakdown);
  const pct = pctOf(t.total, capacity);
  const band = BUCKET_META[bucketOf(pct)];
  const months = monthsBetween(from, to);
  // Project › task detail of the same logged time (the page's filters, this person)
  const detail = useExecQuery("logged-time", getExecLoggedTime, { employee: resource.id });
  const openTimesheet = (m: string) => {
    const [y, mm] = m.split("-").map(Number);
    const sp = new URLSearchParams({ year: String(y), month: String(mm - 1), name: resource.name, from: "utilisation" });
    navigate(`/timesheets/${encodeURIComponent(resource.id)}?${sp.toString()}`);
  };

  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <div className="modal heat-modal" role="dialog" aria-modal="true" aria-label={`${resource.name} logged time`}>
        <div className="modal-head">
          <div>
            <div className="modal-title">{resource.name}</div>
            <div className="modal-sub">
              {[resource.jobTitle, department?.name].filter(Boolean).join(" · ") || "—"} · {monthLabel(from)}
              {from !== to ? ` – ${monthLabel(to)}` : ""} · logged time
            </div>
          </div>
          <span className="spacer" />
          <Tag color={band.color}>
            {pct}% · {band.label}
          </Tag>
          <button className="btn ghost sm" onClick={onClose} aria-label="Close">
            <X size={14} aria-hidden />
          </button>
        </div>
        <div className="modal-body space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Capacity", value: toDays(capacity), sub: "working days" },
              { label: "Logged", value: toDays(t.total), sub: `${pct}% of capacity` },
              { label: "Billable", value: toDays(c.billable), sub: `${pctOf(c.billable, capacity)}%` },
              { label: "Non-billable", value: toDays(c.nonBillable), sub: `${pctOf(c.nonBillable, capacity)}% · projects & pre-sales` },
            ].map((s) => (
              <div key={s.label} className="rounded-md border border-border px-3 py-2">
                <div className="text-xs uppercase tracking-wide text-text-3">{s.label}</div>
                <div className="mono-tnum text-lg font-semibold">{s.value}d</div>
                <div className="text-xs text-text-3">{s.sub}</div>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <CompositionBar breakdown={breakdown} capacity={capacity} height={14} />
            <SegmentLegend />
          </div>
          <BreakdownTree breakdown={breakdown} capacity={capacity} adminTypes={adminTypesOf(breakdown)} />
          <div>
            <div className="mb-1 text-xs font-medium uppercase tracking-wide text-text-3">By project and task</div>
            {detail.isLoading ? (
              <div className="py-4 text-center text-xs text-text-3">Loading…</div>
            ) : detail.isError || !detail.data ? (
              <div className="py-4 text-center text-xs text-text-3">The project and task detail could not be loaded.</div>
            ) : (
              <LoggedTimeTable data={detail.data} capacity={capacity} />
            )}
          </div>
        </div>
        <div className="modal-foot flex-wrap gap-2">
          <span className="text-xs text-text-3">Open timesheet:</span>
          {months.slice(-6).map((m) => (
            <button key={m} className="btn sm" onClick={() => openTimesheet(m)}>
              {monthLabel(m)}
            </button>
          ))}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}

// ---- Logged time by project and task --------------------------------------------

/** One person's logged time: each project with its tasks, then pre-sales and each admin item, in
 *  days and % of capacity. */
function LoggedTimeTable({ data, capacity }: { data: ExecLoggedTime; capacity: number }) {
  if (!data.total) return <div className="py-4 text-center text-xs text-text-3">No submitted time in this period.</div>;
  const row = (key: string, label: string, hours: number, opts: { depth?: number; strong?: boolean; billable?: number } = {}) => (
    <tr key={key} className={cn(opts.strong && "strong", !opts.depth && "bg-bg-subtle")}>
      <td style={{ paddingLeft: 14 + (opts.depth ?? 0) * 20 }}>{label}</td>
      <td className="num mono-tnum">{toDays(hours)}</td>
      <td className="num mono-tnum">{pctOf(hours, capacity)}%</td>
      <td className="num mono-tnum text-text-3">{opts.billable == null ? "" : toDays(opts.billable)}</td>
    </tr>
  );
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Project / task</th>
          <th className="num">Days</th>
          <th className="num">% of capacity</th>
          <th className="num">Billable days</th>
        </tr>
      </thead>
      <tbody>
        {data.projects.map((p) => (
          <Fragment key={p.id}>
            {row(`p-${p.id}`, p.name, p.hours, { strong: true, billable: p.billable })}
            {p.tasks.map((t) => row(`t-${p.id}-${t.id}`, t.name, t.hours, { depth: 1, billable: t.billable }))}
          </Fragment>
        ))}
        {data.presales > 0 && row("presales", "Pre-sales", data.presales, { strong: true, billable: 0 })}
        {data.admin.length > 0 && row("admin", "Administrative time", data.admin.reduce((a, x) => a + x.hours, 0), { strong: true, billable: 0 })}
        {data.admin.map((a) => row(`a-${a.name}`, a.name, a.hours, { depth: 1 }))}
      </tbody>
    </table>
  );
}

// ---- By period (month / quarter / year) -----------------------------------------

export type PeriodGrain = "month" | "quarter" | "year";

/** Period label for a month (YYYY-MM) at a grain: "Mar 26", "Q1 2026" or "2026". */
function periodOf(month: string, grain: PeriodGrain): string {
  if (grain === "month") return month;
  const year = month.slice(0, 4);
  return grain === "year" ? year : `Q${Math.ceil(Number(month.slice(5, 7)) / 3)} ${year}`;
}

/** Logged time per month, quarter or year at the page's scope: capacity, total and the five
 *  categories, each in days with % of capacity under it. Quarters and years are calendar ones,
 *  summed from the months of the period (a part quarter or year counts only those months). */
export function ByPeriodTable({ trend, grain }: { trend: ExecUtilisation["trend"]; grain: PeriodGrain }) {
  const groups = new Map<string, { capacity: number; breakdown: UtilBreakdown }>();
  trend.forEach((m) => {
    if (!m.breakdown) return;
    const key = periodOf(m.month, grain);
    const g = groups.get(key) ?? { capacity: 0, breakdown: { billableProject: 0, nonBillableProject: 0, presales: 0, admin: {} } };
    g.capacity += m.capacity;
    g.breakdown.billableProject += m.breakdown.billableProject;
    g.breakdown.nonBillableProject += m.breakdown.nonBillableProject;
    g.breakdown.presales += m.breakdown.presales;
    Object.entries(m.breakdown.admin).forEach(([item, h]) => (g.breakdown.admin[item] = (g.breakdown.admin[item] ?? 0) + h));
    groups.set(key, g);
  });
  if (!groups.size) return <EmptyState title="No logged time in this period" />;
  const cell = (hours: number, capacity: number, strong?: boolean) => (
    <td className={cn("num mono-tnum whitespace-nowrap", strong && "strong")}>
      {toDays(hours)}
      <span className="block text-xs font-normal text-text-3">{pctOf(hours, capacity)}%</span>
    </td>
  );
  return (
    <table className="table wrap">
      <thead>
        <tr>
          <th>{grain === "month" ? "Month" : grain === "quarter" ? "Quarter" : "Year"}</th>
          <th className="num">Capacity (d)</th>
          <th className="num">Logged</th>
          {SEGMENTS.map((s) => (
            <th key={s.key} className="num">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: s.color }} />
                {s.label}
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[...groups.entries()].map(([key, g]) => {
          const c = categoriesOf(g.breakdown);
          return (
            <tr key={key}>
              <td className="strong whitespace-nowrap">{grain === "month" ? monthLabel(key) : key}</td>
              <td className="num mono-tnum text-text-3">{toDays(g.capacity)}</td>
              {cell(totalsOf(g.breakdown).total, g.capacity, true)}
              {SEGMENTS.map((s) => (
                <Fragment key={s.key}>{cell(c[s.key], g.capacity)}</Fragment>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
