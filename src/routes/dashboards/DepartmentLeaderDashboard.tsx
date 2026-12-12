import { Fragment, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/chrome/PageHeader";
import { ManagedScope } from "@/components/chrome/ManagedScope";
import { Kpi } from "@/components/data-display/Kpi";
import { Panel } from "@/components/data-display/Panel";
import { EmptyState } from "@/components/chrome/EmptyState";
import { QueryState } from "@/components/chrome/QueryState";
import { HeatmapCell } from "@/components/data-display/HeatmapCell";
import { HeatmapBreakdownModal } from "@/components/overlays/HeatmapBreakdownModal";
import { useHeatmapFilters } from "@/components/heatmap/HeatmapFilters";
import { FilterSelect } from "@/components/FilterSelect";
import { Select } from "@/components/ui/select";
import {
  getDepartmentUtilization,
  getDepartmentTimeSummary,
  type DepartmentTimeResource,
  type HeatmapResource,
} from "@/lib/data-api";
import { buildUtilization, buildWeekColumns, employedInWeek, heatLevel, weekCapacity, type WeekColumn } from "@/lib/heatmap";
import { MONTH_NAMES } from "@/lib/timesheet";
import { workingDaysInMonth } from "@/lib/workweek";
import {
  Donut,
  LegendList,
  Sparkline,
  DASHBOARD_TABLE_MAX_H,
  DashboardRefresh,
  OverdueText,
  RoleDashboardBundleProvider,
  useRoleDashboardBundle,
  type DonutSegment,
} from "./_dashboard-lib";
import { EXEC_THRESHOLDS, ExecPageMeta } from "./exec/_exec-lib";
import { Tag } from "@/components/data-display/Tag";
import { rowLink } from "@/lib/row-link";
import { useLocation, useNavigate } from "react-router-dom";

// Selected-week utilization buckets — the same bands as the executive utilisation pages.
const UNDER_MAX = EXEC_THRESHOLDS.utilisation.low; // < 60% → under-allocated
const OVER_MIN = EXEC_THRESHOLDS.utilisation.high; // > 100% → over-allocated

type Bucket = "idle" | "under" | "optimal" | "over";

function bucketOf(pct: number): Bucket {
  if (pct <= 0) return "idle";
  if (pct < UNDER_MAX) return "under";
  if (pct <= OVER_MIN) return "optimal";
  return "over";
}

const HOURS_PER_DAY = 8;

/** Hours → days, one decimal. */
const toDays = (hours: number) => Math.round((hours / HOURS_PER_DAY) * 10) / 10;

const TIME_STATUS: Record<DepartmentTimeResource["status"], { label: string; color: "slate" | "amber" | "blue" | "green" }> = {
  "Not Submitted": { label: "Not submitted", color: "slate" },
  Filled: { label: "Filled (draft)", color: "amber" },
  Submitted: { label: "Submitted (awaiting approval)", color: "blue" },
  Approved: { label: "Approved", color: "green" },
};

const QUARTER_OPTIONS = [
  { value: "", label: "All quarters" },
  ...[1, 2, 3, 4].map((q) => ({ value: String(q), label: `Q${q}` })),
];
const quarterOf = (month: number) => Math.ceil(month / 3);

/** Department Overview — capacity, utilization and time reporting. The Department Leader's home
 *  dashboard (their managed departments) and the Department Overview page of the executive director,
 *  PMO, portfolio manager and finance team (every project-related department); the scope is set
 *  server-side (GET_DEPARTMENT_UTILIZATION / GET_DEPARTMENT_TIME_SUMMARY). One filter row narrows the
 *  page: subsidiary, department and resource apply to both halves, year / quarter / month to time
 *  reporting (capacity is the rolling 8 weeks). The heatmap reuses the Resource Heatmap's helpers. */
export function DepartmentLeaderDashboard() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const cols = useMemo<WeekColumn[]>(() => buildWeekColumns(8), []);
  const [sel, setSel] = useState<{ resource: HeatmapResource; col: WeekColumn; pct: number; hours: number } | null>(null);
  // Week the KPI tiles, distribution and Over-allocated / Idle tables look at (defaults to this week).
  const [selectedKey, setSelectedKey] = useState(cols[0].key);
  const selectedCol = cols.find((c) => c.key === selectedKey) ?? cols[0];
  const weekOf = `week of ${selectedCol.label}`;

  // Time reporting period: year, quarter ("" = whole year) and month ("" = whole quarter / year), 1-based.
  // The time summary covers the most specific one, as a month range of the year.
  const now = new Date();
  const [period, setPeriod] = useState({
    year: now.getFullYear(),
    quarter: String(quarterOf(now.getMonth() + 1)),
    month: String(now.getMonth() + 1),
  });
  const monthFrom = period.month ? Number(period.month) : period.quarter ? (Number(period.quarter) - 1) * 3 + 1 : 1;
  const monthTo = period.month ? Number(period.month) : period.quarter ? Number(period.quarter) * 3 : 12;

  // Utilisation and this month's time reporting in one NetSuite request (department resolved once).
  // A later period change fetches only the time summary.
  const initialRange = useRef({ year: period.year, monthFrom, monthTo }).current;
  const bundle = useRoleDashboardBundle(
    {
      deptUtil: ["dept-utilization", cols[0].dateFrom],
      deptTime: ["dept-time-summary", initialRange.year, initialRange.monthFrom, initialRange.monthTo],
    },
    { dateFrom: cols[0].dateFrom, dateTo: cols[cols.length - 1].dateTo, ...initialRange },
  );

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["dept-utilization", cols[0].dateFrom],
    queryFn: () => getDepartmentUtilization(cols[0].dateFrom, cols[cols.length - 1].dateTo),
    enabled: bundle.ready,
  });
  const timeQ = useQuery({
    queryKey: ["dept-time-summary", period.year, monthFrom, monthTo],
    queryFn: () => getDepartmentTimeSummary({ year: period.year, monthFrom, monthTo }),
    enabled: bundle.ready,
  });

  const heat = useMemo(
    () => ({
      department: data?.department ?? null,
      projectResources: data?.projectResources ?? [],
      utilization: buildUtilization(data?.assignments ?? [], cols, data?.projectResources),
    }),
    [data, cols],
  );
  const time = timeQ.data;
  // Subsidiary → department → resource filters for the whole page. Options come from both halves, so
  // people in the time-reporting period but not in the capacity weeks (leavers) can still be picked.
  const filterPool = useMemo<HeatmapResource[]>(() => {
    const byId = new Map(heat.projectResources.map((r) => [r.id, r]));
    (time?.resources ?? []).forEach(({ resource: r }) => {
      if (!byId.has(r.id)) {
        byId.set(r.id, {
          id: r.id,
          name: r.name,
          jobTitle: "",
          department: r.department ?? { id: "", name: "" },
          subsidiary: r.subsidiary ?? { id: "", name: "" },
          hireDate: r.hireDate,
          releaseDate: r.releaseDate,
        });
      }
    });
    return [...byId.values()];
  }, [heat.projectResources, time]);
  const heatFilters = useHeatmapFilters(filterPool);
  const inFilters = useMemo(() => new Set(heatFilters.filtered.map((r) => r.id)), [heatFilters.filtered]);
  const resources = heat.projectResources.filter((r) => inFilters.has(r.id));
  const currentKey = selectedCol.key;

  const pctFor = (r: HeatmapResource, key: string) => {
    const cell = heat.utilization[key]?.[r.id];
    return cell ? Math.round(cell.estimatedUtilization * 100) : 0;
  };
  const hoursFor = (r: HeatmapResource, key: string) => heat.utilization[key]?.[r.id]?.totalHours ?? 0;

  // Selected-week buckets + averages, over the people employed that week (hire / release dates)
  const team = resources.filter((r) => employedInWeek(selectedCol, r));
  const buckets = { idle: 0, under: 0, optimal: 0, over: 0 };
  let utilSum = 0;
  team.forEach((r) => {
    const pct = pctFor(r, currentKey);
    buckets[bucketOf(pct)]++;
    utilSum += pct;
  });
  const avgUtil = team.length ? Math.round(utilSum / team.length) : 0;

  const distSegments: DonutSegment[] = [
    { label: "Idle", value: buckets.idle, color: "var(--slate)" },
    { label: "Under-allocated", value: buckets.under, color: "var(--blue)" },
    { label: "Optimal", value: buckets.optimal, color: "var(--green)" },
    { label: "Over-allocated", value: buckets.over, color: "var(--red)" },
  ];

  // Capacity trend — average utilization across the rolling weeks.
  const trend = cols.map((c) => {
    const employed = resources.filter((r) => employedInWeek(c, r));
    if (!employed.length) return 0;
    const sum = employed.reduce((a, r) => a + pctFor(r, c.key), 0);
    return Math.round(sum / employed.length);
  });

  const overRows = team
    .map((r) => ({ r, pct: pctFor(r, currentKey), hours: hoursFor(r, currentKey) }))
    .filter((x) => x.pct > OVER_MIN)
    .sort((a, b) => b.pct - a.pct);
  const idleRows = team
    .map((r) => ({ r, pct: pctFor(r, currentKey), hours: hoursFor(r, currentKey) }))
    .filter((x) => x.pct < UNDER_MAX)
    .sort((a, b) => a.pct - b.pct);

  const deptName = heat.department?.name;

  const periodLabel = period.month
    ? `${MONTH_NAMES[monthFrom - 1]} ${period.year}`
    : period.quarter
      ? `Q${period.quarter} ${period.year}`
      : String(period.year);
  const periodNoun = period.month ? "month" : period.quarter ? "quarter" : "year";
  // Expected = working days in the period (NetSuite work calendar) × 8h; per resource from the backend,
  // counting only the days they were employed (hire / release dates)
  let workingDays = 0;
  for (let m = monthFrom; m <= monthTo; m++) workingDays += workingDaysInMonth(period.year, m);
  const expectedHours = workingDays * HOURS_PER_DAY;
  const expectedOf = (t: DepartmentTimeResource) => t.expectedHours ?? expectedHours;
  // KPIs and table follow the subsidiary / department / resource filters
  const timeRows = (time?.resources ?? []).filter((t) => inFilters.has(t.resource.id));
  const sumOf = (pick: (t: DepartmentTimeResource) => number) => timeRows.reduce((a, t) => a + pick(t), 0);
  const totalExpected = sumOf(expectedOf);
  const submissionRate = totalExpected ? Math.round((sumOf((t) => t.submittedHours) / totalExpected) * 100) : 0;
  const notSubmitted = timeRows.filter((t) => t.submittedHours === 0).length;
  const yearOptions = [now.getFullYear() - 1, now.getFullYear()].map((y) => ({ value: String(y), label: String(y) }));
  const monthOptions = [
    { value: "", label: "All months" },
    ...MONTH_NAMES.map((name, i) => ({ value: String(i + 1), label: name })).filter(
      (o) => !period.quarter || quarterOf(Number(o.value)) === Number(period.quarter),
    ),
  ];
  const weekOptions = cols.map((c) => ({ value: c.key, label: `Week of ${c.label}` }));
  // Read-only month timesheet (per task, one column per day) for the period's first month
  const openTimesheet = (t: DepartmentTimeResource) => {
    const sp = new URLSearchParams({
      year: String(period.year),
      month: String(monthFrom - 1),
      name: t.resource.name,
      // The drill-in keeps the sidebar on the page it came from
      from: pathname === "/department-overview" ? "department-overview" : "dashboard",
    });
    navigate(`/timesheets/${encodeURIComponent(t.resource.id)}?${sp.toString()}`);
  };

  return (
    <RoleDashboardBundleProvider value={bundle.ready}>
      <PageHeader
        title="Department Overview"
        subtitle="Capacity, utilisation & time reporting"
        actions={
          <>
            <ManagedScope className="max-w-md text-right [&>div:last-child]:justify-end" />
            <DashboardRefresh />
          </>
        }
      />
      <div className="space-y-5 px-4 py-5 md:px-7 md:py-6">
        {bundle.truncated && <ExecPageMeta truncated />}
        {isError || isPending ? (
          <QueryState loading={isPending} error={isError} label="department utilisation" onRetry={() => refetch()} height={240} />
        ) : !heat.department ? (
          <Panel title="Resources" sub="Department">
            <EmptyState
              title="No managed departments"
              description="Your user record has no managed departments set, so there are no resources to scope. Contact your administrator."
            />
          </Panel>
        ) : resources.length === 0 ? (
          <Panel title="Resources" sub={deptName}>
            <EmptyState title="No resources" description="No active job resources were found in your managed departments." />
          </Panel>
        ) : (
          <>
            {/* Filters: subsidiary, department and resource narrow the whole page; year, quarter and
                month set the time-reporting period. The searchable filters sit in a div, not a label: a
                label would send the click on a list option back to the trigger and reopen it */}
            <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <div className="field">
                <span className="field-label">Subsidiary</span>
                <FilterSelect
                  label="Subsidiary"
                  clearLabel="All subsidiaries"
                  options={heatFilters.options.subsidiary}
                  value={heatFilters.subsidiary}
                  onChange={heatFilters.setSubsidiary}
                />
              </div>
              <div className="field">
                <span className="field-label">Department</span>
                <FilterSelect
                  label="Department"
                  clearLabel="All departments"
                  options={heatFilters.options.department}
                  value={heatFilters.department}
                  onChange={heatFilters.setDepartment}
                />
              </div>
              <div className="field">
                <span className="field-label">Resource</span>
                <FilterSelect
                  label="Resource"
                  clearLabel="All resources"
                  options={heatFilters.options.resource}
                  value={heatFilters.resource}
                  onChange={heatFilters.setResource}
                />
              </div>
              <label className="field">
                <span className="field-label">Year</span>
                <Select
                  ariaLabel="Time reporting year"
                  value={String(period.year)}
                  options={yearOptions}
                  onChange={(v) => setPeriod((p) => ({ ...p, year: Number(v) }))}
                />
              </label>
              <label className="field">
                <span className="field-label">Quarter</span>
                <Select
                  ariaLabel="Time reporting quarter"
                  value={period.quarter}
                  options={QUARTER_OPTIONS}
                  // A month outside the new quarter is dropped (the whole quarter is shown)
                  onChange={(v) =>
                    setPeriod((p) => ({ ...p, quarter: v, month: v && p.month && quarterOf(Number(p.month)) !== Number(v) ? "" : p.month }))
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">Month</span>
                <Select
                  ariaLabel="Time reporting month"
                  value={period.month}
                  options={monthOptions}
                  onChange={(v) => setPeriod((p) => ({ ...p, month: v }))}
                />
              </label>
            </div>

            {/* KPI row */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Kpi label="Team Size" value={team.length} sub={`${avgUtil}% avg utilisation · ${weekOf}`} />
              <Kpi label="Over-allocated" value={buckets.over} sub={`> ${OVER_MIN}% · ${weekOf}`} rag={buckets.over > 0 ? "R" : null} />
              <Kpi label="Under-allocated" value={buckets.under} sub={`< ${UNDER_MAX}% · ${weekOf}`} />
              <Kpi label="Idle" value={buckets.idle} sub="No allocation" />
            </div>

            {/* Distribution + trend */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Panel title="Utilisation Distribution" sub={`Week of ${selectedCol.label}`}>
                <div className="flex items-center gap-5">
                  <Donut segments={distSegments} caption="PEOPLE" />
                  <LegendList segments={distSegments} />
                </div>
              </Panel>
              <Panel title="Capacity Trend" sub="Avg utilisation · 8-week rolling">
                <div className="flex flex-col gap-2">
                  <Sparkline values={trend} highlight={0} width={320} height={72} fluid ariaLabel="Average weekly utilisation, 8 weeks" />
                  <div className="flex justify-between text-xs text-text-3">
                    <span>{cols[0]?.label}</span>
                    <span>{cols[cols.length - 1]?.label}</span>
                  </div>
                </div>
              </Panel>
            </div>

            {/* Embedded capacity heatmap */}
            <Panel
              title="Capacity Heatmap"
              sub="Weekly utilisation, % of working hours · click a week to select it, a cell for the breakdown"
              flush
              scrollable
              maxBodyHeight={DASHBOARD_TABLE_MAX_H}
            >
              {resources.length === 0 ? (
                <EmptyState
                  title="No matches"
                  description="No resources match these filters."
                  action={
                    <button type="button" className="btn sm" onClick={heatFilters.clear}>
                      Clear filters
                    </button>
                  }
                />
              ) : (
              <div style={{ overflowX: "auto" }}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: `minmax(150px, 220px) repeat(${cols.length}, minmax(52px, 1fr))`,
                    minWidth: 150 + cols.length * 52,
                  }}
                >
                  <div className="sticky left-0 top-0 z-20 border-b border-r border-border bg-bg-subtle px-3.5 py-2.5 text-xs uppercase tracking-wide text-text-3">
                    Resource
                  </div>
                  {cols.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setSelectedKey(c.key)}
                      aria-pressed={c.key === selectedKey}
                      className={`sticky top-0 z-10 border-b border-r border-border px-1.5 py-2.5 text-center text-xs ${
                        c.key === selectedKey ? "bg-bg font-semibold text-text-1" : "bg-bg-subtle text-text-3"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}

                  {resources.map((r) => (
                    <Fragment key={r.id}>
                      <div className="sticky left-0 z-[5] flex items-center border-b border-r border-border bg-bg px-3.5 py-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{r.name}</div>
                          <div className="truncate text-xs text-text-3">{r.jobTitle || r.department?.name || "—"}</div>
                        </div>
                      </div>
                      {cols.map((c) => {
                        const pct = pctFor(r, c.key);
                        const hours = hoursFor(r, c.key);
                        const employed = employedInWeek(c, r);
                        if (!employed && !hours) {
                          return (
                            <div
                              key={c.key}
                              title={`${r.name} · week of ${c.label} · not employed this week`}
                              aria-label={`${r.name}, week of ${c.label}: not employed`}
                            >
                              <HeatmapCell intensity={0} className="bg-bg-subtle text-text-3">
                                —
                              </HeatmapCell>
                            </div>
                          );
                        }
                        // Work still allocated outside employment (after leaving, before joining) shows red
                        return (
                          <div
                            key={c.key}
                            role="button"
                            tabIndex={0}
                            className="cursor-pointer"
                            onClick={() => setSel({ resource: r, col: c, pct, hours })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSel({ resource: r, col: c, pct, hours });
                              }
                            }}
                            title={
                              employed
                                ? `${r.name} · week of ${c.label} · ${pct}% · ${hours}h`
                                : `${r.name} · week of ${c.label} · not employed this week · ${hours}h still allocated`
                            }
                            aria-label={
                              employed
                                ? `${r.name}, week of ${c.label}: ${pct}% utilised. Open breakdown`
                                : `${r.name}, week of ${c.label}: not employed, ${hours} hours still allocated. Open breakdown`
                            }
                          >
                            <HeatmapCell intensity={employed ? heatLevel(pct) : 5}>
                              {employed ? (pct ? `${pct}%` : "") : `${hours}h`}
                            </HeatmapCell>
                          </div>
                        );
                      })}
                    </Fragment>
                  ))}
                </div>
              </div>
              )}
            </Panel>

            {/* Over-allocated + idle/bench */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ResourceTable
                title="Over-allocated"
                sub={`${overRows.length} over ${OVER_MIN}% · ${weekOf}`}
                rows={overRows}
                emptyLabel="No one is over-allocated"
                over
                actions={<Select ariaLabel="Week" value={selectedKey} options={weekOptions} onChange={setSelectedKey} />}
              />
              <ResourceTable
                title="Idle / Bench"
                sub={`${idleRows.length} under ${UNDER_MAX}% · ${weekOf}`}
                rows={idleRows}
                emptyLabel="No spare capacity"
                actions={<Select ariaLabel="Week" value={selectedKey} options={weekOptions} onChange={setSelectedKey} />}
              />
            </div>

            {/* Time reporting */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Kpi label="Submission Rate" value={time ? `${submissionRate}%` : "—"} sub={`${periodLabel} · submitted ÷ expected`} />
              <Kpi
                label="Days Approved"
                value={time ? `${toDays(sumOf((t) => t.approvedHours + t.adminHours))}d` : "—"}
                sub={periodLabel}
              />
              <Kpi label="Days Pending" value={time ? `${toDays(sumOf((t) => t.pendingHours))}d` : "—"} sub={`${periodLabel} · awaiting PM approval`} />
              <Kpi
                label="Not Submitted"
                value={time ? notSubmitted : "—"}
                sub={`${periodLabel} · of ${timeRows.length} resources`}
              />
            </div>

            <Panel
              title="Time Reporting"
              sub={`${periodLabel} · in days · ${toDays(expectedHours)} working days in the ${periodNoun}, fewer for joiners and leavers · click a resource for the ${MONTH_NAMES[monthFrom - 1]} daily breakdown`}
              flush
              scrollable
              maxBodyHeight={DASHBOARD_TABLE_MAX_H}
            >
              {timeQ.isPending || timeQ.isError ? (
                <QueryState bare loading={timeQ.isPending} error={timeQ.isError} label="time reporting" onRetry={() => timeQ.refetch()} />
              ) : timeRows.length === 0 ? (
                <EmptyState title="No time data" description="No timesheet activity for this period." />
              ) : (
                <table className="table wrap">
                  <thead>
                    <tr>
                      <th>Resource</th>
                      <th className="num">Filled (not submitted)</th>
                      <th className="num">Submitted</th>
                      <th className="num">Pending approval</th>
                      <th className="num">Approved</th>
                      <th className="num">Admin time</th>
                      <th className="num">Expected</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timeRows.map((t) => (
                      <tr
                        key={t.resource.id}
                        title={`Open ${t.resource.name}'s ${periodLabel} timesheet`}
                        {...rowLink(() => openTimesheet(t), `Open ${t.resource.name}'s ${periodLabel} timesheet`)}
                      >
                        <td className="strong">{t.resource.name}</td>
                        <td className="num mono-tnum">{toDays(t.filledHours)}</td>
                        <td className="num mono-tnum">{toDays(t.submittedHours)}</td>
                        <td className="num mono-tnum">{toDays(t.pendingHours)}</td>
                        <td className="num mono-tnum">{toDays(t.approvedHours)}</td>
                        <td className="num mono-tnum">{toDays(t.adminHours)}</td>
                        <td className="num mono-tnum text-text-3">{toDays(expectedOf(t))}</td>
                        <td>
                          <Tag color={TIME_STATUS[t.status].color}>{TIME_STATUS[t.status].label}</Tag>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </>
        )}
      </div>

      {sel && (
        <HeatmapBreakdownModal
          resource={sel.resource}
          weekLabel={sel.col.label}
          pct={sel.pct}
          cellHours={sel.hours}
          capacityHours={weekCapacity(sel.col, sel.resource)}
          dateFrom={sel.col.dateFrom}
          dateTo={sel.col.dateTo}
          onClose={() => setSel(null)}
        />
      )}
    </RoleDashboardBundleProvider>
  );
}

function ResourceTable({
  title,
  sub,
  rows,
  emptyLabel,
  over = false,
  actions,
}: {
  title: string;
  sub: string;
  actions?: ReactNode;
  rows: { r: HeatmapResource; pct: number; hours: number }[];
  emptyLabel: string;
  /** Flag the utilisation figures as over-allocated. */
  over?: boolean;
}) {
  return (
    <Panel title={title} sub={sub} actions={actions} flush scrollable maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
      {rows.length === 0 ? (
        <EmptyState title={emptyLabel} />
      ) : (
        <table className="table wrap static">
          <thead>
            <tr>
              <th>Resource</th>
              <th>Role</th>
              <th className="num">Util %</th>
              <th className="num">Hours</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 10).map(({ r, pct, hours }) => (
              <tr key={r.id}>
                <td className="strong">{r.name}</td>
                <td className="text-text-3">{r.jobTitle || "—"}</td>
                <td className="num mono-tnum">
                  <OverdueText overdue={over} label="over-allocated">
                    {pct}%
                  </OverdueText>
                </td>
                <td className="num mono-tnum">{Math.round(hours)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
