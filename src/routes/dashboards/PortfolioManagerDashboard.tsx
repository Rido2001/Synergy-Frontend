import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/chrome/PageHeader";
import { Kpi } from "@/components/data-display/Kpi";
import { Panel } from "@/components/data-display/Panel";
import { EmptyState } from "@/components/chrome/EmptyState";
import { QueryState } from "@/components/chrome/QueryState";
import { Segmented } from "@/components/chrome/Segmented";
import { RagPill } from "@/components/data-display/RagDot";
import { Bar, ConsumedBar } from "@/components/data-display/ProgressBar";
import { getPortfolioSummary, getCapacityVsDemand, type PortfolioGroup, type PortfolioGrouping } from "@/lib/data-api";
import { rowLink } from "@/lib/row-link";
import { fmtMoney } from "@/lib/utils";
import { HealthPills } from "./exec/_exec-lib";
import { Donut, LegendList, DASHBOARD_TABLE_MAX_H, DashboardRefresh, OverdueText, type DonutSegment } from "./_dashboard-lib";
import { ClosureQueuePanels } from "./_dashboard-panels";

type GroupBy = PortfolioGrouping;
const GROUP_OPTIONS: { id: GroupBy; label: string }[] = [
  { id: "subsidiary", label: "Subsidiary" },
  { id: "customer", label: "Customer" },
  { id: "department", label: "Department" },
];

/** Portfolio Manager dashboard — planning, prioritisation and control across all in-scope projects.
 *  Rollups, priority scores and capacity-vs-demand are computed server-side (dashboard_utils). One
 *  summary request carries every grouping and the priorities, so switching grouping is instant. */
export function PortfolioManagerDashboard() {
  const navigate = useNavigate();
  const [groupBy, setGroupBy] = useState<GroupBy>("subsidiary");

  const summaryQ = useQuery({
    queryKey: ["portfolio-summary"],
    queryFn: () => getPortfolioSummary("subsidiary", { withPriorities: true }),
  });
  const capacityQ = useQuery({ queryKey: ["portfolio-capacity"], queryFn: () => getCapacityVsDemand({ weeks: 13 }) });

  const summary = summaryQ.data;
  const totals = summary?.totals;
  const groups = summary?.groupsBy?.[groupBy] ?? (summary?.groupBy === groupBy ? summary.groups : []);
  const atRisk = totals ? totals.health.A + totals.health.R : 0;

  const healthSegments: DonutSegment[] = [
    { label: "On Track", value: totals?.health.G ?? 0, color: "var(--green)" },
    { label: "At Risk", value: totals?.health.A ?? 0, color: "var(--amber)" },
    { label: "Off Track", value: totals?.health.R ?? 0, color: "var(--red)" },
  ];

  const priorities = summary?.priorities ?? [];
  const capacity = capacityQ.data;
  const maxCapacity = capacity ? Math.max(1, ...capacity.groups.map((g) => g.capacityHours)) : 1;

  return (
    <div>
      <PageHeader title="Portfolio Overview" subtitle="Planning, prioritisation & control" actions={<DashboardRefresh />} />
      <div className="space-y-5 px-4 py-5 md:px-7 md:py-6">
        {summaryQ.isError || summaryQ.isPending ? (
          <QueryState loading={summaryQ.isPending} error={summaryQ.isError} label="the portfolio" onRetry={() => summaryQ.refetch()} height={240} />
        ) : (
          <>
            {/* KPI row */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Kpi label="Total Projects" value={totals?.projectCount ?? 0} sub="In your portfolio" />
              <Kpi label="Portfolio Value" value={fmtMoney(totals?.approvedBudget ?? 0)} sub="Approved budget" />
              <Kpi
                label="Budget Consumed"
                value={totals?.consumedPct != null ? `${totals.consumedPct}%` : "—"}
                sub={`${fmtMoney((totals?.actualBudget ?? 0) + (totals?.committedBudget ?? 0))} spent`}
              />
              <Kpi
                label="At Risk"
                value={atRisk}
                sub={`${totals?.health.A ?? 0} watch · ${totals?.health.R ?? 0} over`}
                rag={totals?.health.R ? "R" : totals?.health.A ? "A" : null}
              />
            </div>

            {/* Health distribution + capacity vs demand */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Panel title="Health Distribution" sub="Budget-based across the portfolio">
                <div className="flex items-center gap-5">
                  <Donut segments={healthSegments} caption="PROJECTS" />
                  <LegendList segments={healthSegments} />
                </div>
              </Panel>
              <Panel title="Capacity vs Demand" sub="By department · 13-week window">
                {capacityQ.isPending || capacityQ.isError ? (
                  <QueryState bare loading={capacityQ.isPending} error={capacityQ.isError} label="capacity" onRetry={() => capacityQ.refetch()} />
                ) : !capacity || capacity.groups.length === 0 ? (
                  <EmptyState title="No capacity data" description="No resource capacity found for your scope." />
                ) : (
                  <div className="flex flex-col gap-3">
                    {capacity.groups.slice(0, 6).map((g) => (
                      <div key={g.key} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="truncate text-text-2">{g.name}</span>
                          <span className="mono-tnum font-semibold text-text-1">
                            <OverdueText overdue={g.utilizationPct > 100} label="over capacity">
                              {g.utilizationPct}%
                            </OverdueText>
                          </span>
                        </div>
                        <Bar value={g.demandHours} max={maxCapacity} color={g.utilizationPct > 100 ? "red" : "accent"} thin />
                        <div className="flex justify-between text-xs text-text-3">
                          <span>demand {g.demandHours}h · capacity {g.capacityHours}h</span>
                          <span className={g.deltaHours < 0 ? "text-red" : undefined}>
                            {g.deltaHours < 0 ? `${-g.deltaHours}h over` : `${g.deltaHours}h free`}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </div>

            {/* Portfolio rollup */}
            <Panel
              title="Portfolio Rollup"
              sub={`Grouped by ${groupBy}`}
              actions={<Segmented ariaLabel="Group by" value={groupBy} options={GROUP_OPTIONS} onChange={setGroupBy} />}
              flush
              scrollable
              maxBodyHeight={DASHBOARD_TABLE_MAX_H}
            >
              {groups.length === 0 ? (
                <EmptyState title="No projects" description="Nothing to roll up for your scope yet." />
              ) : (
                <table className="table wrap static">
                  <thead>
                    <tr>
                      <th>{groupBy[0].toUpperCase() + groupBy.slice(1)}</th>
                      <th className="num">Projects</th>
                      <th className="num">Budget</th>
                      <th className="num">Consumed</th>
                      <th>Health</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => (
                      <GroupRow key={g.key} g={g} />
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            {/* Top priorities */}
            <Panel title="Top Priorities" sub="Ranked by budget, risk exposure & schedule" flush scrollable maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
              {priorities.length === 0 ? (
                <EmptyState title="No projects" description="Nothing to prioritise for your scope yet." />
              ) : (
                <table className="table wrap">
                  <thead>
                    <tr>
                      <th className="num">Score</th>
                      <th>Project</th>
                      <th>Customer</th>
                      <th className="num">Budget</th>
                      <th className="num">Consumed</th>
                      <th className="num">Risk</th>
                      <th>Health</th>
                    </tr>
                  </thead>
                  <tbody>
                    {priorities.slice(0, 12).map((p) => (
                      <tr key={p.id} {...rowLink(() => navigate(`/projects/${p.id}`), `Open ${p.name}`)}>
                        <td className="num mono-tnum strong">{p.priorityScore}</td>
                        <td style={{ maxWidth: 200 }}>
                          <div className="strong">{p.name}</div>
                          <div className="muted text-xs">{p.ref}</div>
                        </td>
                        <td style={{ maxWidth: 150 }}>{p.customer?.name ?? "—"}</td>
                        <td className="num mono-tnum">{fmtMoney(p.approvedBudget)}</td>
                        <td className="num mono-tnum">{p.consumedPct != null ? `${p.consumedPct}%` : "—"}</td>
                        <td className="num mono-tnum">{p.riskScore || "—"}</td>
                        <td>{p.health ? <RagPill value={p.health} /> : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            {/* Closure approval queues (same as the PMO dashboard) */}
            <ClosureQueuePanels showPm />
          </>
        )}
      </div>
    </div>
  );
}

function GroupRow({ g }: { g: PortfolioGroup }) {
  return (
    <tr>
      <td className="strong" style={{ maxWidth: 200 }}>
        {g.name}
      </td>
      <td className="num mono-tnum">{g.projectCount}</td>
      <td className="num mono-tnum">{fmtMoney(g.approvedBudget)}</td>
      <td className="num" style={{ minWidth: 130 }}>
        {g.approvedBudget > 0 ? (
          <div className="flex items-center gap-2">
            <ConsumedBar actual={g.actualBudget} committed={g.committedBudget} budget={g.approvedBudget} />
            <span className="mono-tnum w-9 text-right">{g.consumedPct != null ? `${g.consumedPct}%` : "—"}</span>
          </div>
        ) : (
          "—"
        )}
      </td>
      <td>
        <HealthPills health={g.health} />
      </td>
    </tr>
  );
}
