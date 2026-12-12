import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, type QueryKey } from "@tanstack/react-query";
import { PageHeader } from "@/components/chrome/PageHeader";
import { Kpi } from "@/components/data-display/Kpi";
import { Panel } from "@/components/data-display/Panel";
import { EmptyState } from "@/components/chrome/EmptyState";
import { QueryState } from "@/components/chrome/QueryState";
import { ExecPageMeta } from "./exec/_exec-lib";
import { rowLink } from "@/lib/row-link";
import { RagPill } from "@/components/data-display/RagDot";
import { ConsumedBar } from "@/components/data-display/ProgressBar";
import {
  getProjectDetailsForDashboard,
  getDashboardApprovals,
  getPmoScheduleSummary,
  getCustomers,
  getDepartments,
  getEmployees,
  getProjectClassifications,
  getSubsidiaries,
  PROJECT_STATUSES,
  type DashboardProjectFilters,
  type RoleDashboardSection,
} from "@/lib/data-api";
import { FilterCombobox, type FilterDefinition } from "@/components/PaginatedTable";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermission, useUser } from "@/context/UserContext";
import { fmtMoney, fmtDate, formatAmount } from "@/lib/utils";
import { MONTH_NAMES } from "@/lib/timesheet";
import {
  ProjectStatusTag,
  StatusBarChart,
  MilestoneStatusTag,
  projectStatusColorVar,
  consumedPct,
  budgetRag,
  DASHBOARD_TABLE_MAX_H,
  DashboardRefresh,
  RoleDashboardBundleProvider,
  useRoleDashboardBundle,
  type DonutSegment,
} from "./_dashboard-lib";
import { ClosureQueuePanels, RiskIssuePanels } from "./_dashboard-panels";

export interface ProjectsPortfolioProps {
  title: string;
  subtitle: string;
  /** Label for the first KPI tile (row count) — e.g. "Active Projects" or "My Projects". */
  projectsKpiLabel: string;
  /** Show a Project Manager column (PMO view); hidden on the PM's own dashboard. */
  showPm: boolean;
  /** Show the risk & issue KPIs, charts and Open Risks / Open Issues tables. */
  showRegisters?: boolean;
  /** Show the closure queues: Pending PMO Approval - Closure, Pending PMO Approval - Conditional Closure, Conditionally Closed. */
  showClosureQueues?: boolean;
  /** Also show the PMO Rejected queue (PM dashboard, so rejected requests can be resubmitted). */
  showRejected?: boolean;
  /** Show the schedule & performance strip + milestones panel (PMO dashboard). */
  showSchedule?: boolean;
  /** Extra panels appended below the registers (e.g. the Account Manager's overdue-invoice / pending-CR panels). */
  extraPanels?: ReactNode;
  /** Extra tile row under the KPI row (e.g. the Account Manager's delivery signals). */
  extraTiles?: ReactNode;
  /** Search + the Projects list's filters above the Projects table (KPIs and charts stay unfiltered). */
  showProjectFilters?: boolean;
  /** Sections the extra panels need, loaded in the same combined request (section -> its query key). */
  extraSections?: Partial<Record<RoleDashboardSection, QueryKey>>;
}

// The dashboard only lists active projects, so only these statuses can match.
const ACTIVE_STATUSES = PROJECT_STATUSES.filter((s) => ["Awarded", "In Progress", "Pending"].includes(s.name));

/** Portfolio dashboard driven by GET_PROJECT_DETAILS_FOR_DASHBOARD. Results are role-scoped
 *  server-side, so PMO sees all in-scope projects and a PM sees only their own — same call. */
export function ProjectsPortfolio({
  title,
  subtitle,
  projectsKpiLabel,
  showPm,
  showRegisters = false,
  showClosureQueues = false,
  showRejected = false,
  showSchedule = false,
  extraPanels,
  extraTiles,
  showProjectFilters = false,
  extraSections,
}: ProjectsPortfolioProps) {
  const navigate = useNavigate();

  // Approval queues — role-scoped server-side; gated to approver capabilities (PMO + PM hold both).
  const canApproveTimesheets = usePermission("timesheet-approve");
  const canApproveExpenses = usePermission("expense-approve");
  const showApprovals = canApproveTimesheets || canApproveExpenses;

  // Every panel's data in one NetSuite request; each panel's own query below is seeded from it and
  // only fetches by itself if its section failed or was deferred.
  const bundle = useRoleDashboardBundle({
    projects: ["dashboard-projects"],
    ...(showApprovals ? { approvals: ["dashboard-approvals"] } : {}),
    ...(showSchedule ? { schedule: ["dashboard-schedule-summary"] } : {}),
    ...(showClosureQueues ? { closure: ["dashboard-closure-queues"] } : {}),
    ...(showRegisters ? { risks: ["dashboard-risks-issues"] } : {}),
    ...extraSections,
  });

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["dashboard-projects"],
    queryFn: () => getProjectDetailsForDashboard(),
    enabled: bundle.ready,
  });

  // Projects table filters: applied server-side (same filters as the Projects list); only the table refetches.
  const [tableFilters, setTableFilters] = useState<Record<string, string>>({});
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput.trim(), 500);
  const tableParams: DashboardProjectFilters = { ...tableFilters, ...(search ? { q: search } : {}) };
  const filtering = Object.keys(tableParams).length > 0;
  const tableQ = useQuery({
    queryKey: ["dashboard-projects", tableParams],
    queryFn: () => getProjectDetailsForDashboard(tableParams),
    enabled: showProjectFilters && filtering,
  });
  const setTableFilter = (key: string, value: string) =>
    setTableFilters((prev) => {
      const next = { ...prev };
      if (value === "") delete next[key];
      else next[key] = value;
      return next;
    });
  // Account managers only see their own accounts, so the account-manager filter isn't offered to them
  const isAM = useUser().user.roleId === "account_manager";
  const projectFilters: FilterDefinition[] = [
    { key: "status", label: "Status", options: ACTIVE_STATUSES },
    { key: "classification", label: "Classification", fetchFn: (q) => getProjectClassifications(q.trim() || undefined) },
    ...(showPm
      ? [{ key: "projectManager", label: "Project Manager", fetchFn: (q: string) => getEmployees({ type: "pm", q: q.trim() || undefined }) }]
      : []),
    ...(isAM ? [] : [{ key: "accountManager", label: "Account Manager", fetchFn: (q: string) => getEmployees({ type: "am", q: q.trim() || undefined }) }]),
    { key: "customer", label: "Customer", fetchFn: (q) => getCustomers({ q: q.trim() || undefined }) },
    { key: "subsidiary", label: "Subsidiary", fetchFn: (q) => getSubsidiaries(q.trim() || undefined) },
    { key: "department", label: "Department", fetchFn: (q) => getDepartments({ q: q.trim() || undefined }) },
  ];

  const approvalsQ = useQuery({
    queryKey: ["dashboard-approvals"],
    queryFn: getDashboardApprovals,
    enabled: showApprovals && bundle.ready,
  });

  // Schedule & performance rollup (PMO dashboard) — server-derived counts + milestones.
  const scheduleQ = useQuery({
    queryKey: ["dashboard-schedule-summary"],
    queryFn: getPmoScheduleSummary,
    enabled: showSchedule && bundle.ready,
  });
  const sched = scheduleQ.data;

  const rows = useMemo(() => data ?? [], [data]);

  // Budget-derived health counts
  const rag = { G: 0, A: 0, R: 0 };
  let noBudget = 0;
  rows.forEach((p) => {
    const r = budgetRag(p);
    if (r) rag[r]++;
    else noBudget++;
  });

  const totalApproved = rows.reduce((s, p) => s + (p.approvedBudget ?? 0), 0);
  const totalSpend = rows.reduce((s, p) => s + (p.actualBudget ?? 0) + (p.committedBudget ?? 0), 0);
  const consumed = totalApproved > 0 ? Math.round((totalSpend / totalApproved) * 100) : 0;

  // Projects by status
  const statusCount: Record<string, number> = {};
  rows.forEach((p) => {
    const name = p.status?.name || "—";
    statusCount[name] = (statusCount[name] || 0) + 1;
  });
  const statusSegments: DonutSegment[] = Object.entries(statusCount)
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value, color: projectStatusColorVar(label) }));

  const healthSegments: DonutSegment[] = [
    { label: "Under 75% used", value: rag.G, color: "var(--green)" },
    { label: "75–90% used", value: rag.A, color: "var(--amber)" },
    { label: "90% or more used", value: rag.R, color: "var(--red)" },
  ];

  const tableRows = showProjectFilters && filtering ? (tableQ.data ?? []) : rows;
  // End dates come as text ("Nov 03 2026"): compare them as dates, undated projects last
  const endTime = (s?: string) => {
    const t = s ? Date.parse(s) : NaN;
    return Number.isNaN(t) ? Number.MAX_SAFE_INTEGER : t;
  };
  const sortedRows = [...tableRows].sort((a, b) => endTime(a.calculateEndDate) - endTime(b.calculateEndDate));

  // Approval-queue previews (top 5 each).
  const tsPending = approvalsQ.data?.timesheets.rows ?? [];
  const expPending = approvalsQ.data?.expenses.rows ?? [];
  const expPendingCount = approvalsQ.data?.expenses.count ?? 0;

  // Open a pending timesheet in the approver detail view (mirrors the timesheet-approvals queue).
  const openTimesheet = (t: (typeof tsPending)[number]) => {
    const params = new URLSearchParams({
      year: String(t.year),
      month: String(MONTH_NAMES.indexOf(t.month) >= 0 ? MONTH_NAMES.indexOf(t.month) : 0),
      name: t.resource.name,
      project: t.project.id,
      projectName: t.project.name,
    });
    navigate(`/approvals/${encodeURIComponent(t.resource.id)}?${params.toString()}`);
  };

  return (
    <RoleDashboardBundleProvider value={bundle.ready}>
      <PageHeader title={title} subtitle={subtitle} actions={<DashboardRefresh />} />
      <div className="space-y-5 px-4 py-5 md:px-7 md:py-6">
        {bundle.truncated && <ExecPageMeta truncated />}
        {isError || isPending ? (
          <QueryState loading={isPending} error={isError} label="projects" onRetry={() => refetch()} height={240} />
        ) : (
          <>
            {/* KPI row */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Kpi label={projectsKpiLabel} value={rows.length} sub="Active projects" />
              <Kpi label="At Risk" value={rag.A + rag.R} sub={`${rag.A} at 75–90% · ${rag.R} at 90%+ of budget used`} rag={rag.R > 0 ? "R" : rag.A > 0 ? "A" : null} />
              <Kpi label="Budget Consumed" value={`${consumed}%`} sub={`${fmtMoney(totalSpend)} of ${fmtMoney(totalApproved)}`} />
              <Kpi label="On Track" value={rag.G} sub="Under 75% of budget used" />
            </div>
            {extraTiles}

            {/* Projects by status + health distribution */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Panel title="Projects by Status" sub="Active projects by NetSuite status">
                {rows.length === 0 ? (
                  <div className="py-2 text-xs text-text-3">No active projects.</div>
                ) : (
                  <StatusBarChart segments={statusSegments} />
                )}
              </Panel>
              <Panel
                title="Health Distribution"
                sub={noBudget > 0 ? `Budget-based · ${noBudget} without budget` : "Budget-based"}
              >
                <StatusBarChart segments={healthSegments} />
              </Panel>
            </div>

            {/* Schedule & performance (PMO) — server-derived */}
            {showSchedule && !sched && (
              <QueryState loading={scheduleQ.isPending} error={scheduleQ.isError} label="the schedule summary" onRetry={() => scheduleQ.refetch()} />
            )}
            {showSchedule && sched && (
              <>
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <Kpi label="Overdue Projects" value={sched.schedule.overdue} sub="Past end date" rag={sched.schedule.overdue > 0 ? "R" : null} />
                  <Kpi label="Due ≤ 30 days" value={sched.schedule.dueSoon} sub="Ending soon" />
                  <Kpi label="On Schedule" value={sched.schedule.onSchedule} sub="Within plan" />
                  <Kpi label="Overdue Tasks" value={sched.tasks.overdue} sub={`${sched.tasks.open} open`} />
                </div>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <Panel title="Milestones" sub="Across active projects">
                    <StatusBarChart
                      segments={[
                        { label: "Overdue", value: sched.milestones.overdue, color: "var(--red)" },
                        { label: "Upcoming", value: sched.milestones.upcoming, color: "var(--blue)" },
                        { label: "Achieved", value: sched.milestones.achieved, color: "var(--green)" },
                      ]}
                    />
                  </Panel>
                  <Panel title="Milestones Needing Attention" sub="Overdue & upcoming" flush scrollable maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
                    {sched.milestones.top.length === 0 ? (
                      <EmptyState title="No open milestones" description="Nothing upcoming or overdue." />
                    ) : (
                      <table className="table wrap static">
                        <thead>
                          <tr>
                            <th>Milestone</th>
                            <th>Project</th>
                            <th>Due</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sched.milestones.top.map((m) => (
                            <tr key={m.id}>
                              <td className="strong">{m.name}</td>
                              <td style={{ maxWidth: 180 }}>{m.project}</td>
                              <td className="whitespace-nowrap">{fmtDate(m.dueDate)}</td>
                              <td>
                                <MilestoneStatusTag status={m.status} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </Panel>
                </div>
              </>
            )}

            {/* Projects table */}
            <Panel title="Projects" sub="Soonest end date first" flush scrollable maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
              {showProjectFilters && (
                <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
                  <input
                    type="text"
                    placeholder="Search projects…"
                    aria-label="Search projects in this list"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="h-8 w-full rounded-md border border-border bg-background px-3 text-sm text-text-1 placeholder:text-text-3 focus:outline-none focus:ring-2 focus:ring-ring/30 sm:max-w-[220px]"
                  />
                  {projectFilters.map((f) => (
                    <FilterCombobox key={f.key} filter={f} value={tableFilters[f.key] ?? ""} onChange={setTableFilter} />
                  ))}
                  {(filtering || searchInput) && (
                    <button
                      onClick={() => {
                        setTableFilters({});
                        setSearchInput("");
                      }}
                      className="rounded-md px-3 py-1.5 text-xs text-destructive transition-colors hover:bg-destructive/10"
                    >
                      Clear all
                    </button>
                  )}
                </div>
              )}
              {showProjectFilters && filtering && (tableQ.isLoading || tableQ.isError) ? (
                <QueryState bare loading={tableQ.isLoading} error={tableQ.isError} label="projects" onRetry={() => tableQ.refetch()} />
              ) : sortedRows.length === 0 ? (
                filtering ? (
                  <EmptyState title="No matching projects" description="Try changing or clearing the filters." />
                ) : (
                  <EmptyState title="No active projects" description="Nothing to show for your scope yet." />
                )
              ) : (
                <table className="table wrap">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Status</th>
                      {showPm && <th>PM</th>}
                      <th>Customer</th>
                      <th>End</th>
                      <th className="num">Budget</th>
                      <th className="num">Consumed</th>
                      <th>Health</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRows.map((p) => {
                      const rg = budgetRag(p);
                      const c = consumedPct(p);
                      return (
                        <tr key={p.id} {...rowLink(() => navigate(`/projects/${p.id}`), `Open ${p.name}`)}>
                          <td style={{ maxWidth: 200 }}>
                            <div className="strong">{p.name}</div>
                            <div className="muted text-xs">{p.ref}</div>
                          </td>
                          <td>{p.status?.name ? <ProjectStatusTag status={p.status.name} /> : "—"}</td>
                          {showPm && (
                            <td>
                              {p.projectManager?.name ? <span className="whitespace-nowrap text-xs">{p.projectManager.name}</span> : "—"}
                            </td>
                          )}
                          <td style={{ maxWidth: 150 }}>{p.customer?.name ?? "—"}</td>
                          <td>{fmtDate(p.calculateEndDate)}</td>
                          <td className="num mono-tnum">{fmtMoney(p.approvedBudget)}</td>
                          <td className="num" style={{ minWidth: 130 }}>
                            {p.approvedBudget && p.approvedBudget > 0 ? (
                              <div className="flex items-center gap-2">
                                <ConsumedBar
                                  actual={p.actualBudget ?? 0}
                                  committed={p.committedBudget ?? 0}
                                  budget={p.approvedBudget}
                                />
                                <span className="mono-tnum w-9 text-right">{c != null ? `${Math.round(c)}%` : "—"}</span>
                              </div>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td>{rg ? <RagPill value={rg} /> : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Panel>
          </>
        )}

        {/* Approval queues — shown to approvers (PMO + PM). Each links to its full queue. */}
        {showApprovals && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {canApproveTimesheets && (
              <Panel
                title="Timesheets Pending Approval"
                sub={
                  approvalsQ.isSuccess
                    ? `${tsPending.length} awaiting review`
                    : "Submitted timesheets awaiting review"
                }
                actions={
                  <Link to="/approvals" className="text-xs font-medium text-primary hover:underline">
                    View all
                  </Link>
                }
                flush
                scrollable
                maxBodyHeight={DASHBOARD_TABLE_MAX_H}
              >
                {approvalsQ.isError || approvalsQ.isPending ? (
                  <QueryState bare loading={approvalsQ.isPending} error={approvalsQ.isError} label="pending timesheets" onRetry={() => approvalsQ.refetch()} />
                ) : tsPending.length === 0 ? (
                  <EmptyState title="Nothing pending" description="All submitted timesheets have been reviewed." />
                ) : (
                  <table className="table wrap">
                    <thead>
                      <tr>
                        <th>Resource</th>
                        <th>Project</th>
                        <th>Period</th>
                        <th className="num">Tasks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tsPending.slice(0, 5).map((t, i) => (
                        <tr key={`${t.resource.id}-${t.project.id}-${t.year}-${t.month}-${i}`} {...rowLink(() => openTimesheet(t), `Review ${t.resource.name}'s timesheet`)}>
                          <td className="strong">{t.resource.name}</td>
                          <td style={{ maxWidth: 180 }}>{t.project.name}</td>
                          <td className="muted whitespace-nowrap">
                            {t.month} {t.year}
                          </td>
                          <td className="num mono-tnum">{t.totalTasks}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
            )}

            {canApproveExpenses && (
              <Panel
                title="Expenses Pending Approval"
                sub={
                  approvalsQ.isSuccess
                    ? `${expPendingCount} awaiting review`
                    : "Submitted expense requests awaiting review"
                }
                actions={
                  <Link to="/expense-approvals" className="text-xs font-medium text-primary hover:underline">
                    View all
                  </Link>
                }
                flush
                scrollable
                maxBodyHeight={DASHBOARD_TABLE_MAX_H}
              >
                {approvalsQ.isError || approvalsQ.isPending ? (
                  <QueryState bare loading={approvalsQ.isPending} error={approvalsQ.isError} label="pending expense requests" onRetry={() => approvalsQ.refetch()} />
                ) : expPending.length === 0 ? (
                  <EmptyState title="Nothing pending" description="All submitted expense requests have been reviewed." />
                ) : (
                  <table className="table wrap">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Project</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expPending.slice(0, 5).map((r) => (
                        <tr key={r.id} {...rowLink(() => navigate(`/expense-reports/${r.id}`), `Open expense request from ${r.employee || "employee"}`)}>
                          <td className="strong">{r.employee || "—"}</td>
                          <td style={{ maxWidth: 180 }}>{r.project || "—"}</td>
                          <td className="num mono-tnum whitespace-nowrap">
                            {formatAmount(r.amount)} {r.currency}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
            )}
          </div>
        )}

        {/* Closure queues (PMO / PM) */}
        {showClosureQueues && <ClosureQueuePanels showPm={showPm} showRejected={showRejected} />}

        {/* Risks & issues */}
        {showRegisters && <RiskIssuePanels />}

        {extraPanels}
      </div>
    </RoleDashboardBundleProvider>
  );
}
