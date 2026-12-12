// Resource Allocation — assign people to tasks on an interactive Gantt board, a table, or a
// per-person capacity grid. Data comes from the GET_TASKS_FOR_ALLOCATION Suitelet action
// (PM/PMO; only the PM may assign — PMO / portfolio managers get a read-only board), scoped to 1–5 projects and a date window so a PM with many projects never
// loads everything at once; create/update/delete persist via CREATE_/DELETE_RESOURCE_ASSIGNMENT.
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ChevronLeft, ChevronRight, Columns2, Eye, Minus, Plus, X } from "lucide-react";
import { Empty, KPI, PageHead } from "@/components/ui-kit";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { AllocationGantt, type Scale } from "@/components/allocation/AllocationGantt";
import { AllocationTable } from "@/components/allocation/AllocationTable";
import { AllocationPeople } from "@/components/allocation/AllocationPeople";
import {
  AllocationTopBar,
  EMPTY_FILTERS,
  applyFilters,
  type AllocationFilters,
  type AllocationMode,
} from "@/components/allocation/AllocationTopBar";
import { useAssignmentActions } from "@/components/allocation/useAssignmentActions";
import type { AssignmentDraft } from "@/components/allocation/AssignmentEditor";
import {
  createResourceAssignment,
  deleteResourceAssignment,
  getProjects,
  getTasksForAllocation,
  type ResourceAssignmentInput,
  type ResourceAssignmentPayload,
  type DeleteResourceAssignmentInput,
} from "@/lib/data-api";
import { outsideWindow, windowMessage } from "@/lib/allocation-holidays";
import { allocationPctFor, computeLoad, HOURS_PER_DAY, workDaysOf } from "@/lib/allocation-load";
import { fmtDate } from "@/lib/utils";
import { usePermission } from "@/context/UserContext";
import type { AllocationAssignment } from "@/lib/allocation-data";

/** At most this many projects load at once (keeps each request within NetSuite limits). */
const MAX_PROJECTS = 5;
/** Window length in months; the arrows move it one month at a time. */
const WINDOW_MONTHS = 3;
const MODE_KEY = "allocation:viewMode";

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
/** First day of the month `offset` months from `iso`'s month. */
const monthStart = (iso: string, offset = 0) => {
  const d = new Date(iso + "T00:00:00Z");
  return isoDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)));
};
/** Last day of the window that starts on `from`. */
const windowEnd = (from: string) => {
  const d = new Date(from + "T00:00:00Z");
  return isoDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + WINDOW_MONTHS, 0)));
};
const monthLabel = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

function fetchProjects(q: string): Promise<DropdownItem[]> {
  return getProjects({ page: 1, pageSize: 50, search: q.trim() || undefined, active: true }).then((r) =>
    r.data.map((p) => ({ id: p.id, name: p.name, description: p.ref })),
  );
}

function readMode(): AllocationMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return v === "table" || v === "people" ? v : "board";
  } catch {
    return "board";
  }
}

export default function ResourceAllocation() {
  const qc = useQueryClient();
  // Only the Project Manager assigns / allocates; everyone else sees the board read-only.
  const canAssign = usePermission("resources:assign");

  // Scope lives in the URL: ?projects=12,34&names=A|B&from=yyyy-mm-dd (window is WINDOW_MONTHS long).
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedProjects = useMemo(() => {
    const ids = (searchParams.get("projects") ?? "").split(",").filter(Boolean).slice(0, MAX_PROJECTS);
    const names = (searchParams.get("names") ?? "").split("|");
    return ids.map((id, i) => ({ id, name: names[i] || `Project ${id}` }));
  }, [searchParams]);
  const from = useMemo(() => {
    const raw = searchParams.get("from");
    return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? monthStart(raw) : monthStart(isoDate(new Date()));
  }, [searchParams]);
  const to = windowEnd(from);
  const projectIds = selectedProjects.map((p) => p.id);

  const setScope = (projects: { id: string; name: string }[], nextFrom = from) => {
    const params: Record<string, string> = { from: nextFrom };
    if (projects.length) {
      params.projects = projects.map((p) => p.id).join(",");
      params.names = projects.map((p) => p.name.replace(/\|/g, " ")).join("|");
    }
    setSearchParams(params);
  };

  const boardKey = ["allocation", projectIds.join(","), from, to];
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: boardKey,
    queryFn: () => getTasksForAllocation({ projectIds, from, to }),
    enabled: projectIds.length > 0,
  });

  const tasks = useMemo(() => data?.tasks ?? [], [data]);
  const resources = useMemo(() => data?.resources ?? [], [data]);

  // Optimistic local copy, re-seeded from the server payload on every refetch
  // (which becomes the source of truth after a successful mutation).
  const [assignments, setAssignments] = useState<AllocationAssignment[]>([]);
  const [mode, setMode] = useState<AllocationMode>(readMode);
  const [filters, setFilters] = useState<AllocationFilters>(EMPTY_FILTERS);
  // Board-only display settings (kept here so the shared toolbar can show them).
  const [scale, setScale] = useState<Scale>("month");
  const [zoomStep, setZoomStep] = useState(0);
  const [showLabels, setShowLabels] = useState(true);
  const nextId = useRef(1);

  useEffect(() => {
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      /* storage unavailable (private mode, blocked) — ignore */
    }
  }, [mode]);

  useEffect(() => {
    if (data?.assignments) setAssignments(data.assignments);
  }, [data]);

  const load = useMemo(() => computeLoad(assignments, from, to), [assignments, from, to]);
  const nameOf = useMemo(() => {
    const names = new Map(resources.map((r) => [r.id, r.name] as const));
    assignments.forEach((a) => a.resourceName && !names.has(a.resourceId) && names.set(a.resourceId, a.resourceName));
    return (id: string) => names.get(id) ?? "Unknown";
  }, [resources, assignments]);
  const visibleTasks = useMemo(
    () => applyFilters(filters, tasks, assignments, load.overbooked, nameOf),
    [filters, tasks, assignments, load.overbooked, nameOf],
  );

  // Mutations only refresh the projects/window on screen.
  const saveMutation = useMutation({
    mutationFn: (input: ResourceAssignmentInput) => createResourceAssignment(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: boardKey }),
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Couldn't save the assignment");
      qc.invalidateQueries({ queryKey: boardKey });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (input: DeleteResourceAssignmentInput) => deleteResourceAssignment(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: boardKey }),
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Couldn't remove the assignment");
      qc.invalidateQueries({ queryKey: boardKey });
    },
  });

  /** Every board save (editor, drag, undo) must stay inside its task's dates; false = refused with a toast. */
  function withinTask(a: { taskId: string; start: string; end: string }) {
    const task = tasks.find((t) => t.id === a.taskId);
    if (!task || !outsideWindow(a.start, a.end, task)) return true;
    toast.error(`Can't save the assignment on “${task.name}”. ${windowMessage(task, fmtDate)}`);
    return false;
  }

  /** The % Schedule Builder sends: estimated work ÷ the (target) task's working days. */
  const pctFor = (a: { taskId: string; start: string; end: string; estimatedWorkDays?: number }) =>
    allocationPctFor(a, tasks.find((t) => t.id === a.taskId));

  async function handleCreate(draft: AssignmentDraft) {
    if (!withinTask(draft)) return;
    const id = draft.id ?? `new-${nextId.current++}`;
    const estimatedWorkDays = workDaysOf(draft);
    setAssignments((list) => [...list, { ...draft, id, estimatedWorkDays } as AllocationAssignment]);
    try {
      await saveMutation.mutateAsync({
        taskId: draft.taskId,
        resourceId: draft.resourceId,
        start: draft.start,
        end: draft.end,
        estimatedWorkDays,
        allocation: pctFor({ ...draft, estimatedWorkDays }),
        note: draft.note,
        allocationType: draft.allocationType ?? "1",
        billingItem: draft.billingItem,
        resourceType: draft.resourceType || undefined,
        department: draft.department ?? null,
      });
    } catch {
      /* handled by onError (toast + refetch revert) */
    }
  }

  async function handleUpdate(next: AllocationAssignment) {
    if (!withinTask(next)) return;
    const prev = assignments.find((a) => a.id === next.id);
    setAssignments((list) => {
      const exists = list.some((a) => a.id === next.id);
      return exists ? list.map((a) => (a.id === next.id ? next : a)) : [...list, next];
    });
    const previous: ResourceAssignmentPayload | undefined = prev
      ? {
          id: prev.id,
          taskId: prev.taskId,
          resourceId: prev.resourceId,
          start: prev.start,
          end: prev.end,
          estimatedWorkDays: workDaysOf(prev),
          allocation: pctFor(prev),
          note: prev.note,
          allocationType: prev.allocationType ?? "1",
          billingItem: prev.billingItem,
        }
      : undefined;
    try {
      // Dragging or resizing keeps the saved estimated work (only a brand-new draft falls back to its span).
      await saveMutation.mutateAsync({
        id: next.id,
        taskId: next.taskId,
        resourceId: next.resourceId,
        start: next.start,
        end: next.end,
        estimatedWorkDays: workDaysOf(next),
        allocation: pctFor(next),
        note: next.note,
        allocationType: next.allocationType ?? "1",
        billingItem: next.billingItem,
        resourceType: next.resourceType || undefined,
        department: next.department ?? null,
        previous,
      });
    } catch {
      /* handled by onError (toast + refetch revert) */
    }
  }

  async function handleDelete(id: string) {
    const a = assignments.find((x) => x.id === id);
    setAssignments((list) => list.filter((x) => x.id !== id));
    if (!a) return;
    try {
      await deleteMutation.mutateAsync({ id, taskId: a.taskId, resourceId: a.resourceId });
    } catch {
      /* handled by onError (toast + refetch revert) */
    }
  }

  const actions = useAssignmentActions({
    tasks,
    resources,
    assignments,
    onCreate: handleCreate,
    onUpdate: handleUpdate,
    onDelete: handleDelete,
    readOnly: !canAssign,
  });

  const kpis = useMemo(() => {
    const staffed = new Set(assignments.map((a) => a.taskId));
    return {
      tasks: tasks.length,
      unstaffed: tasks.filter((t) => !staffed.has(t.id)).length,
      assignments: assignments.length,
      hours: Math.round(assignments.reduce((sum, a) => sum + workDaysOf(a) * HOURS_PER_DAY, 0)),
      overbooked: load.overbookedPeople.size,
    };
  }, [tasks, assignments, load.overbookedPeople]);

  const boardControls = mode === "board" && (
    <div className="flex items-center gap-2">
      <div className="flex h-8 items-center rounded-md border border-[var(--grid-strong)] bg-card p-0.5" role="group" aria-label="Time scale">
        {(["day", "week", "month"] as Scale[]).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={scale === s}
            onClick={() => {
              setScale(s);
              setZoomStep(0);
            }}
            className={`h-7 rounded px-2.5 text-[12px] font-semibold capitalize ${
              scale === s ? "bg-[var(--primary)] text-[var(--primary-foreground)]" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {s}
          </button>
        ))}
      </div>
      <div className="flex h-8 items-center gap-0.5 rounded-md border border-[var(--grid-strong)] bg-card px-0.5">
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => setZoomStep((z) => z - 1)}
          className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-[var(--bg-hover)] hover:text-foreground"
        >
          <Minus className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => setZoomStep((z) => z + 1)}
          className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-[var(--bg-hover)] hover:text-foreground"
        >
          <Plus className="size-3.5" />
        </button>
      </div>
      <button
        type="button"
        onClick={() => setShowLabels((v) => !v)}
        aria-pressed={!showLabels}
        aria-label={showLabels ? "Hide name column" : "Show name column"}
        title={showLabels ? "Hide name column" : "Show name column"}
        className="grid size-8 place-items-center rounded-md border border-[var(--grid-strong)] bg-card text-muted-foreground hover:bg-[var(--bg-hover)] hover:text-foreground"
      >
        <Columns2 className="size-4" />
      </button>
    </div>
  );

  const kpiButton = (label: string, value: number, view: AllocationFilters["view"], warn = false) => (
    <button
      type="button"
      onClick={() => setFilters((f) => ({ ...f, view: f.view === view ? "all" : view }))}
      aria-pressed={filters.view === view}
      className={`rounded-[var(--radius-md)] text-left outline-offset-2 transition-shadow hover:shadow-[var(--shadow-sm)] ${
        filters.view === view ? "ring-2 ring-[var(--accent)]" : ""
      }`}
      title={`Show ${label.toLowerCase()} tasks`}
    >
      <KPI
        label={label}
        value={<span style={warn && value > 0 ? { color: "var(--amber)" } : undefined}>{value}</span>}
      />
    </button>
  );

  const ready = projectIds.length > 0 && !isLoading && !isError && tasks.length > 0;

  return (
    <>
      <PageHead
        title="Resource Allocation"
        subtitle="Plan who works on what across up to five projects, and spot overbooked people early."
      />
      {/* .gantt-chart scopes the board tokens (--grid-*, --prio-*, --res-*) for every view and the editor. */}
      <div className="page-body gantt-chart">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-[280px]">
            <SearchDropdown
              key={projectIds.join(",")}
              queryKey="allocation-projects"
              size="sm"
              placeholder={projectIds.length >= MAX_PROJECTS ? `Up to ${MAX_PROJECTS} projects` : "Add a project…"}
              initialFetch={false}
              refetchAllOnOpen
              fetchFn={fetchProjects}
              onSelect={(item) => {
                if (!item) return;
                const id = String(item.id);
                if (projectIds.includes(id)) return;
                if (projectIds.length >= MAX_PROJECTS) {
                  toast.error(`You can show up to ${MAX_PROJECTS} projects at once.`);
                  return;
                }
                setScope([...selectedProjects, { id, name: item.name }]);
              }}
            />
          </div>
          {selectedProjects.map((p) => (
            <button
              key={p.id}
              type="button"
              className="filter-chip is-active"
              aria-label={`Remove ${p.name}`}
              title="Remove project"
              onClick={() => setScope(selectedProjects.filter((x) => x.id !== p.id))}
            >
              {p.name}
              <X size={12} className="x" />
            </button>
          ))}
          <span className="flex-1" />
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="btn ghost sm"
              aria-label="Previous month"
              onClick={() => setScope(selectedProjects, monthStart(from, -1))}
            >
              <ChevronLeft size={14} />
            </button>
            <span className="text-center text-[12.5px] font-medium tabular-nums" style={{ minWidth: 150 }}>
              {monthLabel(from)} – {monthLabel(to)}
            </span>
            <button
              type="button"
              className="btn ghost sm"
              aria-label="Next month"
              onClick={() => setScope(selectedProjects, monthStart(from, 1))}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>

        {!canAssign && (
          <div className="notice-bar info" role="status" style={{ marginBottom: 12 }}>
            <Eye size={14} aria-hidden />
            <span>View only — only the project's Project Manager can assign or change resource allocations.</span>
          </div>
        )}

        {data?.truncated && (
          <div className="notice-bar error" role="status" style={{ marginBottom: 12 }}>
            <AlertTriangle size={14} aria-hidden />
            <span>Too many tasks to show at once — narrow the projects or the date window.</span>
          </div>
        )}

        {projectIds.length === 0 ? (
          <div className="rounded-xl border border-[var(--grid-strong)] bg-card">
            <Empty
              icon="users"
              title="Pick the projects to plan"
              sub={`Add up to ${MAX_PROJECTS} projects above to see their open tasks, who is on them, and how loaded each person is.`}
            />
          </div>
        ) : isLoading ? (
          <BoardSkeleton />
        ) : isError ? (
          <div className="rounded-xl border border-[var(--grid-strong)] bg-card">
            <Empty
              icon="refresh"
              title="Couldn't load allocation data"
              sub="NetSuite didn't respond. Check your connection and try again."
              action={
                <button type="button" className="btn sm" onClick={() => refetch()} disabled={isRefetching}>
                  {isRefetching ? "Retrying…" : "Retry"}
                </button>
              }
            />
          </div>
        ) : tasks.length === 0 ? (
          <div className="rounded-xl border border-[var(--grid-strong)] bg-card">
            <Empty
              icon="inbox"
              title="No open tasks in this window"
              sub={`These projects have no open tasks between ${monthLabel(from)} and ${monthLabel(to)}. Try another month.`}
            />
          </div>
        ) : null}

        {ready && (
          <>
            <div className="mb-3 grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
              <KPI label="Open tasks" value={kpis.tasks} />
              {kpiButton("Unstaffed", kpis.unstaffed, "unstaffed", true)}
              <KPI label="Assignments" value={kpis.assignments} />
              <KPI label="Planned hours" value={kpis.hours.toLocaleString()} />
              {kpiButton("Overbooked people", kpis.overbooked, "overbooked", true)}
            </div>

            <section className="overflow-hidden rounded-xl border border-[var(--grid-strong)] bg-card shadow-[var(--shadow-sm)]">
              <AllocationTopBar
                mode={mode}
                onModeChange={setMode}
                filters={filters}
                onFiltersChange={setFilters}
                tasks={tasks}
                assignments={assignments}
                overbooked={load.overbooked}
                extra={boardControls}
              />
              {mode === "board" ? (
                <AllocationGantt
                  tasks={visibleTasks}
                  resources={resources}
                  assignments={assignments}
                  load={load}
                  actions={actions}
                  window={{ start: from, end: to }}
                  scale={scale}
                  zoomStep={zoomStep}
                  showLabels={showLabels}
                />
              ) : mode === "table" ? (
                <AllocationTable tasks={visibleTasks} assignments={assignments} load={load} actions={actions} />
              ) : (
                <AllocationPeople
                  tasks={tasks}
                  visibleTasks={visibleTasks}
                  assignments={assignments}
                  load={load}
                  query={filters.query}
                  nameOf={nameOf}
                  actions={actions}
                />
              )}
            </section>
          </>
        )}
        {actions.element}
      </div>
    </>
  );
}

/** Placeholder rows while the board loads, shaped like the real layout to avoid a jump. */
function BoardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading allocation board">
      <div className="mb-3 grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-[78px] animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-muted)]" />
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-[var(--grid-strong)] bg-card">
        <div className="h-12 border-b border-[var(--grid-line)] bg-[var(--panel-2)]" />
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex h-[34px] items-center gap-3 border-b border-[var(--grid-line)] px-3">
            <div className="h-3 w-40 animate-pulse rounded bg-[var(--bg-muted)]" />
            <div
              className="h-4 animate-pulse rounded bg-[var(--bg-muted)]"
              style={{ marginLeft: 120 + ((i * 53) % 220), width: 90 + ((i * 37) % 160) }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
