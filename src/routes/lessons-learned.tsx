// Lessons learned — PM knowledge base of closure lessons across all projects (GET_LESSONS_LEARNED)
// via PaginatedTable, with a read-only details drawer on row click.
import { useCallback, useState } from "react";
import { PageHead, Tag } from "@/components/ui-kit";
import PaginatedTable, {
  type ColumnDefinition,
  type FilterDefinition,
  type TableState,
} from "@/components/PaginatedTable";
import {
  getCustomers,
  getDepartments,
  getEmployees,
  getLessonsLearned,
  getLessonsLearnedClassifications,
  getProjectClassifications,
  type LessonLearnedRow,
} from "@/lib/data-api";
import { closureLabel, LessonDrawer } from "@/components/lessons/LessonDrawer";
import { fmtDate } from "@/lib/utils";

const COLUMNS: ColumnDefinition<LessonLearnedRow>[] = [
  {
    key: "project",
    header: "Project",
    render: (_, r) => (
      <div>
        <div className="font-medium text-text-1">{r.project?.name || "—"}</div>
        <div className="text-xs text-text-3">{r.projectRef}</div>
      </div>
    ),
  },
  { key: "customer", header: "Customer", render: (_, r) => r.customer?.name || "—" },
  { key: "lessonClassification", header: "Lesson classification", render: (_, r) => r.lessonClassification?.name || "—" },
  { key: "classification", header: "Project classification", render: (_, r) => r.classification?.name || "—" },
  { key: "projectManager", header: "PM", render: (_, r) => r.projectManager?.name || "—" },
  {
    key: "closure",
    header: "Closure",
    render: (_, r) => {
      const c = closureLabel(r.closureType);
      return <Tag color={c.tone}>{c.label}</Tag>;
    },
  },
  {
    key: "recommendation",
    header: "Recommendation",
    render: (_, r) => (
      <div className="max-w-[320px] truncate text-text-2" title={r.recommendation}>
        {r.recommendation || "—"}
      </div>
    ),
  },
  {
    key: "date",
    header: "Submitted",
    className: "text-text-2 tabular-nums",
    render: (_, r) => fmtDate(r.submittedOn),
  },
];

export default function LessonsLearned() {
  const [data, setData] = useState<LessonLearnedRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<LessonLearnedRow | null>(null);

  const handleStateChange = useCallback(async (state: TableState) => {
    setLoading(true);
    try {
      const res = await getLessonsLearned({
        page: state.page,
        pageSize: state.pageSize,
        search: state.search || undefined,
        customer: state.filters.customer || undefined,
        classification: state.filters.classification || undefined,
        lessonClassification: state.filters.lessonClassification || undefined,
        projectManager: state.filters.projectManager || undefined,
        department: state.filters.department || undefined,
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
  }, []);

  const filters: FilterDefinition[] = [
    {
      key: "lessonClassification",
      label: "Lesson classification",
      fetchFn: (q) => getLessonsLearnedClassifications(q.trim() || undefined),
    },
    { key: "classification", label: "Project classification", fetchFn: (q) => getProjectClassifications(q.trim() || undefined) },
    { key: "customer", label: "Customer", fetchFn: (q) => getCustomers({ q: q.trim() || undefined }) },
    {
      key: "projectManager",
      label: "Project Manager",
      fetchFn: (q) => getEmployees({ type: "pm", q: q.trim() || undefined }),
    },
    { key: "department", label: "Department", fetchFn: (q) => getDepartments({ q: q.trim() || undefined }) },
  ];

  return (
    <>
      <PageHead
        crumbs={["Governance"]}
        title="Lessons learned"
        subtitle="What went well, what to improve and recommendations captured at project closure, across all projects."
      />
      <div className="page-body">
        <PaginatedTable
          data={data}
          totalCount={totalCount}
          columns={COLUMNS}
          filters={filters}
          addDateFilter
          searchKeys={["project"]}
          searchPlaceholder="Search project or lesson text…"
          loading={loading}
          onStateChange={handleStateChange}
          onRowClick={(row) => setSelected(row)}
        />
      </div>
      {selected && <LessonDrawer row={selected} open onClose={() => setSelected(null)} />}
    </>
  );
}
