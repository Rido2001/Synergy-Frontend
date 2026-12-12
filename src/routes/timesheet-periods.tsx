// Timesheet Periods — PMO closes months for timesheet entry (GET_TIMESHEET_PERIODS / SET_TIMESHEET_PERIOD).
// A closed month takes no saves or submits; the backend enforces it, the entry grid just shows it locked.
import { useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHead, Icon, Tag } from "@/components/ui-kit";
import { Modal } from "@/components/overlays/Modal";
import { getTimesheetPeriods, setTimesheetPeriod } from "@/lib/data-api";
import { MONTH_NAMES } from "@/lib/timesheet";
import { toast } from "@/lib/toast";

const field: CSSProperties = {
  height: 32,
  padding: "0 10px",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius)",
  background: "var(--surface)",
  color: "var(--text)",
  fontSize: 13,
  outline: "none",
};

export default function TimesheetPeriods() {
  const qc = useQueryClient();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  // "Close all up to" defaults to last month (1-12)
  const [upToMonth, setUpToMonth] = useState(now.getMonth() === 0 ? 12 : now.getMonth());
  const [confirmUpTo, setConfirmUpTo] = useState(false);
  /** Month being written (1-12), or "upTo" for the bulk close. */
  const [busy, setBusy] = useState<number | "upTo" | null>(null);

  const { data: periods = [], isLoading, isError, error } = useQuery({
    queryKey: ["timesheet-periods", year],
    queryFn: () => getTimesheetPeriods(year),
  });

  async function apply(args: { subaction: "CLOSE" | "REOPEN"; month: number; upTo?: boolean }) {
    setBusy(args.upTo ? "upTo" : args.month);
    try {
      const message = await setTimesheetPeriod({ ...args, year });
      await qc.invalidateQueries({ queryKey: ["timesheet-periods"] });
      toast.success(message || "Timesheet period updated");
      setConfirmUpTo(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the period.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHead
        title="Timesheet Periods"
        subtitle="Close months to stop timesheet entry and submission"
        actions={
          <div className="flex items-center gap-2">
            <button className="btn sm" aria-label="Previous year" onClick={() => setYear(year - 1)}>
              <Icon name="chevLeft" size={12} />
            </button>
            <span className="strong mono-tnum">{year}</span>
            <button className="btn sm" aria-label="Next year" onClick={() => setYear(year + 1)}>
              <Icon name="chevRight" size={12} />
            </button>
          </div>
        }
      />
      <div className="page-body">
        <div className="card flex flex-wrap items-center gap-3 p-2" style={{ marginBottom: 16 }}>
          <span>Close all months up to and including</span>
          <select
            value={upToMonth}
            onChange={(e) => setUpToMonth(Number(e.target.value))}
            aria-label="Close up to month"
            style={field}
          >
            {MONTH_NAMES.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </select>
          <span className="strong">{year}</span>
          <button className="btn primary sm" disabled={busy !== null} onClick={() => setConfirmUpTo(true)}>
            <Icon name="check" size={12} />
            Close
          </button>
        </div>

        <div className="card" style={{ padding: 0 }}>
          <table className="table">
            <thead>
              <tr>
                <th>Month</th>
                <th>Status</th>
                <th>Changed by</th>
                <th>Changed on</th>
                <th className="right"></th>
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => (
                <tr key={p.month}>
                  <td className="strong">
                    {MONTH_NAMES[p.month - 1]} {year}
                  </td>
                  <td>
                    <Tag color={p.closed ? "red" : "green"} dot>
                      {p.closed ? "Closed" : "Open"}
                    </Tag>
                  </td>
                  <td className="muted">{p.changedBy?.name || "—"}</td>
                  <td className="muted">{p.changedOn || "—"}</td>
                  <td className="right">
                    <button
                      className={p.closed ? "btn sm" : "btn primary sm"}
                      disabled={busy !== null}
                      onClick={() => apply({ subaction: p.closed ? "REOPEN" : "CLOSE", month: p.month })}
                    >
                      {busy === p.month ? "Saving…" : p.closed ? "Reopen" : "Close"}
                    </button>
                  </td>
                </tr>
              ))}
              {isLoading && (
                <tr>
                  <td colSpan={5} style={{ padding: 40, textAlign: "center" }}>
                    <div
                      className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent"
                      style={{ margin: "0 auto" }}
                    />
                  </td>
                </tr>
              )}
              {isError && (
                <tr>
                  <td colSpan={5} className="muted" style={{ padding: 40, textAlign: "center" }}>
                    {error instanceof Error ? error.message : "Couldn't load timesheet periods."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={confirmUpTo}
        onOpenChange={(open) => busy === null && setConfirmUpTo(open)}
        title="Close timesheet periods"
        footer={
          <>
            <button className="btn" disabled={busy !== null} onClick={() => setConfirmUpTo(false)}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={busy !== null}
              onClick={() => apply({ subaction: "CLOSE", month: upToMonth, upTo: true })}
            >
              {busy === "upTo" ? "Closing…" : "Close months"}
            </button>
          </>
        }
      >
        <p>
          Every month up to and including {MONTH_NAMES[upToMonth - 1]} {year} will be closed. Nobody can
          save or submit timesheets in a closed month until PMO reopens it.
        </p>
      </Modal>
    </>
  );
}
