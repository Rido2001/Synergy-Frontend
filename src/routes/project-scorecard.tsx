import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, ExternalLink, Flag, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/chrome/PageHeader";
import { EmptyState } from "@/components/chrome/EmptyState";
import { Panel } from "@/components/data-display/Panel";
import { RagPill } from "@/components/data-display/RagDot";
import { Tag, type TagColor } from "@/components/data-display/Tag";
import { Bar, ConsumedBar } from "@/components/data-display/ProgressBar";
import { ActivityCostChart } from "@/components/project/BudgetCharts";
import { RiskDrawer } from "@/components/risks/RiskDrawer";
import { IssueDrawer } from "@/components/risks/IssueDrawer";
import SearchDropdown from "@/components/SearchDropdown";
import {
  getBudgetPerActivityCode,
  getProjectChangeRequests,
  getProjectIssues,
  getProjectRisks,
  getProjectScorecard,
  type IssueRow,
  type ProjectScorecard as Scorecard,
  type Rag,
  type RiskRow,
} from "@/lib/data-api";
import { fmtDate, fmtMoney } from "@/lib/utils";
import { riskStatusTone, scoreBand, severityTone } from "@/lib/risk-issue";
import { DASHBOARD_TABLE_MAX_H, Donut, LegendList, StatusBarChart, type DonutSegment } from "./dashboards/_dashboard-lib";
import { ComboChart, HBarChart } from "./dashboards/exec/_exec-charts";
import { ExecNotice, ExecPageMeta, ExecState, HeroStat, RagCell, fmtHours, fmtPct, searchProjects } from "./dashboards/exec/_exec-lib";
import { rowLink } from "@/lib/row-link";
import { QueryState } from "@/components/chrome/QueryState";

const STATUS_LABEL: Record<Rag, string> = { G: "On track", A: "At risk", R: "Off track" };

function fmtDays(v: number | null | undefined): string {
  return v == null ? "—" : `${(Math.round(v * 10) / 10).toLocaleString("en-US")}d`;
}

function fmtSignedPct(v: number): string {
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
}

function ViewLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="btn ghost sm">
      {children}
      <ArrowUpRight size={12} />
    </Link>
  );
}

/** Project Scorecard — one project on one page, for PMO, PM, AM and ED (each sees only projects in
 *  their scope): header, KPIs, status / task / change request / deviation graphs, financials, team,
 *  milestones, invoices, approvals, risks, issues and change requests. KPIs link to the project's
 *  detailed tabs. */
export function ProjectScorecard() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [refreshToken, setRefreshToken] = useState(0);

  return (
    <div>
      <PageHeader
        title="Project Scorecard"
        subtitle="Everything about one project, over its whole life"
        actions={
          <button type="button" className="btn" onClick={() => setRefreshToken(Date.now())} title="Reload from NetSuite (bypasses the 15-minute cache)">
            <RefreshCw size={13} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        }
      />
      <div className="space-y-5 px-4 py-5 md:px-7 md:py-6">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-full sm:w-[420px]">
            <SearchDropdown
              queryKey="project-scorecard-project"
              placeholder="Search a project by name or ID…"
              size="sm"
              fetchFn={searchProjects}
              onSelect={(item) => item && navigate(`/scorecard/${item.id}`)}
            />
          </div>
          {id && (
            <Link to={`/projects/${id}`} className="btn sm">
              <ExternalLink size={12} />
              Open project record
            </Link>
          )}
        </div>
        {id ? <ScorecardBody projectId={id} refreshToken={refreshToken} /> : <EmptyState title="Choose a project" description="Pick a project above to see its full scorecard." />}
      </div>
    </div>
  );
}

function ScorecardBody({ projectId, refreshToken }: { projectId: string; refreshToken: number }) {
  // Same refresh handling as useExecQuery: refresh=T only for the fetch the Refresh button triggers
  const q = useQuery({
    queryKey: ["project-scorecard", projectId, refreshToken],
    queryFn: () => getProjectScorecard({ project: projectId, refresh: Date.now() - refreshToken < 10_000 ? "T" : undefined }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="the project scorecard" />;
  const d = q.data;
  const { project: p, financials: f, monthly, team, milestones, tasks, effort, schedule, invoices, raid, forecast, status } = d;
  const tab = (t: string) => `/projects/${p.id}?tab=${t}`;
  const check = (id: string) => status.checks.find((c) => c.id === id);
  const overdueMilestones = milestones.filter((m) => m.overdue).length;
  const eacRag: Rag | undefined = f.costBudget > 0 ? (forecast.forecastOverrun <= 0 ? "G" : (forecast.forecastOverrunPct ?? 0) <= 10 ? "A" : "R") : undefined;

  return (
    <div className="space-y-4">
      <ExecPageMeta currency={d.currency} truncated={d.truncated} period={d.period}>
        <ExecNotice tone="slate">
          Revenue plan phased {p.phasing === "effort" ? "by planned task effort" : "evenly over the project dates (no task hours planned)"}
        </ExecNotice>
        {schedule.baselineSource === "project" && <ExecNotice>No task baselines: schedule measured against the project end date</ExecNotice>}
      </ExecPageMeta>

      {/* Header */}
      <div className="rounded-md border border-border bg-surface px-4 py-4 md:px-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs text-text-3">
              {p.ref} · {p.customer?.name || "—"}
            </div>
            <h2 className="font-display text-xl font-semibold tracking-tight">{p.name}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Tag color="slate">{p.status?.name || "—"}</Tag>
            {status.overall && <RagPill value={status.overall} label={STATUS_LABEL[status.overall]} />}
          </div>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs lg:grid-cols-4">
          {[
            ["Project manager", p.projectManager?.name],
            ["Account manager", p.accountManager?.name],
            ["Department", p.department?.name],
            ["Subsidiary", p.subsidiary?.name],
            ["Start", fmtDate(p.startDate)],
            ["Baseline end", fmtDate(schedule.baselineEnd)],
            ["Forecast end", fmtDate(schedule.forecastEnd)],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-text-3">{k}</dt>
              <dd className="font-medium text-text-1">{v || "—"}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* KPIs — each opens the matching tab on the project record */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <HeroStat
          label="Budget vs actuals"
          value={fmtPct(f.consumedPct)}
          rag={p.budgetRag}
          to={tab("budget")}
          sub={
            f.costBudget > 0 ? (
              <span className="flex flex-col gap-1">
                <span>
                  {fmtMoney(f.actualCost + f.committedCost)} of {fmtMoney(f.costBudget)}
                </span>
                <span className="w-[150px]">
                  <ConsumedBar actual={f.actualCost} committed={f.committedCost} budget={f.costBudget} />
                </span>
              </span>
            ) : (
              "No cost budget"
            )
          }
        />
        <HeroStat label="Project complete" value={fmtPct(p.percentComplete)} rag={overdueMilestones ? "A" : undefined} to={tab("milestones")} sub={`${overdueMilestones} overdue milestone${overdueMilestones === 1 ? "" : "s"}`} />
        <HeroStat label="Task completion" value={fmtPct(tasks.completionPct)} to={tab("tasks")} sub={`${tasks.completed} of ${tasks.total} tasks done`} />
        <HeroStat
          label="Overdue tasks"
          value={tasks.overdue}
          rag={check("tasks")?.rag}
          to={tab("tasks")}
          sub={tasks.total ? `${fmtPct((tasks.overdue / tasks.total) * 100)} of tasks` : "No tasks"}
        />
        <HeroStat
          label="Overdue invoices"
          value={fmtMoney(invoices.overdueAmount)}
          rag={check("invoices")?.rag}
          to={tab("related")}
          sub={invoices.overdueCount ? `${invoices.overdueCount} invoice${invoices.overdueCount === 1 ? "" : "s"} · oldest ${invoices.maxDaysOverdue} days` : "None overdue"}
        />
        <HeroStat label="Open risks" value={raid.risks.open} rag={check("risks")?.rag} to={tab("risks")} sub={`${raid.risks.highExposure} high exposure`} />
        <HeroStat label="Man-days actual / planned" value={`${fmtDays(effort.actualDays)} / ${fmtDays(effort.plannedDays)}`} sub={`${fmtHours(effort.actualHours)} booked of ${fmtHours(effort.plannedHours)}`} />
        <HeroStat
          label="Resource utilisation"
          value={fmtPct(effort.utilisationPct)}
          rag={effort.utilisationPct != null && effort.utilisationPct > 100 ? "A" : undefined}
          sub="Booked ÷ planned hours"
        />
      </div>

      {/* Financials */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <HeroStat
          label="Revenue to date"
          value={fmtMoney(f.revenue)}
          rag={p.revenueRag}
          sub={
            f.revenueEarnedPct == null
              ? "No WBS revenue plan"
              : `${fmtPct(f.revenueEarnedPct)} of ${fmtMoney(f.revenuePlan)} plan${f.timeElapsedPct == null ? "" : ` · ${fmtPct(f.timeElapsedPct)} of time gone`}`
          }
          spark={monthly.map((m) => m.revenue)}
        />
        <HeroStat
          label="Revenue plan (WBS)"
          value={fmtMoney(f.revenuePlan)}
          sub={`${fmtMoney(invoices.invoicedTotal)} invoiced (${fmtPct(f.revenuePlan > 0 ? (invoices.invoicedTotal / f.revenuePlan) * 100 : null)})`}
        />
        <HeroStat
          label="Project margin"
          value={fmtMoney(f.projectMargin)}
          rag={f.projectMargin < 0 ? "R" : undefined}
          sub={`${fmtPct(f.projectMarginPct, 1)} · revenue − posted project cost`}
        />
        <HeroStat label="Forecast cost (EAC)" value={fmtMoney(forecast.eac)} rag={eacRag} sub={forecast.method === "performance" ? "Actual cost ÷ % complete" : "Budget or spend so far"} />
        <HeroStat
          label="Forecast overrun"
          value={fmtMoney(forecast.forecastOverrun)}
          rag={eacRag}
          sub={forecast.forecastOverrunPct == null ? "No cost budget" : `${fmtSignedPct(forecast.forecastOverrunPct)} vs budget`}
        />
        <HeroStat
          label="Burn rate"
          value={`${fmtMoney(forecast.burnRate)}/mo`}
          sub={forecast.monthsOfBudgetLeft == null ? "Last 3 months" : `${forecast.monthsOfBudgetLeft} months of budget left`}
        />
      </div>

      {/* Graphs */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <StatusPanel status={status} />
        <TaskStatusPanel tasks={tasks} to={tab("tasks")} />
        <ChangeRequestPanel crs={raid.changeRequests} to={tab("change-requests")} />
        <DeviationPanel scorecard={d} eacRag={eacRag} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Revenue, plan & cost by month" sub={`GL revenue vs WBS plan (phased ${p.phasing === "effort" ? "by planned effort" : "evenly"}); project-tagged GL cost`}>
          <ComboChart
            data={monthly}
            height={260}
            bars={[
              { key: "revenue", label: "Revenue", color: "var(--accent)" },
              { key: "plan", label: "Plan", color: "var(--text-4)" },
            ]}
            lines={[{ key: "cost", label: "Cost", color: "var(--amber)" }]}
          />
        </Panel>
        <ActivityCost projectId={p.id} />
      </div>

      <TeamPanel team={team} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Milestones" sub={`${milestones.length} milestone${milestones.length === 1 ? "" : "s"} · ${overdueMilestones} overdue`} actions={<ViewLink to={tab("milestones")}>View</ViewLink>} flush maxBodyHeight={320}>
          {milestones.length === 0 ? (
            <EmptyState title="No milestones" />
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Milestone</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th className="num">Done</th>
                </tr>
              </thead>
              <tbody>
                {milestones.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <span className="flex items-center gap-1.5">
                        <Flag size={12} style={{ color: m.overdue ? "var(--red)" : "var(--text-3)" }} />
                        <span className="strong">{m.name}</span>
                      </span>
                    </td>
                    <td className={`whitespace-nowrap ${m.overdue ? "text-red" : ""}`}>{fmtDate(m.dueDate)}</td>
                    <td>
                      <Tag color={m.overdue ? "red" : /complete/i.test(m.status) ? "green" : "blue"}>{m.overdue ? "Overdue" : m.status || "—"}</Tag>
                    </td>
                    <td className="num mono-tnum">{fmtPct(m.percentComplete)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel
          title="Overdue invoice aging"
          sub={`${invoices.overdueCount} overdue · ${fmtMoney(invoices.overdueAmount)} outstanding`}
          actions={<ViewLink to={tab("related")}>View</ViewLink>}
        >
          {invoices.overdueCount === 0 ? (
            <EmptyState title="No overdue invoices" />
          ) : (
            <HBarChart
              data={invoices.aging.map((b, i) => ({ id: b.label, name: `${b.label} (${b.count})`, value: b.amount, rag: i < 2 ? "A" : "R" }))}
              labelWidth={110}
            />
          )}
        </Panel>
        <ApprovalsPanel approvals={d.approvals} />
      </div>

      <RaidPanels projectId={p.id} raid={raid} tab={tab} />
    </div>
  );
}

// ---- Graphs ------------------------------------------------------------------

/** Project status: the six checks counted by RAG, the overall status (worst check) in the header. */
function StatusPanel({ status }: { status: Scorecard["status"] }) {
  const count = (r: Rag) => status.checks.filter((c) => c.rag === r).length;
  const segments: DonutSegment[] = [
    { label: "On track", value: count("G"), color: "var(--green)" },
    { label: "At risk", value: count("A"), color: "var(--amber)" },
    { label: "Off track", value: count("R"), color: "var(--red)" },
  ];
  return (
    <Panel
      title="Project status"
      sub="Overall status is the worst of the checks"
      actions={status.overall && <RagPill value={status.overall} label={STATUS_LABEL[status.overall]} />}
    >
      <div className="flex flex-wrap items-center gap-5">
        <Donut segments={segments} size={128} caption="checks" />
        <div className="min-w-[220px] flex-1 space-y-1.5">
          {status.checks.map((c) => (
            <div key={c.id} className="flex items-center gap-2 text-xs">
              <RagCell rag={c.rag}>{c.rag ? STATUS_LABEL[c.rag] : "n/a"}</RagCell>
              <span className="w-16 shrink-0 font-medium text-text-1">{c.label}</span>
              <span className="truncate text-text-3" title={c.detail}>
                {c.detail}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function TaskStatusPanel({ tasks, to }: { tasks: Scorecard["tasks"]; to: string }) {
  const segments: DonutSegment[] = [
    { label: "Completed", value: tasks.completed, color: "var(--green)" },
    { label: "In progress", value: tasks.inProgress, color: "var(--blue)" },
    { label: "Not started", value: tasks.notStarted, color: "var(--text-4)" },
    { label: "Overdue", value: tasks.overdue, color: "var(--red)" },
  ];
  return (
    <Panel title="Task status" sub={`${fmtPct(tasks.completionPct)} of ${tasks.total} tasks complete`} actions={<ViewLink to={to}>View tasks</ViewLink>}>
      {tasks.total === 0 ? (
        <EmptyState title="No tasks" />
      ) : (
        <div className="flex flex-wrap items-center gap-5">
          <Donut segments={segments} size={128} caption="tasks" />
          <LegendList segments={segments} />
        </div>
      )}
    </Panel>
  );
}

function ChangeRequestPanel({ crs, to }: { crs: Scorecard["raid"]["changeRequests"]; to: string }) {
  return (
    <Panel title="Change requests" sub="Submitted change requests by approval status" actions={<ViewLink to={to}>View change requests</ViewLink>}>
      <div className="mb-4 flex items-baseline gap-2">
        <span className="font-display text-[26px] font-semibold leading-tight tabular-nums">{crs.pending}</span>
        <span className="text-xs text-text-3">open (pending approval)</span>
      </div>
      <StatusBarChart
        segments={[
          { label: "Pending approval", value: crs.pending, color: "var(--amber)" },
          { label: "Approved", value: crs.approved, color: "var(--green)" },
          { label: "Rejected", value: crs.rejected, color: "var(--red)" },
        ]}
      />
    </Panel>
  );
}

/** Schedule slip (% of the baseline duration) and budget overrun (% of the cost budget). Bars show
 *  slip / overrun only (ahead or under budget = 0); the sub-title carries the dates and amounts. */
function DeviationPanel({ scorecard: d, eacRag }: { scorecard: Scorecard; eacRag?: Rag }) {
  const { schedule: s, forecast: fc } = d;
  const days = s.deviationDays;
  const rows = [
    { id: "schedule", name: `Schedule slip${days == null ? "" : ` (${days > 0 ? "+" : ""}${days}d)`}`, value: s.deviationPct, rag: d.status.checks.find((c) => c.id === "schedule")?.rag },
    { id: "spent", name: "Overrun to date", value: fc.overrunToDatePct, rag: d.project.budgetRag },
    { id: "eac", name: "Forecast overrun (EAC)", value: fc.forecastOverrunPct, rag: eacRag },
  ]
    .filter((r): r is { id: string; name: string; value: number; rag: Rag | null | undefined } => r.value != null)
    .map((r) => ({ ...r, value: Math.max(0, r.value) }));

  return (
    <Panel
      title="Schedule deviation & budget overrun"
      sub={`Baseline end ${fmtDate(s.baselineEnd)} → forecast ${fmtDate(s.forecastEnd)} · overrun ${fmtMoney(fc.overrunToDate)} to date, ${fmtMoney(Math.max(0, fc.forecastOverrun))} forecast`}
    >
      <HBarChart data={rows} format={fmtSignedPct} labelWidth={170} />
      {s.trend && s.trend.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <div className="mb-1 text-xs text-text-3">Schedule deviation by month (days past baseline, month-end snapshots)</div>
          <ComboChart
            data={s.trend}
            height={160}
            yFormat={(v) => `${Math.round(v)}d`}
            lines={[{ key: "deviationDays", label: "Deviation (days)", color: "var(--accent)" }]}
          />
        </div>
      )}
    </Panel>
  );
}

// ---- Tables & panels -----------------------------------------------------------

function TeamPanel({ team }: { team: Scorecard["team"] }) {
  const max = Math.max(1, ...team.map((t) => Math.max(t.plannedHours, t.actualHours)));
  return (
    <Panel title="Resources" sub="Planned (assignments) vs booked (timesheets), and tasks by status · click for the timesheet" flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
      {team.length === 0 ? (
        <EmptyState title="No team hours yet" />
      ) : (
        <table className="table wrap">
          <thead>
            <tr>
              <th>Resource</th>
              <th style={{ minWidth: 140 }}>Booked vs planned</th>
              <th className="num">Man-days</th>
              <th className="num">Utilisation</th>
              <th className="num">Done</th>
              <th className="num">In progress</th>
              <th className="num">Not started</th>
              <th className="num">Overdue</th>
              <th className="num">Pending</th>
            </tr>
          </thead>
          <tbody>
            {team.map((t) => (
              <TeamRow key={t.id} row={t} max={max} />
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function TeamRow({ row: t, max }: { row: Scorecard["team"][number]; max: number }) {
  const navigate = useNavigate();
  const now = new Date();
  return (
    <tr
      {...rowLink(
        () => navigate(`/timesheets/${t.id}?${new URLSearchParams({ name: t.name, year: String(now.getFullYear()), month: String(now.getMonth()) })}`),
        `Open ${t.name}'s timesheet`,
      )}
    >
      <td className="strong">{t.name}</td>
      <td>
        <div className="relative">
          <Bar value={t.actualHours} max={max} thin color={t.plannedHours > 0 && t.actualHours > t.plannedHours ? "red" : "accent"} />
          {t.plannedHours > 0 && <span className="absolute -top-0.5 h-2.5 w-[2px] bg-text-1" style={{ left: `${(t.plannedHours / max) * 100}%` }} />}
        </div>
      </td>
      <td className="num mono-tnum whitespace-nowrap">
        {fmtDays(t.actualDays)} <span className="text-text-3">/ {fmtDays(t.plannedDays)}</span>
      </td>
      <td className="num mono-tnum">{fmtPct(t.utilisationPct)}</td>
      <td className="num mono-tnum">{t.tasks.completed}</td>
      <td className="num mono-tnum">{t.tasks.inProgress}</td>
      <td className="num mono-tnum">{t.tasks.notStarted}</td>
      <td className={`num mono-tnum ${t.tasks.overdue ? "text-red" : ""}`}>{t.tasks.overdue}</td>
      <td className="num mono-tnum">{t.pendingHours ? fmtHours(t.pendingHours) : "—"}</td>
    </tr>
  );
}

function ApprovalsPanel({ approvals: a }: { approvals: Scorecard["approvals"] }) {
  const m = a.nextMilestone;
  const rows: [string, ReactNode][] = [
    ["Timesheets pending", a.timesheets ? `${fmtHours(a.timesheetHours)} · ${a.timesheets} timesheet${a.timesheets === 1 ? "" : "s"}` : "None"],
    ["Expenses pending", a.expenses ? `${a.expenses} report${a.expenses === 1 ? "" : "s"} · ${fmtMoney(a.expenseAmount)}` : "None"],
    ["Next milestone", m ? m.name : "None upcoming"],
    ["Due", m ? `${fmtDate(m.dueDate)}${m.daysLeft == null ? "" : ` · ${m.daysLeft} day${m.daysLeft === 1 ? "" : "s"} left`}` : "—"],
  ];
  return (
    <Panel title="Pending approvals & next milestone">
      <dl className="space-y-2.5 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-3">
            <dt className="text-text-3">{k}</dt>
            <dd className="truncate text-right font-medium text-text-1">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

/** Cost by activity code, reusing the project record's chart (GET_BUDGET_PER_ACTIVITY_CODE). */
function ActivityCost({ projectId }: { projectId: string }) {
  const q = useQuery({ queryKey: ["budget-per-activity-code", projectId], queryFn: () => getBudgetPerActivityCode(projectId) });
  if (q.isLoading || q.isError)
    return (
      <Panel title="Cost by activity code">
        <QueryState bare loading={q.isLoading} error={q.isError} label="cost by activity code" onRetry={() => q.refetch()} />
      </Panel>
    );
  if (!q.data?.length)
    return (
      <Panel title="Cost by activity code">
        <EmptyState title="No activity-code budget" />
      </Panel>
    );
  return <ActivityCostChart lines={q.data} />;
}

/** Top 5 open risks, open issues and change requests (existing register endpoints), read-only. */
function RaidPanels({ projectId, raid, tab }: { projectId: string; raid: Scorecard["raid"]; tab: (t: string) => string }) {
  const [risk, setRisk] = useState<RiskRow | null>(null);
  const [issue, setIssue] = useState<IssueRow | null>(null);
  const risksQ = useQuery({ queryKey: ["scorecard-risks", projectId], queryFn: () => getProjectRisks({ projectId, page: 1, pageSize: 200 }) });
  const issuesQ = useQuery({ queryKey: ["scorecard-issues", projectId], queryFn: () => getProjectIssues({ projectId, page: 1, pageSize: 200 }) });
  const crsQ = useQuery({ queryKey: ["scorecard-crs", projectId], queryFn: () => getProjectChangeRequests({ projectId, page: 1, pageSize: 50 }) });

  const risks = (risksQ.data?.data ?? [])
    .filter((r) => !/closed/i.test(r.status?.name ?? ""))
    .map((r) => ({ r, score: (r.riskProbability || 0) * (r.riskImpact || 0) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const issues = (issuesQ.data?.data ?? []).filter((i) => !/closed|resolved/i.test(i.status?.name ?? ""));
  const crs = crsQ.data?.data ?? [];
  const sev = raid.issues.bySeverity;

  return (
    <>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Top 5 risks" sub={`${raid.risks.open} open · ${raid.risks.highExposure} high exposure`} actions={<ViewLink to={tab("risks")}>View all</ViewLink>} flush maxBodyHeight={320}>
          {risks.length === 0 ? (
            risksQ.isLoading ? <QueryState bare loading label="risks" /> : <EmptyState title="No open risks" />
          ) : (
            <table className="table wrap">
              <tbody>
                {risks.map(({ r, score }) => (
                  <tr key={r.id} {...rowLink(() => setRisk(r), `Open risk ${r.ref || ""}`)}>
                    <td>
                      <Tag color={scoreBand(score).tone}>{score}</Tag>
                    </td>
                    <td style={{ maxWidth: 220 }}>
                      <div className="strong truncate">{r.description || r.ref}</div>
                      <div className="muted text-xs">
                        {r.ref} · {r.personAccountable?.name || "—"}
                      </div>
                    </td>
                    <td>{r.status?.name && <Tag color={riskStatusTone(r.status.name) as TagColor}>{r.status.name}</Tag>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel
          title="Open issues"
          sub={`${raid.issues.open} open · ${sev.Critical} critical · ${sev.High} high · ${sev.Medium} medium · ${sev.Low} low`}
          actions={<ViewLink to={tab("issues")}>View all</ViewLink>}
          flush
          maxBodyHeight={320}
        >
          {issues.length === 0 ? (
            issuesQ.isLoading ? <QueryState bare loading label="issues" /> : <EmptyState title="No open issues" />
          ) : (
            <table className="table wrap">
              <tbody>
                {issues.map((i) => (
                  <tr key={i.id} {...rowLink(() => setIssue(i), `Open issue ${i.ref || ""}`)}>
                    <td>{i.severity?.name && <Tag color={severityTone(i.severity.name) as TagColor}>{i.severity.name}</Tag>}</td>
                    <td style={{ maxWidth: 220 }}>
                      <div className="strong truncate">{i.description || i.ref}</div>
                      <div className="muted text-xs">
                        {i.ref} · due {fmtDate(i.resolutionTargetDate)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Change requests" sub={`${crs.length} raised`} actions={<ViewLink to={tab("change-requests")}>View all</ViewLink>} flush maxBodyHeight={320}>
          {crs.length === 0 ? (
            crsQ.isLoading ? <QueryState bare loading label="change requests" /> : <EmptyState title="No change requests" />
          ) : (
            <table className="table wrap">
              <tbody>
                {crs.map((c) => (
                  <tr key={c.id}>
                    <td style={{ maxWidth: 220 }}>
                      <div className="strong truncate">{c.title || c.reference}</div>
                      <div className="muted text-xs">
                        {c.reference} · {fmtDate(c.date)}
                      </div>
                    </td>
                    <td>
                      <Tag color={/approved/i.test(c.status) ? "green" : /reject/i.test(c.status) ? "red" : "amber"}>{c.status || "—"}</Tag>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
      {risk && <RiskDrawer risk={risk} open readOnly onClose={() => setRisk(null)} onSaved={() => setRisk(null)} />}
      {issue && <IssueDrawer issue={issue} open readOnly onClose={() => setIssue(null)} onSaved={() => setIssue(null)} />}
    </>
  );
}
