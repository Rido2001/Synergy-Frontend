// Expense Requests list — wired to the real backend (GET_EXPENSE_REPORTS / GET_SUBSIDIARIES)
// via the reusable PaginatedTable (server-side paginate / search / subsidiary filter).
import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, PageHead, StatusTag } from "@/components/ui-kit";
import { formatAmount } from "@/lib/utils";
import PaginatedTable, {
  type ColumnDefinition,
  type FilterDefinition,
  type TableState,
} from "@/components/PaginatedTable";
import { getEmployees, getExpenseReports, getProjects, getSubsidiaries, APPROVAL_STATUSES, type ExpenseReportRow } from "@/lib/data-api";
import { useAuth } from "@/context/AuthContext";
import { userRoleKey } from "@/lib/roles";

const COLUMNS: ColumnDefinition<ExpenseReportRow>[] = [
  {
    key: "reference",
    header: "Reference",
    render: (_, row) => <span className="font-medium text-text-1">{row.reference || "—"}</span>,
  },
  { key: "date", header: "Date", className: "text-text-2 tabular-nums", render: (_, row) => row.date || "—" },
  { key: "employee", header: "Employee", render: (_, row) => row.employee || "—" },
  { key: "project", header: "Project", render: (_, row) => row.project || "—" },
  { key: "subsidiary", header: "Subsidiary", render: (_, row) => row.subsidiary || "—" },
  {
    key: "amount",
    header: "Amount",
    className: "text-text-1 tabular-nums",
    render: (_, row) => `${formatAmount(row.amount)} ${row.currency}`,
  },
  {
    key: "status",
    header: "Status",
    render: (_, row) => (row.status ? <StatusTag status={row.status} /> : "—"),
  },
];

export default function ExpenseReports() {
  const navigate = useNavigate();
  const [data, setData] = useState<ExpenseReportRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const { user: authUser } = useAuth();
  const isResource = userRoleKey(authUser) === "project_resource";

  const handleStateChange = useCallback(async (state: TableState) => {
    setLoading(true);
    try {
      const res = await getExpenseReports({
        page: state.page,
        pageSize: state.pageSize,
        search: state.search || undefined,
        subsidiary: state.filters.subsidiary || undefined,
        status: state.filters.status || undefined,
        employee: isResource ? undefined : state.filters.employee || undefined,
        project: isResource ? undefined : state.filters.project || undefined,
        dateFrom: state.filters.dateFrom || undefined,
        dateTo: state.filters.dateTo || undefined,
      });
      setData(res.data);
      setTotalCount(res.totalCount);
    } catch {
      setData([]);
      setTotalCount(0);
    } finally {
      setLoading(false);
    }
  }, [isResource]);

  const filters: FilterDefinition[] = [
    {
      key: "subsidiary",
      label: "Subsidiary",
      fetchFn: (q) => getSubsidiaries(q.trim() || undefined),
    },
    { key: "status", label: "Status", options: APPROVAL_STATUSES },
    ...(isResource
      ? []
      : [
        {
          key: "project",
          label: "Project",
          fetchFn: (q: string) =>
            getProjects({ page: 1, pageSize: 20, search: q.trim() || undefined }).then((r) =>
              r.data.map((p) => ({ id: p.id, name: p.name, description: p.ref })),
            ),
        },
        {
          key: "employee",
          label: "Employee",
          fetchFn: (q: string) => getEmployees({ q: q.trim() || undefined }),
        },
      ]),
  ];

  return (
    <>
      <PageHead
        title="Expense Requests"
        subtitle="All expense requests you have access to"
        actions={
          <button className="btn primary" onClick={() => navigate("/expense-reports/new")}>
            <Icon name="plus" size={13} />
            New expense request
          </button>
        }
      />
      <div className="page-body">
        <PaginatedTable
          data={data}
          totalCount={totalCount}
          columns={COLUMNS}
          filters={filters}
          searchKeys={["reference"]}
          searchPlaceholder="Search expense requests…"
          loading={loading}
          onStateChange={handleStateChange}
          onRowClick={(row) => navigate(`/expense-reports/${row.id}`)}
          addDateFilter
        />
      </div>
    </>
  );
}
