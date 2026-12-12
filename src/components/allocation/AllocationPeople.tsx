// Resource Allocation — People view: one row per person, one column per work week, each cell the
// person's load from the projects on the board (same heat bands as the Resource Heatmap page).
// Clicking a cell lists that week's assignments, each editable through the shared editor.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Eye, Info, Pencil, X } from "lucide-react";
import { PersonAvatar } from "@/components/allocation/PersonAvatar";
import type { AssignmentActions } from "@/components/allocation/useAssignmentActions";
import type { AllocationAssignment, AllocationTask } from "@/lib/allocation-data";
import { allocationPctFor, pctOf, type AllocationLoad } from "@/lib/allocation-load";
import { heatLevel, ymd } from "@/lib/heatmap";
import { fmtDate } from "@/lib/utils";

type Props = {
  tasks: AllocationTask[];
  /** Tasks after the page's filters; only people on these are listed. */
  visibleTasks: AllocationTask[];
  assignments: AllocationAssignment[];
  load: AllocationLoad;
  query: string;
  nameOf: (resourceId: string) => string;
  actions: AssignmentActions;
};

type Selection = { resourceId: string; colKey: string; x: number; y: number };

export function AllocationPeople({ tasks, visibleTasks, assignments, load, query, nameOf, actions }: Props) {
  const [sel, setSel] = useState<Selection | null>(null);
  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t] as const)), [tasks]);
  const { cols, util } = load;

  const people = useMemo(() => {
    const visible = new Set(visibleTasks.map((t) => t.id));
    let ids = [...new Set(assignments.filter((a) => visible.has(a.taskId)).map((a) => a.resourceId))];
    // When the search names a person, narrow to them; otherwise it matched a task and everyone on it stays.
    const q = query.trim().toLowerCase();
    const named = q ? ids.filter((id) => nameOf(id).toLowerCase().includes(q)) : [];
    if (named.length) ids = named;
    return ids
      .map((id) => {
        const pcts = cols.map((c) => pctOf(util, c.key, id));
        return { id, name: nameOf(id), pcts, peak: Math.max(0, ...pcts) };
      })
      .sort((a, b) => b.peak - a.peak || a.name.localeCompare(b.name));
  }, [visibleTasks, assignments, query, nameOf, cols, util]);

  const thisWeek = cols.find((c) => c.dateFrom <= ymd(new Date()) && ymd(new Date()) <= c.dateTo)?.key;

  const selCol = sel && cols.find((c) => c.key === sel.colKey);
  const selRows =
    sel && selCol
      ? assignments.filter(
          (a) => a.resourceId === sel.resourceId && a.start <= selCol.dateTo && a.end >= selCol.dateFrom,
        )
      : [];

  return (
    <div className="relative">
      <p className="flex items-center gap-1.5 border-b border-[var(--grid-line)] px-3 py-2 text-[11.5px] text-muted-foreground">
        <Info className="size-3.5 shrink-0" aria-hidden />
        <span>
          Weekly load from the projects on this board only. For everything a person is booked on, see the{" "}
          <Link to="/heatmap" className="font-medium text-[var(--accent)] hover:underline">
            Resource Heatmap
          </Link>
          .
        </span>
      </p>

      {people.length === 0 ? (
        <p className="px-3 py-10 text-center text-[12.5px] text-muted-foreground">
          No one is assigned to the tasks in the current view.
        </p>
      ) : (
        <div className="overflow-auto" style={{ maxHeight: "65vh" }}>
          <div
            className="grid min-w-max"
            style={{ gridTemplateColumns: `minmax(200px, 240px) repeat(${cols.length}, minmax(64px, 1fr))` }}
          >
            <div className="sticky left-0 top-0 z-20 flex items-end border-b border-r border-[var(--grid-strong)] bg-[var(--panel-2)] px-3 pb-1.5 text-[11px] font-semibold text-muted-foreground">
              Person · peak
            </div>
            {cols.map((c) => (
              <div
                key={c.key}
                className={`sticky top-0 z-10 border-b border-r border-[var(--grid-line)] bg-[var(--panel-2)] px-2 py-1.5 text-center text-[11px] font-semibold ${
                  c.key === thisWeek ? "text-[var(--accent)]" : "text-muted-foreground"
                }`}
              >
                {c.label}
                <div className="text-[10px] font-normal opacity-80">{c.capacityHours}h</div>
              </div>
            ))}

            {people.map((p) => (
              <Fragment key={p.id}>
                <div className="sticky left-0 z-10 flex items-center gap-2 border-b border-r border-[var(--grid-strong)] bg-card px-3 py-1.5">
                  <PersonAvatar name={p.name} />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">{p.name}</span>
                  <span
                    className={`flex shrink-0 items-center gap-1 text-[11.5px] tabular-nums ${
                      p.peak > 100 ? "font-semibold text-[var(--amber)]" : "text-muted-foreground"
                    }`}
                  >
                    {p.peak > 100 && <AlertTriangle className="size-3" aria-hidden />}
                    {p.peak}%
                  </span>
                </div>
                {cols.map((c, i) => {
                  const pct = p.pcts[i] ?? 0;
                  const active = sel?.resourceId === p.id && sel.colKey === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      className={`heatmap-cell heat-${heatLevel(pct)} cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${
                        active ? "ring-2 ring-inset ring-[var(--accent)]" : ""
                      }`}
                      style={{ height: "100%", minHeight: 34 }}
                      aria-label={`${p.name}, week of ${c.label}: ${pct}%`}
                      title={`${p.name} · week of ${c.label} · ${pct}% of ${c.capacityHours}h`}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setSel(active ? null : { resourceId: p.id, colKey: c.key, x: r.left, y: r.bottom });
                      }}
                    >
                      {pct ? `${pct}%` : ""}
                    </button>
                  );
                })}
              </Fragment>
            ))}
          </div>
        </div>
      )}

      {sel && selCol && (
        <WeekPopover
          x={sel.x}
          y={sel.y}
          title={`${nameOf(sel.resourceId)} · week of ${selCol.label}`}
          pct={pctOf(util, selCol.key, sel.resourceId)}
          onClose={() => setSel(null)}
        >
          {selRows.length === 0 ? (
            <p className="px-3 py-3 text-[12px] text-muted-foreground">Nothing booked this week.</p>
          ) : (
            <ul className="divide-y divide-[var(--grid-line)]">
              {selRows.map((a) => {
                const task = taskById.get(a.taskId);
                return (
                  <li key={a.id} className="flex items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium">{task?.name ?? "Task"}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {task?.project} · {allocationPctFor(a, task)}% · {fmtDate(a.start)} – {fmtDate(a.end)}
                        {a.allocationType === "2" ? " · Soft" : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSel(null);
                        actions.openEdit(a);
                      }}
                      aria-label={`${actions.readOnly ? "View" : "Edit"} assignment on ${task?.name ?? "task"}`}
                      className="grid size-7 shrink-0 place-items-center rounded-md border border-[var(--grid-strong)] text-muted-foreground hover:bg-[var(--bg-hover)] hover:text-foreground"
                    >
                      {actions.readOnly ? <Eye className="size-3.5" /> : <Pencil className="size-3.5" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </WeekPopover>
      )}
    </div>
  );
}

/** Small floating card under the clicked cell; closes on Escape or a click outside. */
function WeekPopover({
  x,
  y,
  title,
  pct,
  onClose,
  children,
}: {
  x: number;
  y: number;
  title: string;
  pct: number;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!ref.current?.contains(t) && !t.closest(".heatmap-cell")) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const width = 320;
  const left = Math.max(8, Math.min(x, window.innerWidth - width - 8));
  const top = Math.min(y + 4, window.innerHeight - 220);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      className="fixed z-50 overflow-hidden rounded-lg border border-[var(--grid-strong)] bg-card shadow-[var(--shadow-lg)]"
      style={{ left, top, width }}
    >
      <div className="flex items-center gap-2 border-b border-[var(--grid-line)] px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{title}</span>
        <span
          className={`shrink-0 text-[12px] font-semibold tabular-nums ${pct > 100 ? "text-[var(--amber)]" : "text-muted-foreground"}`}
        >
          {pct}%
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-6 place-items-center rounded text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className="max-h-[240px] overflow-y-auto">{children}</div>
    </div>
  );
}
