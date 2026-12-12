// Kanban board (GET_KANBAN_TASKS), rendered with the reusable <TaskBoard>. The board is scoped to one
// project or the caller's own tasks, and every column loads in pages of PAGE_SIZE with "Load more",
// so it stays fast however many projects a PM runs. Completed only shows the last 30 days.
// Drag-and-drop persists the new status via UPDATE_PROJECT_TASK_STATUS (optimistic, reverted on failure).
import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Search } from "lucide-react";
import { PageHead } from "@/components/ui-kit";
import { TaskBoard, type Task, type BoardColumn } from "@/components/TaskBoard";
import { FilterDropdown } from "@/components/FilterDropdown";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { getAssignedProjects, getKanbanTasks, getProjects, updateProjectTaskStatus, type ProjectTask } from "@/lib/data-api";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermission, useUser } from "@/context/UserContext";

const PAGE_SIZE = 50;
const SCOPE_KEY = "kanban:scope";

/** Board column → NetSuite task status (label + internal id). */
const TASK_STATUS: Record<BoardColumn, { label: string; id: "NOTSTART" | "PROGRESS" | "COMPLETE" }> = {
  "Not Started": { label: "Not Started", id: "NOTSTART" },
  "In Progress": { label: "In Progress", id: "PROGRESS" },
  Completed: { label: "Completed", id: "COMPLETE" },
};

const PRIORITY_OPTIONS = ["High", "Medium", "Low"].map((p) => ({ value: p, label: p }));

type Scope = { kind: "mine" } | { kind: "project"; id: string; name: string };

/** Map a backend ProjectTask onto the board's Task shape. */
function mapTask(t: ProjectTask): Task {
  const assignees = [
    ...new Set((t.resources ?? []).map((r) => r.employee?.name).filter(Boolean) as string[]),
  ];
  return {
    id: t.id,
    name: t.name,
    projectName: t.project?.name ?? "",
    status: t.status?.name ?? "",
    assignees,
    ...(t.priority?.name ? { priority: t.priority.name } : {}),
    ...(t.isMilestones ? { milestone: true } : {}),
    ...(t.recordType ? { recordType: t.recordType } : {}),
    dueDate: t.endDate,
  };
}

function fetchProjects(q: string): Promise<DropdownItem[]> {
  return getProjects({ page: 1, pageSize: 50, search: q.trim() || undefined, active: true }).then((r) =>
    r.data.map((p) => ({ id: p.id, name: p.name, description: p.ref })),
  );
}

// Project resources can't list projects (GET_PROJECTS); they pick from the projects they work on.
function fetchAssignedProjects(q: string): Promise<DropdownItem[]> {
  return getAssignedProjects(q.trim() || undefined).then((rows) => rows.map((p) => ({ id: p.id, name: p.name })));
}

function readStoredScope(): Scope | null {
  try {
    const raw = localStorage.getItem(SCOPE_KEY);
    return raw ? (JSON.parse(raw) as Scope) : null;
  } catch {
    return null;
  }
}

/** One paged column of the board. */
function useColumn(col: BoardColumn, scope: Scope | null, q: string, priority: string[]) {
  return useInfiniteQuery({
    queryKey: ["kanban", scope, col, q, priority],
    enabled: !!scope,
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      getKanbanTasks({
        status: TASK_STATUS[col].id,
        ...(scope?.kind === "project" ? { projectId: scope.id } : { mine: true }),
        page: pageParam,
        pageSize: PAGE_SIZE,
        q,
        priority,
      }),
    // Stop when everything is loaded, or when a page brought nothing new (never leave a dead button).
    getNextPageParam: (last, pages) => {
      if (!last.data.length) return undefined;
      const seen = new Set(pages.slice(0, -1).flatMap((p) => p.data.map((t) => t.id)));
      if (last.data.every((t) => seen.has(t.id))) return undefined;
      return pages.reduce((n, p) => n + p.data.length, 0) < last.totalCount ? pages.length + 1 : undefined;
    },
  });
}

export default function KanbanBoard() {
  // PM / PMO (holders of "tasks") may move cards anywhere — the backend checks completion rules.
  // Project resources may only start work: move to In Progress, never out of Completed.
  // Every other role sees the board read-only.
  const canManage = usePermission("tasks");
  const isResource = useUser().user.roleId === "project_resource";
  const canMove = (task: Task, to: BoardColumn) => {
    if (canManage) return true;
    if (isResource) return to === "In Progress" && task.status !== "Completed";
    return false;
  };

  // Scope: ?project=<id>&name=<name> or ?mine=1, else the last choice (remembered per browser).
  const [searchParams, setSearchParams] = useSearchParams();
  const scope: Scope | null = useMemo(() => {
    const projectId = searchParams.get("project");
    if (projectId) return { kind: "project", id: projectId, name: searchParams.get("name") || `Project ${projectId}` };
    if (searchParams.get("mine") === "1") return { kind: "mine" };
    return readStoredScope();
  }, [searchParams]);
  const chooseScope = (next: Scope) => {
    try {
      localStorage.setItem(SCOPE_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable — the URL still carries the scope */
    }
    setSearchParams(next.kind === "project" ? { project: next.id, name: next.name } : { mine: "1" });
  };

  const [search, setSearch] = useState("");
  const q = useDebounce(search.trim(), 400);
  const [priorities, setPriorities] = useState<string[]>([]);

  const notStarted = useColumn("Not Started", scope, q, priorities);
  const inProgress = useColumn("In Progress", scope, q, priorities);
  const completed = useColumn("Completed", scope, q, priorities);
  const columns: Record<BoardColumn, typeof notStarted> = {
    "Not Started": notStarted,
    "In Progress": inProgress,
    Completed: completed,
  };

  // Cards moved on this screen: task id → column. Applied on top of the loaded pages so a drag
  // never reloads the board; counts shift with it.
  const [moved, setMoved] = useState<Record<string, BoardColumn>>({});
  useEffect(() => setMoved({}), [scope, q, priorities]);

  const { tasks, counts } = useMemo(() => {
    const byId = new Map<string, { task: Task; column: BoardColumn }>();
    const counts = {} as Record<BoardColumn, number>;
    (Object.keys(columns) as BoardColumn[]).forEach((col) => {
      const pages = columns[col].data?.pages ?? [];
      counts[col] = pages[0]?.totalCount ?? 0;
      pages.forEach((p) => p.data.forEach((t) => byId.set(t.id, { task: mapTask(t), column: col })));
    });
    const tasks: Task[] = [];
    byId.forEach(({ task, column }, id) => {
      const target = moved[id];
      if (target && target !== column) {
        counts[column] = Math.max(0, counts[column] - 1);
        counts[target] += 1;
        tasks.push({ ...task, status: target });
      } else {
        tasks.push(task);
      }
    });
    return { tasks, counts };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notStarted.data, inProgress.data, completed.data, moved]);

  // Ids whose status update is in flight — the board dims those cards with a spinner.
  const [savingIds, setSavingIds] = useState<string[]>([]);

  const onStatusChange = (taskId: string, status: BoardColumn) => {
    const { label, id } = TASK_STATUS[status];
    const current = tasks.find((t) => t.id === taskId);
    if (!current || current.status === status) return;
    const previous = moved[taskId];

    // Optimistically move the card, then persist; revert if the update fails.
    setMoved((m) => ({ ...m, [taskId]: status }));
    setSavingIds((s) => [...s, taskId]);
    updateProjectTaskStatus({ id: taskId, statusId: id, recordType: current.recordType ?? "projecttask" })
      .then(() => toast.success(`Moved to ${label}`))
      .catch((err) => {
        setMoved((m) => {
          const next = { ...m };
          if (previous) next[taskId] = previous;
          else delete next[taskId];
          return next;
        });
        toast.error("Couldn't update task status", {
          description: err instanceof Error ? err.message : "Please try again.",
        });
      })
      .finally(() => setSavingIds((s) => s.filter((x) => x !== taskId)));
  };

  const isLoading = !!scope && (notStarted.isLoading || inProgress.isLoading || completed.isLoading);
  const isError = notStarted.isError || inProgress.isError || completed.isError;

  return (
    <>
      <PageHead
        title="Kanban"
        subtitle={
          canManage
            ? "Tasks by status for one project or your own work · Completed shows the last 30 days"
            : isResource
              ? "Your tasks by status. You can move tasks to In Progress; the project manager completes them."
              : "Tasks by status (read-only)"
        }
      />

      <div className="page-body kanban-fill">
        <div className="list-toolbar" style={{ marginBottom: 12, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`filter-chip ${scope?.kind === "mine" ? "is-active" : ""}`}
            onClick={() => chooseScope({ kind: "mine" })}
          >
            My tasks
          </button>
          <div style={{ width: 280 }}>
            <SearchDropdown
              key={scope?.kind === "project" ? scope.id : "none"}
              queryKey="kanban-projects"
              size="sm"
              placeholder="Choose a project…"
              value={scope?.kind === "project" ? scope.name : undefined}
              initialFetch={false}
              refetchAllOnOpen
              fetchFn={isResource ? fetchAssignedProjects : fetchProjects}
              onSelect={(item) => item && chooseScope({ kind: "project", id: String(item.id), name: item.name })}
            />
          </div>
          <label className="board-search">
            <Search size={14} />
            <input
              className="inp bare"
              placeholder="Search tasks"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search tasks"
            />
          </label>
          <span className="spacer" style={{ flex: 1 }} />
          <FilterDropdown
            label="Priority"
            options={PRIORITY_OPTIONS}
            selected={priorities}
            onToggle={(v) => setPriorities((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]))}
            onClear={() => setPriorities([])}
          />
        </div>

        {!scope ? (
          <div className="card" style={{ padding: 40, textAlign: "center" }}>
            <span className="muted">Choose a project or “My tasks” to load the board.</span>
          </div>
        ) : isError ? (
          <div className="card" style={{ padding: 40, textAlign: "center" }}>
            <span className="muted">Couldn't load the tasks. Please try again.</span>
          </div>
        ) : (
          <TaskBoard
            tasks={tasks}
            loading={isLoading}
            savingIds={savingIds}
            onStatusChange={onStatusChange}
            canMove={canMove}
            hideToolbar
            columnCounts={counts}
            onLoadMore={(col) => columns[col].fetchNextPage()}
            columnHasMore={{
              "Not Started": !!notStarted.hasNextPage,
              "In Progress": !!inProgress.hasNextPage,
              Completed: !!completed.hasNextPage,
            }}
            loadingMoreColumns={(Object.keys(columns) as BoardColumn[]).filter((c) => columns[c].isFetchingNextPage)}
            emptyTitle="No tasks"
            emptySub={scope.kind === "mine" ? "You have no tasks here." : "This project has no tasks matching the filters."}
          />
        )}
      </div>
    </>
  );
}
