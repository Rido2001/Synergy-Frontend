// Projects list — wired to the real backend (GET_PROJECTS / GET_SUBSIDIARIES)
// via the reusable PaginatedTable (server-side paginate / search / subsidiary filter).
import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Icon, PageHead, StatusTag } from "@/components/ui-kit";
import { PermissionGate } from "@/components/PermissionGate";
import PaginatedTable, {
  type ColumnDefinition,
  type FilterDefinition,
  type TableState,
} from "@/components/PaginatedTable";
import { getCustomers, getDepartments, getEmployees, getProjects, getProjectClassifications, PROJECT_STATUSES, type ProjectRow, getSubsidiaries } from "@/lib/data-api";
import { useAuth } from "@/context/AuthContext";
import { userRoleKey } from "@/lib/roles";

const COLUMNS: ColumnDefinition<ProjectRow>[] = [
  {
    key: "name",
    header: "Project",
    render: (_, row) => (
      <div>
        <div className="font-medium text-text-1">{row.name}</div>
        <div className="text-xs text-text-3">{row.ref}</div>
      </div>
    ),
  },
  { key: "classification", header: "Classification", render: (_, row) => row.classification?.name ?? "—" },
  { key: "customer", header: "Customer", render: (_, row) => row.customer?.name ?? "—" },
  { key: "subsidiary", header: "Subsidiary", render: (_, row) => row.subsidiary?.name ?? "—" },
  {
    key: "status",
    header: "Status",
    render: (_, row) => (row.status?.name ? <StatusTag status={row.status.name} /> : "—"),
  },
  { key: "projectManager", header: "PM", render: (_, row) => row.projectManager?.name ?? "—" },
  { key: "accountManager", header: "AM", render: (_, row) => row.accountManager?.name ?? "—" },
  {
    key: "departments",
    header: "Departments",
    render: (_, row) => (row.departments?.length ? row.departments.join(", ") : "—"),
  },
  {
    key: "startDate",
    header: "Start",
    className: "text-text-2 tabular-nums",
    render: (_, row) => row.startDate,
  },
  {
    key: "calculateEndDate",
    header: "End",
    className: "text-text-2 tabular-nums",
    render: (_, row) => row.calculateEndDate,
  },
];

export default function Projects() {
  const navigate = useNavigate();
  const [data, setData] = useState<ProjectRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const { user: authUser } = useAuth();
  const roleKey = userRoleKey(authUser);
  const isPM = roleKey === "project_manager";
  const isAM = roleKey === "account_manager";
  const isDeptLeader = roleKey === "department_leader";

  // Department leaders only see their own departments, so the filter is only useful when they manage several
  const { data: leaderDepts = [] } = useQuery({
    queryKey: ["departments", "managed"],
    queryFn: () => getDepartments({}),
    enabled: isDeptLeader,
    staleTime: Infinity,
  });
  const showDepartmentFilter = !isDeptLeader || leaderDepts.length > 1;

  const handleStateChange = useCallback(async (state: TableState) => {
    setLoading(true);
    try {
      const res = await getProjects({
        page: state.page,
        pageSize: state.pageSize,
        search: state.search || undefined,
        status: state.filters.status || undefined,
        classification: state.filters.classification || undefined,
        subsidiary: state.filters.subsidiary || undefined,
        projectManager: isPM ? undefined : state.filters.projectManager || undefined,
        accountManager: state.filters.accountManager || undefined,
        department: state.filters.department || undefined,
        customer: state.filters.customer || undefined,
      });
      setData(res.data);
      setTotalCount(res.totalCount);
    } catch {
      setData([]);
      setTotalCount(0);
    } finally {
      setLoading(false);
    }
  }, [isPM]);

  const filters: FilterDefinition[] = [
    { key: "status", label: "Status", options: PROJECT_STATUSES },
    {
      key: "classification",
      label: "Classification",
      fetchFn: (q) => getProjectClassifications(q.trim() || undefined),
    },
    {
      key: "subsidiary",
      label: "Subsidiary",
      fetchFn: (q) => getSubsidiaries(q.trim() || undefined),
    },
    ...(isPM
      ? []
      : [
        {
          key: "projectManager",
          label: "Project Manager",
          fetchFn: (q: string) => getEmployees({ type: "pm", q: q.trim() || undefined }),
        },
      ]),
    ...(isAM
      ? []
      : [
        {
          key: "accountManager",
          label: "Account Manager",
          fetchFn: (q: string) => getEmployees({ type: "am", q: q.trim() || undefined }),
        },
      ]),
    {
      key: "customer",
      label: "Customer",
      fetchFn: (q) => getCustomers({ q: q.trim() || undefined }),
    },
    ...(showDepartmentFilter
      ? [
        {
          key: "department",
          label: "Department",
          fetchFn: (q: string) => getDepartments({ q: q.trim() || undefined }),
        },
      ]
      : []),
  ];

  return (
    <>
      <PageHead
        title="Projects"
        subtitle="All projects you have access to"
        actions={
          <PermissionGate perm="projects:create">
            <button className="btn primary" onClick={() => navigate("/projects/new")}>
              <Icon name="plus" size={13} /> New project
            </button>
          </PermissionGate>
        }
      />
      <div className="page-body">
        <PaginatedTable
          data={data}
          totalCount={totalCount}
          columns={COLUMNS}
          filters={filters}
          searchKeys={["name"]}
          searchPlaceholder="Search projects…"
          loading={loading}
          onStateChange={handleStateChange}
          onRowClick={(row) => navigate(`/projects/${row.id}`)}
        />
      </div>
    </>
  );
}
