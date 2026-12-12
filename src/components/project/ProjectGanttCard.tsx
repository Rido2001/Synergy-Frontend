// Project Gantt tab: each task on its planned dates (the same dates as the Tasks tab), resource lanes on
// their allocation windows, baseline variance, and a detail card with actuals on hover or focus.
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, Waypoints } from "lucide-react";
import {
  GanttChart,
  type GanttColumn,
  type GanttLegendItem,
  type GanttRow,
  type GanttTooltipContext,
} from "@/components/gantt";
import { Empty } from "@/components/ui-kit";
import { EmptyState } from "@/components/chrome/EmptyState";
import {
  getProjectTasksAssociated,
  type ProjectGanttResourceData,
  type ProjectGanttTaskData,
} from "@/lib/data-api";
import { workingDaysBetween } from "@/lib/workweek";

/** Task status (NetSuite text) → st-* colour slot: green completed, blue in progress, grey not started. */
const TASK_STATUS_TOKEN: Record<string, string> = {
  "Completed": "st-active",
  "In Progress": "st-planned",
  "Not Started": "st-done",
};
const COMPLETED_STATUS_ID = "COMPLETE";

const LEGEND: GanttLegendItem[] = [
  { label: "Summary task", colorToken: "kind-summary", variant: "solid" },
  { label: "Task", colorToken: "kind-task", variant: "solid" },
  { label: "Milestone", colorToken: "kind-milestone", shape: "diamond" },
  { label: "Resource allocation", colorToken: "kind-resource", variant: "rail" },
  { label: "Baseline", colorToken: "baseline" },
];

const taskData = (row: GanttRow) =>
  row.kind === "resource" ? null : ((row.data as ProjectGanttTaskData | undefined) ?? null);
const resourceData = (row: GanttRow) =>
  row.kind === "resource" ? ((row.data as ProjectGanttResourceData | undefined) ?? null) : null;

/** The dates a row stands for: the plan for tasks, the allocation for resource lanes. */
function windowOf(row: GanttRow): { start: string; end: string } | null {
  const t = taskData(row);
  if (t?.plannedStart && t.plannedEnd) return { start: t.plannedStart, end: t.plannedEnd };
  const r = resourceData(row);
  if (r?.allocStart && r.allocEnd) return { start: r.allocStart, end: r.allocEnd };
  return null;
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const isOverdue = (t: ProjectGanttTaskData | null) =>
  !!t?.plannedEnd && t.plannedEnd < todayISO() && t.statusId !== COMPLETED_STATUS_ID;

function shortDate(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

function longDate(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

const workDays = (start: string, end: string) => workingDaysBetween(start, end).length;

/** Working days the plan finishes after (+) or before (−) the baseline. */
function varianceDays(plannedEnd: string, baselineEnd: string) {
  if (plannedEnd === baselineEnd) return 0;
  const next = (iso: string) => new Date(Date.parse(iso + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
  return plannedEnd > baselineEnd
    ? workDays(next(baselineEnd), plannedEnd)
    : -workDays(next(plannedEnd), baselineEnd);
}

const hours = (h: number) => `${Math.round(h * 10) / 10}h`;

function StatusPill({ text }: { text: string }) {
  const token = TASK_STATUS_TOKEN[text] ?? "st-done";
  return (
    <span
      className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium"
      style={{ background: `var(--${token}-bg)`, color: `var(--${token}-ink, var(--${token}))` }}
    >
      {text}
    </span>
  );
}

const COLUMNS: GanttColumn[] = [
  {
    id: "status",
    header: "Status",
    width: 100,
    render: (row) => (row.badge ? <StatusPill text={row.badge.text} /> : null),
  },
  {
    id: "start",
    header: "Start",
    width: 78,
    render: (row) => {
      const w = windowOf(row);
      return w ? shortDate(w.start) : <span className="text-muted-foreground">—</span>;
    },
  },
  {
    id: "finish",
    header: "Finish",
    width: 94,
    render: (row) => {
      const w = windowOf(row);
      if (!w) return <span className="text-muted-foreground">—</span>;
      if (!isOverdue(taskData(row))) return shortDate(w.end);
      return (
        <span className="flex items-center gap-1 whitespace-nowrap font-semibold text-[var(--st-risk-ink)]" title="Overdue">
          {shortDate(w.end)}
          <CircleAlert aria-label="Overdue" className="size-3 shrink-0" />
        </span>
      );
    },
  },
  {
    id: "days",
    header: "Days",
    width: 48,
    align: "right",
    render: (row) => {
      const w = windowOf(row);
      if (!w) return <span className="text-muted-foreground">—</span>;
      return row.kind === "milestone" ? "0" : workDays(w.start, w.end);
    },
  },
  {
    id: "done",
    header: "Done",
    width: 72,
    render: (row) => {
      const t = taskData(row);
      if (!t || row.kind === "milestone") return null;
      const pct = Math.min(100, Math.max(0, Math.round(t.percentComplete)));
      return (
        <span className="flex w-full items-center gap-1.5">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--panel-2)] ring-1 ring-inset ring-[var(--grid-line)]">
            <span className="block h-full rounded-full bg-[var(--st-active)]" style={{ width: `${pct}%` }} />
          </span>
          <span className="w-8 shrink-0 text-right text-[11px] text-muted-foreground">{pct}%</span>
        </span>
      );
    },
  },
];

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </>
  );
}

const KIND_LABEL: Record<string, string> = {
  summary: "Summary task",
  task: "Task",
  milestone: "Milestone",
  resource: "Resource allocation",
};

function GanttTooltip({ row }: GanttTooltipContext) {
  const t = taskData(row);
  const r = resourceData(row);
  const w = windowOf(row);
  const actual = t ?? r;
  const variance = t?.baselineEnd && t.plannedEnd ? varianceDays(t.plannedEnd, t.baselineEnd) : null;
  const team = t?.assignees ?? [];

  return (
    <div className="flex min-w-[220px] flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold leading-snug">{row.label}</p>
          <p className="text-[11px] text-muted-foreground">{KIND_LABEL[row.kind ?? "task"]}</p>
        </div>
        {row.badge && <StatusPill text={row.badge.text} />}
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
        {w && (
          <Detail label={r ? "Allocated" : row.kind === "milestone" ? "Due" : "Planned"}>
            {row.kind === "milestone"
              ? longDate(w.end)
              : `${longDate(w.start)} – ${longDate(w.end)} · ${workDays(w.start, w.end)} working days`}
          </Detail>
        )}
        {t?.baselineStart && t.baselineEnd && (
          <Detail label="Baseline">
            {row.kind === "milestone" ? longDate(t.baselineEnd) : `${longDate(t.baselineStart)} – ${longDate(t.baselineEnd)}`}
            {variance !== null && (
              <span
                className="ml-1.5 font-semibold"
                style={{ color: variance > 0 ? "var(--st-risk-ink)" : variance < 0 ? "var(--st-active)" : undefined }}
              >
                {variance === 0 ? "· on plan" : variance > 0 ? `· +${variance}d late` : `· ${Math.abs(variance)}d early`}
              </span>
            )}
          </Detail>
        )}
        {actual && row.kind !== "milestone" && (
          <Detail label="Actual">
            {actual.actualStart
              ? `${longDate(actual.actualStart)} – ${actual.actualEnd ? longDate(actual.actualEnd) : "in progress"}`
              : "No time logged yet"}
          </Detail>
        )}
        {t && row.kind !== "milestone" && (t.actualHours > 0 || t.estimatedHours > 0) && (
          <Detail label="Hours">
            {hours(t.actualHours)} logged{t.estimatedHours > 0 ? ` of ${hours(t.estimatedHours)} estimated` : ""}
          </Detail>
        )}
        {r && r.actualHours > 0 && <Detail label="Hours">{hours(r.actualHours)} logged</Detail>}
        {t && row.kind !== "milestone" && <Detail label="Done">{Math.round(t.percentComplete)}%</Detail>}
        {team.length > 0 && (
          <Detail label="Team">
            {team.slice(0, 3).join(", ")}
            {team.length > 3 ? ` +${team.length - 3}` : ""}
          </Detail>
        )}
      </dl>

      {isOverdue(t) && (
        <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--st-risk-ink)]">
          <CircleAlert aria-hidden className="size-3.5" />
          Past its planned finish and not completed
        </p>
      )}
    </div>
  );
}

export function ProjectGanttCard({ projectId }: { projectId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["project", projectId, "gantt"],
    queryFn: () => getProjectTasksAssociated(projectId),
    enabled: !!projectId,
  });
  const rows = data?.rows ?? [];

  if (isLoading)
    return (
      <div style={{ display: "grid", placeItems: "center", padding: 40 }}>
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  if (isError)
    return <Empty icon="bug" title="Couldn't load schedule" sub="Something went wrong fetching the project schedule." />;
  if (!rows.length) return <EmptyState icon={Waypoints} title="No schedule tracked yet" className="py-6" />;

  return (
    <GanttChart
      rows={rows}
      dependencies={data?.projectDependencies ?? []}
      defaultScale="week"
      statusColors={TASK_STATUS_TOKEN}
      labelColumnTitle={data?.labelColumnTitle ?? "Task / Resource"}
      columns={COLUMNS}
      renderTooltip={(ctx) => <GanttTooltip {...ctx} />}
      searchPlaceholder="Search tasks or people…"
      emptyMessage="No tasks match your search."
      legend={LEGEND}
      defaultColorToken="st-done"
      maxBodyHeight="max(420px, calc(100vh - 280px))"
    />
  );
}
