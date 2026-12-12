import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { Segmented } from "@/components/chrome/Segmented";
import { useUser } from "@/context/UserContext";
import { getDelivery, type DeliveryData, type DeliveryMilestone, type DeliveryProjectRow, type MilestoneState, type NamedRef } from "@/lib/data-api";
import { Tag } from "@/components/data-display/Tag";
import { cn } from "@/lib/utils";
import { rowLink } from "@/lib/row-link";
import { DASHBOARD_TABLE_MAX_H, REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { ComboChart, HBarChart } from "./_exec-charts";
import { ExecPageMeta, ExecState, HeroStat, RagCell, fmtPct, useExecFilters, useExecQuery, type FilterKey } from "./_exec-lib";

// Delivery control: five tabs over one GET_DELIVERY dataset (shared React Query cache). Status
// breaks the active projects down by a dimension (a row filters the whole page to it); the other
// tabs list the projects or milestones behind each signal, each opening the project scorecard.

function useDelivery() {
  return useExecQuery("delivery", getDelivery);
}

function DeliveryMeta({ asOf, staleDays, truncated }: { asOf: string; staleDays: number; truncated?: boolean }) {
  return (
    <ExecPageMeta truncated={truncated}>
      <span className="text-xs text-text-3">
        Active projects as of {asOf} · schedule = forecast end against baseline end · stale = no activity log entry or timesheet line for {staleDays}+ days (projects not started yet excluded)
      </span>
    </ExecPageMeta>
  );
}

function Days({ days }: { days: number | null | undefined }) {
  if (days == null) return <span className="text-text-3">—</span>;
  return <>{days > 0 ? `+${days}d` : `${days}d`}</>;
}

function ProjectCell({ p }: { p: { name: string; ref: string; customer?: NamedRef } }) {
  return (
    <td style={{ minWidth: 200 }}>
      <div className="strong">{p.name}</div>
      <div className="text-xs text-text-3">
        {p.ref}
        {p.customer?.name ? ` · ${p.customer.name}` : ""}
      </div>
    </td>
  );
}

function Empty({ children }: { children: string }) {
  return <div className="py-10 text-center text-sm text-text-3">{children}</div>;
}

// ---- Status -------------------------------------------------------------------

type Dim = "department" | "customer" | "projectManager" | "accountManager";
// Bars in the active-projects chart
const CHART_GROUPS = 12;
const DIMS: { id: Dim; label: string; filter: FilterKey }[] = [
  { id: "department", label: "Department", filter: "department" },
  { id: "customer", label: "Client", filter: "customer" },
  { id: "projectManager", label: "PM", filter: "employee" },
  { id: "accountManager", label: "AM", filter: "accountManager" },
];

export function DeliveryStatus() {
  const { linkTo, update } = useExecFilters();
  const q = useDelivery();
  const [dim, setDim] = useState<Dim>("department");
  // Account managers only see their own projects: grouping by AM would show just themselves
  const isAM = useUser().user.roleId === "account_manager";
  const dims = isAM ? DIMS.filter((d) => d.id !== "accountManager") : DIMS;

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="delivery status" />;
  const { signals: s, projects } = q.data;

  const groups = new Map<string, { ref: NamedRef; G: number; A: number; R: number; none: number; stale: number }>();
  projects.forEach((p) => {
    const ref = p[dim] ?? { id: "", name: "" };
    const key = ref.id || "0";
    const g = groups.get(key) ?? { ref: { id: ref.id || "", name: ref.name || "Unassigned" }, G: 0, A: 0, R: 0, none: 0, stale: 0 };
    if (p.scheduleRag) g[p.scheduleRag]++;
    else g.none++;
    if (p.stale) g.stale++;
    groups.set(key, g);
  });
  const rows = [...groups.values()].sort((a, b) => b.R + b.A - (a.R + a.A) || b.G - a.G);
  const filterKey = DIMS.find((d) => d.id === dim)!.filter;
  const dimLabel = DIMS.find((d) => d.id === dim)!.label;
  const filterTo = (g: { ref: NamedRef }) => g.ref.id && update({ [filterKey]: g.ref.id, [`${filterKey}Name`]: g.ref.name });
  // Largest groups first for the chart, at most CHART_GROUPS bars
  const chart = [...rows].sort((a, b) => b.G + b.A + b.R + b.none - (a.G + a.A + a.R + a.none)).slice(0, CHART_GROUPS);
  // No `ref` key in the chart rows: Recharts spreads each row into its bar's <path> props, React 19
  // takes `ref` as the element ref, and detaching that frozen object on navigation throws.
  const chartData = chart.map(({ ref, ...g }) => ({ ...g, name: ref.name }));

  return (
    <>
      <DeliveryMeta asOf={q.data.asOf} staleDays={q.data.staleDays} truncated={q.data.truncated} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <HeroStat label="Active projects" value={s.active} sub={`${s.onTrack} on track`} />
        <HeroStat label="Delayed" value={s.delayed} rag={s.delayed ? "A" : undefined} sub="Forecast past baseline" to={linkTo("/exec/delivery/delays")} />
        <HeroStat label="Late milestones" value={s.lateMilestones} rag={s.lateMilestones ? "A" : undefined} sub="Open and behind plan" to={linkTo("/exec/delivery/milestones")} />
        <HeroStat label="Stale" value={s.stale} rag={s.stale ? "A" : undefined} sub={`No progress ${q.data.staleDays}+ days`} to={linkTo("/exec/delivery/stale")} />
        <HeroStat label="Completed this year" value={s.completed} sub={`${fmtPct(s.onTimePct)} on time`} to={linkTo("/exec/delivery/completed")} />
        <HeroStat label="Escalated issues" value={s.escalatedIssues} rag={s.escalatedIssues ? "R" : undefined} sub={`${s.crPending} CRs pending`} to={linkTo("/exec/escalations")} />
      </div>

      {chart.length > 0 && (
        <Panel
          title={`Active projects by ${dimLabel.toLowerCase()}`}
          sub={`On track, at risk and late${rows.length > chart.length ? ` · ${chart.length} largest of ${rows.length}` : ""} · click a bar to filter every delivery view to it`}
        >
          <ComboChart
            data={chartData}
            xKey="name"
            bars={[
              { key: "G", label: "On track", color: "var(--green)", stackId: "s" },
              { key: "A", label: "At risk", color: "var(--amber)", stackId: "s" },
              { key: "R", label: "Late", color: "var(--red)", stackId: "s" },
              { key: "none", label: "No dates", color: "color-mix(in oklab, var(--slate) 45%, transparent)", stackId: "s" },
            ]}
            yFormat={(v) => String(Math.round(v))}
            onIndexClick={(i) => chart[i] && filterTo(chart[i])}
          />
        </Panel>
      )}

      <Panel
        title="On track vs delayed"
        sub="Schedule RAG of the active projects · click a row to filter every delivery view to it"
        actions={<Segmented ariaLabel="Group by" value={dim} options={dims} onChange={setDim} />}
        flush
        maxBodyHeight={REPORT_TABLE_MAX_H}
      >
        {rows.length === 0 ? (
          <Empty>No active projects in this scope.</Empty>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>{dimLabel}</th>
                <th className="num">On track</th>
                <th className="num">At risk</th>
                <th className="num">Late</th>
                <th className="num">No dates</th>
                <th className="num">Stale</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((g) => (
                <tr
                  key={g.ref.id || g.ref.name}
                  {...(g.ref.id ? rowLink(() => filterTo(g), `Filter to ${g.ref.name}`) : {})}
                >
                  <td className="strong">{g.ref.name}</td>
                  <td className="num mono-tnum">{g.G || "—"}</td>
                  <td className={cn("num mono-tnum", g.A > 0 && "text-amber")}>{g.A || "—"}</td>
                  <td className={cn("num mono-tnum", g.R > 0 && "text-red")}>{g.R || "—"}</td>
                  <td className="num mono-tnum text-text-3">{g.none || "—"}</td>
                  <td className={cn("num mono-tnum", g.stale > 0 && "text-amber")}>{g.stale || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

// ---- Delays -------------------------------------------------------------------

export function DeliveryDelays() {
  const navigate = useNavigate();
  const q = useDelivery();
  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="delays" />;
  // Same set as the Delayed tile: amber or red schedule (past its end date, or forecast past baseline)
  const late = q.data.projects.filter((p) => p.scheduleRag === "A" || p.scheduleRag === "R");
  const open = (p: { id: string }) => p.id && navigate(`/scorecard/${p.id}`);

  return (
    <>
      <DeliveryMeta asOf={q.data.asOf} staleDays={q.data.staleDays} truncated={q.data.truncated} />
      <Panel title="Most delayed" sub="Days the forecast end is past the baseline end · click for the scorecard">
        <HBarChart data={late.slice(0, 15).map((p) => ({ id: p.id, name: p.name, value: p.deviationDays ?? 0, rag: p.scheduleRag }))} onClick={open} format={(v) => `${Math.round(v)}d`} labelWidth={200} />
      </Panel>
      <DeviationTrend trend={q.data.deviationTrend} />
      <Panel title="Delay report" sub={`${late.length} of ${q.data.projects.length} active projects delayed: past their end date, or forecast past baseline beyond the amber threshold`} flush maxBodyHeight={REPORT_TABLE_MAX_H}>
        {late.length === 0 ? <Empty>No active project is delayed.</Empty> : <ScheduleTable rows={late} />}
      </Panel>
    </>
  );
}

// One line per project on the deviation trend
const TREND_COLORS = ["var(--red)", "var(--amber)", "var(--violet)", "var(--blue)", "var(--accent)", "var(--green)", "var(--slate)", "var(--text-1)"];

/** Month-over-month schedule deviation of the most delayed projects, from the month-end snapshots. */
function DeviationTrend({ trend }: { trend: DeliveryData["deviationTrend"] }) {
  if (!trend) return null;
  const sub = "Days past baseline at each month end · the most delayed projects today";
  if (!trend.projects.length) {
    return (
      <Panel title="Schedule deviation trend" sub={sub}>
        <Empty>No month-end snapshots yet: the trend starts after the first monthly snapshot run.</Empty>
      </Panel>
    );
  }
  const data = trend.months.map((m) => {
    const row: Record<string, string | number | null> = { month: m };
    trend.projects.forEach((p) => (row[p.id] = p.months[m] ?? null));
    return row;
  });
  return (
    <Panel title="Schedule deviation trend" sub={sub}>
      <ComboChart
        data={data}
        height={260}
        yFormat={(v) => `${Math.round(v)}d`}
        lines={trend.projects.map((p, i) => ({ key: p.id, label: `${p.ref} ${p.name}`, color: TREND_COLORS[i % TREND_COLORS.length] }))}
      />
    </Panel>
  );
}

function ScheduleTable({ rows }: { rows: DeliveryProjectRow[] }) {
  const navigate = useNavigate();
  return (
    <table className="table wrap">
      <thead>
        <tr>
          <th>Project</th>
          <th>PM</th>
          <th>Baseline end</th>
          <th>Forecast end</th>
          <th className="text-center">Deviation</th>
          <th className="num">Complete</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.id} {...rowLink(() => navigate(`/scorecard/${p.id}`), `Open ${p.name} scorecard`)}>
            <ProjectCell p={p} />
            <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>
            <td className="whitespace-nowrap text-xs">{p.baselineEnd || "—"}</td>
            <td className="whitespace-nowrap text-xs">{p.forecastEnd || "—"}</td>
            <td className="text-center">
              <RagCell rag={p.scheduleRag}>
                <Days days={p.deviationDays} />
              </RagCell>
            </td>
            <td className="num mono-tnum">{fmtPct(p.percentComplete)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---- Milestones ---------------------------------------------------------------

// Older responses carry no state: derive it from completed / late
const stateOf = (r: DeliveryMilestone): MilestoneState => r.state ?? (r.completed ? "achieved" : r.late ? "atRisk" : "onTrack");

const MILESTONE_STATE: Record<MilestoneState, { label: string; color: "red" | "amber" | "green" | "slate" }> = {
  atRisk: { label: "At risk", color: "red" },
  upcoming: { label: "Upcoming", color: "amber" },
  onTrack: { label: "On track", color: "slate" },
  achieved: { label: "Achieved", color: "green" },
};

export function DeliveryMilestones() {
  const navigate = useNavigate();
  const q = useDelivery();
  const [show, setShow] = useState<MilestoneState | "all">("atRisk");
  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="milestones" />;
  const m = q.data.milestones;
  const rows = m.rows.filter((r) => show === "all" || stateOf(r) === show);
  const count = (s: MilestoneState) => m[s] ?? m.rows.filter((r) => stateOf(r) === s).length;
  const upcomingDays = m.upcomingDays ?? 30;

  return (
    <>
      <DeliveryMeta asOf={q.data.asOf} staleDays={q.data.staleDays} truncated={q.data.truncated} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <HeroStat label="At risk" value={count("atRisk")} rag={count("atRisk") ? "R" : undefined} sub="Open and past its date, or forecast after plan" />
        <HeroStat label="Upcoming" value={count("upcoming")} sub={`Open, planned within ${upcomingDays} days`} />
        <HeroStat label="Achieved" value={count("achieved")} rag="G" sub="Completed, against the planned date" />
        <HeroStat label="On track" value={count("onTrack")} sub={`Open, planned after ${upcomingDays} days`} />
      </div>
      <Panel
        title="Milestones"
        sub={`${m.total} on active projects · planned = task baseline end · actual = date completed in the portal · click for the scorecard${m.total > m.rows.length ? ` · first ${m.rows.length} shown` : ""}`}
        actions={
          <Segmented
            ariaLabel="Show"
            value={show}
            options={[
              { id: "atRisk", label: `At risk (${count("atRisk")})` },
              { id: "upcoming", label: `Upcoming (${count("upcoming")})` },
              { id: "achieved", label: `Achieved (${count("achieved")})` },
              { id: "all", label: "All" },
            ]}
            onChange={setShow}
          />
        }
        flush
        maxBodyHeight={REPORT_TABLE_MAX_H}
      >
        {rows.length === 0 ? (
          <Empty>No milestones to show.</Empty>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Milestone</th>
                <th>Project</th>
                <th>Planned</th>
                <th>Forecast / actual</th>
                <th className="text-center">Deviation</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const state = stateOf(r);
                const achieved = state === "achieved";
                return (
                  <tr key={r.id} {...rowLink(() => navigate(`/scorecard/${r.project.id}`), `Open ${r.project.name} scorecard`)}>
                    <td className="strong">{r.name}</td>
                    <ProjectCell p={{ ...r.project, customer: r.customer }} />
                    <td className="whitespace-nowrap text-xs">{r.planned || "—"}</td>
                    <td className="whitespace-nowrap text-xs">
                      {r.forecast || "—"}
                      <span className="block text-text-3">{achieved ? "Actual" : "Forecast"}</span>
                    </td>
                    <td className="text-center">
                      <RagCell rag={achieved ? (r.onTime === false ? "A" : "G") : r.late ? "R" : null}>
                        <Days days={r.deviationDays} />
                      </RagCell>
                    </td>
                    <td>
                      <Tag color={MILESTONE_STATE[state].color}>
                        {achieved && r.onTime != null ? (r.onTime ? "Achieved on time" : "Achieved late") : MILESTONE_STATE[state].label}
                      </Tag>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

// ---- Stale --------------------------------------------------------------------

export function DeliveryStale() {
  const navigate = useNavigate();
  const q = useDelivery();
  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="stale projects" />;
  const rows = q.data.projects.filter((p) => p.stale).sort((a, b) => (b.daysSinceActivity ?? 1e9) - (a.daysSinceActivity ?? 1e9));

  return (
    <>
      <DeliveryMeta asOf={q.data.asOf} staleDays={q.data.staleDays} truncated={q.data.truncated} />
      <Panel title={`No progress for ${q.data.staleDays}+ days`} sub={`${rows.length} of ${q.data.projects.length} active projects · longest silent first · click for the scorecard`} flush maxBodyHeight={REPORT_TABLE_MAX_H}>
        {rows.length === 0 ? (
          <Empty>Every active project has recent activity.</Empty>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Project</th>
                <th>PM</th>
                <th>AM</th>
                <th>Last activity</th>
                <th className="num">Days silent</th>
                <th className="num">Complete</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} {...rowLink(() => navigate(`/scorecard/${p.id}`), `Open ${p.name} scorecard`)}>
                  <ProjectCell p={p} />
                  <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>
                  <td className="whitespace-nowrap text-xs">{p.accountManager?.name || "—"}</td>
                  <td className="whitespace-nowrap text-xs">{p.lastActivity || "Never"}</td>
                  <td className="num mono-tnum">{p.daysSinceActivity ?? "—"}</td>
                  <td className="num mono-tnum">{fmtPct(p.percentComplete)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

// ---- Completed ----------------------------------------------------------------

export function DeliveryCompleted() {
  const navigate = useNavigate();
  const { update } = useExecFilters();
  const q = useDelivery();
  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="completed projects" />;
  const { completed, onTimeDepartments, signals } = q.data;

  return (
    <>
      <DeliveryMeta asOf={q.data.asOf} staleDays={q.data.staleDays} truncated={q.data.truncated} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        <HeroStat label="Completed this year" value={signals.completed} sub="Closed or conditionally closed" />
        <HeroStat label="On time" value={fmtPct(signals.onTimePct)} sub="Forecast end on or before baseline · projects with a baseline" rag={signals.onTimePct != null && signals.onTimePct < 80 ? "A" : undefined} />
        <HeroStat label="Late" value={completed.filter((c) => c.onTime === false).length} sub={`Finished after baseline · ${completed.filter((c) => c.onTime === null).length} without a baseline`} className="col-span-2 md:col-span-1" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="On-time delivery by department" sub="Click a department to filter to it" flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
          {onTimeDepartments.length === 0 ? (
            <Empty>No projects completed this year.</Empty>
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Department</th>
                  <th className="num">Completed</th>
                  <th className="num">On time</th>
                  <th className="num">On-time %</th>
                </tr>
              </thead>
              <tbody>
                {onTimeDepartments.map((d) => (
                  <tr key={d.id || d.name} {...(d.id ? rowLink(() => update({ department: d.id, departmentName: d.name }), `Filter to ${d.name}`) : {})}>
                    <td className="strong">{d.name}</td>
                    <td className="num mono-tnum">{d.completed}</td>
                    <td className="num mono-tnum">{d.onTime}</td>
                    <td className={cn("num mono-tnum", d.onTimePct != null && d.onTimePct < 80 && "text-amber")}>{fmtPct(d.onTimePct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Completed projects" sub="Most recent first · click for the scorecard" flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
          {completed.length === 0 ? (
            <Empty>No projects completed this year.</Empty>
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Ended</th>
                  <th>Baseline</th>
                  <th className="text-center">Result</th>
                </tr>
              </thead>
              <tbody>
                {completed.map((c) => (
                  <tr key={c.id} {...rowLink(() => navigate(`/scorecard/${c.id}`), `Open ${c.name} scorecard`)}>
                    <ProjectCell p={c} />
                    <td className="whitespace-nowrap text-xs">{c.endDate}</td>
                    <td className="whitespace-nowrap text-xs">{c.baselineEnd || "—"}</td>
                    <td className="text-center">
                      <RagCell rag={c.onTime === null ? null : c.onTime ? "G" : "A"}>{c.onTime === null ? "No baseline" : c.onTime ? "On time" : <Days days={c.deviationDays} />}</RagCell>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </>
  );
}
