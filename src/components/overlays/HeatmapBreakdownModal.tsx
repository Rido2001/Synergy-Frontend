import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Tag, Empty } from "@/components/ui-kit";
import { getResourceUtilizationDetails, type HeatmapResource } from "@/lib/data-api";
import { hoursInRange } from "@/lib/heatmap";

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Modal showing one resource's allocation for the clicked week: billable vs non-billable totals plus a
 * single unified table of all Project and CRM task lines. Data comes from GET_RESOURCES_UTILIZATION_DETAILS
 * (tasks overlapping the clicked week); each line shows its share of hours for that week, spread over the
 * task's working days the same way as the grid. The header's util%/hours come from the clicked grid cell.
 */
export function HeatmapBreakdownModal({
  resource,
  weekLabel,
  pct,
  cellHours,
  capacityHours,
  dateFrom,
  dateTo,
  onClose,
}: {
  resource: HeatmapResource;
  weekLabel: string;
  pct: number;
  cellHours: number;
  /** Working hours in the clicked week. */
  capacityHours: number;
  /** Clicked week's first/last day as `YYYY-MM-DD`, sent to scope the backend to that week. */
  dateFrom: string;
  dateTo: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["resource-util-details", resource.id, dateFrom, dateTo],
    queryFn: () => getResourceUtilizationDetails(resource.id, dateFrom, dateTo),
  });

  // This week's share of each task's hours
  const lines = useMemo(
    () =>
      (data ?? [])
        .map((l) => ({
          ...l,
          estimatedWork: round1(hoursInRange({ start: l.startIso, end: l.endIso, hours: l.estimatedWork }, dateFrom, dateTo)),
        }))
        .filter((l) => l.estimatedWork > 0),
    [data, dateFrom, dateTo],
  );
  const hours = round1(lines.reduce((a, l) => a + (l.estimatedWork || 0), 0));
  const billable = round1(lines.filter((l) => l.billable).reduce((a, l) => a + (l.estimatedWork || 0), 0));
  const nonBillable = round1(hours - billable);
  const billPct = hours ? Math.round((billable / hours) * 100) : 0;

  // A single list of all task lines, tagged by source (Project = billable assignment, CRM = task),
  // billable first then largest hours.
  const rows = useMemo(
    () =>
      lines
        .map((l) => ({ ...l, source: l.billable ? ("Project" as const) : ("CRM" as const) }))
        .sort((a, c) => Number(c.billable) - Number(a.billable) || (c.estimatedWork || 0) - (a.estimatedWork || 0)),
    [lines],
  );

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="modal heat-modal" role="dialog" aria-modal="true" aria-label="Resource breakdown">
        <div className="modal-head">
          <div>
            <div className="modal-title">
              {resource.name} · week of {weekLabel}
            </div>
            <div className="modal-sub">
              {resource.jobTitle || "—"} · {pct}% of {capacityHours}h capacity · {cellHours}h allocated
            </div>
          </div>
          <span className="spacer" />
          <button className="btn ghost sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal-body">
          {isLoading ? (
            <div className="grid place-items-center py-16">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            </div>
          ) : isError ? (
            <Empty
              icon="grid"
              title="Couldn't load breakdown"
              sub="This resource's allocation is unavailable right now. Please try again."
            />
          ) : (
            <>
              <div className="heat-stats">
                <Stat label="Allocated" value={`${hours}h`} />
                <Stat label="Billable" value={`${billable}h`} tone="green" />
                <Stat label="Non-billable" value={`${nonBillable}h`} tone="amber" />
                <Stat label="Billable share" value={`${billPct}%`} />
              </div>

              <div className="heat-split">
                <span className="heat-split-bar">
                  <span className="bill" style={{ width: `${billPct}%` }} />
                  <span className="nonbill" style={{ width: `${100 - billPct}%` }} />
                </span>
                <span className="muted text-xs">
                  Billable {billPct}% · Non-billable {100 - billPct}%
                </span>
              </div>

              <div className="heat-section">
                <div className="heat-section-head">
                  <span className="strong">Tasks this week</span>
                  <span className="muted text-xs mono-tnum">
                    {rows.length} tasks · {hours}h total
                  </span>
                </div>
                {rows.length === 0 ? (
                  <div className="muted text-sm">No hours recorded.</div>
                ) : (
                  <div className="heat-section-scroll">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Task</th>
                          <th>Project / Record</th>
                          <th>Source</th>
                          <th>Type</th>
                          <th className="num">Hours</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((l) => (
                          <tr key={l.id}>
                            <td className="strong">{l.name}</td>
                            <td className="muted">{l.project?.name || "—"}</td>
                            <td>
                              <Tag color={l.source === "Project" ? "blue" : "violet"}>{l.source}</Tag>
                            </td>
                            <td>
                              <Tag color={l.billable ? "green" : "slate"}>
                                {l.billable ? "Billable" : "Non-billable"}
                              </Tag>
                            </td>
                            <td className="num mono-tnum">{l.estimatedWork}h</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
        <div className="modal-foot">
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "green" | "amber" }) {
  return (
    <div className="heat-stat">
      <div className="heat-stat-label">{label}</div>
      <div className={`heat-stat-value mono-tnum ${tone ?? ""}`}>{value}</div>
    </div>
  );
}
