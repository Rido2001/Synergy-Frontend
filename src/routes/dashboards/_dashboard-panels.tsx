// Shared data-driven panels for the role dashboards: closure queues (PM / PMO) and the
// risk & issue KPIs + tables (every role). Each panel owns its dashboard_utils query.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Kpi } from "@/components/data-display/Kpi";
import { Panel } from "@/components/data-display/Panel";
import { Tag, type TagColor } from "@/components/data-display/Tag";
import { EmptyState } from "@/components/chrome/EmptyState";
import { QueryState } from "@/components/chrome/QueryState";
import { rowLink } from "@/lib/row-link";
import {
  getDelivery,
  getDashboardClosureQueues,
  getDashboardRisksIssues,
  type ClosureQueueRow,
  type DashboardRiskRow,
  type DashboardIssueRow,
} from "@/lib/data-api";
import { useRiskIssueAccess } from "@/hooks/useRiskIssueAccess";
import { fmtDate } from "@/lib/utils";
import { scoreBand, severityTone, riskStatusTone } from "@/lib/risk-issue";
import { RiskDrawer } from "@/components/risks/RiskDrawer";
import { IssueDrawer } from "@/components/risks/IssueDrawer";
import {
  ProjectStatusTag,
  BreakdownBars,
  Donut,
  LegendList,
  DASHBOARD_TABLE_MAX_H,
  OverdueText,
  useBundleReady,
  type BreakdownItem,
  type DonutSegment,
} from "./_dashboard-lib";

// ---- Delivery signals (GET_DELIVERY) -------------------------------------------

/** Delivery tiles for the Sales Director and Account Manager homes: delayed projects, late
 *  milestones, no recent progress and escalations for the user's own book (scoped and cached
 *  server-side). Each tile opens its delivery view. Waits for the dashboard bundle when inside one. */
export function DeliverySignalTiles() {
  const { data } = useQuery({ queryKey: ["dashboard-delivery"], queryFn: () => getDelivery({}), enabled: useBundleReady() });
  const signals = data?.signals;
  if (!signals) return null;
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      <Kpi label="Delayed" value={signals.delayed} rag={signals.delayed ? "A" : null} sub={`of ${signals.active} active projects`} to="/exec/delivery/delays" />
      <Kpi label="Late milestones" value={signals.lateMilestones} rag={signals.lateMilestones ? "A" : null} sub="Open and behind plan" to="/exec/delivery/milestones" />
      <Kpi label="No recent progress" value={signals.stale} rag={signals.stale ? "A" : null} sub={`${data.staleDays}+ days without activity`} to="/exec/delivery/stale" />
      <Kpi label="Escalations" value={signals.escalatedIssues} rag={signals.escalatedIssues ? "R" : null} sub="Escalated open issues" to="/exec/escalations" />
    </div>
  );
}

// ---- Closure queues (GET_DASHBOARD_CLOSURE_QUEUES) ----------------------------

const REQUEST_LABEL: Record<string, string> = {
  closure: "Closure",
  conditional: "Conditional Closure",
  extension: "Extension",
};

/** Closure queue KPIs + one table per state: Pending PMO Approval - Closure, Pending PMO Approval -
 *  Conditional Closure and Conditionally Closed (plus PMO Rejected for PMs). Rows are role-scoped server-side
 *  — a PM sees only their own projects, PMO sees all. */
export function ClosureQueuePanels({ showPm = false, showRejected = false }: { showPm?: boolean; showRejected?: boolean }) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["dashboard-closure-queues"],
    queryFn: getDashboardClosureQueues,
    enabled: useBundleReady(),
  });

  if (isError || isPending || !data) {
    return (
      <Panel title="Project Closure" sub="Approval queues">
        <QueryState bare loading={isPending} error={isError} label="closure queues" onRetry={() => refetch()} />
      </Panel>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Pending PMO Approval - Closure" value={data.counts.pendingPmo} sub="Closure requests" />
        <Kpi label="Pending PMO Approval - Conditional Closure" value={data.counts.pendingConditional} sub="Conditional / extension requests" />
        <Kpi label="Conditionally Closed" value={data.counts.conditionallyClosed} sub="In grace period" />
        <Kpi
          label="Expiring Soon"
          value={data.counts.expiringSoon}
          sub={`Grace period ≤ ${data.actionWindowDays} days`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ClosureQueueTable
          title="Pending PMO Approval - Closure"
          emptyLabel="No closure requests awaiting PMO"
          rows={data.pendingPmo}
          showPm={showPm}
        />
        <ClosureQueueTable
          title="Pending PMO Approval - Conditional Closure"
          emptyLabel="No conditional closure requests awaiting PMO"
          rows={data.pendingConditional}
          showPm={showPm}
        />
      </div>

      <ConditionallyClosedTable rows={data.conditionallyClosed} showPm={showPm} actionWindowDays={data.actionWindowDays} />

      {showRejected && (
        <ClosureQueueTable
          title="PMO Rejected"
          emptyLabel="No rejected closure requests"
          rows={data.pmoRejected}
          showPm={showPm}
          showRemarks
        />
      )}
    </>
  );
}

function ClosureQueueTable({
  title,
  emptyLabel,
  rows,
  showPm,
  showRemarks = false,
}: {
  title: string;
  emptyLabel: string;
  rows: ClosureQueueRow[];
  showPm: boolean;
  showRemarks?: boolean;
}) {
  const navigate = useNavigate();
  return (
    <Panel
      title={title}
      sub={`${rows.length} project${rows.length === 1 ? "" : "s"} · oldest first`}
      flush
      scrollable
      maxBodyHeight={DASHBOARD_TABLE_MAX_H}
    >
      {rows.length === 0 ? (
        <EmptyState title={emptyLabel} />
      ) : (
        <table className="table wrap">
          <thead>
            <tr>
              <th>Project</th>
              {showPm && <th>PM</th>}
              <th>Customer</th>
              <th>Request</th>
              <th>Submitted</th>
              {showRemarks && <th>PMO Remarks</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} {...rowLink(() => navigate(`/projects/${p.id}`), `Open ${p.name}`)}>
                <td style={{ maxWidth: 200 }}>
                  <div className="strong">{p.name}</div>
                  <div className="muted text-xs">{p.ref}</div>
                </td>
                {showPm && <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>}
                <td style={{ maxWidth: 150 }}>{p.customer?.name || "—"}</td>
                <td className="whitespace-nowrap">
                  {REQUEST_LABEL[p.request] ?? "—"}
                  {p.months > 0 && p.request !== "closure" && <span className="muted text-xs"> · {p.months} mo</span>}
                </td>
                <td className="whitespace-nowrap">
                  <div>{fmtDate(p.submittedOn)}</div>
                  <div className="muted text-xs">{p.submittedBy?.name || ""}</div>
                </td>
                {showRemarks && <td style={{ maxWidth: 220 }} className="muted text-xs">{p.pmoRemarks || "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function ConditionallyClosedTable({
  rows,
  showPm,
  actionWindowDays,
}: {
  rows: ClosureQueueRow[];
  showPm: boolean;
  actionWindowDays: number;
}) {
  const navigate = useNavigate();
  return (
    <Panel
      title="Conditionally Closed"
      sub={`${rows.length} project${rows.length === 1 ? "" : "s"} · nearest expiry first`}
      flush
      scrollable
      maxBodyHeight={DASHBOARD_TABLE_MAX_H}
    >
      {rows.length === 0 ? (
        <EmptyState title="No conditionally closed projects" />
      ) : (
        <table className="table wrap">
          <thead>
            <tr>
              <th>Project</th>
              {showPm && <th>PM</th>}
              <th>Customer</th>
              <th>Status</th>
              <th>Closed On</th>
              <th>Expiry</th>
              <th className="num">Days Left</th>
              <th className="num">Extensions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const urgent = p.daysToExpiry != null && p.daysToExpiry <= actionWindowDays;
              return (
                <tr key={p.id} {...rowLink(() => navigate(`/projects/${p.id}`), `Open ${p.name}`)}>
                  <td style={{ maxWidth: 200 }}>
                    <div className="strong">{p.name}</div>
                    <div className="muted text-xs">{p.ref}</div>
                  </td>
                  {showPm && <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>}
                  <td style={{ maxWidth: 150 }}>{p.customer?.name || "—"}</td>
                  <td>{p.status?.name ? <ProjectStatusTag status={p.status.name} /> : "—"}</td>
                  <td className="whitespace-nowrap">{fmtDate(p.conditionallyClosedOn)}</td>
                  <td className="whitespace-nowrap">{fmtDate(p.expiry)}</td>
                  <td className="num mono-tnum">
                    <OverdueText overdue={urgent} label="expiring soon">
                      {p.daysToExpiry != null ? (p.daysToExpiry < 0 ? "Expired" : `${p.daysToExpiry}d`) : "—"}
                    </OverdueText>
                  </td>
                  <td className="num mono-tnum">{p.extensionCount}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

// ---- Risks & issues (GET_DASHBOARD_RISKS_ISSUES) ------------------------------

/** Risk & issue KPIs, status/severity charts and the open risk / issue tables. Role-scoped
 *  server-side — a Project Resource sees only the items they raised or own. */
export function RiskIssuePanels({ subtitle = "In your scope" }: { subtitle?: string }) {
  const qc = useQueryClient();
  const { editMode } = useRiskIssueAccess();
  const [selectedRisk, setSelectedRisk] = useState<DashboardRiskRow | null>(null);
  const [selectedIssue, setSelectedIssue] = useState<DashboardIssueRow | null>(null);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["dashboard-risks-issues"],
    queryFn: getDashboardRisksIssues,
    enabled: useBundleReady(),
  });

  if (isError || isPending || !data) {
    return (
      <Panel title="Risks & Issues" sub={subtitle}>
        <QueryState bare loading={isPending} error={isError} label="risks and issues" onRetry={() => refetch()} />
      </Panel>
    );
  }

  const { risks, issues } = data;

  const riskSegments: DonutSegment[] = [
    { label: "Open", value: risks.open, color: "var(--red)" },
    { label: "Monitoring", value: risks.monitoring, color: "var(--amber)" },
    { label: "Occurred", value: risks.occurred, color: "var(--blue)" },
    { label: "Closed", value: risks.closed, color: "var(--green)" },
  ];
  const openIssueCount = issues.open + issues.inProgress;
  const severityItems: BreakdownItem[] = [
    { label: "Critical", value: issues.bySeverity.Critical, color: "red" },
    { label: "High", value: issues.bySeverity.High, color: "amber" },
    { label: "Medium", value: issues.bySeverity.Medium, color: "accent" },
    { label: "Low", value: issues.bySeverity.Low, color: "green" },
  ];

  const refresh = () => qc.invalidateQueries({ queryKey: ["dashboard-risks-issues"] });

  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Open Risks" value={risks.open + risks.monitoring} sub={`${risks.monitoring} monitoring`} />
        <Kpi label="High Exposure" value={risks.highExposure} sub="Score ≥ 15" />
        <Kpi label="Open Issues" value={openIssueCount} sub={`${issues.inProgress} in progress`} />
        <Kpi label="Critical / Overdue" value={`${issues.critical} / ${issues.overdue}`} sub="Open issues" />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Panel title="Risks by Status" sub={`${risks.total} risk${risks.total === 1 ? "" : "s"} · ${subtitle.toLowerCase()}`}>
          <div className="flex items-center gap-5">
            <Donut segments={riskSegments} caption="RISKS" />
            <LegendList segments={riskSegments} />
          </div>
        </Panel>
        <Panel title="Open Issues by Severity" sub="Open & in progress">
          <BreakdownBars items={severityItems} total={openIssueCount} />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel
          title="Open Risks"
          sub={`${risks.rows.length} open · highest score first`}
          actions={
            <Link to="/risks" className="text-xs font-medium text-primary hover:underline">
              View all
            </Link>
          }
          flush
          scrollable
          maxBodyHeight={DASHBOARD_TABLE_MAX_H}
        >
          {risks.rows.length === 0 ? (
            <EmptyState title="No open risks" description="Nothing to action in your scope." />
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Risk ID</th>
                  <th>Project</th>
                  <th>Status</th>
                  <th className="num">Score</th>
                  <th>Owner</th>
                </tr>
              </thead>
              <tbody>
                {risks.rows.map((r) => {
                  const band = scoreBand(r.score);
                  return (
                    <tr key={r.id} {...rowLink(() => setSelectedRisk(r), `Open risk ${r.ref || ""}`)}>
                      <td className="strong mono-tnum">{r.ref || "—"}</td>
                      <td style={{ maxWidth: 180 }}>{r.project?.name || "—"}</td>
                      <td>{r.status?.name ? <Tag color={riskStatusTone(r.status.name) as TagColor}>{r.status.name}</Tag> : "—"}</td>
                      <td className="num">
                        <Tag color={band.tone}>{r.score}</Tag>
                      </td>
                      <td className="muted">{r.personAccountable?.name || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel
          title="Open Issues"
          sub={`${issues.rows.length} open · most severe first`}
          actions={
            <Link to="/issues" className="text-xs font-medium text-primary hover:underline">
              View all
            </Link>
          }
          flush
          scrollable
          maxBodyHeight={DASHBOARD_TABLE_MAX_H}
        >
          {issues.rows.length === 0 ? (
            <EmptyState title="No open issues" description="Nothing to resolve in your scope." />
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Issue ID</th>
                  <th>Project</th>
                  <th>Severity</th>
                  <th>Target</th>
                  <th>Owner</th>
                </tr>
              </thead>
              <tbody>
                {issues.rows.map((i) => (
                  <tr key={i.id} {...rowLink(() => setSelectedIssue(i), `Open issue ${i.ref || ""}`)}>
                    <td className="strong mono-tnum">{i.ref || "—"}</td>
                    <td style={{ maxWidth: 180 }}>{i.project?.name || "—"}</td>
                    <td>{i.severity?.name ? <Tag color={severityTone(i.severity.name) as TagColor}>{i.severity.name}</Tag> : "—"}</td>
                    <td className="whitespace-nowrap">
                      <OverdueText overdue={!!i.overdue}>{fmtDate(i.resolutionTargetDate)}</OverdueText>
                    </td>
                    <td className="muted">{i.assignedTo?.name || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      {selectedRisk && (
        <RiskDrawer
          risk={selectedRisk}
          open
          readOnly={editMode(selectedRisk.personAccountable?.id, selectedRisk.access, selectedRisk.raisedBy?.id) === "none"}
          ownerOnly={editMode(selectedRisk.personAccountable?.id, selectedRisk.access, selectedRisk.raisedBy?.id) === "owner"}
          onClose={() => setSelectedRisk(null)}
          onSaved={refresh}
        />
      )}
      {selectedIssue && (
        <IssueDrawer
          issue={selectedIssue}
          open
          readOnly={editMode(selectedIssue.assignedTo?.id, selectedIssue.access, selectedIssue.raisedBy?.id) === "none"}
          ownerOnly={editMode(selectedIssue.assignedTo?.id, selectedIssue.access, selectedIssue.raisedBy?.id) === "owner"}
          onClose={() => setSelectedIssue(null)}
          onSaved={refresh}
        />
      )}
    </>
  );
}
