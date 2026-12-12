// Change request approvals — the approver queue (GET_PROJECT_CHANGE_REQUESTS with pendingApproval),
// role-scoped server-side. Row click opens the shared drawer to approve/reject.
import { useCallback, useState } from "react";
import { PageHead } from "@/components/ui-kit";
import PaginatedTable, {
  type ColumnDefinition,
  type TableState,
} from "@/components/PaginatedTable";
import { getProjectChangeRequests, type ChangeRequestRow } from "@/lib/data-api";
import { crSnippet } from "@/lib/change-request-ui";
import { ChangeRequestDrawer } from "@/components/changes/ChangeRequestDrawer";

const COLUMNS: ColumnDefinition<ChangeRequestRow>[] = [
  { key: "reference", header: "CR number", className: "font-medium text-text-1 tabular-nums", render: (_, r) => r.reference || "—" },
  { key: "title", header: "Title", render: (_, r) => r.title || "—" },
  { key: "project", header: "Project", render: (_, r) => r.project || "—" },
  { key: "description", header: "Description", render: (_, r) => crSnippet(r.description) },
  { key: "date", header: "Raised", className: "text-text-2 tabular-nums", render: (_, r) => r.date || "—" },
];

export default function ChangeRequestApprovals() {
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
        pendingApproval: true,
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

  return (
    <>
      <PageHead
        crumbs={["Governance", "Change requests"]}
        title="Change approvals"
        subtitle="Review the impact of each submitted change and record a decision."
      />
      <div className="page-body">
        <PaginatedTable
          data={data}
          totalCount={totalCount}
          columns={COLUMNS}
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
