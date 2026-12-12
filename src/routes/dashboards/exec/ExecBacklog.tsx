import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { TransactionDetailsModal } from "@/components/project/TransactionDetailsModal";
import { getBacklog } from "@/lib/data-api";
import { fmtMoney } from "@/lib/utils";
import { rowLink } from "@/lib/row-link";
import { REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { HBarChart } from "./_exec-charts";
import { ExecNotice, ExecPageMeta, ExecState, HeroStat, fmtPct, monthLabel, useExecFilters, useExecQuery } from "./_exec-lib";

/** Backlog: unbilled sales orders on the awarded projects in scope, by client (opens the client
 *  page) and by order (opens the sales order), with coverage of the revenue budget still to come. */
export function ExecBacklog() {
  const navigate = useNavigate();
  const { linkTo } = useExecFilters();
  const q = useExecQuery("backlog", getBacklog);
  const [txId, setTxId] = useState<string | null>(null);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="backlog" />;
  const d = q.data;
  const openClient = (c: { id: string }) => c.id && navigate(linkTo(`/exec/clients/${c.id}`));

  return (
    <>
      <ExecPageMeta currency={d.currency} truncated={d.truncated}>
        <ExecNotice tone="slate">Pipeline isn't tracked in NetSuite yet (no opportunities or estimates) · its source is to be confirmed</ExecNotice>
      </ExecPageMeta>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <HeroStat label="Backlog" value={fmtMoney(d.totals.backlog)} sub={`As of ${d.asOf}`} />
        <HeroStat label="Open sales orders" value={d.totals.orders} sub={`${d.totals.clients} client${d.totals.clients === 1 ? "" : "s"}`} />
        {d.coverage ? (
          <>
            <HeroStat label="Revenue budget to come" value={fmtMoney(d.coverage.remainingBudget)} sub={`${monthLabel(d.coverage.from)} – ${monthLabel(d.coverage.to)}`} />
            <HeroStat
              label="Budget coverage"
              value={fmtPct(d.coverage.coveragePct)}
              rag={d.coverage.coveragePct != null && d.coverage.coveragePct < 100 ? "A" : "G"}
              sub={`Backlog ÷ ${d.coverage.fiscalYear} budget to come`}
            />
          </>
        ) : (
          <HeroStat label="Budget coverage" value="—" sub="Company budget coverage shows for org-wide users" className="col-span-2" />
        )}
      </div>

      <Panel title="Backlog by client" sub="Largest 12 · click a client to open it">
        <HBarChart data={d.clients.slice(0, 12).map((c) => ({ id: c.id, name: c.name, value: c.backlog }))} onClick={openClient} labelWidth={200} />
      </Panel>

      <Panel title="Open sales orders" sub={`Unbilled value, largest first · click an order to open it${d.orders.length < d.totals.orders ? ` · first ${d.orders.length} shown` : ""}`} flush maxBodyHeight={REPORT_TABLE_MAX_H}>
        {d.orders.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">No unbilled sales orders.</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Sales order</th>
                <th>Date</th>
                <th>Client</th>
                <th>Project</th>
                <th>Project end</th>
                <th className="num">Order value</th>
                <th className="num">Unbilled</th>
              </tr>
            </thead>
            <tbody>
              {d.orders.map((o) => (
                <tr key={o.id} {...rowLink(() => setTxId(o.id), `Open sales order ${o.ref}`)}>
                  <td className="strong whitespace-nowrap">{o.ref}</td>
                  <td className="whitespace-nowrap text-xs">{o.date}</td>
                  <td className="text-xs">{o.customer.name}</td>
                  <td className="text-xs">
                    <button
                      type="button"
                      className="text-left hover:underline"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/scorecard/${o.project.id}`);
                      }}
                    >
                      {o.project.name}
                      <span className="block text-text-3">{o.project.ref}</span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap text-xs">{o.project.endDate || "—"}</td>
                  <td className="num mono-tnum">{fmtMoney(o.total)}</td>
                  <td className="num mono-tnum strong">{fmtMoney(o.backlog)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <TransactionDetailsModal transactionId={txId} onClose={() => setTxId(null)} />
    </>
  );
}
