// The Resource Allocation control bar: view switch (Board / Table / People), quick task views
// with counts, search and the project/priority filters. Filter state lives on the page so it
// survives switching views.
import { useMemo, useState, type ReactNode } from "react";
import { GanttChartSquare, Search, SlidersHorizontal, Table2, Users, X } from "lucide-react";
import { MultiSelect } from "@/components/gantt/MultiSelect";
import {
  ALLOCATION_PRIORITIES,
  type AllocationAssignment,
  type AllocationTask,
} from "@/lib/allocation-data";

export type AllocationView = "all" | "unstaffed" | "overbooked" | "high" | "active";
export type AllocationMode = "board" | "table" | "people";

export type AllocationFilters = {
  view: AllocationView;
  query: string;
  projects: string[];
  priorities: string[];
};

export const EMPTY_FILTERS: AllocationFilters = { view: "all", query: "", projects: [], priorities: [] };

const VIEWS: { id: AllocationView; label: string }[] = [
  { id: "all", label: "All tasks" },
  { id: "unstaffed", label: "Unstaffed" },
  { id: "overbooked", label: "Overbooked" },
  { id: "high", label: "High priority" },
  { id: "active", label: "In progress" },
];

const MODES: { id: AllocationMode; label: string; icon: typeof Users }[] = [
  { id: "board", label: "Board", icon: GanttChartSquare },
  { id: "table", label: "Table", icon: Table2 },
  { id: "people", label: "People", icon: Users },
];

export function filterTasksByView(
  view: AllocationView,
  tasks: AllocationTask[],
  assignments: AllocationAssignment[],
  overbooked: Map<string, unknown>,
) {
  if (view === "all") return tasks;
  if (view === "high") return tasks.filter((t) => t.priority === "High");
  if (view === "active") return tasks.filter((t) => t.status === "In progress");
  if (view === "overbooked") {
    const hot = new Set(assignments.filter((a) => overbooked.has(a.id)).map((a) => a.taskId));
    return tasks.filter((t) => hot.has(t.id));
  }
  const staffed = new Set(assignments.map((a) => a.taskId));
  return tasks.filter((t) => !staffed.has(t.id));
}

/** Tasks left after the quick view, the project/priority filters and the search (task, project or person). */
export function applyFilters(
  f: AllocationFilters,
  tasks: AllocationTask[],
  assignments: AllocationAssignment[],
  overbooked: Map<string, unknown>,
  nameOf: (resourceId: string) => string,
) {
  const q = f.query.trim().toLowerCase();
  return filterTasksByView(f.view, tasks, assignments, overbooked).filter((t) => {
    if (f.projects.length && !f.projects.includes(t.project)) return false;
    if (f.priorities.length && !f.priorities.includes(t.priority)) return false;
    if (!q) return true;
    const people = assignments.filter((a) => a.taskId === t.id).map((a) => nameOf(a.resourceId));
    return [t.name, t.project, t.priority, ...people].join(" ").toLowerCase().includes(q);
  });
}

type Props = {
  mode: AllocationMode;
  onModeChange: (m: AllocationMode) => void;
  filters: AllocationFilters;
  onFiltersChange: (f: AllocationFilters) => void;
  tasks: AllocationTask[];
  assignments: AllocationAssignment[];
  overbooked: Map<string, unknown>;
  /** View-specific controls shown at the end of the bar (the board's scale and zoom). */
  extra?: ReactNode;
};

export function AllocationTopBar({
  mode,
  onModeChange,
  filters,
  onFiltersChange,
  tasks,
  assignments,
  overbooked,
  extra,
}: Props) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const set = (patch: Partial<AllocationFilters>) => onFiltersChange({ ...filters, ...patch });

  const counts = useMemo(() => {
    const map = {} as Record<AllocationView, number>;
    VIEWS.forEach((v) => (map[v.id] = filterTasksByView(v.id, tasks, assignments, overbooked).length));
    return map;
  }, [tasks, assignments, overbooked]);

  const projectOptions = useMemo(
    () => [...new Set(tasks.map((t) => t.project))].map((p) => ({ value: p, label: p })),
    [tasks],
  );
  const filterCount = filters.projects.length + filters.priorities.length;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--grid-line)] bg-[var(--panel-2)] px-3 py-2">
        <div className="flex h-8 items-center rounded-md border border-[var(--grid-strong)] bg-card p-0.5" role="group" aria-label="View">
          {MODES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onModeChange(id)}
              aria-pressed={mode === id}
              className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-[12px] font-semibold transition-colors ${
                mode === id
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="size-3.5" aria-hidden />
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Show tasks">
          {VIEWS.map((v) => {
            const active = v.id === filters.view;
            const warn = v.id === "overbooked" && counts.overbooked > 0 && !active;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => set({ view: v.id })}
                aria-pressed={active}
                className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors ${
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-muted-foreground hover:bg-[var(--bg-hover)] hover:text-foreground"
                }`}
              >
                {v.label}
                <span
                  className={`tabular-nums text-[11px] ${active ? "" : warn ? "font-semibold text-[var(--amber)]" : "opacity-70"}`}
                >
                  {counts[v.id]}
                </span>
              </button>
            );
          })}
        </div>

        <span className="flex-1" />

        <div className="relative w-full min-w-[180px] sm:w-[220px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            value={filters.query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder="Search tasks and people…"
            aria-label="Search tasks and people"
            className="h-8 w-full rounded-md border border-[var(--grid-strong)] bg-background pl-8 pr-7 text-[12.5px] outline-none placeholder:text-muted-foreground focus:border-[var(--accent)]"
          />
          {filters.query && (
            <button
              type="button"
              onClick={() => set({ query: "" })}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--grid-strong)] px-2.5 text-[12px] font-medium hover:bg-[var(--bg-hover)]"
        >
          <SlidersHorizontal className="size-3.5" aria-hidden />
          Filters
          {filterCount > 0 && (
            <span className="rounded-full bg-[var(--accent)] px-1.5 text-[10px] font-bold text-[var(--accent-fg)]">
              {filterCount}
            </span>
          )}
        </button>

        {extra}
      </div>

      {filtersOpen && (
        <div className="flex flex-wrap items-end gap-2 border-b border-[var(--grid-line)] bg-[var(--bg-subtle)] px-3 py-2.5">
          <MultiSelect
            label="Project"
            options={projectOptions}
            selected={filters.projects}
            onChange={(projects) => set({ projects })}
          />
          <MultiSelect
            label="Priority"
            options={ALLOCATION_PRIORITIES.map((p) => ({ value: p, label: p }))}
            selected={filters.priorities}
            onChange={(priorities) => set({ priorities })}
          />
          {filterCount > 0 && (
            <button
              type="button"
              onClick={() => set({ projects: [], priorities: [] })}
              className="h-8 rounded-md px-2 text-[12px] font-medium text-muted-foreground hover:text-foreground"
            >
              Reset
            </button>
          )}
        </div>
      )}
    </>
  );
}
