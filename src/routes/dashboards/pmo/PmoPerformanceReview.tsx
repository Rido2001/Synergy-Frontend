import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Panel } from "@/components/data-display/Panel";
import { EmptyState } from "@/components/chrome/EmptyState";
import { DASHBOARD_TABLE_MAX_H } from "../_dashboard-lib";
import { ExecState, HeroStat } from "../exec/_exec-lib";
import {
  BucketBar,
  BucketLegend,
  DrillCount,
  LENS_LABEL,
  ProjectsDrawer,
  groupOptions,
  onTimePct,
  pivot,
  usePmoReport,
  type Counts,
  type Drill,
} from "./_pmo-lib";
import { rowToggle } from "@/lib/row-link";

const onTimeClass = (pct: number) => (pct >= 80 ? "text-green" : pct >= 50 ? "text-amber" : "text-red");

/** Tab 2: projects handled per PM / AM for performance review: Active (today), Conditionally
 *  Closed and Closed (approved in the period) with the on-time closure rate. */
export function PmoPerformanceReview() {
  const { query, filters } = usePmoReport();
  const { lens, groupBy } = filters;
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [drill, setDrill] = useState<Drill | null>(null);

  const projects = useMemo(() => query.data?.projects ?? [], [query.data]);
  const { rows, totals } = useMemo(() => pivot(projects, lens, groupBy), [projects, lens, groupBy]);

  if (query.isError || query.isLoading) return <ExecState loading={query.isLoading} error={query.isError} onRetry={() => query.refetch()} label="the performance report" />;

  const groupLabel = groupOptions(lens).find((o) => o.id === groupBy)?.label ?? "";
  const maxTotal = Math.max(0, ...rows.map((r) => r.counts.total));
  const totalOnTime = onTimePct(totals);
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const allOpen = rows.length > 0 && rows.every((r) => expanded.has(r.key));

  return (
    <>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <HeroStat label="Active" value={totals.active} sub={<DrillCount value={totals.active} onOpen={() => setDrill({ bucket: "active" })}>In delivery today</DrillCount>} />
        <HeroStat
          label="Conditionally closed"
          value={totals.conditional}
          sub={<DrillCount value={totals.conditional} onOpen={() => setDrill({ bucket: "conditional" })}>Approved in the period</DrillCount>}
        />
        <HeroStat label="Closed" value={totals.closed} sub={<DrillCount value={totals.closed} onOpen={() => setDrill({ bucket: "closed" })}>Final closure in the period</DrillCount>} />
        <HeroStat
          label="Closed on time"
          value={totalOnTime != null ? `${totalOnTime}%` : "—"}
          rag={totalOnTime == null ? null : totalOnTime >= 80 ? "G" : totalOnTime >= 50 ? "A" : "R"}
          sub={
            totals.closed > 0 ? (
              <DrillCount value={totals.closed} onOpen={() => setDrill({ bucket: "closed" })}>
                {totals.onTime} of {totals.closed} closed
              </DrillCount>
            ) : (
              "Nothing closed in the period"
            )
          }
        />
      </div>

      <Panel
        title={`Projects handled per ${LENS_LABEL[lens]}`}
        sub={`By ${groupLabel.toLowerCase()} · click a row to expand, a number to see its projects${groupBy === "department" ? " · a project with several departments counts under each" : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <BucketLegend />
            {rows.length > 0 && (
              <button type="button" className="btn ghost sm" onClick={() => setExpanded(allOpen ? new Set() : new Set(rows.map((r) => r.key)))}>
                {allOpen ? "Collapse all" : "Expand all"}
              </button>
            )}
          </div>
        }
        flush
        scrollable
        maxBodyHeight={DASHBOARD_TABLE_MAX_H}
      >
        {rows.length === 0 ? (
          <EmptyState title="No projects" description="No projects handled for this selection and period." />
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>
                  {LENS_LABEL[lens]} / {groupLabel}
                </th>
                <th className="num">Active</th>
                <th className="num">Cond. Closed</th>
                <th className="num">Closed</th>
                <th className="num">Closed On Time</th>
                <th className="num">Total</th>
                <th style={{ width: "22%" }}>Mix</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const open = expanded.has(r.key);
                const person = { person: r.key, personName: r.name };
                return (
                  <Fragment key={r.key}>
                    <tr {...rowToggle(() => toggle(r.key), open)}>
                      <td className="strong" style={{ maxWidth: 280 }}>
                        <span className="flex items-center gap-1.5">
                          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          <span className="truncate">{r.name}</span>
                        </span>
                      </td>
                      <CountCells counts={r.counts} drill={person} onDrill={setDrill} strong />
                      <td>
                        <BucketBar counts={r.counts} max={maxTotal} />
                      </td>
                    </tr>
                    {open &&
                      r.groups.map((g) => (
                        <tr key={g.key} className="bg-bg-subtle">
                          <td style={{ maxWidth: 280, paddingLeft: 48 }}>
                            <span className="truncate">{g.name}</span>
                          </td>
                          <CountCells counts={g.counts} drill={{ ...person, group: g.key, groupName: g.name }} onDrill={setDrill} />
                          <td>
                            <BucketBar counts={g.counts} max={maxTotal} />
                          </td>
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
              <tr className="bg-bg-subtle">
                <td className="strong">Total</td>
                <CountCells counts={totals} drill={{}} onDrill={setDrill} strong />
                <td />
              </tr>
            </tbody>
          </table>
        )}
      </Panel>

      <p className="text-xs leading-relaxed text-text-3">
        <b className="font-medium text-text-2">Active</b> is in delivery as of today (Awarded, In Progress, Pending, pending or rejected final closure, first
        conditional-closure request). <b className="font-medium text-text-2">Conditionally Closed</b> counts conditional closures approved in the period and still
        under conditional closure. <b className="font-medium text-text-2">Closed</b> counts final closures approved in the period;{" "}
        <b className="font-medium text-text-2">on time</b> means approved on or before the project's calculated end date. Total = Active + Conditionally Closed +
        Closed.
      </p>

      <ProjectsDrawer drill={drill} onClose={() => setDrill(null)} projects={projects} lens={lens} groupBy={groupBy} />
    </>
  );
}

function CountCells({ counts: c, drill, onDrill, strong }: { counts: Counts; drill: Drill; onDrill: (d: Drill) => void; strong?: boolean }) {
  const pct = onTimePct(c);
  return (
    <>
      <td className="num mono-tnum">
        <DrillCount value={c.active} onOpen={() => onDrill({ ...drill, bucket: "active" })} />
      </td>
      <td className="num mono-tnum">
        <DrillCount value={c.conditional} onOpen={() => onDrill({ ...drill, bucket: "conditional" })} />
      </td>
      <td className="num mono-tnum">
        <DrillCount value={c.closed} onOpen={() => onDrill({ ...drill, bucket: "closed" })} />
      </td>
      <td className="num mono-tnum">
        {pct == null ? (
          <span className="text-text-3">—</span>
        ) : (
          <DrillCount value={c.closed} onOpen={() => onDrill({ ...drill, bucket: "closed" })}>
            <span className={onTimeClass(pct)}>{pct}%</span>
            <span className="text-text-3">
              {" "}
              ({c.onTime}/{c.closed})
            </span>
          </DrillCount>
        )}
      </td>
      <td className={`num mono-tnum ${strong ? "strong" : ""}`}>
        <DrillCount value={c.total} onOpen={() => onDrill(drill)} />
      </td>
    </>
  );
}
