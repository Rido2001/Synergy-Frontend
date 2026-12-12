import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Panel } from "@/components/data-display/Panel";
import { RagPill } from "@/components/data-display/RagDot";
import { EmptyState } from "@/components/chrome/EmptyState";
import { DASHBOARD_TABLE_MAX_H } from "../_dashboard-lib";
import { ExecState, HeroStat } from "../exec/_exec-lib";
import {
  DrillCount,
  LENS_LABEL,
  ProjectsDrawer,
  groupOptions,
  pivot,
  usePmoReport,
  type Counts,
  type Drill,
} from "./_pmo-lib";
import { rowToggle } from "@/lib/row-link";

/** Tab 1: active projects (as of today) per PM / AM, by classification, department, customer or
 *  the other manager. Every count drills into its projects. */
export function PmoActivePortfolio() {
  const { query, filters } = usePmoReport();
  const { lens, groupBy } = filters;
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [drill, setDrill] = useState<Drill | null>(null);

  const active = useMemo(() => (query.data?.projects ?? []).filter((p) => p.bucket === "active"), [query.data]);
  const { rows, totals } = useMemo(() => pivot(active, lens, groupBy), [active, lens, groupBy]);

  if (query.isError || query.isLoading) return <ExecState loading={query.isLoading} error={query.isError} onRetry={() => query.refetch()} label="active projects" />;

  const groupLabel = groupOptions(lens).find((o) => o.id === groupBy)?.label ?? "";
  const people = rows.filter((r) => r.key !== "none").length;
  const unassigned = rows.find((r) => r.key === "none")?.counts.active ?? 0;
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
        <HeroStat label="Active projects" value={totals.active} sub={<DrillCount value={totals.active} onOpen={() => setDrill({})}>View all</DrillCount>} />
        <HeroStat
          label={`${LENS_LABEL[lens]}s`}
          value={people}
          sub={people ? `${((totals.active - unassigned) / people).toFixed(1)} projects each${unassigned ? ` · ${unassigned} unassigned` : ""}` : undefined}
        />
        <HeroStat
          label="Overdue"
          value={totals.overdue}
          rag={totals.overdue > 0 ? "R" : "G"}
          sub={<DrillCount value={totals.overdue} onOpen={() => setDrill({ only: "overdue" })}>Past calculated end date</DrillCount>}
        />
        <HeroStat label="Budget health" value={<HealthPills counts={totals} />} sub="Actual + committed vs WBS cost" />
      </div>

      <Panel
        title={`Active projects per ${LENS_LABEL[lens]}`}
        sub={`By ${groupLabel.toLowerCase()} · click a row to expand, a number to see its projects${groupBy === "department" ? " · a project with several departments counts under each" : ""}`}
        actions={
          rows.length > 0 && (
            <button type="button" className="btn ghost sm" onClick={() => setExpanded(allOpen ? new Set() : new Set(rows.map((r) => r.key)))}>
              {allOpen ? "Collapse all" : "Expand all"}
            </button>
          )
        }
        flush
        scrollable
        maxBodyHeight={DASHBOARD_TABLE_MAX_H}
      >
        {rows.length === 0 ? (
          <EmptyState title="No active projects" description="No projects are in delivery for this selection." />
        ) : (
          <table className="table wrap">
            <thead>
              <tr>
                <th>
                  {LENS_LABEL[lens]} / {groupLabel}
                </th>
                <th className="num">Active</th>
                <th className="num">Overdue</th>
                <th>Budget health</th>
                <th style={{ width: "28%" }}>Share of portfolio</th>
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
                          <span className="muted text-xs">· {r.groups.length}</span>
                        </span>
                      </td>
                      <td className="num mono-tnum strong">
                        <DrillCount value={r.counts.active} onOpen={() => setDrill(person)} />
                      </td>
                      <td className="num mono-tnum">
                        <DrillCount value={r.counts.overdue} className="text-red" onOpen={() => setDrill({ ...person, only: "overdue" })} />
                      </td>
                      <td>
                        <HealthPills counts={r.counts} />
                      </td>
                      <td>
                        <ShareBar value={r.counts.active} total={totals.active} />
                      </td>
                    </tr>
                    {open &&
                      r.groups.map((g) => {
                        const group = { ...person, group: g.key, groupName: g.name };
                        return (
                          <tr key={g.key} className="bg-bg-subtle">
                            <td style={{ maxWidth: 280, paddingLeft: 48 }}>
                              <span className="truncate">{g.name}</span>
                            </td>
                            <td className="num mono-tnum">
                              <DrillCount value={g.counts.active} onOpen={() => setDrill(group)} />
                            </td>
                            <td className="num mono-tnum">
                              <DrillCount value={g.counts.overdue} className="text-red" onOpen={() => setDrill({ ...group, only: "overdue" })} />
                            </td>
                            <td>
                              <HealthPills counts={g.counts} />
                            </td>
                            <td>
                              <ShareBar value={g.counts.active} total={r.counts.active} subtle />
                            </td>
                          </tr>
                        );
                      })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>

      <ProjectsDrawer drill={drill} onClose={() => setDrill(null)} projects={active} lens={lens} groupBy={groupBy} />
    </>
  );
}

function HealthPills({ counts }: { counts: Counts }) {
  if (counts.G + counts.A + counts.R === 0) return <span className="text-text-3">—</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {counts.G > 0 && <RagPill value="G" label={String(counts.G)} />}
      {counts.A > 0 && <RagPill value="A" label={String(counts.A)} />}
      {counts.R > 0 && <RagPill value="R" label={String(counts.R)} />}
    </span>
  );
}

/** Share of the parent total; person rows against the portfolio, group rows against the person. */
function ShareBar({ value, total, subtle }: { value: number; total: number; subtle?: boolean }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-muted">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: subtle ? "var(--slate)" : "var(--chart-1)" }} />
      </div>
      <span className="w-9 text-right text-xs tabular-nums text-text-3">{pct}%</span>
    </div>
  );
}
