// Timesheets Pending Approval — approver queue driven by GET_TIMESHEET_PENDING_APPROVAL.
// The backend returns one row per (resource, period, project) already filtered to the
// "Pending Approval" status, so there is no period picker — every pending item is listed.
import { useMemo, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { PageHead, Icon, Empty, Tag } from "@/components/ui-kit";
import { getTimesheetPendingApproval, type PendingTimesheet } from "@/lib/data-api";
import { MONTH_NAMES } from "@/lib/timesheet";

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

export default function TimesheetPendingApproval() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");

  const {
    data: pending = [],
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ["timesheet-pending-approval"],
    queryFn: getTimesheetPendingApproval,
  });

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return pending;
    return pending.filter(
      (t) =>
        t.resource.name.toLowerCase().includes(needle) ||
        t.project.name.toLowerCase().includes(needle),
    );
  }, [pending, q]);

  const openDetail = (item: PendingTimesheet) => {
    const monthIndex = MONTH_NAMES.indexOf(item.month); // stored as a month name
    const params = new URLSearchParams({
      year: String(item.year),
      month: String(monthIndex >= 0 ? monthIndex : 0),
      name: item.resource.name,
      project: item.project.id,
      projectName: item.project.name,
    });
    navigate(`/approvals/${encodeURIComponent(item.resource.id)}?${params.toString()}`);
  };

  return (
    <>
      <PageHead
        title="Timesheet Approvals"
        subtitle="Review and approve or reject submitted timesheets"
        actions={
          <div className="flex items-center gap-2" style={{ position: "relative" }}>
            <Icon
              name="search"
              size={14}
              style={{ position: "absolute", left: 10, color: "var(--text-3)" }}
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search resource or project…"
              aria-label="Search"
              style={{ ...field, width: 260, paddingLeft: 30 }}
            />
          </div>
        }
      />
      <div className="page-body">
        <div className="card" style={{ padding: 0 }}>
          <table className="table">
            <thead>
              <tr>
                <th>Resource</th>
                <th>Project</th>
                <th>Period</th>
                <th className="num">Tasks</th>
                <th className="right"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t, i) => (
                <tr key={`${t.resource.id}-${t.project.id}-${t.year}-${t.month}-${i}`}>
                  <td>
                    <div className="flex items-center gap-2">
                      <div>
                        <div className="strong">{t.resource.name}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <Tag color="indigo" outline>
                      {t.project.name}
                    </Tag>
                  </td>
                  <td className="muted">
                    {t.month} {t.year}
                  </td>
                  <td className="num mono-tnum">{t.totalTasks}</td>
                  <td className="right">
                    <button className="btn primary sm" onClick={() => openDetail(t)}>
                      <Icon name="eye" size={12} />
                      Review
                    </button>
                  </td>
                </tr>
              ))}
              {!isLoading && !isError && rows.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <Empty
                      icon="check"
                      title={q.trim() ? "No matches" : "Nothing pending"}
                      sub={
                        q.trim()
                          ? "Try a different search."
                          : "All submitted timesheets have been reviewed."
                      }
                    />
                  </td>
                </tr>
              )}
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
                  <td colSpan={5} style={{ padding: 40, textAlign: "center", color: "var(--red)" }}>
                    {error instanceof Error ? error.message : "Couldn't load pending timesheets."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
