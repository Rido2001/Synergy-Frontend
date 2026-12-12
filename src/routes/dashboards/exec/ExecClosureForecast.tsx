import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Panel } from "@/components/data-display/Panel";
import { EmptyState } from "@/components/chrome/EmptyState";
import { Segmented } from "@/components/chrome/Segmented";
import { Select } from "@/components/ui/select";
import { Tag, type TagColor } from "@/components/data-display/Tag";
import { getFinClosureForecast, type FinClosureRow, type FinClosureStage } from "@/lib/data-api";
import { cn, fmtDate, fmtMoney } from "@/lib/utils";
import { ComboChart } from "./_exec-charts";
import { ExecPageMeta, ExecState, HeroStat, RagCell, fmtPct, useExecQuery } from "./_exec-lib";
import { rowLink } from "@/lib/row-link";
import { REPORT_TABLE_MAX_H } from "../_dashboard-lib";

const STAGE: Record<FinClosureStage, { label: string; color: TagColor }> = {
  delivery: { label: "In delivery", color: "slate" },
  pendingClosure: { label: "Closure pending approval", color: "blue" },
  pendingConditional: { label: "Conditional closure pending", color: "violet" },
  rejected: { label: "Closure rejected", color: "red" },
  conditional: { label: "Conditionally closed", color: "amber" },
};

type Window = "all" | "late" | "30" | "90" | "180";
const WINDOWS: { id: Window; label: string }[] = [
  { id: "all", label: "All" },
  { id: "late", label: "Past forecast" },
  { id: "30", label: "≤ 30 days" },
  { id: "90", label: "≤ 90 days" },
  { id: "180", label: "≤ 180 days" },
];

function inWindow(p: FinClosureRow, w: Window): boolean {
  const d = p.daysToClose;
  if (w === "all") return true;
  if (d == null) return false;
  if (w === "late") return d < 0;
  return d >= 0 && d <= Number(w);
}

function sum(rows: FinClosureRow[], key: "toBill" | "unbilled") {
  return rows.reduce((s, p) => s + p[key], 0);
}

function monthKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Projects expected to close: in delivery or conditionally closed, by forecast close date
 *  (conditional closure expiry, else latest task end, else calculated end date), with the revenue
 *  still to invoice. Forward-looking, so the period filter doesn't apply. */
export function ExecClosureForecast() {
  const navigate = useNavigate();
  const q = useExecQuery("fin-closure-forecast", getFinClosureForecast);
  const [win, setWin] = useState<Window>("all");
  const [stage, setStage] = useState<FinClosureStage | "all">("all");

  const projects = useMemo(() => q.data?.projects ?? [], [q.data]);
  const counts = useMemo(() => {
    const w = (id: Window) => projects.filter((p) => inWindow(p, id));
    return { late: w("late"), d30: w("30"), d90: w("90"), d180: w("180") };
  }, [projects]);
  const expiring = projects.filter((p) => p.stage === "conditional" && p.daysToClose != null && p.daysToClose <= 90);

  // Next 12 months by forecast close month; anything already past its forecast sits in the first bar
  const byMonth = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, i) => monthKey(new Date(now.getFullYear(), now.getMonth() + i, 1)));
    const rows = months.map((month) => ({ month, projects: 0, toBill: 0 }));
    projects.forEach((p) => {
      if (!p.forecastClose) return;
      const m = p.forecastClose.slice(0, 7);
      const i = m < months[0] ? 0 : months.indexOf(m);
      if (i < 0) return;
      rows[i].projects++;
      rows[i].toBill += p.toBill;
    });
    return rows;
  }, [projects]);

  const rows = projects.filter((p) => inWindow(p, win) && (stage === "all" || p.stage === stage));

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="the closure forecast" />;

  return (
    <>
      <ExecPageMeta currency={q.data.currency} truncated={q.data.truncated}>
        <span className="text-xs text-text-3">As of {q.data.asOf} · period filter not applied</span>
      </ExecPageMeta>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <HeroStat label="Closing ≤ 30 days" value={counts.d30.length} sub={`${fmtMoney(sum(counts.d30, "toBill"))} still to bill`} />
        <HeroStat label="Closing ≤ 90 days" value={counts.d90.length} sub={`${fmtMoney(sum(counts.d90, "toBill"))} still to bill`} />
        <HeroStat label="Closing ≤ 180 days" value={counts.d180.length} sub={`${fmtMoney(sum(counts.d180, "toBill"))} still to bill`} />
        <HeroStat
          label="Past forecast close"
          value={counts.late.length}
          rag={counts.late.length > 0 ? "R" : "G"}
          sub={`${fmtMoney(sum(counts.late, "unbilled"))} unbilled`}
        />
        <HeroStat
          label="Conditional expiring"
          value={expiring.length}
          rag={expiring.length > 0 ? "A" : undefined}
          sub="Final closure due ≤ 90 days"
          className="col-span-2 md:col-span-1"
        />
      </div>

      <Panel title="Forecast closures by month" sub="Projects (right axis) and revenue still to bill · overdue forecasts count in the current month">
        <ComboChart
          data={byMonth}
          height={240}
          bars={[{ key: "toBill", label: "Still to bill", color: "var(--accent)" }]}
          lines={[{ key: "projects", label: "Projects", color: "var(--amber)", right: true }]}
          rightFormat={(v) => String(Math.round(v))}
        />
      </Panel>

      <Panel
        title="Projects by forecast close"
        sub={`${rows.length} of ${projects.length} projects · click a project for its scorecard`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented ariaLabel="Close window" value={win} options={WINDOWS} onChange={setWin} />
            <div className="w-44">
              <Select
                ariaLabel="Stage"
                className="h-8 text-sm"
                value={stage}
                options={[{ value: "all", label: "All stages" }, ...(Object.keys(STAGE) as FinClosureStage[]).map((s) => ({ value: s, label: STAGE[s].label }))]}
                onChange={(v) => setStage(v as FinClosureStage | "all")}
              />
            </div>
          </div>
        }
        flush
        maxBodyHeight={REPORT_TABLE_MAX_H}
      >
        {rows.length === 0 ? (
          <EmptyState title="No projects" description="No projects match this window and stage." />
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>Project</th>
                <th>Stage</th>
                <th>Forecast close</th>
                <th className="num">Complete</th>
                <th className="num">Plan</th>
                <th className="num">Invoiced</th>
                <th className="num">Still to bill</th>
                <th className="num">Unbilled</th>
                <th className="text-center">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} {...rowLink(() => navigate(`/scorecard/${p.id}`), `Open ${p.name} scorecard`)}>
                  <td style={{ minWidth: 200, maxWidth: 260 }}>
                    <div className="strong truncate">{p.name}</div>
                    <div className="muted truncate text-xs">
                      {p.ref} · {p.customer?.name || "—"} · {p.projectManager?.name || "No PM"}
                    </div>
                  </td>
                  <td>
                    <Tag color={STAGE[p.stage].color} wrap>
                      {STAGE[p.stage].label}
                    </Tag>
                  </td>
                  <td className="whitespace-nowrap">
                    <div className="mono-tnum text-xs">{p.forecastClose ? fmtDate(p.forecastClose) : "—"}</div>
                    {p.daysToClose != null && (
                      <div className={cn("text-xs", p.daysToClose < 0 ? "text-red" : "text-text-3")}>
                        {p.daysToClose < 0 ? `${-p.daysToClose} days late` : `in ${p.daysToClose} days`}
                      </div>
                    )}
                  </td>
                  <td className="num mono-tnum">{fmtPct(p.percentComplete)}</td>
                  <td className="num mono-tnum">{fmtMoney(p.revenuePlanTotal)}</td>
                  <td className="num mono-tnum">{fmtMoney(p.invoiced)}</td>
                  <td className="num mono-tnum strong">{p.toBill > 0 ? fmtMoney(p.toBill) : "—"}</td>
                  <td className={cn("num mono-tnum", p.unbilled > 0 && "text-amber")}>{p.unbilled > 0 ? fmtMoney(p.unbilled) : "—"}</td>
                  <td className="text-center">
                    {p.overdue > 0 ? <RagCell rag={p.billingRag}>{fmtMoney(p.overdue)}</RagCell> : <span className="text-text-3">—</span>}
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
