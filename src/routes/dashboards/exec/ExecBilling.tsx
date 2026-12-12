import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { EmptyState } from "@/components/chrome/EmptyState";
import { getFinRevenueBilling, type Rag } from "@/lib/data-api";
import { fmtDate, fmtMoney } from "@/lib/utils";
import { DASHBOARD_TABLE_MAX_H } from "../_dashboard-lib";
import { ComboChart, HBarChart } from "./_exec-charts";
import { ExecPageMeta, ExecState, HeroStat, RagCell, VarianceChip, fmtPct, useExecFilters, useExecQuery } from "./_exec-lib";
import { rowLink } from "@/lib/row-link";

const AGING_RAG: Record<string, Rag | null> = { current: null, d30: "A", d60: "A", d90: "R", d90plus: "R" };
const daysRag = (days: number): Rag => (days >= 60 ? "R" : "A");

/** Revenue recognition (posted income vs phased WBS plan and invoicing), invoiced vs collected per
 *  invoice month, and receivables as of today: aging, overdue invoices and top overdue customers. */
export function ExecBilling() {
  const navigate = useNavigate();
  const { filters, update } = useExecFilters();
  const q = useExecQuery("fin-revenue-billing", getFinRevenueBilling);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="revenue and billing" />;
  const { totals: t, trend, aging, overdueInvoices, topCustomers } = q.data;

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated} period={q.data.period}>
        <span className="text-xs text-text-3">Revenue and invoicing for the period · receivables as of {q.data.asOf}</span>
      </ExecPageMeta>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <HeroStat
          label="Recognised revenue"
          value={fmtMoney(t.revenue)}
          rag={t.revenueRag}
          spark={trend.map((m) => m.revenue)}
          sub={<VarianceChip value={t.revenueVarPct} rag={t.revenueRag} suffix={`of ${fmtMoney(t.plan)} plan`} />}
        />
        <HeroStat label="Invoiced" value={fmtMoney(t.invoiced)} spark={trend.map((m) => m.invoiced)} sub={`${t.invoiceCount} invoice${t.invoiceCount === 1 ? "" : "s"} raised in the period`} />
        <HeroStat
          label="Collected"
          value={fmtPct(t.collectedPct)}
          rag={t.collectedPct == null ? null : t.collectedPct >= 80 ? "G" : t.collectedPct >= 50 ? "A" : "R"}
          sub={`${fmtMoney(t.collected)} of the period's invoices`}
        />
        <HeroStat label="Outstanding" value={fmtMoney(t.outstanding)} sub="All open invoices, today" />
        <HeroStat
          label="Overdue"
          value={fmtMoney(t.overdue)}
          rag={t.overdue > 0 ? "R" : "G"}
          sub={`${t.overdueCount} invoice${t.overdueCount === 1 ? "" : "s"} past due`}
          className="col-span-2 md:col-span-1"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Revenue recognition" sub="Income posted to projects vs phased WBS plan and invoices raised, by month · click a month to focus it">
          <ComboChart
            data={trend}
            height={260}
            bars={[
              { key: "revenue", label: "Recognised", color: "var(--accent)" },
              { key: "invoiced", label: "Invoiced", color: "var(--chart-5)" },
            ]}
            lines={[{ key: "plan", label: "WBS plan", color: "var(--text-3)", dashed: true }]}
            onIndexClick={(i) => trend[i] && update({ from: trend[i].month, to: trend[i].month, preset: undefined })}
          />
        </Panel>
        <Panel title="Invoiced vs collected" sub="By invoice month, including tax: of the invoices raised, the amount since paid or credited">
          <ComboChart
            data={trend}
            height={260}
            bars={[
              { key: "invoicedGross", label: "Invoiced (gross)", color: "var(--chart-5)" },
              { key: "collected", label: "Collected", color: "var(--green)" },
            ]}
            lines={[{ key: "collectedPct", label: "Collected %", color: "var(--amber)", right: true }]}
          />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Receivables aging" sub="Open invoice balances by days past due, today">
          <HBarChart data={aging.map((b) => ({ id: b.key, name: b.label, value: b.amount, rag: AGING_RAG[b.key] }))} labelWidth={110} />
        </Panel>
        <Panel title="Top customers by overdue" sub="Overdue balance on their projects · click to filter the page">
          <HBarChart
            data={topCustomers.map((c) => ({ id: c.id, name: c.name, value: c.overdue, rag: "R" as Rag }))}
            onClick={(d) => update({ customer: d.id, customerName: d.name })}
          />
        </Panel>
      </div>

      <Panel
        title="Overdue invoices"
        sub={
          filters.project
            ? "This project's open invoices past their due date · click a row for the project scorecard"
            : `Most overdue first${overdueInvoices.length >= 100 ? " (top 100)" : ""} · click a row for the project scorecard`
        }
        flush
        maxBodyHeight={DASHBOARD_TABLE_MAX_H}
      >
        {overdueInvoices.length === 0 ? (
          <EmptyState title="No overdue invoices" description="Every open invoice for this selection is within its due date." />
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Project</th>
                <th>Customer</th>
                <th>Invoice date</th>
                <th>Due</th>
                <th className="text-center">Days overdue</th>
                <th className="num">Amount open</th>
              </tr>
            </thead>
            <tbody>
              {overdueInvoices.map((inv) => (
                <tr key={inv.id} {...rowLink(() => navigate(`/scorecard/${inv.project.id}`), `Open ${inv.project.name} scorecard`)}>
                  <td className="strong whitespace-nowrap">{inv.ref}</td>
                  <td style={{ minWidth: 180, maxWidth: 260 }}>
                    <div className="truncate">{inv.project.name}</div>
                    <div className="muted text-xs">{inv.project.ref}</div>
                  </td>
                  <td className="text-xs">{inv.customer?.name || "—"}</td>
                  <td className="whitespace-nowrap mono-tnum text-xs">{fmtDate(inv.date)}</td>
                  <td className="whitespace-nowrap mono-tnum text-xs">{fmtDate(inv.dueDate)}</td>
                  <td className="text-center">
                    <RagCell rag={daysRag(inv.daysOverdue)}>{inv.daysOverdue}</RagCell>
                  </td>
                  <td className="num mono-tnum">{fmtMoney(inv.amountRemaining)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
