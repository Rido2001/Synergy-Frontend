import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Panel } from "@/components/data-display/Panel";
import { Tag, type TagColor } from "@/components/data-display/Tag";
import { EmptyState } from "@/components/chrome/EmptyState";
import { QueryState } from "@/components/chrome/QueryState";
import { rowLink } from "@/lib/row-link";
import { usePermission } from "@/context/UserContext";
import {
  getAccountManagerOverdueInvoices,
  getDashboardApprovals,
  type ChangeRequestRow,
} from "@/lib/data-api";
import { fmtMoney, fmtDate, formatAmount } from "@/lib/utils";
import { crSnippet, crStatusTone } from "@/lib/change-request-ui";
import { ChangeRequestDrawer } from "@/components/changes/ChangeRequestDrawer";
import { ProjectsPortfolio } from "./ProjectsPortfolio";
import { DeliverySignalTiles } from "./_dashboard-panels";
import { DASHBOARD_TABLE_MAX_H, OverdueText, useBundleReady } from "./_dashboard-lib";

/** Account Manager dashboard — the Project Manager portfolio view (server-scoped to the AM's
 *  accounts) with the delivery signal tiles, plus two AM-specific panels: overdue invoices and
 *  change requests pending approval. */
export function AccountManagerDashboard() {
  return (
    <ProjectsPortfolio
      title="My Accounts"
      subtitle="Projects for your accounts"
      projectsKpiLabel="My Accounts"
      showPm={false}
      showRegisters
      extraSections={{ amInvoices: ["am-overdue-invoices"] }}
      extraTiles={<DeliverySignalTiles />}
      extraPanels={<AccountManagerExtras />}
    />
  );
}

function AccountManagerExtras() {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <OverdueInvoicesPanel />
      <PendingChangeRequestsPanel />
    </div>
  );
}

function OverdueInvoicesPanel() {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["am-overdue-invoices"],
    queryFn: getAccountManagerOverdueInvoices,
    enabled: useBundleReady(),
  });
  const rows = data?.rows ?? [];

  return (
    <Panel
      title="Overdue Invoices"
      sub={
        data
          ? `${data.count} overdue · ${fmtMoney(data.totalRemaining)}${data.currency ? ` ${data.currency}` : ""} outstanding`
          : "Open invoices past their due date"
      }
      actions={
        <Link to="/exec/clients" className="text-xs font-medium text-primary hover:underline">
          By client
        </Link>
      }
      flush
      scrollable
      maxBodyHeight={DASHBOARD_TABLE_MAX_H}
    >
      {isError || isPending ? (
        <QueryState bare loading={isPending} error={isError} label="overdue invoices" onRetry={() => refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing overdue" description="No open invoices past their due date in your accounts." />
      ) : (
        <table className="table wrap static">
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Customer</th>
              <th>Due</th>
              <th className="num">Overdue</th>
              <th className="num">Remaining</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 8).map((r) => (
              <tr key={r.id}>
                <td className="strong mono-tnum">{r.ref || "—"}</td>
                <td style={{ maxWidth: 160 }}>{r.customer || "—"}</td>
                <td className="whitespace-nowrap">{fmtDate(r.dueDate)}</td>
                <td className="num mono-tnum">
                  <OverdueText overdue>{r.daysOverdue}d</OverdueText>
                </td>
                <td className="num mono-tnum whitespace-nowrap">
                  {formatAmount(r.amountRemaining)} {r.currency}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function PendingChangeRequestsPanel() {
  const qc = useQueryClient();
  const canApprove = usePermission("changes:approve");
  const [selected, setSelected] = useState<ChangeRequestRow | null>(null);

  const ready = useBundleReady();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["dashboard-approvals"],
    queryFn: getDashboardApprovals,
    enabled: canApprove && ready,
  });
  const rows = data?.changeRequests.rows ?? [];
  const total = data?.changeRequests.count ?? 0;

  // Only approvers see the pending-CR panel.
  if (!canApprove) return null;

  return (
    <>
      <Panel
        title="Change Requests Pending Approval"
        sub={data ? `${total} awaiting decision` : "Submitted change requests awaiting review"}
        actions={
          <Link to="/change-request-approvals" className="text-xs font-medium text-primary hover:underline">
            View all
          </Link>
        }
        flush
        scrollable
        maxBodyHeight={DASHBOARD_TABLE_MAX_H}
      >
        {isError || isPending ? (
          <QueryState bare loading={isPending} error={isError} label="change requests" onRetry={() => refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Nothing pending" description="No change requests awaiting your decision." />
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>CR #</th>
                <th>Title</th>
                <th>Project</th>
                <th>Raised</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 8).map((r) => (
                <tr key={r.id} {...rowLink(() => setSelected(r), `Open change request ${r.reference || ""}`)}>
                  <td className="strong mono-tnum">{r.reference || "—"}</td>
                  <td style={{ maxWidth: 160 }}>{crSnippet(r.title, 40)}</td>
                  <td style={{ maxWidth: 150 }}>{r.project || "—"}</td>
                  <td className="muted whitespace-nowrap">{r.date || "—"}</td>
                  <td>{r.status ? <Tag color={crStatusTone(r.status) as TagColor}>{r.status}</Tag> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {selected && (
        <ChangeRequestDrawer
          row={selected}
          open
          onClose={() => setSelected(null)}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ["dashboard-approvals"] });
            setSelected(null);
          }}
        />
      )}
    </>
  );
}
