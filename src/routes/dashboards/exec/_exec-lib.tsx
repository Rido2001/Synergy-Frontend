// Shared state + presentation helpers for the Executive Director dashboards: URL-driven filters
// (so every view is linkable), the refresh-aware query hook, number formatting, RAG colours and
// the hero / variance tiles used across the exec pages.
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useOutletContext, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn, fmtDate, fmtMoney } from "@/lib/utils";
import { getProjects, type Employment, type ExecCurrency, type ExecFilters, type ExecPeriod, type Rag } from "@/lib/data-api";
import { execPageForPath } from "@/lib/exec-pages";
import { allowedRouteIds } from "@/lib/permissions";
import { useUser } from "@/context/UserContext";
import type { DropdownItem } from "@/components/SearchDropdown";
import { RagPill } from "@/components/data-display/RagDot";
import { StatTile } from "@/components/data-display/StatTile";
import { Sparkline } from "../_dashboard-lib";

// Mirrors EXEC_THRESHOLDS in backend/API/exec_utils.js (used for chart guide bands / legends).
export const EXEC_THRESHOLDS = {
  revenueVar: { amber: -5, red: -15 },
  // Under < 60 (amber), Optimal 60–100 (green), Over > 100 (red) — also the utilisation buckets
  utilisation: { low: 60, high: 100 },
  compliance: { green: 95, amber: 85 },
  // Days past baseline end: <= 5 G, <= 15 A, else R
  scheduleDays: { amber: 5, red: 15 },
  // Overdue invoices: all under 60 days A, else R
  invoiceDays: { red: 60 },
} as const;

export const FILTER_KEYS = ["from", "to", "subsidiary", "department", "employee", "accountManager", "customer", "project"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
/** Filter ids by key, plus optional `<key>Name` display labels and the period preset last clicked
 *  (`preset` — UI only, never sent to the API). */
export type FilterPatch = Partial<Record<FilterKey | `${FilterKey}Name` | "preset", string | undefined>>;

// ---- Period -------------------------------------------------------------------

export function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export type PeriodPreset = "mtd" | "qtd" | "ytd" | "cy" | "l12m";

export const PERIOD_PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: "mtd", label: "MTD" },
  { id: "qtd", label: "QTD" },
  { id: "ytd", label: "YTD" },
  { id: "cy", label: "Calendar year" },
  { id: "l12m", label: "Last 12M" },
];

export function presetRange(preset: PeriodPreset, now = new Date()): { from: string; to: string } {
  const to = monthKey(now);
  if (preset === "mtd") return { from: to, to };
  if (preset === "qtd") return { from: monthKey(new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)), to };
  if (preset === "ytd") return { from: `${now.getFullYear()}-01`, to };
  // 1 Jan – 31 Dec this year; months still to come count no capacity or actuals (backend `elapsed`)
  if (preset === "cy") return { from: `${now.getFullYear()}-01`, to: `${now.getFullYear()}-12` };
  return { from: monthKey(new Date(now.getFullYear(), now.getMonth() - 11, 1)), to };
}

/** The last complete month as a one-month range. */
export function lastCompleteMonth(now = new Date()): { from: string; to: string } {
  const m = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  return { from: m, to: m };
}

/** "2026-03" → "Mar 26". */
export function monthLabel(key: string): string {
  if (!/^\d{4}-\d{2}$/.test(key)) return key;
  const d = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1);
  return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
}

/** "Joined Mar 3, 2026" when the hire date falls in the period; "Left Oct 15, 2026" (or "Leaves …")
 *  for anyone with a release date. Explains a smaller capacity or fewer months due. `from` is the
 *  period's first month (YYYY-MM; the backend default is January this year). */
export function employmentNote(p: Employment, from: string | undefined): string {
  const start = from ?? `${new Date().getFullYear()}-01`;
  const today = new Date().toLocaleDateString("en-CA");
  const notes: string[] = [];
  if (p.hireDate && p.hireDate.slice(0, 7) >= start) notes.push(`Joined ${fmtDate(p.hireDate)}`);
  if (p.releaseDate) notes.push(`${p.releaseDate <= today ? "Left" : "Leaves"} ${fmtDate(p.releaseDate)}`);
  return notes.join(" · ");
}

/** First and last day ("YYYY-MM-DD") of a from/to month range. */
export function monthRangeDates(from: string, to: string): { dateFrom: string; dateTo: string } {
  const [y, m] = to.split("-").map(Number);
  return { dateFrom: `${from}-01`, dateTo: `${to}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}` };
}

// ---- Expand / collapse ----------------------------------------------------------

/** A set of open keys with a toggle — for expandable table rows. */
export function useToggleSet(initial: string[] = []) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(initial));
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return { open, toggle, isOpen: (key: string) => open.has(key) };
}

// ---- Filters (URL query string) -----------------------------------------------

/** Filter keys a page doesn't offer to a role: the page's own (EXEC_PAGES `hideFilters`), plus the
 *  ones the role is already scoped by server-side (department leaders: subsidiary, employee and
 *  AM; account managers their AM filter; project managers their PM filter on project pages). */
export function hiddenFilterKeys(pathname: string, roleId: string): FilterKey[] {
  const page = execPageForPath(pathname);
  const pageHidden: FilterKey[] = page?.hideFilters ?? [];
  if (roleId === "department_leader") return [...pageHidden, "subsidiary", "employee", "accountManager"];
  const own: FilterKey[] = roleId === "account_manager" ? ["accountManager"] : roleId === "project_manager" && page?.section !== "People" ? ["employee"] : [];
  return [...pageHidden, ...own];
}

/** `url` with one more query parameter: a page view to open on (e.g. `show`, `view`), which the
 *  page reads and drops; never sent to the API. */
export function withParam(url: string, key: string, value: string): string {
  return `${url}${url.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}`;
}

/** The view a page was opened on (`withParam`): read once, then dropped from the URL so it doesn't
 *  stick to the filters remembered between pages. */
export function useInitialView(key: string): string | null {
  const [params, setParams] = useSearchParams();
  const [value] = useState(() => params.get(key));
  useEffect(() => {
    if (!params.has(key)) return;
    const next = new URLSearchParams(params);
    next.delete(key);
    setParams(next, { replace: true });
    // Once, on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}

/** Whether the signed-in role can open a page (nav / route id): drill links to a page the role lacks
 *  go elsewhere or render as plain text. */
export function useCanOpen(): (routeId: string) => boolean {
  const { user, role } = useUser();
  const ids = allowedRouteIds(user.roleId, role.subCode);
  return (routeId) => ids.has(routeId);
}

/** Exec filters live in the URL so every view is bookmarkable and drill links carry them along.
 *  Without a chosen period, the page's default applies (EXEC_PAGES `defaultPeriod`, else YTD).
 *  Filters hidden on the page (hiddenFilterKeys) are left out, so they never reach the API. */
export function useExecFilters() {
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const { user } = useUser();
  const defaultPeriod = execPageForPath(pathname)?.defaultPeriod ?? "ytd";
  // Timesheets are submitted at month end, so time-based pages open on the last complete month.
  const fallback = defaultPeriod === "lastMonth" ? lastCompleteMonth() : presetRange(defaultPeriod);
  const hidden = hiddenFilterKeys(pathname, user.roleId);

  const filters: ExecFilters = {
    from: params.get("from") || fallback.from,
    to: params.get("to") || fallback.to,
  };
  FILTER_KEYS.slice(2).forEach((k) => {
    const v = params.get(k);
    if (v && !hidden.includes(k)) filters[k] = v;
  });

  // Filter ids drive the API; `<key>Name` params only carry the picker's display text.
  const apply = (patch: FilterPatch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => {
      if (v) next.set(k, v);
      else next.delete(k);
      if (!(`${k}Name` in patch) && (FILTER_KEYS as readonly string[]).includes(k)) next.delete(`${k}Name`);
    });
    return next;
  };

  const update = (patch: FilterPatch) => setParams(apply(patch), { replace: true });

  /** Path + the current filters (+ overrides) as a query string, for drill-down links. */
  const linkTo = (path: string, patch: FilterPatch = {}) => {
    const qs = apply(patch).toString();
    return qs ? `${path}?${qs}` : path;
  };

  const activeCount = FILTER_KEYS.slice(2).filter((k) => params.get(k)).length;

  return { filters, update, linkTo, activeCount };
}

/** Project picker search (GET_PROJECTS, first 20 matches) for the filter bar and scorecard. */
export function searchProjects(q: string): Promise<DropdownItem[]> {
  return getProjects({ page: 1, pageSize: 20, search: q || undefined }).then((r) =>
    r.data.map((p) => ({ id: p.id, name: [p.ref, p.name].filter(Boolean).join(" · "), description: p.customer?.name })),
  );
}

// ---- Data fetching ------------------------------------------------------------

export interface ExecOutletContext {
  /** Timestamp of the last "Refresh" click (0 = never). */
  refreshToken: number;
}

/** React Query wrapper for the GET_EXEC_* fetchers: keyed on the URL filters, and sends
 *  refresh=T (bypassing the server-side cache) for fetches triggered by the Refresh button. */
export function useExecQuery<T>(
  name: string,
  fetcher: (params: ExecFilters & { refresh?: "T" }) => Promise<T>,
  overrides: Partial<ExecFilters> = {},
  enabled = true,
) {
  const { filters } = useExecFilters();
  const { refreshToken } = useOutletContext<ExecOutletContext>();
  const params = { ...filters, ...overrides };
  return useQuery({
    queryKey: ["exec", name, params, refreshToken],
    queryFn: () => fetcher({ ...params, refresh: Date.now() - refreshToken < 10_000 ? "T" : undefined }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    enabled,
  });
}

// ---- Formatting ---------------------------------------------------------------

export function fmtPct(v: number | null | undefined, digits = 0): string {
  return v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(digits)}%`;
}

export function fmtHours(v: number | null | undefined): string {
  return v == null ? "—" : `${Math.round(v).toLocaleString("en-US")}h`;
}

export { fmtMoney };

export const RAG_VAR: Record<Rag, string> = { G: "var(--green)", A: "var(--amber)", R: "var(--red)" };
export const RAG_SOFT_VAR: Record<Rag, string> = { G: "var(--green-soft)", A: "var(--amber-soft)", R: "var(--red-soft)" };

// ---- Tiles --------------------------------------------------------------------

/** Signed variance chip: ▲ green when ahead of plan, ▼ amber/red by RAG when behind. */
export function VarianceChip({ value, rag, suffix = "vs plan" }: { value: number | null | undefined; rag?: Rag | null; suffix?: string }) {
  if (value == null) return <span className="text-xs text-text-3">No plan</span>;
  const up = value >= 0;
  const color = rag ? RAG_VAR[rag] : up ? "var(--green)" : "var(--red)";
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-medium tabular-nums" style={{ color }}>
      <Icon size={13} />
      {up ? "+" : ""}
      {value.toFixed(1)}% <span className="font-normal text-text-3">{suffix}</span>
    </span>
  );
}

/** Headline tile for the exec / PMO / scorecard pages: the shared StatTile with an optional
 *  sparkline of the figure's trend. */
export function HeroStat({
  label,
  value,
  sub,
  rag,
  spark,
  to,
  onClick,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  rag?: Rag | null;
  spark?: number[];
  to?: string;
  onClick?: () => void;
  className?: string;
}) {
  const aside =
    spark && spark.length > 1 ? (
      <Sparkline values={spark} width={72} height={22} ariaLabel={typeof label === "string" ? `${label} trend` : "Trend"} />
    ) : undefined;
  return <StatTile label={label} value={value} sub={sub} rag={rag} aside={aside} to={to} onClick={onClick} className={className} />;
}

/** Small coloured RAG square with a value inside, used in the RAG matrix and tables. */
export function RagCell({ rag, children, title }: { rag: Rag | null | undefined; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className="inline-flex min-w-[58px] items-center justify-center rounded-[5px] px-2 py-1 text-xs font-semibold tabular-nums"
      style={
        rag
          ? { background: RAG_SOFT_VAR[rag], color: RAG_VAR[rag] }
          : { background: "var(--bg-muted)", color: "var(--text-3)" }
      }
    >
      {children}
    </span>
  );
}

/** Green / amber / red project counts as pills ("—" when empty). */
export function HealthPills({ health }: { health: { G: number; A: number; R: number } }) {
  const total = health.G + health.A + health.R;
  if (!total) return <span className="text-text-3">—</span>;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {(["R", "A", "G"] as const).map((r) => (health[r] > 0 ? <RagPill key={r} value={r} label={String(health[r])} /> : null))}
    </div>
  );
}

/** Top-of-page row: notices (data quality, method notes) on the left, the reporting currency on
 *  the right — with a warning when some subsidiaries had no consolidated rate to convert with, and
 *  when a search stopped at its row cap (`truncated`), so the figures may be low, and when the
 *  period has months still open in NetSuite (`period.preliminary`). */
export function ExecPageMeta({ currency, truncated, period, children }: { currency?: ExecCurrency; truncated?: boolean; period?: ExecPeriod; children?: ReactNode }) {
  const missing = currency?.ratesMissing.length ?? 0;
  const open = period?.preliminary ?? [];
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {truncated && <ExecNotice>Partial data: a search hit its row limit, so some totals may be low</ExecNotice>}
        {open.length > 0 && <ExecNotice tone="slate">Preliminary: {open.map(monthLabel).join(", ")} still open in NetSuite</ExecNotice>}
        {children}
      </div>
      {currency?.code && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {missing > 0 && (
            <span className="rounded-full px-2.5 py-1 font-medium" style={{ background: "var(--amber-soft)", color: "var(--amber)" }}>
              {missing} subsidiar{missing === 1 ? "y has" : "ies have"} no consolidated rate — shown unconverted
            </span>
          )}
          <span className="rounded-full border border-border bg-surface px-2.5 py-1 text-text-2">
            Amounts in <span className="font-semibold text-text-1">{currency.code}</span>
          </span>
        </div>
      )}
    </div>
  );
}

/** Inline notice chip, optionally a link. */
export function ExecNotice({ children, to, tone = "amber" }: { children: ReactNode; to?: string; tone?: "amber" | "slate" }) {
  const style = tone === "amber" ? { background: "var(--amber-soft)", color: "var(--amber)" } : { background: "var(--bg-muted)", color: "var(--text-2)" };
  const cls = "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium";
  return to ? (
    <Link to={to} className={cn(cls, "hover:underline")} style={style}>
      {children}
      <ArrowUpRight size={12} />
    </Link>
  ) : (
    <span className={cls} style={style}>
      {children}
    </span>
  );
}

/** Loading / error / empty states for the exec pages — the shared QueryState. */
export { QueryState as ExecState } from "@/components/chrome/QueryState";
