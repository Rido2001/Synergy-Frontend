// Tables shared across the exec pages: projects with per-dimension RAG, rollup hierarchies,
// people utilisation and people timesheet compliance. Rows drill into the project scorecard /
// logged-time breakdown / timesheet detail.
import { Fragment, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "@/components/chrome/EmptyState";
import { Tag } from "@/components/data-display/Tag";
import { ConsumedBar } from "@/components/data-display/ProgressBar";
import type { ExecPersonCompliance, ExecPersonUtil, ExecProjectRow, ExecRollup, ExecRollupNode, Rag, TimeStatus } from "@/lib/data-api";
import { cn, fmtMoney } from "@/lib/utils";
import { HealthPills, RagCell, employmentNote, fmtHours, fmtPct, monthLabel, useExecFilters } from "./_exec-lib";
import { BUCKET_META, EMPTY_BREAKDOWN, LoggedTimeModal, bucketOf, fmtDays } from "./_exec-utilisation";
import { rowLink, rowToggle } from "@/lib/row-link";

// Schedule RAG in words: past end / far behind baseline, behind baseline, on or ahead of baseline
const SCHEDULE_LABEL: Record<Rag, string> = { R: "Late", A: "Slipping", G: "On time" };

export function ProjectRagTable({ rows, emptyLabel }: { rows: ExecProjectRow[]; emptyLabel: string }) {
  const navigate = useNavigate();
  if (!rows.length) return <EmptyState title={emptyLabel} />;
  return (
    <table className="table wrap">
      <thead>
        <tr>
          <th>Project</th>
          <th>Department</th>
          <th>PM</th>
          <th className="num">Revenue</th>
          <th className="text-center">vs Plan</th>
          <th className="num">Budget used</th>
          <th className="text-center">Schedule</th>
          <th className="text-center">Overall</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.id} {...rowLink(() => navigate(`/scorecard/${p.id}`), `Open ${p.name} scorecard`)}>
            <td style={{ minWidth: 200, maxWidth: 260 }}>
              <div className="strong truncate">{p.name}</div>
              <div className="muted text-xs">
                {p.ref} · {p.customer?.name || "—"}
              </div>
            </td>
            <td className="text-xs">{p.department?.name || "—"}</td>
            <td className="whitespace-nowrap text-xs">{p.projectManager?.name || "—"}</td>
            <td className="num mono-tnum">{fmtMoney(p.revenue)}</td>
            <td className="text-center">
              <RagCell rag={p.revenueRag} title={`Plan to date ${fmtMoney(p.plan)}`}>
                {p.revenueVarPct == null ? "—" : `${p.revenueVarPct >= 0 ? "+" : ""}${p.revenueVarPct.toFixed(0)}%`}
              </RagCell>
            </td>
            <td className="num" style={{ minWidth: 130 }}>
              {p.approvedBudget > 0 ? (
                <div className="flex items-center gap-2">
                  <ConsumedBar actual={p.actualBudget} committed={p.committedBudget} budget={p.approvedBudget} />
                  <span className="mono-tnum w-9 text-right">{fmtPct(p.consumedPct)}</span>
                </div>
              ) : (
                "—"
              )}
            </td>
            <td className="text-center">
              <RagCell rag={p.scheduleRag} title={p.endDate ? `Ends ${p.endDate}` : undefined}>
                {p.scheduleRag ? SCHEDULE_LABEL[p.scheduleRag] : "—"}
              </RagCell>
            </td>
            <td className="text-center">
              <RagCell rag={p.overallRag}>{p.overallRag ?? "—"}</RagCell>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Shared rollup columns (revenue, plan variance, GP, budget use, health) for one row. */
function RollupCells({ r }: { r: ExecRollup | ExecProjectRow }) {
  return (
    <>
      <td className="num mono-tnum">{fmtMoney(r.revenue)}</td>
      <td className="num mono-tnum text-text-3">{fmtMoney(r.plan)}</td>
      <td className="text-center">
        <RagCell rag={r.revenueRag}>{r.revenueVarPct == null ? "—" : `${r.revenueVarPct >= 0 ? "+" : ""}${r.revenueVarPct.toFixed(1)}%`}</RagCell>
      </td>
      <td className={cn("num mono-tnum", r.grossProfit < 0 && "text-red")}>{fmtMoney(r.grossProfit)}</td>
      <td className="num mono-tnum">{fmtPct(r.gpPct, 1)}</td>
      <td className="num" style={{ minWidth: 130 }}>
        {r.approvedBudget > 0 ? (
          <div className="flex items-center gap-2">
            <ConsumedBar actual={r.actualBudget} committed={r.committedBudget} budget={r.approvedBudget} />
            <span className="mono-tnum w-9 text-right">{fmtPct(r.consumedPct)}</span>
          </div>
        ) : (
          "—"
        )}
      </td>
    </>
  );
}

/** Expandable hierarchy of rollups (e.g. domain → sub-domain → customer) ending in the projects,
 *  which open the project scorecard. `levels` names each depth for the row captions; `open` /
 *  `onToggle` come from useToggleSet so the caller can expand rows from a chart click. Keys are
 *  the "/"-joined ids of the path. */
export function RollupTreeTable({
  nodes,
  levels,
  open,
  onToggle,
  emptyLabel = "Nothing to show for this selection",
  extraColumn,
}: {
  nodes: ExecRollupNode[];
  levels: string[];
  open: Set<string>;
  onToggle: (key: string) => void;
  emptyLabel?: string;
  /** One more numeric column for the rollup rows (project rows show "—"). */
  extraColumn?: { header: string; value: (node: ExecRollupNode) => ReactNode };
}) {
  const navigate = useNavigate();
  if (!nodes.length) return <EmptyState title={emptyLabel} />;

  const indent = (depth: number) => ({ paddingLeft: 14 + depth * 20 });

  const renderNodes = (list: ExecRollupNode[], depth: number, parentKey: string): ReactNode =>
    list.map((n) => {
      const key = parentKey ? `${parentKey}/${n.id || n.name}` : n.id || n.name;
      const isOpen = open.has(key);
      const hasKids = !!(n.children?.length || n.projects?.length);
      return (
        <Fragment key={key}>
          <tr data-rollup-key={key} {...(hasKids ? rowToggle(() => onToggle(key), isOpen) : {})} className={cn(depth === 0 && "bg-bg-subtle", isOpen && "selected")}>
            <td style={{ ...indent(depth), minWidth: 240 }}>
              <span className="flex items-center gap-1.5">
                {hasKids ? isOpen ? <ChevronDown size={14} className="shrink-0" /> : <ChevronRight size={14} className="shrink-0" /> : <span className="w-[14px]" />}
                <span className={cn("truncate", depth === 0 ? "strong" : "font-medium")}>{n.name}</span>
              </span>
              <div className="muted text-xs" style={{ paddingLeft: 20 }}>
                {levels[depth]} · {n.projectCount} project{n.projectCount === 1 ? "" : "s"}
              </div>
            </td>
            <RollupCells r={n} />
            {extraColumn && <td className="num mono-tnum">{extraColumn.value(n)}</td>}
            <td>
              <HealthPills health={n.health} />
            </td>
          </tr>
          {isOpen && n.children && renderNodes(n.children, depth + 1, key)}
          {isOpen &&
            n.projects?.map((p) => (
              <tr key={`${key}/p${p.id}`} {...rowLink(() => navigate(`/scorecard/${p.id}`), `Open ${p.name} scorecard`)}>
                <td style={{ ...indent(depth + 1), minWidth: 240 }}>
                  <div className="strong truncate" style={{ paddingLeft: 20 }}>
                    {p.name}
                  </div>
                  <div className="muted text-xs" style={{ paddingLeft: 20 }}>
                    Project · {p.ref} · {p.projectManager?.name || "—"}
                  </div>
                </td>
                <RollupCells r={p} />
                {extraColumn && <td className="num text-text-3">—</td>}
                <td>{p.overallRag ? <RagCell rag={p.overallRag}>{p.overallRag}</RagCell> : <span className="text-text-3">—</span>}</td>
              </tr>
            ))}
        </Fragment>
      );
    });

  return (
    <table className="table wrap">
      <thead>
        <tr>
          <th>{levels.join(" / ")}</th>
          <th className="num">Revenue</th>
          <th className="num">Plan</th>
          <th className="text-center">vs Plan</th>
          <th className="num">Gross profit</th>
          <th className="num">GP %</th>
          <th className="num">Budget used</th>
          {extraColumn && <th className="num">{extraColumn.header}</th>}
          <th>Health</th>
        </tr>
      </thead>
      <tbody>{renderNodes(nodes, 0, "")}</tbody>
    </table>
  );
}

/** People utilisation in days; a row opens that person's logged time for the filtered period (the same
 *  figures as the row — not allocations). Band and RAG use the single utilisation scheme. */
export function PeopleUtilTable({ rows }: { rows: ExecPersonUtil[] }) {
  const { filters } = useExecFilters();
  const [sel, setSel] = useState<ExecPersonUtil | null>(null);
  if (!rows.length) return <EmptyState title="No resources" description="No active job resources match these filters." />;

  return (
    <>
      <table className="table wrap">
        <thead>
          <tr>
            <th>Resource</th>
            <th>Department</th>
            <th className="num">Capacity</th>
            <th className="num">Logged</th>
            <th className="num">Billable</th>
            <th className="num">Project planned</th>
            <th className="text-center">Utilisation</th>
            <th>Band</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const note = employmentNote(p, filters.from);
            return (
              <tr key={p.id} {...rowLink(() => setSel(p), `Open ${p.name}`)}>
                <td style={{ minWidth: 170 }}>
                  <div className="strong">{p.name}</div>
                  <div className="muted text-xs">{p.jobTitle || "—"}</div>
                  {note && <div className="muted text-xs">{note}</div>}
                </td>
                <td className="text-xs">{p.department?.name || "—"}</td>
                <td className="num mono-tnum text-text-3">{fmtDays(p.capacity)}</td>
                <td className="num mono-tnum">{fmtDays(p.actual)}</td>
                <td className="num mono-tnum">{fmtDays(p.billable)}</td>
                <td className="num mono-tnum">{fmtDays(p.planned)}</td>
                <td className="text-center">
                  <RagCell rag={p.rag ?? null}>{fmtPct(p.utilisationPct)}</RagCell>
                </td>
                <td>
                  <Tag color={BUCKET_META[bucketOf(p.utilisationPct)].color}>{BUCKET_META[bucketOf(p.utilisationPct)].label}</Tag>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {sel && (
        <LoggedTimeModal
          resource={sel}
          department={sel.department}
          capacity={sel.capacity}
          breakdown={sel.breakdown ?? EMPTY_BREAKDOWN}
          from={filters.from ?? ""}
          to={filters.to ?? ""}
          onClose={() => setSel(null)}
        />
      )}
    </>
  );
}

const STATUS_COLOR: Record<TimeStatus, "slate" | "blue" | "amber" | "green"> = {
  "Not Submitted": "slate",
  Draft: "blue",
  Pending: "amber",
  Approved: "green",
};

/** Timesheet compliance per person; a row opens that person's timesheet for the latest missing
 *  month (or the last month of the period). */
export function PeopleComplianceTable({ rows }: { rows: ExecPersonCompliance[] }) {
  const navigate = useNavigate();
  const { filters } = useExecFilters();
  if (!rows.length) return <EmptyState title="No resources" description="No active job resources match these filters." />;

  const open = (p: ExecPersonCompliance) => {
    const month = p.missingMonths[p.missingMonths.length - 1] ?? filters.to ?? "";
    const qs = new URLSearchParams({ name: p.name, year: month.slice(0, 4), month: String(Number(month.slice(5, 7)) - 1) });
    navigate(`/timesheets/${p.id}?${qs.toString()}`);
  };

  return (
    <table className="table wrap">
      <thead>
        <tr>
          <th>Resource</th>
          <th>Department</th>
          <th className="text-center">Compliance</th>
          <th className="num">Months</th>
          <th className="num">Submitted</th>
          <th className="num">Expected</th>
          <th>Latest</th>
          <th>Missing</th>
          <th title="Submitted after the month's last day">Late</th>
          <th title="Fewer hours than working days × 8">Uncompleted</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => {
          const note = employmentNote(p, filters.from);
          return (
            <tr key={p.id} {...rowLink(() => open(p), `Open ${p.name}`)}>
              <td style={{ minWidth: 160 }}>
                <div className="strong">{p.name}</div>
                {note && <div className="muted text-xs">{note}</div>}
              </td>
              <td className="text-xs">{p.department?.name || "—"}</td>
              <td className="text-center">
                <RagCell rag={p.rag}>{fmtPct(p.compliancePct)}</RagCell>
              </td>
              <td className="num mono-tnum">
                {p.monthsSubmitted}/{p.monthsDue}
              </td>
              <td className="num mono-tnum">{fmtHours(p.submitted)}</td>
              <td className="num mono-tnum text-text-3">{fmtHours(p.expected)}</td>
              <td>
                <Tag color={STATUS_COLOR[p.lastStatus]}>{p.lastStatus}</Tag>
              </td>
              <td className="text-xs text-text-3" style={{ maxWidth: 200 }}>
                {p.missingMonths.length ? p.missingMonths.map(monthLabel).join(", ") : "—"}
              </td>
              <td className={cn("text-xs", p.lateMonths?.length ? "text-amber" : "text-text-3")} style={{ maxWidth: 160 }}>
                {p.lateMonths?.length ? p.lateMonths.map(monthLabel).join(", ") : "—"}
              </td>
              <td className={cn("text-xs", p.uncompletedMonths?.length ? "text-amber" : "text-text-3")} style={{ maxWidth: 160 }}>
                {p.uncompletedMonths?.length ? p.uncompletedMonths.map(monthLabel).join(", ") : "—"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
