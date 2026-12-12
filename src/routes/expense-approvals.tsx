// Expense Reports Pending Approval — approver queue driven by GET_EXPENSE_REPORTS with the
// backend's pendingApproval filter (returns only Pending-Approval reports, role-scoped server-side).
// Rendered as a card/list of clickable rows; each opens the existing detail page to approve/reject.
import { useMemo, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { PageHead, Icon, Empty, Tag, StatusTag } from "@/components/ui-kit";
import { getExpenseReports } from "@/lib/data-api";
import { formatAmount } from "@/lib/utils";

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

/** Two-letter initials from an employee name ("Jane A. Doe" -> "JD"). */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] ?? "");
  return (first + last).toUpperCase();
}

/** Deterministic soft-tinted avatar (mirrors ui-kit Avatar's hue math). */
function ResourceAvatar({ name }: { name: string }) {
  const initials = initialsOf(name);
  const hue = (initials.charCodeAt(0) * 31 + (initials.charCodeAt(1) || 0)) % 360;
  return (
    <span
      className="avatar sm"
      title={name}
      style={{
        background: `oklch(0.94 0.04 ${hue})`,
        color: `oklch(0.42 0.13 ${hue})`,
        borderColor: "transparent",
      }}
    >
      {initials}
    </span>
  );
}

export default function ExpensePendingApproval() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");

  const {
    data: result,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ["expense-pending-approval"],
    queryFn: () => getExpenseReports({ page: 1, pageSize: 100, pendingApproval: true }),
  });

  const pending = result?.data ?? [];

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return pending;
    return pending.filter(
      (r) =>
        r.employee.toLowerCase().includes(needle) ||
        r.project.toLowerCase().includes(needle) ||
        r.reference.toLowerCase().includes(needle),
    );
  }, [pending, q]);

  return (
    <>
      <PageHead
        title="Expense Approvals"
        subtitle="Review and approve or reject submitted expense requests"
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
              placeholder="Search employee, project or reference…"
              aria-label="Search"
              style={{ ...field, width: 280, paddingLeft: 30 }}
            />
          </div>
        }
      />
      <div className="page-body">
        {isLoading ? (
          <div style={{ display: "grid", placeItems: "center", padding: 60 }}>
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : isError ? (
          <div className="card" style={{ padding: 40, textAlign: "center", color: "var(--red)" }}>
            {error instanceof Error ? error.message : "Couldn't load pending expense requests."}
          </div>
        ) : rows.length === 0 ? (
          <div className="card">
            <Empty
              icon="check"
              title={q.trim() ? "No matches" : "Nothing pending"}
              sub={
                q.trim()
                  ? "Try a different search."
                  : "All submitted expense requests have been reviewed."
              }
            />
          </div>
        ) : (
          <div className="card" style={{ padding: 0 }}>
            <div className="flex flex-col divide-y divide-border">
              {rows.map((r) => (
                <button
                  key={r.id}
                  onClick={() => navigate(`/expense-reports/${r.id}`)}
                  className="flex items-center gap-3 text-left"
                  style={{
                    width: "100%",
                    padding: "14px 16px",
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                    <div className="flex items-center gap-2" style={{ flexWrap: "wrap" }}>
                      <span className="strong">{r.employee || "—"}</span>
                      {r.reference && <span className="muted mono-tnum text-xs">{r.reference}</span>}
                    </div>
                    <div className="flex items-center gap-2" style={{ marginTop: 4, flexWrap: "wrap" }}>
                      {r.project && (
                        <Tag color="indigo" outline>
                          {r.project}
                        </Tag>
                      )}
                      {r.subsidiary && (
                        <Tag color="slate" outline>
                          {r.subsidiary}
                        </Tag>
                      )}
                      {r.date && <span className="muted text-xs mono-tnum">{r.date}</span>}
                    </div>
                  </div>
                  <div className="strong mono-tnum" style={{ whiteSpace: "nowrap" }}>
                    {formatAmount(r.amount)} {r.currency}
                  </div>
                  {r.status && <StatusTag status={r.status} />}
                  <Icon name="chevRight" size={14} style={{ color: "var(--text-3)" }} />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
