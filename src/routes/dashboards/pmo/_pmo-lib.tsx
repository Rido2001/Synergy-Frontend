import type { ReactNode } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import type { UseQueryResult } from "@tanstack/react-query";
import { Drawer } from "@/components/overlays/Drawer";
import { RagPill } from "@/components/data-display/RagDot";
import type { NamedRef, PmoBucket, PmoManagerReport, PmoReportProject } from "@/lib/data-api";
import { cn, fmtDate } from "@/lib/utils";

// The Manager Performance pages (PmoReportsLayout): one GET_PMO_MANAGER_REPORT dataset of
// project rows, pivoted here by PM / AM and a grouping dimension. Drill-downs filter the same
// rows, so they cost no extra Suitelet calls.

export type Lens = "pm" | "am";
export type GroupBy = "classification" | "department" | "customer" | "manager";

export const LENS_LABEL: Record<Lens, string> = { pm: "Project Manager", am: "Account Manager" };

/** Group-by options; "manager" is the other role of the lens (AM under a PM, PM under an AM). */
export function groupOptions(lens: Lens): { id: GroupBy; label: string }[] {
  return [
    { id: "classification", label: "Classification" },
    { id: "department", label: "Department" },
    { id: "customer", label: "Customer" },
    { id: "manager", label: lens === "pm" ? "Account Manager" : "Project Manager" },
  ];
}

export const BUCKET_LABEL: Record<PmoBucket, string> = {
  active: "Active",
  conditional: "Conditionally Closed",
  closed: "Closed",
};

// ---- Filters (URL) ---------------------------------------------------------------

export interface PmoFilters {
  lens: Lens;
  groupBy: GroupBy;
  subsidiary?: string;
  year: number;
  /** Date range; only applies when both ends are set, otherwise the whole year. */
  from?: string;
  to?: string;
}

export function usePmoFilters() {
  const [params, setParams] = useSearchParams();
  const currentYear = new Date().getFullYear();
  const lens: Lens = params.get("lens") === "am" ? "am" : "pm";
  const group = params.get("group") as GroupBy | null;
  const year = Number(params.get("year")) || currentYear;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const hasRange = !!from && !!to && from <= to;

  const filters: PmoFilters = {
    lens,
    groupBy: group && groupOptions(lens).some((o) => o.id === group) ? group : "classification",
    subsidiary: params.get("subsidiary") || undefined,
    year,
    from: hasRange ? from : undefined,
    to: hasRange ? to : undefined,
  };

  const update = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };

  return { filters, rawFrom: from, rawTo: to, update };
}

export interface PmoOutletContext {
  query: UseQueryResult<PmoManagerReport>;
  filters: PmoFilters;
}

export function usePmoReport() {
  return useOutletContext<PmoOutletContext>();
}

// ---- Pivot ----------------------------------------------------------------------

export interface Counts {
  active: number;
  conditional: number;
  closed: number;
  onTime: number;
  overdue: number;
  G: number;
  A: number;
  R: number;
  total: number;
}

export interface GroupRow {
  key: string;
  name: string;
  counts: Counts;
}

export interface PersonRow {
  key: string;
  name: string;
  counts: Counts;
  groups: GroupRow[];
}

const emptyCounts = (): Counts => ({ active: 0, conditional: 0, closed: 0, onTime: 0, overdue: 0, G: 0, A: 0, R: 0, total: 0 });

function addTo(c: Counts, p: PmoReportProject) {
  c[p.bucket]++;
  c.total++;
  if (p.onTime) c.onTime++;
  if (p.overdue) c.overdue++;
  if (p.rag) c[p.rag]++;
}

export function personOf(p: PmoReportProject, lens: Lens): NamedRef {
  return lens === "pm" ? p.projectManager : p.accountManager;
}

const keyOf = (r: NamedRef) => r.id || "none";

/** The project's values for a group-by. A project with several departments counts under each. */
export function groupValues(p: PmoReportProject, groupBy: GroupBy, lens: Lens): NamedRef[] {
  if (groupBy === "department") return p.departments.length ? p.departments : [{ id: "", name: "" }];
  if (groupBy === "classification") return [p.classification];
  if (groupBy === "customer") return [p.customer];
  return [lens === "pm" ? p.accountManager : p.projectManager];
}

/** Person rows (by PM or AM) with group sub-rows, largest first. */
export function pivot(projects: PmoReportProject[], lens: Lens, groupBy: GroupBy): { rows: PersonRow[]; totals: Counts } {
  const people = new Map<string, PersonRow & { byGroup: Map<string, GroupRow> }>();
  const totals = emptyCounts();
  for (const p of projects) {
    const who = personOf(p, lens);
    const key = keyOf(who);
    let row = people.get(key);
    if (!row) {
      row = { key, name: who.name || "Unassigned", counts: emptyCounts(), groups: [], byGroup: new Map() };
      people.set(key, row);
    }
    addTo(row.counts, p);
    addTo(totals, p);
    for (const g of groupValues(p, groupBy, lens)) {
      const gk = keyOf(g);
      let group = row.byGroup.get(gk);
      if (!group) {
        group = { key: gk, name: g.name || "Not set", counts: emptyCounts() };
        row.byGroup.set(gk, group);
      }
      addTo(group.counts, p);
    }
  }
  const rows = [...people.values()].map(({ byGroup, ...row }) => ({
    ...row,
    groups: [...byGroup.values()].sort((a, b) => b.counts.total - a.counts.total || a.name.localeCompare(b.name)),
  }));
  rows.sort((a, b) => b.counts.total - a.counts.total || a.name.localeCompare(b.name));
  return { rows, totals };
}

export function onTimePct(c: Counts): number | null {
  return c.closed > 0 ? Math.round((c.onTime / c.closed) * 100) : null;
}

// ---- Drill-down -----------------------------------------------------------------

/** What a clicked number stands for; undefined parts match everything. */
export interface Drill {
  person?: string;
  personName?: string;
  group?: string;
  groupName?: string;
  bucket?: PmoBucket;
  only?: "overdue";
}

export function drillProjects(projects: PmoReportProject[], d: Drill, lens: Lens, groupBy: GroupBy): PmoReportProject[] {
  return projects.filter(
    (p) =>
      (d.person == null || keyOf(personOf(p, lens)) === d.person) &&
      (d.group == null || groupValues(p, groupBy, lens).some((g) => keyOf(g) === d.group)) &&
      (d.bucket == null || p.bucket === d.bucket) &&
      (d.only !== "overdue" || p.overdue),
  );
}

/** A count that opens the drill-down; zero renders as plain muted text. */
export function DrillCount({ value, onOpen, className, children }: { value: number; onOpen: () => void; className?: string; children?: ReactNode }) {
  if (!value) return <span className="text-text-3">{children ?? 0}</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className={cn("rounded px-1 tabular-nums underline-offset-2 hover:bg-bg-hover hover:underline", className)}
      title="View projects"
    >
      {children ?? value}
    </button>
  );
}

const BUCKET_COLOR: Record<PmoBucket, string> = {
  active: "var(--chart-1)",
  conditional: "var(--chart-3)",
  closed: "var(--chart-2)",
};

/** Stacked Active / Conditionally Closed / Closed bar. */
export function BucketBar({ counts, max }: { counts: Counts; max: number }) {
  if (!counts.total) return null;
  const width = `${Math.max(6, (counts.total / Math.max(max, 1)) * 100)}%`;
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-bg-muted" style={{ width }}>
      {(["active", "conditional", "closed"] as PmoBucket[]).map((b) =>
        counts[b] ? (
          <span key={b} title={`${BUCKET_LABEL[b]}: ${counts[b]}`} style={{ flex: counts[b], background: BUCKET_COLOR[b] }} />
        ) : null,
      )}
    </div>
  );
}

export function BucketLegend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-text-3">
      {(["active", "conditional", "closed"] as PmoBucket[]).map((b) => (
        <span key={b} className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2 rounded-full" style={{ background: BUCKET_COLOR[b] }} />
          {BUCKET_LABEL[b]}
        </span>
      ))}
    </div>
  );
}

function Outcome({ p }: { p: PmoReportProject }) {
  if (p.bucket === "closed")
    return p.onTime ? <span className="text-green">On time</span> : <span className="text-red">Late</span>;
  if (p.bucket === "conditional") return <span className="text-text-3">—</span>;
  return (
    <span className="flex items-center gap-1.5">
      {p.rag ? <RagPill value={p.rag} /> : <span className="text-text-3">No budget</span>}
      {p.overdue && <span className="text-xs font-medium text-red">Overdue</span>}
    </span>
  );
}

/** The projects behind a clicked number; each links to its project page. */
export function ProjectsDrawer({
  drill,
  onClose,
  projects,
  lens,
  groupBy,
}: {
  drill: Drill | null;
  onClose: () => void;
  projects: PmoReportProject[];
  lens: Lens;
  groupBy: GroupBy;
}) {
  const rows = drill ? drillProjects(projects, drill, lens, groupBy) : [];
  const groupLabel = groupOptions(lens).find((o) => o.id === groupBy)?.label ?? "";
  const scope = [
    drill?.personName ?? `All ${LENS_LABEL[lens]}s`,
    drill?.groupName && `${groupLabel}: ${drill.groupName}`,
    drill?.bucket && BUCKET_LABEL[drill.bucket],
    drill?.only === "overdue" && "Overdue",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Drawer
      open={!!drill}
      onOpenChange={(o) => !o && onClose()}
      title={`${rows.length} project${rows.length === 1 ? "" : "s"}`}
      subtitle={scope}
      width={860}
    >
      <div className="-mx-5 -my-5 overflow-x-auto">
        <table className="table wrap">
          <thead>
            <tr>
              <th>Project</th>
              <th>Customer</th>
              <th>{lens === "pm" ? "Account Manager" : "Project Manager"}</th>
              <th>Classification</th>
              <th>Status</th>
              <th>End date</th>
              <th>Closed on</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={`${p.bucket}-${p.id}`}>
                <td style={{ minWidth: 200 }}>
                  <Link to={`/projects/${p.id}`} className="font-medium text-accent-brand hover:underline">
                    {p.name}
                  </Link>
                  <div className="text-xs text-text-3">{p.ref}</div>
                </td>
                <td>{p.customer.name || "—"}</td>
                <td>{(lens === "pm" ? p.accountManager.name : p.projectManager.name) || "—"}</td>
                <td>{p.classification.name || "—"}</td>
                <td className="whitespace-nowrap">{p.status || BUCKET_LABEL[p.bucket]}</td>
                <td className="whitespace-nowrap mono-tnum">{p.endDate ? fmtDate(p.endDate) : "—"}</td>
                <td className="whitespace-nowrap mono-tnum">{p.closedOn ? fmtDate(p.closedOn) : "—"}</td>
                <td className="whitespace-nowrap">
                  <Outcome p={p} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Drawer>
  );
}
