import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { PageHeader } from "@/components/chrome/PageHeader";
import { ManagedScope } from "@/components/chrome/ManagedScope";
import { Kpi } from "@/components/data-display/Kpi";
import { Panel } from "@/components/data-display/Panel";
import { EmptyState } from "@/components/chrome/EmptyState";
import { QueryState } from "@/components/chrome/QueryState";
import { getSalesDirectorClients } from "@/lib/data-api";
import { fmtMoney } from "@/lib/utils";
import { rowLink } from "@/lib/row-link";
import { Donut, LegendList, DashboardRefresh, type DonutSegment } from "./_dashboard-lib";
import { DeliverySignalTiles } from "./_dashboard-panels";

/** Sales Director home: the headline figures for the whole book of business (cost budget,
 *  invoiced-to-date, open sales-order backlog, open change requests) and the top clients. Each tile
 *  and client links to the page with the detail: Clients → client page → project scorecard. Data
 *  computed server-side (dashboard_utils.getSalesDirectorClients). */
export function SalesDirectorDashboard() {
  const navigate = useNavigate();
  const clientsQ = useQuery({ queryKey: ["sales-director-clients"], queryFn: getSalesDirectorClients });

  const data = clientsQ.data;
  const totals = data?.totals;

  const healthSegments: DonutSegment[] = [
    { label: "On Track", value: totals?.health.G ?? 0, color: "var(--green)" },
    { label: "At Risk", value: totals?.health.A ?? 0, color: "var(--amber)" },
    { label: "Off Track", value: totals?.health.R ?? 0, color: "var(--red)" },
  ];

  const clients = data?.clients ?? [];
  const topClients = [...clients].sort((a, b) => b.invoiced + b.backlog - (a.invoiced + a.backlog)).slice(0, 6);
  const maxRevenue = Math.max(1, ...topClients.map((c) => c.invoiced + c.backlog));

  return (
    <div>
      <PageHeader
        title="Sales Overview"
        subtitle="Clients, projects, revenue & change control"
        actions={
          <>
            <ManagedScope className="max-w-md text-right [&>div:last-child]:justify-end" />
            <DashboardRefresh />
          </>
        }
      />
      <div className="space-y-5 px-4 py-5 md:px-7 md:py-6">
        {clientsQ.isError || clientsQ.isPending ? (
          <QueryState loading={clientsQ.isPending} error={clientsQ.isError} label="your clients" onRetry={() => clientsQ.refetch()} height={240} />
        ) : (
          <>
            {/* KPI row: every tile opens the page behind its figure */}
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
              <Kpi label="Clients" value={totals?.clientCount ?? 0} sub="With active projects" to="/exec/clients" />
              <Kpi label="Projects" value={totals?.projectCount ?? 0} sub="In your book" to="/projects" />
              <Kpi label="Cost Budget" value={fmtMoney(totals?.approvedBudget ?? 0)} sub="WBS cost estimate" to="/exec/clients" />
              <Kpi label="Invoiced" value={fmtMoney(totals?.invoiced ?? 0)} sub="To date · net of tax" to="/exec/clients" />
              <Kpi label="Backlog" value={fmtMoney(totals?.backlog ?? 0)} sub="Unbilled sales orders" to="/exec/backlog" />
              <Kpi label="Open CRs" value={totals?.openCRs ?? 0} sub={`${totals?.pendingCRs ?? 0} pending approval`} to="/change-request-approvals" />
            </div>

            {/* Delivery signals: each opens its delivery view */}
            <DeliverySignalTiles />

            {/* Health distribution + top clients by revenue */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Panel title="Delivery Health" sub="Budget-based across your projects">
                <div className="flex items-center gap-5">
                  <Donut segments={healthSegments} caption="PROJECTS" />
                  <LegendList segments={healthSegments} />
                </div>
              </Panel>
              <Panel
                title="Top Clients by Revenue"
                sub="Invoiced-to-date + open backlog · click a client to open it"
                actions={
                  <Link to="/exec/clients" className="inline-flex items-center gap-1 text-xs font-medium text-text-2 hover:text-text-1">
                    All clients <ArrowUpRight size={12} aria-hidden />
                  </Link>
                }
              >
                {topClients.length === 0 ? (
                  <EmptyState title="No revenue" description="No invoiced or backlog revenue for your clients yet." />
                ) : (
                  <div className="flex flex-col gap-1">
                    {topClients.map((c) => {
                      const rev = c.invoiced + c.backlog;
                      return (
                        <div
                          key={c.id || c.name}
                          className="-mx-2 flex flex-col gap-1 rounded-md px-2 py-1.5 hover:bg-bg-hover"
                          {...(c.id ? rowLink(() => navigate(`/exec/clients/${c.id}`), `Open ${c.name}`) : {})}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="truncate text-text-2">{c.name}</span>
                            <span className="mono-tnum font-semibold text-text-1">{fmtMoney(rev)}</span>
                          </div>
                          <span className="bar split">
                            <span style={{ width: `${(c.invoiced / maxRevenue) * 100}%`, background: "var(--accent)" }} />
                            <span style={{ width: `${(c.backlog / maxRevenue) * 100}%`, background: "var(--violet)" }} />
                          </span>
                          <div className="flex justify-between text-xs text-text-3">
                            <span>invoiced {fmtMoney(c.invoiced)}</span>
                            <span>backlog {fmtMoney(c.backlog)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Panel>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
