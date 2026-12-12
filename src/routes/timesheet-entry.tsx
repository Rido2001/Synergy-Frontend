// Timesheet Entry — the time-entry grid. Opened standalone (defaults to the current
// month) or deep-linked from the Timesheets list with ?year=&month= (month is 0-11).
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { TimesheetGrid } from "@/components/TimesheetGrid";
import { getTasksForTimesheets } from "@/lib/data-api";
import { approvedKeysFromEntries, entriesFromApi, memosFromApi } from "@/lib/timesheet";

export default function TimesheetEntry() {
  const [searchParams] = useSearchParams();

  // Initial period: from ?year=&month= when both are present (month is a 0-11 index,
  // e.g. from a Timesheets list row); otherwise the current month.
  const [period, setPeriod] = useState(() => {
    const yearParam = searchParams.get("year");
    const monthParam = searchParams.get("month");
    const year = Number(yearParam);
    const month = Number(monthParam);
    if (yearParam && monthParam !== null && Number.isFinite(year) && Number.isFinite(month)) {
      return { year, month };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const { data, isLoading, isError, error, isPlaceholderData, isFetching, refetch } = useQuery({
    queryKey: ["timesheet-tasks", period.year, period.month],
    queryFn: () => getTasksForTimesheets(period),
    // Keep the previous month on screen while the next one loads, so the grid doesn't flash away.
    placeholderData: keepPreviousData,
  });

  // react-query keeps `data` referentially stable between renders, so this memo
  // yields a stable object — the grid's initialEntries effect won't wipe edits.
  const initialEntries = useMemo(() => entriesFromApi(data?.entries ?? []), [data]);
  const initialMemos = useMemo(() => memosFromApi(data?.entries ?? []), [data]);
  const approvedKeys = useMemo(() => approvedKeysFromEntries(data?.entries ?? []), [data]);

  return (
    <div className="page-body">
      {isLoading ? (
        <div style={{ display: "grid", placeItems: "center", padding: 48 }}>
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      ) : isError || !data ? (
        <div className="muted" style={{ padding: 40, textAlign: "center" }}>
          <p>{error instanceof Error ? error.message : "Couldn't load your timesheet tasks."}</p>
          <button className="btn" style={{ marginTop: 12 }} disabled={isFetching} onClick={() => void refetch()}>
            {isFetching ? "Retrying…" : "Retry"}
          </button>
        </div>
      ) : (
        <div
          aria-busy={isPlaceholderData || undefined}
          className={isPlaceholderData ? "pointer-events-none opacity-60 transition-opacity" : "transition-opacity"}
        >
          <TimesheetGrid
            title="Timesheet Entry"
            comments={data.comments}
            sections={data.sections}
            initialEntries={initialEntries}
            initialMemos={initialMemos}
            approvedKeys={approvedKeys}
            initialYear={period.year}
            initialMonth={period.month}
            status={data.status}
            periodClosed={data.periodClosed}
            onPeriodChange={setPeriod}
          />
        </div>
      )}
    </div>
  );
}
