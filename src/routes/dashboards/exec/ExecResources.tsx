import { useState } from "react";
import { Panel } from "@/components/data-display/Panel";
import { Segmented } from "@/components/chrome/Segmented";
import { useUser } from "@/context/UserContext";
import { getExecUtilisation, type ExecPersonUtil } from "@/lib/data-api";
import { cn, getAPIurl } from "@/lib/utils";
import { Donut, LegendList, type DonutSegment } from "../_dashboard-lib";
import { ComboChart } from "./_exec-charts";
import { EXEC_THRESHOLDS, ExecNotice, ExecState, HeroStat, employmentNote, useExecFilters, useExecQuery } from "./_exec-lib";
import {
  BreakdownTree,
  ByPeriodTable,
  CompositionBar,
  CompositionList,
  EMPTY_BREAKDOWN,
  LoggedTimeModal,
  SEGMENTS,
  SegmentLegend,
  adminTypesOf,
  categoriesOf,
  pctOf,
  toDays,
  totalsOf,
  type PeriodGrain,
  type UtilCategory,
  type UtilEntity,
} from "./_exec-utilisation";

type Level = "company" | "department" | "resource";

const pctFmt = (v: number) => `${Math.round(v)}%`;

const CATEGORY_SUB: Record<UtilCategory, string> = {
  billable: "billable project tasks",
  nonBillable: "non-billable tasks & pre-sales",
  vacation: "vacation",
  training: "internal & external training",
  admin: "sick leave, travel, mentoring & admin",
};

/** Resource utilisation — logged (submitted) time against capacity at company, department or resource
 *  level, split into billable, non-billable and administrative time (days and % of capacity). Planned
 *  project allocations are compared with booked project time only. Department leaders get their
 *  managed departments (no company level). */
export function ExecResources() {
  const { user } = useUser();
  const isLeader = user.roleId === "department_leader";
  const levels: { id: Level; label: string }[] = [
    ...(isLeader ? [] : [{ id: "company" as const, label: "Company" }]),
    { id: "department", label: "Department" },
    { id: "resource", label: "Resource" },
  ];
  const [level, setLevel] = useState<Level>(isLeader ? "department" : "company");
  const [person, setPerson] = useState<ExecPersonUtil | null>(null);
  const [grain, setGrain] = useState<PeriodGrain>("month");
  const { filters, update } = useExecFilters();
  const q = useExecQuery("utilisation", getExecUtilisation);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="utilisation" />;
  const { totals, distribution, byDepartment, trend, people } = q.data;
  const u = EXEC_THRESHOLDS.utilisation;
  const companyB = totals.breakdown ?? EMPTY_BREAKDOWN;
  const t = totalsOf(companyB);
  const categories = categoriesOf(companyB);
  const adminTypes = adminTypesOf(companyB);

  const departments: UtilEntity[] = byDepartment.map((d) => ({
    id: d.id || "0",
    name: d.name || "No department",
    sub: `${d.headcount} ${d.headcount === 1 ? "person" : "people"}`,
    capacity: d.capacity,
    breakdown: d.breakdown ?? EMPTY_BREAKDOWN,
  }));
  const resources: UtilEntity[] = people.map((p) => ({
    id: p.id,
    name: p.name,
    sub: [p.jobTitle, p.department?.name, employmentNote(p, filters.from)].filter(Boolean).join(" · ") || "—",
    capacity: p.capacity,
    breakdown: p.breakdown ?? EMPTY_BREAKDOWN,
  }));

  const segments: DonutSegment[] = [
    { label: "Idle", value: distribution.idle, color: "var(--slate)" },
    { label: `Under (< ${u.low}%)`, value: distribution.under, color: "var(--blue)" },
    { label: `Optimal (${u.low}–${u.high}%)`, value: distribution.optimal, color: "var(--green)" },
    { label: `Over (> ${u.high}%)`, value: distribution.over, color: "var(--red)" },
  ];

  // Styled Excel from the backend (EXPORT_UTILISATION_BREAKDOWN via exportCSVHandler) with the page's filters
  function exportXlsx() {
    const base = getAPIurl("data");
    if (!base) return;
    const url = new URL(base);
    url.searchParams.set("action", "EXPORT_UTILISATION_BREAKDOWN");
    url.searchParams.set("exportCSV", "T");
    Object.entries(filters).forEach(([k, v]) => v && url.searchParams.set(k, String(v)));
    window.open(url.toString(), "_blank");
  }

  return (
    <>
      {/* Level switch — the page's primary control */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-0.5" role="tablist" aria-label="Level">
          {levels.map((l) => (
            <button
              key={l.id}
              type="button"
              role="tab"
              aria-selected={level === l.id}
              onClick={() => setLevel(l.id)}
              className={cn(
                "rounded-[5px] px-3.5 py-1.5 text-sm font-medium transition-colors",
                level === l.id ? "bg-text text-background" : "text-text-2 hover:bg-bg-hover",
              )}
            >
              {l.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-text-3">
          Logged = submitted time (pending + approved) · capacity = working days × 8 · band {u.low}–{u.high}%
        </span>
        {q.data.truncated && <ExecNotice>Partial data: a search hit its row limit, so some hours may be missing</ExecNotice>}
        <span className="flex-1" />
        <button type="button" className="btn sm" onClick={exportXlsx} disabled={!totals.headcount}>
          Export
        </button>
      </div>

      {/* KPI strip — days and % of capacity */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <HeroStat label="Capacity" value={`${toDays(totals.capacity)}d`} sub={`${totals.headcount} people · working days to date`} />
        <HeroStat
          label="Utilisation"
          value={`${pctOf(t.total, totals.capacity)}%`}
          rag={totals.rag}
          sub={`${toDays(t.total)}d logged`}
          spark={trend.map((m) => m.utilisationPct ?? 0)}
        />
        <HeroStat
          label="Project time vs plan"
          value={`${Math.round(totals.projectPct ?? 0)}%`}
          sub={`booked · ${Math.round(totals.plannedPct ?? 0)}% planned (${toDays(totals.planned)}d)`}
        />
      </div>
      {/* The five categories of logged time */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        {SEGMENTS.map((s) => (
          <HeroStat
            key={s.key}
            label={
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: s.color }} />
                {s.label}
              </span>
            }
            value={`${pctOf(categories[s.key], totals.capacity)}%`}
            sub={`${toDays(categories[s.key])}d · ${CATEGORY_SUB[s.key]}`}
          />
        ))}
      </div>

      {/* Level view */}
      {level === "company" ? (
        <Panel title="Company breakdown" sub="Logged time by category · days and % of capacity">
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
            <div className="space-y-4 xl:col-span-2">
              <div>
                <div className="mono-tnum text-3xl font-semibold">{pctOf(t.total, totals.capacity)}%</div>
                <div className="text-sm text-text-3">
                  {toDays(t.total)}d logged of {toDays(totals.capacity)}d capacity
                </div>
              </div>
              <CompositionBar breakdown={companyB} capacity={totals.capacity} height={18} scaleMax={Math.max(120, pctOf(t.total, totals.capacity))} />
              <SegmentLegend />
            </div>
            <div className="xl:col-span-3">
              <BreakdownTree breakdown={companyB} capacity={totals.capacity} adminTypes={adminTypes} />
            </div>
          </div>
        </Panel>
      ) : (
        <Panel
          title={level === "department" ? "By department" : "By resource"}
          sub={
            level === "department"
              ? "Highest utilisation first · click a department for its category breakdown"
              : "Highest utilisation first · click a resource for their logged time"
          }
          actions={<SegmentLegend />}
          flush
        >
          <CompositionList
            rows={level === "department" ? departments : resources}
            adminTypes={adminTypes}
            expandable={level === "department"}
            onOpen={(r) => setPerson(people.find((p) => p.id === r.id) ?? null)}
            onDrill={(d) => {
              update({ department: d.id, departmentName: d.name });
              setLevel("resource");
            }}
            emptyLabel="No resources match these filters"
          />
        </Panel>
      )}

      {trend.some((m) => m.breakdown) && (
        <Panel
          title="By period"
          sub="Logged time by category per period at this level · days, with % of capacity under each · calendar quarters and years, within the selected period"
          actions={
            <Segmented
              ariaLabel="Period"
              value={grain}
              options={[
                { id: "month", label: "Monthly" },
                { id: "quarter", label: "Quarterly" },
                { id: "year", label: "Yearly" },
              ]}
              onChange={setGrain}
            />
          }
          flush
        >
          <ByPeriodTable trend={trend} grain={grain} />
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel
          title="Monthly utilisation"
          sub="Bars: logged time as % of capacity · lines: booked vs planned project time (both project-only)"
          className="xl:col-span-2"
        >
          <ComboChart
            data={trend}
            height={250}
            yFormat={pctFmt}
            band={{ from: u.low, to: u.high }}
            bars={[
              { key: "billablePct", label: "Billable", color: "var(--green)", stackId: "logged" },
              { key: "nonBillablePct", label: "Non-billable, leave & admin", color: "var(--blue)", stackId: "logged" },
            ]}
            lines={[
              { key: "projectPct", label: "Project time booked", color: "var(--accent)" },
              { key: "plannedPct", label: "Project time planned", color: "var(--violet)", dashed: true },
            ]}
          />
        </Panel>
        <Panel title="Distribution" sub="People by utilisation band">
          <div className="flex flex-col items-center gap-4 sm:flex-row xl:flex-col">
            <Donut segments={segments} size={132} caption="PEOPLE" />
            <LegendList segments={segments} />
          </div>
        </Panel>
      </div>

      {person && (
        <LoggedTimeModal
          resource={person}
          department={person.department}
          capacity={person.capacity}
          breakdown={person.breakdown ?? EMPTY_BREAKDOWN}
          from={filters.from ?? ""}
          to={filters.to ?? ""}
          onClose={() => setPerson(null)}
        />
      )}
    </>
  );
}
