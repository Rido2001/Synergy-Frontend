import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { Segmented } from "@/components/chrome/Segmented";
import { getFinProjectHealth } from "@/lib/data-api";
import { cn, fmtDate, fmtMoney } from "@/lib/utils";
import { rowLink } from "@/lib/row-link";
import { REPORT_TABLE_MAX_H } from "../_dashboard-lib";
import { HBarChart } from "./_exec-charts";
import { ExecPageMeta, ExecState, HeroStat, fmtPct, useExecQuery } from "./_exec-lib";

type Show = "over" | "under" | "all";

/** Project Financial Health › Billing position: invoiced to date against revenue earned by reported
 *  progress (WBS revenue estimate × % complete). Same dataset as the Projects tab. */
export function ExecProjectWip() {
  const navigate = useNavigate();
  const q = useExecQuery("fin-project-health", getFinProjectHealth);
  const [show, setShow] = useState<Show>("all");

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="billing position" />;
  const estimated = q.data.projects.filter((p) => p.revenuePlanTotal > 0);
  // Projects started before go-live have no gap (null): their invoices paid before go-live aren't in NetSuite
  const all = estimated.flatMap((p) => (p.billingGap == null ? [] : [{ ...p, billingGap: p.billingGap }]));
  const preGoLive = estimated.length - all.length;
  const over = all.filter((p) => p.billingGap > 0);
  const under = all.filter((p) => p.billingGap < 0);
  const sum = (rows: typeof all) => rows.reduce((n, p) => n + p.billingGap, 0);
  const rows = (show === "over" ? over : show === "under" ? under : all).slice().sort((a, b) => Math.abs(b.billingGap) - Math.abs(a.billingGap));
  const open = (p: { id: string }) => p.id && navigate(`/scorecard/${p.id}`);

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated}>
        <span className="text-xs text-text-3">
          Earned = WBS revenue estimate × reported % complete · invoiced net of tax, to date · projects without a WBS revenue estimate are left out
          {q.data.goLive
            ? ` · so are projects started before go-live (${fmtDate(q.data.goLive)}): only their unpaid invoices were migrated, so invoices paid before go-live are missing from invoiced`
            : " · no go-live date is set on the deployment, so projects started before go-live may read wrongly"}
        </span>
      </ExecPageMeta>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        <HeroStat label="Billed ahead of progress" value={fmtMoney(sum(over))} rag={over.length ? "A" : undefined} sub={`${over.length} project${over.length === 1 ? "" : "s"} over-billed`} />
        <HeroStat label="Earned, not billed" value={fmtMoney(-sum(under))} rag={under.length ? "A" : undefined} sub={`${under.length} project${under.length === 1 ? "" : "s"} under-billed`} />
        <HeroStat
          label="Projects measured"
          value={all.length}
          sub={`of ${q.data.projects.length} in the period${preGoLive ? ` · ${preGoLive} started before go-live` : ""}`}
          className="col-span-2 md:col-span-1"
        />
      </div>

      <Panel title="Largest gaps" sub="Invoiced less earned · over-billed to the right · click for the scorecard">
        <HBarChart
          data={rows.slice(0, 15).map((p) => ({ id: p.id, name: p.name, value: p.billingGap, rag: p.billingGap > 0 ? "A" : "R" }))}
          onClick={open}
          labelWidth={200}
        />
      </Panel>

      <Panel
        title="Billing position"
        sub="Largest gap first"
        actions={
          <Segmented
            ariaLabel="Show"
            value={show}
            options={[
              { id: "all", label: `All (${all.length})` },
              { id: "over", label: `Over-billed (${over.length})` },
              { id: "under", label: `Under-billed (${under.length})` },
            ]}
            onChange={setShow}
          />
        }
        flush
        maxBodyHeight={REPORT_TABLE_MAX_H}
      >
        {rows.length === 0 ? (
          <div className="py-10 text-center text-sm text-text-3">No projects to show.</div>
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Project</th>
                <th className="num">Revenue estimate</th>
                <th className="num">Complete</th>
                <th className="num">Earned</th>
                <th className="num">Invoiced</th>
                <th className="num">Gap</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} {...rowLink(() => open(p), `Open ${p.name} scorecard`)}>
                  <td style={{ minWidth: 200 }}>
                    <div className="strong">{p.name}</div>
                    <div className="text-xs text-text-3">
                      {p.ref} · {p.customer?.name || "—"}
                    </div>
                  </td>
                  <td className="num mono-tnum">{fmtMoney(p.revenuePlanTotal)}</td>
                  <td className="num mono-tnum">{fmtPct(p.percentComplete)}</td>
                  <td className="num mono-tnum">{fmtMoney(p.earnedByProgress)}</td>
                  <td className="num mono-tnum">{fmtMoney(p.invoiced)}</td>
                  <td className={cn("num mono-tnum strong", p.billingGap > 0 ? "text-amber" : p.billingGap < 0 ? "text-red" : undefined)}>
                    {p.billingGap > 0 ? "+" : ""}
                    {fmtMoney(p.billingGap)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
