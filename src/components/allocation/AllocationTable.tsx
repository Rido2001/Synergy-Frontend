// Resource Allocation — table view. Same data and assign flow as the Gantt board
// (AllocationGantt), rendered as tasks grouped by project with their assigned
// people shown as nested rows. Assigning/editing/removing goes through useAssignmentActions.
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Eye, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Tag } from "@/components/ui-kit";
import { PersonAvatar } from "@/components/allocation/PersonAvatar";
import type { AssignmentActions } from "@/components/allocation/useAssignmentActions";
import {
  PRIORITY_TOKEN,
  type AllocationAssignment,
  type AllocationStatus,
  type AllocationTask,
} from "@/lib/allocation-data";
import { allocationPctFor, workDaysOf, type AllocationLoad } from "@/lib/allocation-load";

type Props = {
  /** Tasks after the page's filters. */
  tasks: AllocationTask[];
  assignments: AllocationAssignment[];
  load: AllocationLoad;
  actions: AssignmentActions;
};

const COLS = 10;

/** Status → Tag colour, matching the board's status vocabulary. */
const STATUS_COLOR: Record<AllocationStatus, string> = {
  Planned: "slate",
  "In progress": "blue",
  "At risk": "amber",
  Done: "green",
};

/** yyyy-mm-dd → "02 Jan '26" (UTC, matching the Gantt's date formatting). */
function fmt(iso: string) {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function AllocationTable({ tasks, assignments, load, actions }: Props) {
  const [closed, setClosed] = useState<Record<string, boolean>>({});

  // Size the scroll box so its bottom edge — and thus the horizontal scrollbar —
  // lands at the bottom of the viewport; vertical overflow then scrolls inside
  // the box instead of the page, so the scrollbar stays reachable without
  // scrolling the whole list down and back up.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [maxH, setMaxH] = useState<number>();
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const top = el.getBoundingClientRect().top;
      setMaxH(Math.max(240, window.innerHeight - top - 16));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const byTask = useMemo(() => {
    const map = new Map<string, AllocationAssignment[]>();
    tasks.forEach((t) => map.set(t.id, []));
    assignments.forEach((a) => map.get(a.taskId)?.push(a));
    return map;
  }, [tasks, assignments]);

  /** Group filtered tasks by project so the table reads project → task → people. */
  const groups = useMemo(() => {
    const map = new Map<string, AllocationTask[]>();
    tasks.forEach((t) => map.set(t.project, [...(map.get(t.project) ?? []), t]));
    return [...map.entries()];
  }, [tasks]);

  const th = "px-3 py-2.5 font-semibold";

  return (
    <div ref={scrollRef} className="overflow-auto" style={{ maxHeight: maxH }}>
      <table className="w-full min-w-[1120px] border-collapse whitespace-nowrap text-[12.5px]">
        <thead className="sticky top-0 z-10">
          <tr className="text-left text-[11.5px] font-semibold text-muted-foreground [&>th]:sticky [&>th]:top-0 [&>th]:bg-card [&>th]:shadow-[inset_0_-1px_0_var(--grid-line)]">
            <th className={th}>Task / person</th>
            <th className={th}>Status</th>
            <th className={th}>Priority</th>
            <th className={th}>Start</th>
            <th className={th}>End</th>
            <th className={`${th} text-right`}>Allocation</th>
            <th className={`${th} text-right`}>Est. days</th>
            <th className={th}>Billing item</th>
            <th className={th}>Note</th>
            <th className={`${th} text-right`}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 && (
            <tr>
              <td colSpan={COLS} className="px-3 py-10 text-center text-muted-foreground">
                No tasks match the current view and filters.
              </td>
            </tr>
          )}
          {groups.map(([project, projectTasks]) => (
            <ProjectGroup key={project} project={project}>
              {projectTasks.map((task) => (
                <TaskRows
                  key={task.id}
                  task={task}
                  rows={byTask.get(task.id) ?? []}
                  open={!closed[task.id]}
                  onToggle={() => setClosed((c) => ({ ...c, [task.id]: !c[task.id] }))}
                  load={load}
                  actions={actions}
                />
              ))}
            </ProjectGroup>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProjectGroup({ project, children }: { project: string; children: React.ReactNode }) {
  return (
    <>
      <tr className="bg-[var(--bg-muted)]">
        <td
          colSpan={COLS}
          className="border-y border-[var(--grid-line)] px-3 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground"
        >
          {project}
        </td>
      </tr>
      {children}
    </>
  );
}

function TaskRows({
  task,
  rows,
  open,
  onToggle,
  load,
  actions,
}: {
  task: AllocationTask;
  rows: AllocationAssignment[];
  open: boolean;
  onToggle: () => void;
  load: AllocationLoad;
  actions: AssignmentActions;
}) {
  const token = PRIORITY_TOKEN[task.priority];
  const totalDays = round1(rows.reduce((sum, a) => sum + workDaysOf(a), 0));
  const iconBtn =
    "grid size-7 place-items-center rounded-md border border-[var(--grid-strong)] text-muted-foreground hover:bg-[var(--bg-hover)] hover:text-foreground disabled:opacity-50";

  return (
    <>
      {/* task row */}
      <tr className="border-b border-[var(--grid-line)] hover:bg-[var(--bg-hover)]">
        <td className="px-3 py-2.5">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            className="inline-flex max-w-[360px] items-center gap-1.5 text-left"
          >
            {open ? (
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate font-semibold">{task.name}</span>
            <span className="shrink-0 text-[11px] text-muted-foreground">
              {rows.length} {rows.length === 1 ? "person" : "people"}
            </span>
          </button>
        </td>
        <td className="px-3 py-2.5">
          <Tag color={STATUS_COLOR[task.status]} dot>
            {task.status}
          </Tag>
        </td>
        <td className="px-3 py-2.5">
          <span
            className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-bold"
            style={{ background: `var(--${token}-bg)`, color: `var(--${token})` }}
          >
            {task.priority}
          </span>
        </td>
        <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{fmt(task.start)}</td>
        <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{fmt(task.end)}</td>
        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
          {rows.length ? `${round1(rows.reduce((s, a) => s + allocationPctFor(a, task), 0))}%` : "—"}
        </td>
        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{rows.length ? totalDays : "—"}</td>
        <td className="px-3 py-2.5" />
        <td className="px-3 py-2.5" />
        <td className="px-3 py-2.5 text-right">
          {!actions.readOnly && (
            <button
              type="button"
              onClick={() => actions.openNew(task)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--grid-strong)] px-2 text-[11.5px] font-semibold hover:bg-[var(--bg-hover)]"
            >
              <Plus className="size-3.5" />
              Assign
            </button>
          )}
        </td>
      </tr>

      {/* assignment rows */}
      {open && rows.length === 0 && (
        <tr className="border-b border-[var(--grid-line)]">
          <td colSpan={COLS} className="px-3 py-1.5 pl-9">
            {actions.readOnly ? (
              <span className="inline-flex h-7 items-center px-2 text-[11.5px] text-muted-foreground">No one assigned yet</span>
            ) : (
              <button
                type="button"
                onClick={() => actions.openNew(task)}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-muted-foreground hover:bg-[var(--bg-hover)] hover:text-[var(--accent)]"
              >
                <Plus className="size-3.5" />
                No one assigned yet — assign someone
              </button>
            )}
          </td>
        </tr>
      )}
      {open &&
        rows.map((a) => {
          const name = actions.nameOf(a);
          const over = load.overbooked.get(a.id);
          const saving = actions.savingIds.includes(a.id);
          return (
            <tr
              key={a.id}
              className="border-b border-[var(--grid-line)] bg-[var(--panel)] hover:bg-[var(--bg-hover)]"
            >
              <td className="px-3 py-2 pl-9">
                <span className="inline-flex items-center gap-2">
                  <PersonAvatar name={name} />
                  <span className="text-[12px] font-medium">{name}</span>
                  {a.allocationType === "2" && (
                    <span className="rounded border border-dashed border-[var(--res-border)] px-1 text-[10.5px] text-muted-foreground">
                      Soft
                    </span>
                  )}
                  {over && (
                    <span
                      className="inline-flex items-center gap-1 rounded bg-[var(--amber-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--amber)]"
                      title={`${name} is at ${over.pct}% in the week of ${over.week}`}
                    >
                      <AlertTriangle className="size-3" aria-hidden />
                      {over.pct}%
                    </span>
                  )}
                  {saving && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label="Saving" />}
                </span>
              </td>
              <td className="px-3 py-2" />
              <td className="px-3 py-2" />
              <td className="px-3 py-2 tabular-nums text-muted-foreground">{fmt(a.start)}</td>
              <td className="px-3 py-2 tabular-nums text-muted-foreground">{fmt(a.end)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{allocationPctFor(a, task)}%</td>
              <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{round1(workDaysOf(a))}</td>
              <td className="max-w-[200px] truncate px-3 py-2 text-muted-foreground" title={a.billingItem?.name}>
                {a.billingItem?.name || "—"}
              </td>
              <td className="max-w-[220px] truncate px-3 py-2 text-muted-foreground" title={a.note}>
                {a.note || "—"}
              </td>
              <td className="px-3 py-2 text-right">
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => actions.openEdit(a)}
                    aria-label={actions.readOnly ? `View ${name}'s assignment` : `Edit ${name}'s assignment`}
                    className={iconBtn}
                  >
                    {actions.readOnly ? <Eye className="size-3.5" /> : <Pencil className="size-3.5" />}
                  </button>
                  {!actions.readOnly && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void actions.remove(a)}
                      aria-label={`Remove ${name} from the task`}
                      className={`${iconBtn} hover:bg-[var(--red-soft)] hover:text-[var(--red)]`}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </td>
            </tr>
          );
        })}
    </>
  );
}
