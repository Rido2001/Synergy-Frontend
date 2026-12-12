import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Segmented } from "@/components/chrome/Segmented";
import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { TransactionDetailsModal } from "@/components/project/TransactionDetailsModal";
import { getReceivables, type ReceivablesData } from "@/lib/data-api";
import { cn, fmtMoney } from "@/lib/utils";
import { rowLink, rowToggle } from "@/lib/row-link";
import { DASHBOARD_TABLE_MAX_H, REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { ComboChart } from "./_exec-charts";
import { EXEC_THRESHOLDS, ExecPageMeta, ExecState, HeroStat, fmtPct, useCanOpen, useExecFilters, useExecQuery, useInitialView, useToggleSet } from "./_exec-lib";

// Receivables: two tabs over one GET_RECEIVABLES dataset (the user's own book for sales directors
// and account managers). Clients open the client page, invoices the transaction, projects the
// scorecard.

function useReceivables() {
  return useExecQuery("receivables", getReceivables);
}

function Kpis({ d }: { d: ReceivablesData }) {
  const { linkTo } = useExecFilters();
  const t = d.totals;
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
      <HeroStat label="Outstanding" value={fmtMoney(t.outstanding)} sub={`Open invoices less unapplied credits, ${d.asOf}`} />
      <HeroStat label="Overdue" value={fmtMoney(t.overdue)} rag={t.overdue > 0 ? "A" : "G"} sub={`${t.overdueCount} invoice${t.overdueCount === 1 ? "" : "s"} past due`} to={linkTo("/exec/receivables")} />
      <HeroStat label="Over 90 days" value={fmtMoney(t.over90)} rag={t.over90 > 0 ? "R" : "G"} sub={`${t.highRiskCustomers} high-risk client${t.highRiskCustomers === 1 ? "" : "s"}`} to={linkTo("/exec/receivables/collections")} />
      <HeroStat label="DSO" value={t.dso == null ? "—" : `${t.dso} days`} sub="Open AR ÷ billing of the last 3 complete months" to={linkTo("/exec/receivables/collections")} />
      <HeroStat
        label="Collected"
        value={fmtPct(t.invoicedGross ? (t.collected / t.invoicedGross) * 100 : null)}
        sub={`${fmtMoney(t.collected)} of ${t.invoiceCount} invoices raised in the period`}
        className="col-span-2 md:col-span-1"
      />
    </div>
  );
}

// ---- Overdue invoices ---------------------------------------------------------

export function ReceivablesOverdue() {
  const navigate = useNavigate();
  const { linkTo } = useExecFilters();
  const canOpen = useCanOpen();
  const q = useReceivables();
  const [txId, setTxId] = useState<string | null>(null);
  // Invoice list, or grouped by project (`view=project` from the Portfolio Scorecard)
  const initialView = useInitialView("view");
  const [view, setView] = useState<"invoice" | "project">(initialView === "project" ? "project" : "invoice");
  const expanded = useToggleSet();

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="receivables" />;
  const d = q.data;
  // Absent from responses cached before the per-project figures existed
  const byProject = d.overdueProjects ?? [];
  const listCapped = d.overdueInvoices.length < d.totals.overdueCount;

  return (
    <>
      <ExecPageMeta currency={d.currency} truncated={d.truncated}>
        <span className="text-xs text-text-3">As of {d.asOf} · invoices loaded by the data migration included</span>
      </ExecPageMeta>
      <Kpis d={d} />

      <Panel
        title="Overdue invoices"
        sub={
          view === "project"
            ? `${byProject.length} project${byProject.length === 1 ? "" : "s"} with overdue invoices, largest amount first · click a project for its invoices`
            : `${listCapped ? `First ${d.overdueInvoices.length} of ${d.totals.overdueCount}` : `${d.overdueInvoices.length}`} invoice${d.totals.overdueCount === 1 ? "" : "s"}, most overdue first · click an invoice to open it, a client or project to drill into it`
        }
        actions={
          <Segmented
            ariaLabel="Show"
            value={view}
            options={[
              { id: "invoice", label: "Invoices" },
              { id: "project", label: "By project" },
            ]}
            onChange={setView}
          />
        }
        flush
        maxBodyHeight={REPORT_TABLE_MAX_H}
      >
        {view === "project" ? (
          byProject.length === 0 ? (
            <div className="py-10 text-center text-sm text-text-3">Nothing overdue.</div>
          ) : (
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Client</th>
                  <th>PM</th>
                  <th className="num">Invoices</th>
                  <th className="num">Oldest (days)</th>
                  <th className="num">Overdue</th>
                </tr>
              </thead>
              <tbody>
                {byProject.map((p) => {
                  const open = expanded.isOpen(p.project.id);
                  const invoices = open ? d.overdueInvoices.filter((inv) => inv.project.id === p.project.id) : [];
                  return (
                    <Fragment key={p.project.id}>
                      <tr {...rowToggle(() => expanded.toggle(p.project.id), open)}>
                        <td style={{ minWidth: 200 }}>
                          <div className="flex items-start gap-1.5">
                            {open ? <ChevronDown size={14} className="mt-0.5 shrink-0" /> : <ChevronRight size={14} className="mt-0.5 shrink-0" />}
                            <div>
                              <button
                                type="button"
                                className="strong text-left hover:underline"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/scorecard/${p.project.id}`);
                                }}
                              >
                                {p.project.name}
                              </button>
                              <span className="block text-xs text-text-3">{p.project.ref}</span>
                            </div>
                          </div>
                        </td>
                        <td className="text-xs">{p.customer?.name || "—"}</td>
                        <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>
                        <td className="num mono-tnum">{p.overdueCount}</td>
                        <td className={cn("num mono-tnum", p.maxDaysOverdue >= EXEC_THRESHOLDS.invoiceDays.red ? "text-red" : "text-amber")}>{p.maxDaysOverdue}</td>
                        <td className="num mono-tnum strong">{fmtMoney(p.overdue)}</td>
                      </tr>
                      {invoices.map((inv) => (
                        <tr key={inv.id} className="bg-bg-subtle" {...rowLink(() => setTxId(inv.id), `Open invoice ${inv.ref}`)}>
                          <td className="pl-8 text-xs">
                            <span className="strong">{inv.ref}</span> · issued {inv.date}
                          </td>
                          <td className="text-xs" colSpan={2}>
                            Due {inv.dueDate}
                          </td>
                          <td />
                          <td className={cn("num mono-tnum", inv.daysOverdue >= EXEC_THRESHOLDS.invoiceDays.red ? "text-red" : "text-amber")}>{inv.daysOverdue}</td>
                          <td className="num mono-tnum">{fmtMoney(inv.amountRemaining)}</td>
                        </tr>
                      ))}
                      {open && invoices.length < p.overdueCount && (
                        <tr className="bg-bg-subtle">
                          <td colSpan={6} className="pl-8 text-xs text-text-3">
                            {invoices.length} of {p.overdueCount} invoices listed (the invoice list is capped) · open the project scorecard for all of them
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )
        ) : d.overdueInvoices.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">Nothing overdue.</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Issued</th>
                <th>Due</th>
                <th className="num">Days overdue</th>
                <th>Client</th>
                <th>Project</th>
                <th>PM</th>
                <th className="num">Open amount</th>
              </tr>
            </thead>
            <tbody>
              {d.overdueInvoices.map((inv) => (
                <tr key={inv.id} {...rowLink(() => setTxId(inv.id), `Open invoice ${inv.ref}`)}>
                  <td className="strong whitespace-nowrap">{inv.ref}</td>
                  <td className="whitespace-nowrap text-xs">{inv.date}</td>
                  <td className="whitespace-nowrap text-xs">{inv.dueDate}</td>
                  <td className={cn("num mono-tnum", inv.daysOverdue >= EXEC_THRESHOLDS.invoiceDays.red ? "text-red" : "text-amber")}>{inv.daysOverdue}</td>
                  <td className="text-xs">
                    {inv.customer?.id && canOpen("exec-clients") ? (
                      <button
                        type="button"
                        className="text-left hover:underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(linkTo(`/exec/clients/${inv.customer.id}`));
                        }}
                      >
                        {inv.customer.name}
                      </button>
                    ) : (
                      inv.customer?.name || "—"
                    )}
                  </td>
                  <td className="text-xs">
                    <button
                      type="button"
                      className="text-left hover:underline"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/scorecard/${inv.project.id}`);
                      }}
                    >
                      {inv.project.name}
                      <span className="block text-text-3">{inv.project.ref}</span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap text-xs">{inv.projectManager?.name || "—"}</td>
                  <td className="num mono-tnum">{fmtMoney(inv.amountRemaining)}</td>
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

// ---- Collections & DSO --------------------------------------------------------

export function ReceivablesCollections() {
  const navigate = useNavigate();
  const { linkTo } = useExecFilters();
  const canOpen = useCanOpen();
  const q = useReceivables();

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="collections" />;
  const d = q.data;

  return (
    <>
      <ExecPageMeta currency={d.currency} truncated={d.truncated}>
        <span className="text-xs text-text-3">
          Collected = invoices raised that month since paid or credited · high-risk = over {fmtMoney(d.riskAmount)} more than 90 days overdue
        </span>
      </ExecPageMeta>
      <Kpis d={d} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Invoiced vs collected" sub="Gross invoices by invoice month, with the share since collected">
          <ComboChart
            data={d.monthly}
            height={260}
            bars={[
              { key: "invoicedGross", label: "Invoiced (gross)", color: "var(--accent)" },
              { key: "collected", label: "Collected", color: "var(--green)" },
            ]}
            lines={[{ key: "collectedPct", label: "Collected %", color: "var(--text-3)", right: true }]}
          />
        </Panel>
        <Panel title="Aging" sub="Open AR by days overdue, today" flush>
          <table className="table static">
            <tbody>
              {d.aging.map((b) => (
                <tr key={b.key}>
                  <td className="strong">{b.label}</td>
                  <td className={cn("num mono-tnum", b.key === "d90plus" && b.amount > 0 && "text-red")}>{fmtMoney(b.amount)}</td>
                  <td className="num mono-tnum text-text-3">{fmtPct(d.totals.outstanding ? (b.amount / d.totals.outstanding) * 100 : null)}</td>
                </tr>
              ))}
              {!!d.unappliedCredits && (
                <tr>
                  <td className="strong">Unapplied credits</td>
                  <td className="num mono-tnum">{fmtMoney(-d.unappliedCredits)}</td>
                  <td className="num mono-tnum text-text-3" />
                </tr>
              )}
              <tr className="bg-bg-subtle">
                <td className="strong">Outstanding</td>
                <td className="num mono-tnum strong">{fmtMoney(d.totals.outstanding)}</td>
                <td className="num mono-tnum text-text-3" />
              </tr>
            </tbody>
          </table>
        </Panel>
      </div>

      <Panel title="Receivables by client" sub="Most over 90 days first · click a client for its invoices and projects" flush maxBodyHeight={DASHBOARD_TABLE_MAX_H}>
        {d.customers.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">No open receivables.</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Client</th>
                {d.aging.map((b) => (
                  <th key={b.key} className="num whitespace-nowrap">
                    {b.label}
                  </th>
                ))}
                <th className="num">Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {d.customers.map((c) => (
                <tr key={c.id || c.name} {...(c.id && canOpen("exec-clients") ? rowLink(() => navigate(linkTo(`/exec/clients/${c.id}/invoices`)), `Open ${c.name}`) : {})}>
                  <td style={{ minWidth: 180 }}>
                    <span className="strong">{c.name}</span>
                    {c.highRisk && (
                      <span className="ml-2 rounded px-1.5 py-px text-xs" style={{ background: "var(--red-soft)", color: "var(--red)" }}>
                        High risk
                      </span>
                    )}
                  </td>
                  {c.aging.map((v, i) => (
                    <td key={i} className={cn("num mono-tnum", i === c.aging.length - 1 && v > 0 && "text-red")}>
                      {v ? fmtMoney(v) : "—"}
                    </td>
                  ))}
                  <td className="num mono-tnum strong">{fmtMoney(c.outstanding)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
