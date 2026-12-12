// Issue log — list of project issues (GET_PROJECT_ISSUES) via PaginatedTable, with a
// row-click editable drawer and a "New issue" create page.
import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, PageHead, Tag } from "@/components/ui-kit";
import PaginatedTable, {
  type ColumnDefinition,
  type FilterDefinition,
  type TableState,
} from "@/components/PaginatedTable";
import { Kpi } from "@/components/data-display/Kpi";
import { getProjectIssues, getRiskIssueCategories, type IssueRow, type IssueSummary } from "@/lib/data-api";
import { ISSUE_SEVERITY, ISSUE_STATUS, issueStatusTone, severityTone, toOptions } from "@/lib/risk-issue";
import { IssueDrawer } from "@/components/risks/IssueDrawer";
import { useRiskIssueAccess } from "@/hooks/useRiskIssueAccess";
import { fmtDate } from "@/lib/utils";

const COLUMNS: ColumnDefinition<IssueRow>[] = [
  { key: "ref", header: "Issue ID", className: "font-medium text-text-1 tabular-nums", render: (_, r) => r.ref || "—" },
  { key: "project", header: "Project", render: (_, r) => r.project?.name || "—" },
  { key: "category", header: "Category", render: (_, r) => (r.category?.name ? <Tag>{r.category.name}</Tag> : "—") },
  { key: "severity", header: "Severity", render: (_, r) => (r.severity?.name ? <Tag color={severityTone(r.severity.name)}>{r.severity.name}</Tag> : "—") },
  { key: "owner", header: "Owner", render: (_, r) => r.assignedTo?.name || "—" },
  { key: "linkedRisk", header: "Linked risk", className: "text-text-2 tabular-nums", render: (_, r) => r.linkedRisk?.name || "—" },
  { key: "status", header: "Status", render: (_, r) => (r.status?.name ? <Tag color={issueStatusTone(r.status.name)}>{r.status.name}</Tag> : "—") },
  { key: "target", header: "Target", className: "text-text-2 tabular-nums", render: (_, r) => fmtDate(r.resolutionTargetDate) || "—" },
  { key: "escalated", header: "Escalated", render: (_, r) => (r.escalated === "T" || r.escalated == true ? <Tag color="red">Yes</Tag> : <span className="muted">No</span>) },
];

export default function Issues() {
  const navigate = useNavigate();
  const { canCreate, editMode, fetchProjectFilterOptions } = useRiskIssueAccess();
  const [data, setData] = useState<IssueRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<IssueSummary | null>(null);
  const [selected, setSelected] = useState<IssueRow | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const handleStateChange = useCallback(async (state: TableState) => {
    setLoading(true);
    try {
      const res = await getProjectIssues({
        page: state.page,
        pageSize: state.pageSize,
        search: state.search || undefined,
        projectId: state.filters.project || undefined,
        status: state.filters.status || undefined,
        category: state.filters.category || undefined,
        severity: state.filters.severity || undefined,
        includeSummary: true,
      });
      setData(res.data);
      setTotalCount(res.totalCount);
      setSummary(res.summary ?? null);
    } catch {
      setData([]);
      setTotalCount(0);
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const filters: FilterDefinition[] = [
    { key: "project", label: "Project", fetchFn: fetchProjectFilterOptions },
    { key: "status", label: "Status", options: toOptions(ISSUE_STATUS) },
    { key: "category", label: "Category", fetchFn: getRiskIssueCategories },
    { key: "severity", label: "Severity", options: toOptions(ISSUE_SEVERITY) },
  ];

  return (
    <>
      <PageHead
        crumbs={["Governance"]}
        title="Issue log"
        subtitle="Live issues with severity, owner, resolution plan and escalation status."
        actions={
          canCreate ? (
            <button className="btn primary" onClick={() => navigate("/issues/new")}>
              <Icon name="plus" size={13} />
              New issue
            </button>
          ) : undefined
        }
      />
      <div className="page-body">
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Kpi
            label="Open issues"
            value={summary ? summary.open + summary.inProgress : "—"}
            sub={summary ? `${summary.inProgress} in progress` : undefined}
          />
          <Kpi label="Critical / Overdue" value={summary ? `${summary.critical} / ${summary.overdue}` : "—"} sub="Open issues" />
          <Kpi
            label="Open issues by severity"
            value={
              summary ? (
                <span className="flex flex-wrap gap-1.5 text-sm font-normal">
                  {(["Critical", "High", "Medium", "Low"] as const).map((sev) => (
                    <Tag key={sev} color={severityTone(sev)}>
                      {sev} {summary.bySeverity[sev]}
                    </Tag>
                  ))}
                </span>
              ) : (
                "—"
              )
            }
          />
        </div>
        <PaginatedTable
          data={data}
          totalCount={totalCount}
          columns={COLUMNS}
          filters={filters}
          searchKeys={["ref"]}
          searchPlaceholder="Search issues…"
          loading={loading}
          onStateChange={handleStateChange}
          onRowClick={(row) => setSelected(row)}
          resetSignal={resetSignal}
        />
      </div>
      {selected && (
        <IssueDrawer
          issue={selected}
          open
          readOnly={editMode(selected.assignedTo?.id, selected.access, selected.raisedBy?.id) === "none"}
          ownerOnly={editMode(selected.assignedTo?.id, selected.access, selected.raisedBy?.id) === "owner"}
          onClose={() => setSelected(null)}
          onSaved={() => setResetSignal((n) => n + 1)}
        />
      )}
    </>
  );
}
