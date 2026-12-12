import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { TransactionDetailsModal } from "@/components/project/TransactionDetailsModal";
import { getFinDataQuality } from "@/lib/data-api";
import { cn, fmtMoney } from "@/lib/utils";
import { rowLink } from "@/lib/row-link";
import { DASHBOARD_TABLE_MAX_H } from "../_dashboard-lib";
import { GlLinesModal } from "./GlLinesModal";
import { ExecPageMeta, ExecState, HeroStat, monthKey, monthLabel, useExecFilters, useExecQuery } from "./_exec-lib";

// The clearing balances are all-time: their posting lines are drilled over the longest range the
// GL lines action reads (24 months), not the page's hidden period
const now = new Date();
const CLEARING_RANGE = { from: monthKey(new Date(now.getFullYear(), now.getMonth() - 23, 1)), to: monthKey(now) };

// Each list sends its first rows only: say so when there are more
const shown = (rows: unknown[], count: number) => (rows.length < count ? ` · first ${rows.length} of ${count} shown` : "");

type Check = "clearing" | "untagged" | "plan" | "timesheets";

/** Finance data quality: one tile per check (each opens its list), and the list of offending
 *  records under it. Records drill to the transaction, GL lines, scorecard or timesheet page. */
export function ExecDataQuality() {
  const navigate = useNavigate();
  const { linkTo } = useExecFilters();
  const q = useExecQuery("data-quality", getFinDataQuality);
  const [check, setCheck] = useState<Check>("clearing");
  const [txId, setTxId] = useState<string | null>(null);
  const [glAccount, setGlAccount] = useState<{ id: string; name: string } | null>(null);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="data quality checks" />;
  const d = q.data;
  const tile = (id: Check, node: ReactNode) => (
    <button type="button" onClick={() => setCheck(id)} aria-pressed={check === id} className={cn("rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", check === id && "ring-2 ring-[var(--accent)]")}>
      {node}
    </button>
  );

  return (
    <>
      <ExecPageMeta currency={d.currency} truncated={d.truncated}>
        <span className="text-xs text-text-3">As of {d.asOf} · click a check for its records</span>
      </ExecPageMeta>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {tile("clearing", <HeroStat label="Migration clearing balance" value={fmtMoney(d.clearing.balance)} rag={d.clearing.balance ? "R" : "G"} sub={d.clearing.balance ? "Left on the clearing accounts" : "Fully cleared"} />)}
        {tile("untagged", <HeroStat label="Invoices without a project" value={d.untaggedInvoices.count} rag={d.untaggedInvoices.count ? "A" : "G"} sub={`${fmtMoney(d.untaggedInvoices.total)} gross`} />)}
        {tile("plan", <HeroStat label="Active projects without a plan" value={d.projectsWithoutPlan.count} rag={d.projectsWithoutPlan.count ? "A" : "G"} sub={`of ${d.projectsWithoutPlan.activeCount} active · no WBS estimate or budget`} />)}
        {tile("timesheets", <HeroStat label="Missing timesheets" value={d.missingTimesheets.count} rag={d.missingTimesheets.count ? "A" : "G"} sub={`of ${d.missingTimesheets.headcount} resources · ${monthLabel(d.missingTimesheets.month)}`} />)}
      </div>

      {check === "clearing" && (
        <Panel title="Migration clearing accounts" sub="Should net to zero once the migration is reversed · click an account for its posting lines" flush>
          <table className="table wrap">
            <thead>
              <tr>
                <th>Account</th>
                <th className="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              {d.clearing.accounts.map((a) => (
                <tr key={a.id} {...rowLink(() => setGlAccount(a), `Posting lines for ${a.name}`)}>
                  <td className="strong">{a.name}</td>
                  <td className={cn("num mono-tnum", a.balance && "text-red")}>{fmtMoney(a.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {check === "untagged" && (
        <Panel title="Invoices without a project" sub={`Not billed to a project and no project on any line · intercompany billing is expected here · click to open${shown(d.untaggedInvoices.rows, d.untaggedInvoices.count)}`} flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
          {d.untaggedInvoices.rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-text-3">Every invoice is linked to a project.</div>
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {d.untaggedInvoices.rows.map((i) => (
                  <tr key={i.id} {...rowLink(() => setTxId(i.id), `Open invoice ${i.ref}`)}>
                    <td className="strong">{i.ref}</td>
                    <td className="whitespace-nowrap text-xs">{i.date}</td>
                    <td className="text-xs">{i.customer}</td>
                    <td className="num mono-tnum">{fmtMoney(i.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      {check === "plan" && (
        <Panel title="Active projects without a plan" sub={`No WBS revenue estimate and no cost budget, so revenue vs plan and budget use can't be measured · click for the scorecard${shown(d.projectsWithoutPlan.rows, d.projectsWithoutPlan.count)}`} flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
          {d.projectsWithoutPlan.rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-text-3">Every active project has a plan.</div>
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>PM</th>
                  <th>Start</th>
                </tr>
              </thead>
              <tbody>
                {d.projectsWithoutPlan.rows.map((p) => (
                  <tr key={p.id} {...rowLink(() => navigate(`/scorecard/${p.id}`), `Open ${p.name} scorecard`)}>
                    <td>
                      <div className="strong">{p.name}</div>
                      <div className="text-xs text-text-3">
                        {p.ref} · {p.customer?.name || "—"}
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>
                    <td className="whitespace-nowrap text-xs">{p.startDate || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      {check === "timesheets" && (
        <Panel
          title={`Missing timesheets · ${monthLabel(d.missingTimesheets.month)}`}
          sub={`Resources with no timesheet submitted for the month · click for the compliance page${shown(d.missingTimesheets.rows, d.missingTimesheets.count)}`}
          flush
          maxBodyHeight={DASHBOARD_TABLE_MAX_H}
        >
          {d.missingTimesheets.rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-text-3">Everyone submitted.</div>
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Resource</th>
                  <th>Department</th>
                </tr>
              </thead>
              <tbody>
                {d.missingTimesheets.rows.map((p) => (
                  <tr key={p.id} {...rowLink(() => navigate(linkTo("/exec/timesheets", { from: d.missingTimesheets.month, to: d.missingTimesheets.month })), `Timesheet compliance for ${p.name}`)}>
                    <td className="strong">{p.name}</td>
                    <td className="text-xs">{p.department?.name || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      <TransactionDetailsModal transactionId={txId} onClose={() => setTxId(null)} />
      <GlLinesModal cell={glAccount ? { account: glAccount.id, ...CLEARING_RANGE } : null} title={glAccount?.name ?? ""} onClose={() => setGlAccount(null)} />
    </>
  );
}
