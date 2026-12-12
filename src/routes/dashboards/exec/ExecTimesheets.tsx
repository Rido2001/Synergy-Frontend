import { useRef, useState } from "react";
import { Panel } from "@/components/data-display/Panel";
import { getExecTimesheetCompliance, type TimesheetSubmissionCounts } from "@/lib/data-api";
import { cn, fmtDate, getAPIurl } from "@/lib/utils";
import { DASHBOARD_TABLE_MAX_H } from "../_dashboard-lib";
import { ComboChart, HBarChart } from "./_exec-charts";
import { EXEC_THRESHOLDS, ExecPageMeta, ExecState, HeroStat, fmtHours, fmtPct, monthLabel, useExecFilters, useExecQuery } from "./_exec-lib";
import { PeopleComplianceTable } from "./_exec-tables";
import { Segmented } from "@/components/chrome/Segmented";

const pctFmt = (v: number) => `${Math.round(v)}%`;

// Which people the People table lists; each stat tile opens the matching view
type PeopleView = "behind" | "missing" | "late" | "uncompleted" | "pending" | "complete" | "all";

/** Timesheet compliance — share of ended resource-months with hours submitted (pending approval or
 *  approved; drafts don't count), by department and month,
 *  with the people who are behind. */
export function ExecTimesheets() {
  const { filters, update } = useExecFilters();
  const [view, setView] = useState<PeopleView>("behind");
  const peoplePanel = useRef<HTMLDivElement>(null);
  const q = useExecQuery("compliance", getExecTimesheetCompliance);

  if (q.isError || q.isLoading || !q.data) return <ExecState loading={q.isLoading} error={q.isError} onRetry={() => q.refetch()} label="timesheet compliance" />;
  const { totals, byDepartment, trend, people } = q.data;
  const missing = totals.resourceMonths - totals.compliantMonths;
  // Behind = a month missing, submitted late or submitted short
  const behind = (p: (typeof people)[number]) => p.missingMonths.length > 0 || (p.lateMonths?.length ?? 0) > 0 || (p.uncompletedMonths?.length ?? 0) > 0;
  const inView: Record<PeopleView, (p: (typeof people)[number]) => boolean> = {
    behind,
    missing: (p) => p.missingMonths.length > 0,
    late: (p) => (p.lateMonths?.length ?? 0) > 0,
    uncompleted: (p) => (p.uncompletedMonths?.length ?? 0) > 0,
    pending: (p) => p.pending > 0,
    complete: (p) => p.monthsDue > 0 && !behind(p),
    all: () => true,
  };
  const shown = people.filter(inView[view]);
  const countOf = (v: PeopleView) => people.filter(inView[v]).length;
  // A tile lists the people behind its figure in the People table
  const showPeople = (v: PeopleView) => () => {
    setView(v);
    peoplePanel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Submission report per month and in total (absent from responses cached before it existed)
  const months = trend.filter((t) => t.submissions);
  const sum: TimesheetSubmissionCounts = { due: 0, unsubmitted: 0, late: 0, uncompleted: 0, complete: 0 };
  months.forEach((t) => (Object.keys(sum) as (keyof TimesheetSubmissionCounts)[]).forEach((k) => (sum[k] += t.submissions![k])));
  const dates = q.data.submissionDates;
  const datesNote = !dates?.recorded
    ? "Late submissions can't be counted yet: submission dates aren't recorded in NetSuite"
    : dates.from
      ? `Submission dates recorded from ${fmtDate(dates.from)}; earlier months can't count as late`
      : "No submission date recorded yet in this period";

  // Styled Excel from the backend (EXPORT_TIMESHEET_SUBMISSIONS via exportCSVHandler) with the page's filters
  function exportXlsx() {
    const base = getAPIurl("data");
    if (!base) return;
    const url = new URL(base);
    url.searchParams.set("action", "EXPORT_TIMESHEET_SUBMISSIONS");
    url.searchParams.set("exportCSV", "T");
    Object.entries(filters).forEach(([k, v]) => v && url.searchParams.set(k, String(v)));
    window.open(url.toString(), "_blank");
  }

  return (
    <>
      {q.data.truncated && <ExecPageMeta truncated />}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <HeroStat
          label="Compliance"
          value={fmtPct(totals.compliancePct)}
          rag={totals.rag}
          sub={totals.resourceMonths ? `${totals.compliantMonths} of ${totals.resourceMonths} ended resource-months` : "No month of the period has ended yet"}
          spark={trend.map((t) => t.compliancePct ?? 0)}
          onClick={showPeople("all")}
        />
        <HeroStat label="Missing timesheets" value={missing} rag={missing > 0 ? totals.rag : "G"} sub={`${countOf("missing")} people behind`} onClick={showPeople("missing")} />
        <HeroStat label="Approved hours" value={fmtHours(totals.approved)} sub={`of ${fmtHours(totals.expected)} expected`} onClick={showPeople("all")} />
        <HeroStat label="Awaiting approval" value={fmtHours(totals.pending)} rag={totals.pending > 0 ? "A" : undefined} sub="Pending hours" onClick={showPeople("pending")} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Compliance by department" sub={`Target ≥ ${EXEC_THRESHOLDS.compliance.green}% · click to filter`}>
          <HBarChart
            data={byDepartment.map((d) => ({ id: d.id, name: d.name, value: d.compliancePct ?? 0, rag: d.rag }))}
            format={pctFmt}
            band={[EXEC_THRESHOLDS.compliance.green, 100]}
            onClick={(d) => d.id && update({ department: d.id, departmentName: d.name })}
          />
        </Panel>
        <Panel title="Status by month" sub="People per timesheet status, compliance % on the right">
          <ComboChart
            data={trend}
            height={260}
            yFormat={(v) => String(Math.round(v))}
            rightFormat={pctFmt}
            bars={[
              { key: "Approved", label: "Approved", color: "var(--green)", stackId: "s" },
              { key: "Pending", label: "Pending", color: "var(--amber)", stackId: "s" },
              { key: "Draft", label: "Draft only", color: "var(--blue)", stackId: "s" },
              { key: "Not Submitted", label: "Not submitted", color: "color-mix(in oklab, var(--red) 40%, transparent)", stackId: "s" },
            ]}
            lines={[{ key: "compliancePct", label: "Compliance %", color: "var(--text-1)", right: true }]}
          />
        </Panel>
      </div>

      {months.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <HeroStat label="Unsubmitted" value={sum.unsubmitted} rag={sum.unsubmitted ? "R" : "G"} sub={`of ${sum.due} resource-months due`} onClick={showPeople("missing")} />
            <HeroStat
              label="Late submitted"
              value={dates?.recorded ? sum.late : "—"}
              rag={sum.late ? "A" : undefined}
              sub="Submitted after the month's last day"
              onClick={dates?.recorded ? showPeople("late") : undefined}
            />
            <HeroStat label="Uncompleted" value={sum.uncompleted} rag={sum.uncompleted ? "A" : undefined} sub="Fewer hours than working days × 8" onClick={showPeople("uncompleted")} />
            <HeroStat label="Complete" value={sum.complete} rag="G" sub={`resource-months · ${fmtPct(sum.due ? (sum.complete / sum.due) * 100 : null)} in full and on time`} onClick={showPeople("complete")} />
          </div>
          <Panel
            title="Submissions"
            sub={`Per ended month · late and uncompleted can both apply · ${datesNote}`}
            actions={
              <button type="button" className="btn sm" onClick={exportXlsx}>
                Export
              </button>
            }
            flush
            maxBodyHeight={DASHBOARD_TABLE_MAX_H}
          >
            <table className="table wrap">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">Due</th>
                  <th className="num">Unsubmitted</th>
                  <th className="num">Late</th>
                  <th className="num">Uncompleted</th>
                  <th className="num">Complete</th>
                </tr>
              </thead>
              <tbody>
                {[...months].reverse().map((t) => (
                  <SubmissionRow key={t.month} label={monthLabel(t.month)} c={t.submissions!} lateKnown={!!dates?.recorded} />
                ))}
                <SubmissionRow label="Total" c={sum} lateKnown={!!dates?.recorded} strong />
              </tbody>
            </table>
          </Panel>
        </>
      )}

      <div ref={peoplePanel} className="scroll-mt-4">
        <Panel
          title="People"
          sub="Lowest compliance first · behind = a month missing, late or short · click to open the timesheet"
          actions={
            <Segmented
              ariaLabel="Show"
              value={view}
              options={[
                { id: "behind", label: `Behind (${countOf("behind")})` },
                { id: "missing", label: `Missing (${countOf("missing")})` },
                ...(dates?.recorded ? [{ id: "late" as const, label: `Late (${countOf("late")})` }] : []),
                { id: "uncompleted", label: `Uncompleted (${countOf("uncompleted")})` },
                { id: "pending", label: `Awaiting approval (${countOf("pending")})` },
                { id: "complete", label: `Complete every month (${countOf("complete")})` },
                { id: "all", label: "Everyone" },
              ]}
              onChange={setView}
            />
          }
          flush
          maxBodyHeight={DASHBOARD_TABLE_MAX_H}
        >
          <PeopleComplianceTable rows={shown} />
        </Panel>
      </div>
    </>
  );
}

function SubmissionRow({ label, c, lateKnown, strong }: { label: string; c: TimesheetSubmissionCounts; lateKnown: boolean; strong?: boolean }) {
  const n = (v: number, tone?: string) => <td className={cn("num mono-tnum", v > 0 && tone)}>{v || "—"}</td>;
  return (
    <tr className={cn(strong && "strong bg-bg-subtle")}>
      <td className="whitespace-nowrap">{label}</td>
      <td className="num mono-tnum">{c.due}</td>
      {n(c.unsubmitted, "text-red")}
      {lateKnown ? n(c.late, "text-amber") : <td className="num text-text-3">—</td>}
      {n(c.uncompleted, "text-amber")}
      {n(c.complete)}
    </tr>
  );
}
