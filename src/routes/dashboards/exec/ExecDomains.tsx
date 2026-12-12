import { useRef } from "react";
import { Panel } from "@/components/data-display/Panel";
import { getExecCustomerDomains } from "@/lib/data-api";
import { fmtMoney } from "@/lib/utils";
import { BulletList, HBarChart, RollupTreemap } from "./_exec-charts";
import { ExecPageMeta, ExecState, HeroStat, VarianceChip, fmtPct, useExecQuery, useToggleSet } from "./_exec-lib";
import { RollupTreeTable } from "./_exec-tables";
import { REPORT_TABLE_MAX_H } from "../_dashboard-lib";

const LEVELS = ["Domain", "Sub-domain", "Customer"];
const pctFmt = (v: number) => `${v.toFixed(0)}%`;

/** Customer domains — project revenue vs plan, margin and budget health by customer domain
 *  (customer category) and sub-domain, down to each customer's projects. */
export function ExecDomains() {
  const q = useExecQuery("customer-domains", getExecCustomerDomains);
  const tree = useToggleSet();
  const tableRef = useRef<HTMLDivElement>(null);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="customer domains" />;
  const { totals, domains } = q.data;

  const subDomains = domains.flatMap((d) => (d.children ?? []).map((s) => ({ ...s, domain: d })));
  const topDomain = domains[0];
  const topShare = topDomain && totals.revenue > 0 ? (topDomain.revenue / totals.revenue) * 100 : null;

  // Chart clicks open the matching rows in the hierarchy and bring it into view.
  const reveal = (domainId: string, subId?: string) => {
    const domainKey = domainId || domains.find((d) => !d.id)?.name || "";
    if (!tree.isOpen(domainKey)) tree.toggle(domainKey);
    if (subId !== undefined) {
      const subKey = `${domainKey}/${subId || subDomains.find((s) => s.domain.id === domainId && !s.id)?.name || ""}`;
      if (!tree.isOpen(subKey)) tree.toggle(subKey);
    }
    requestAnimationFrame(() => tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated} period={q.data.period} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <HeroStat
          label="Revenue vs plan"
          value={fmtMoney(totals.revenue)}
          rag={totals.revenueRag}
          sub={<VarianceChip value={totals.revenueVarPct} rag={totals.revenueRag} suffix={`of ${fmtMoney(totals.plan)}`} />}
        />
        <HeroStat label="Gross profit" value={fmtMoney(totals.grossProfit)} rag={totals.grossProfit < 0 ? "R" : undefined} sub={`${fmtPct(totals.gpPct, 1)} margin`} />
        <HeroStat label="Domains" value={domains.length} sub={`${subDomains.length} sub-domains · ${totals.projectCount} projects`} />
        <HeroStat label="Largest domain" value={fmtPct(topShare)} sub={topDomain ? `of revenue · ${topDomain.name}` : "—"} />
        <HeroStat
          label="Not linked to a project"
          value={fmtMoney(totals.unlinkedRevenue)}
          rag={totals.unlinkedRevenue > 0 ? "A" : undefined}
          sub="Customer revenue outside the plan"
          className="col-span-2 md:col-span-1"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Panel title="Revenue map" sub="Domain → sub-domain · area = revenue, tint = vs plan · click a tile for its customers" className="xl:col-span-3">
          <RollupTreemap
            groups={domains.map((d) => ({
              id: d.id,
              name: d.name,
              children: (d.children ?? []).map((s) => ({ id: s.id, name: s.name, value: s.revenue, rag: s.revenueRag })),
            }))}
            onSelect={(domainId, subId) => reveal(domainId, subId)}
          />
        </Panel>
        <Panel title="Revenue vs plan by domain" sub="Tick = plan · shaded = −15% to plan · click to open" className="xl:col-span-2">
          <BulletList
            rows={domains.map((d) => ({ id: d.id || d.name, label: d.name, actual: d.revenue, plan: d.plan, rag: d.revenueRag, varPct: d.revenueVarPct }))}
            onClick={(b) => reveal(domains.find((d) => (d.id || d.name) === b.id)?.id ?? "")}
          />
        </Panel>
      </div>

      <Panel title="Gross margin by sub-domain" sub="GP % of project revenue · red = loss-making · click to open">
        <HBarChart
          data={subDomains
            .filter((s) => s.revenue > 0)
            .sort((a, b) => (b.gpPct ?? 0) - (a.gpPct ?? 0))
            .map((s) => ({ id: `${s.domain.id}|${s.id}`, name: `${s.name} · ${s.domain.name}`, value: s.gpPct ?? 0, rag: (s.gpPct ?? 0) < 0 ? "R" : null }))}
          format={pctFmt}
          labelWidth={200}
          onClick={(d) => {
            const [domainId, subId] = d.id.split("|");
            reveal(domainId, subId);
          }}
        />
      </Panel>

      <div ref={tableRef} className="scroll-mt-4">
        <Panel title="Domain hierarchy" sub="Expand a domain → sub-domain → customer → projects · a project opens its scorecard" flush maxBodyHeight={REPORT_TABLE_MAX_H}>
          <RollupTreeTable
            nodes={domains}
            levels={LEVELS}
            open={tree.open}
            onToggle={tree.toggle}
            emptyLabel="No customer revenue in this period"
            extraColumn={{ header: "Not linked to project", value: (n) => (n.unlinkedRevenue ? fmtMoney(n.unlinkedRevenue) : "—") }}
          />
        </Panel>
      </div>
    </>
  );
}
