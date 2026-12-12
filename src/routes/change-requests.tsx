// Change request register — list of project change requests (GET_PROJECT_CHANGE_REQUESTS) via
// PaginatedTable, with a row-click drawer (view / edit / approve) and a "New change request" page.
import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, PageHead, Tag } from "@/components/ui-kit";
import PaginatedTable, {
  type ColumnDefinition,
  type FilterDefinition,
  type TableState,
} from "@/components/PaginatedTable";
import { getProjectChangeRequests, type ChangeRequestRow } from "@/lib/data-api";
import { CR_APPROVAL_STATUS, crSnippet, crStatusTone } from "@/lib/change-request-ui";
import { toOptions } from "@/lib/risk-issue";
import { useRiskIssueAccess } from "@/hooks/useRiskIssueAccess";
import { ChangeRequestDrawer } from "@/components/changes/ChangeRequestDrawer";
import { usePermission } from "@/context/UserContext";

const COLUMNS: ColumnDefinition<ChangeRequestRow>[] = [
  { key: "reference", header: "CR number", className: "font-medium text-text-1 tabular-nums", render: (_, r) => r.reference || "—" },
  { key: "title", header: "Title", render: (_, r) => r.title || "—" },
  { key: "project", header: "Project", render: (_, r) => r.project || "—" },
  { key: "description", header: "Description", render: (_, r) => crSnippet(r.description) },
  { key: "date", header: "Raised", className: "text-text-2 tabular-nums", render: (_, r) => r.date || "—" },
  { key: "status", header: "Status", render: (_, r) => (r.status ? <Tag color={crStatusTone(r.status)}>{r.status}</Tag> : "—") },
  { key: "nextApprover", header: "Next Approver", render: (_, r) => r.nextApprover || "—" },
];

export default function ChangeRequests() {
  const navigate = useNavigate();
  const canCreate = usePermission("changes");
  const { fetchProjectFilterOptions } = useRiskIssueAccess();
  const [data, setData] = useState<ChangeRequestRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<ChangeRequestRow | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const handleStateChange = useCallback(async (state: TableState) => {
    setLoading(true);
    try {
      const res = await getProjectChangeRequests({
        page: state.page,
        pageSize: state.pageSize,
        search: state.search || undefined,
        projectId: state.filters.project || undefined,
        status: state.filters.status || undefined,
      });
      setData(res.data);
      setTotalCount(res.totalCount);
    } catch {
      setData([]);
      setTotalCount(0);
    } finally {
      setLoading(false);
    }
  }, []);

  const filters: FilterDefinition[] = [
    { key: "project", label: "Project", fetchFn: fetchProjectFilterOptions },
    { key: "status", label: "Status", options: toOptions(CR_APPROVAL_STATUS) },
  ];

  return (
    <>
      <PageHead
        crumbs={["Governance"]}
        title="Change requests"
        subtitle="Raised changes with their scope, schedule, cost and quality impact."
        actions={
          canCreate ? (
            <button className="btn primary" onClick={() => navigate("/change-requests/new")}>
              <Icon name="plus" size={13} />
              New change request
            </button>
          ) : undefined
        }
      />
      <div className="page-body">
        <PaginatedTable
          data={data}
          totalCount={totalCount}
          columns={COLUMNS}
          filters={filters}
          searchKeys={["reference"]}
          searchPlaceholder="Search change requests…"
          loading={loading}
          onStateChange={handleStateChange}
          onRowClick={(row) => setSelected(row)}
          resetSignal={resetSignal}
        />
      </div>
      {selected && (
        <ChangeRequestDrawer
          row={selected}
          open
          onClose={() => setSelected(null)}
          onSaved={() => setResetSignal((n) => n + 1)}
        />
      )}
    </>
  );
}
