// Risk register — list of project risks (GET_PROJECT_RISKS) via PaginatedTable, with a
// row-click editable drawer and a "New risk" create page.
import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, PageHead, Tag } from "@/components/ui-kit";
import PaginatedTable, {
  type ColumnDefinition,
  type FilterDefinition,
  type TableState,
} from "@/components/PaginatedTable";
import { Kpi } from "@/components/data-display/Kpi";
import { getProjectRisks, getRiskIssueCategories, type RiskRow, type RiskSummary } from "@/lib/data-api";
import { RISK_STATUS, riskStatusTone, scoreBand, toOptions } from "@/lib/risk-issue";
import { RiskDrawer } from "@/components/risks/RiskDrawer";
import { useRiskIssueAccess } from "@/hooks/useRiskIssueAccess";
import { fmtDate } from "@/lib/utils";

const COLUMNS: ColumnDefinition<RiskRow>[] = [
  { key: "ref", header: "Risk ID", className: "font-medium text-text-1 tabular-nums", render: (_, r) => r.ref || "—" },
  { key: "project", header: "Project", render: (_, r) => r.project?.name || "—" },
  { key: "category", header: "Category", render: (_, r) => (r.category?.name ? <Tag>{r.category.name}</Tag> : "—") },
  { key: "likelihood", header: "L", className: "tabular-nums", render: (_, r) => r.riskProbability },
  { key: "impact", header: "I", className: "tabular-nums", render: (_, r) => r.riskImpact },
  {
    key: "score",
    header: "Score",
    render: (_, r) => {
      const s = (r.riskProbability || 0) * (r.riskImpact || 0);
      return <Tag color={scoreBand(s).tone}>{s}</Tag>;
    },
  },
  { key: "owner", header: "Owner", render: (_, r) => r.personAccountable?.name || "—" },
  { key: "status", header: "Status", render: (_, r) => (r.status?.name ? <Tag color={riskStatusTone(r.status.name)}>{r.status.name}</Tag> : "—") },
  { key: "dateRaised", header: "Raised", className: "text-text-2 tabular-nums", render: (_, r) => fmtDate(r.dateRaised) || "—" },
];

export default function Risks() {
  const navigate = useNavigate();
  const { canCreate, editMode, fetchProjectFilterOptions } = useRiskIssueAccess();
  const [data, setData] = useState<RiskRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<RiskSummary | null>(null);
  const [selected, setSelected] = useState<RiskRow | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const handleStateChange = useCallback(async (state: TableState) => {
    setLoading(true);
    try {
      const res = await getProjectRisks({
        page: state.page,
        pageSize: state.pageSize,
        search: state.search || undefined,
        projectId: state.filters.project || undefined,
        status: state.filters.status || undefined,
        category: state.filters.category || undefined,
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
    { key: "status", label: "Status", options: toOptions(RISK_STATUS) },
    { key: "category", label: "Category", fetchFn: getRiskIssueCategories },
  ];

  return (
    <>
      <PageHead
        crumbs={["Governance"]}
        title="Risk log"
        subtitle="Identified risks with likelihood, impact, score, mitigation and status."
        actions={
          canCreate ? (
            <button className="btn primary" onClick={() => navigate("/risks/new")}>
              <Icon name="plus" size={13} />
              New risk
            </button>
          ) : undefined
        }
      />
      <div className="page-body">
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Kpi
            label="Open risks"
            value={summary ? summary.open + summary.monitoring : "—"}
            sub={summary ? `${summary.monitoring} monitoring` : undefined}
          />
          <Kpi label="High exposure" value={summary?.highExposure ?? "—"} sub="Score ≥ 15" />
          <Kpi
            label="Open risks by score"
            value={
              summary ? (
                <span className="flex flex-wrap gap-1.5 text-sm font-normal">
                  {(["Critical", "High", "Low"] as const).map((band) => (
                    <Tag key={band} color={band === "Critical" ? "red" : band === "High" ? "amber" : "green"}>
                      {band} {summary.byBand[band]}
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
          searchPlaceholder="Search risks…"
          loading={loading}
          onStateChange={handleStateChange}
          onRowClick={(row) => setSelected(row)}
          resetSignal={resetSignal}
        />
      </div>
      {selected && (
        <RiskDrawer
          risk={selected}
          open
          readOnly={editMode(selected.personAccountable?.id, selected.access, selected.raisedBy?.id) === "none"}
          ownerOnly={editMode(selected.personAccountable?.id, selected.access, selected.raisedBy?.id) === "owner"}
          onClose={() => setSelected(null)}
          onSaved={() => setResetSignal((n) => n + 1)}
        />
      )}
    </>
  );
}
