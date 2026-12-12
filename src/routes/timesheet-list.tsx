// Timesheet lists (GET_TIMESHEET_LISTS), filterable by month/year. Two scopes:
// - "own": the current user's own months; a row opens their whole month (all projects,
//   presales and admin lines).
// - "resources": other people's timesheets the role may see (never the user's own);
//   project managers also get a Project column and project-scoped drill-in.
import { useCallback, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, PageHead, Tag } from "@/components/ui-kit";
import { Select } from "@/components/ui/select";
import PaginatedTable, {
  type ColumnDefinition,
  type TableState,
} from "@/components/PaginatedTable";
import { getTimesheetLists, type TimesheetListRow } from "@/lib/data-api";
import { MONTH_NAMES } from "@/lib/timesheet";
import { useUser } from "@/context/UserContext";
import { STATUS_COLOR } from "@/lib/status-color";

/** Resolve a 0-11 month index from the backend's month value (a name like "August", or a number). */
function monthIndexOf(month: string): number {
  const byName = MONTH_NAMES.indexOf(month);
  if (byName >= 0) return byName;
  const n = Number(month);
  return Number.isFinite(n) ? n : 0;
}

export default function TimesheetList({ scope = "resources" }: { scope?: "own" | "resources" }) {
  const navigate = useNavigate();
  const { user } = useUser();
  const isOwn = scope === "own";
  const isPM = !isOwn && user.roleId === "project_manager";
  const isDeptLeader = !isOwn && user.roleId === "department_leader";

  const [data, setData] = useState<TimesheetListRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);

  // Filters live in page state; a ref keeps them fresh for the stable handleStateChange,
  // and resetSignal forces PaginatedTable back to page 1 + a refetch when they change.
  const [month, setMonth] = useState(""); // "" = all months, else "0".."11"
  const [year, setYear] = useState("");
  const [status, setStatus] = useState(""); // "" = any line status
  const [resetSignal, setResetSignal] = useState(0);
  const filtersRef = useRef({ month, year, status });
  filtersRef.current = { month, year, status };

  const columns = useMemo<ColumnDefinition<TimesheetListRow>[]>(() => {
    const cols: ColumnDefinition<TimesheetListRow>[] = [
      { key: "year", header: "Year", className: "tabular-nums", render: (_, row) => row.year || "—" },
      { key: "month", header: "Month", render: (_, row) => row.month || "—" },
    ];
    if (!isOwn) {
      cols.push({
        key: "employee",
        header: "Employee",
        render: (_, row) => <span className="font-medium text-text-1">{row.employee?.name || "—"}</span>,
      });
    }
    if (isOwn || isDeptLeader) {
      cols.push({ key: "status", header: "Status", render: (_, row) => row?.status?.name ? <Tag color={STATUS_COLOR[row.status.name] ?? "slate"}>{row.status.name}</Tag> : "" });
    }
    if (isPM) {
      cols.push({ key: "project", header: "Project", render: (_, row) => row.project?.name || "—" });
      cols.push({ key: "status", header: "Status", render: (_, row) => row?.status?.name ? <Tag color={STATUS_COLOR[row?.status?.name]}>{row.status.name}</Tag> : '' });
    }
    return cols;
  }, [isPM, isOwn, isDeptLeader]);

  const handleStateChange = useCallback(async (state: TableState) => {
    setLoading(true);
    try {
      const { month, year, status } = filtersRef.current;
      const res = await getTimesheetLists({
        page: state.page,
        pageSize: state.pageSize,
        month: month === "" ? undefined : Number(month),
        year: year.trim() || undefined,
        scope,
        q: state.search.trim() || undefined,
        status: status || undefined,
      });
      setData(res.data);
      setTotalCount(res.totalCount);
    } catch {
      setData([]);
      setTotalCount(0);
    } finally {
      setLoading(false);
    }
  }, [scope]);

  const goToDetail = (row: TimesheetListRow) => {
    const params = new URLSearchParams({
      year: String(row.year),
      month: String(monthIndexOf(row.month)),
      name: row.employee?.name ?? "",
    });
    // Own months open the whole month (no project); resource rows keep their project context.
    if (isOwn) params.set("from", "own");
    else if (row.project?.id) params.set("project", row.project.id);
    navigate(`/timesheets/${encodeURIComponent(row.employee?.id ?? "")}?${params.toString()}`);
  };

  return (
    <>
      <PageHead
        title={isOwn ? "Own Timesheet" : "Resource Timesheets"}
        subtitle={isOwn ? "Your timesheets by month" : "Timesheets of the resources you manage"}
        actions={
          isOwn ? (
            <button className="btn primary" onClick={() => navigate("/timesheet-entry")}>
              <Icon name="clock" size={13} />
              Enter time
            </button>
          ) : undefined
        }
      />
      <div className="page-body">
        <div className="flex flex-wrap items-end gap-3" style={{ marginBottom: 12 }}>
          <label className="field" style={{ width: 200 }}>
            <span className="field-label">Month</span>
            <Select
              ariaLabel="Filter by month"
              value={month}
              options={[
                { value: "", label: "All months" },
                ...MONTH_NAMES.map((name, i) => ({ value: String(i), label: name })),
              ]}
              onChange={(v) => {
                setMonth(v);
                setResetSignal((n) => n + 1);
              }}
            />
          </label>
          <label className="field" style={{ width: 140 }}>
            <span className="field-label">Year</span>
            <input
              className="inp"
              inputMode="numeric"
              placeholder="e.g. 2026"
              value={year}
              onChange={(e) => {
                const yearInput = e.target.value || ''
                setYear(yearInput);
                if (yearInput.length >= 4) {
                  setResetSignal((n) => n + 1);
                } 
              }}
            />
          </label>
          {!isOwn && (
            <label className="field" style={{ width: 200 }}>
              <span className="field-label">Status</span>
              <Select
                ariaLabel="Filter by status"
                value={status}
                options={[
                  { value: "", label: "All statuses" },
                  { value: "draft", label: "Filled (draft)" },
                  { value: "Pending Approval", label: "Submitted (pending approval)" },
                  { value: "Approved", label: "Approved" },
                  { value: "Rejected", label: "Rejected" },
                ]}
                onChange={(v) => {
                  setStatus(v);
                  setResetSignal((n) => n + 1);
                }}
              />
            </label>
          )}
        </div>
        <PaginatedTable
          data={data}
          totalCount={totalCount}
          columns={columns}
          searchKeys={isOwn ? [] : ["employee"]}
          searchPlaceholder="Search employee ..."
          loading={loading}
          onStateChange={handleStateChange}
          onRowClick={goToDetail}
          resetSignal={resetSignal}
        />
      </div>
    </>
  );
}
