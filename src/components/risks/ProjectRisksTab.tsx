import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Card, Empty, Icon, KPI, Tag } from "@/components/ui-kit";
import { useRiskIssueAccess, type RiskIssueEditMode } from "@/hooks/useRiskIssueAccess";
import { getProjectRisks, type RiskRow } from "@/lib/data-api";
import { RISK_STATUS, riskStatusTone } from "@/lib/risk-issue";
import { StatusDonut } from "./RegisterCharts";
import { RiskDrawer } from "./RiskDrawer";

const TONE_VAR: Record<string, string> = {
  red: "var(--red)",
  amber: "var(--amber)",
  green: "var(--green)",
  blue: "var(--blue)",
  slate: "var(--slate)",
};

function Spinner() {
  return (
    <div style={{ display: "grid", placeItems: "center", padding: 40 }}>
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  );
}

export function ProjectRisksTab({
  projectId,
  projectName,
  readOnly = false,
}: {
  projectId: string;
  projectName: string;
  /** Closed projects: view only, no create or edit. */
  readOnly?: boolean;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const access = useRiskIssueAccess();
  const canCreate = access.canCreate && !readOnly;
  // Closed projects force view-only; otherwise managers edit all, owners edit their own.
  const mode = (ownerId?: string, rowAccess?: RiskIssueEditMode, raisedById?: string) => (readOnly ? "none" : access.editMode(ownerId, rowAccess, raisedById));
  const [selected, setSelected] = useState<RiskRow | null>(null);

  const { data = [], isLoading, isError } = useQuery({
    queryKey: ["project-risks", projectId],
    queryFn: () => getProjectRisks({ projectId, page: 1, pageSize: 1000 }).then((r) => r.data),
    enabled: !!projectId,
  });

  const countStatus = (s: string) => data.filter((r) => r.status?.name === s).length;
  const donut = Object.keys(RISK_STATUS).map((s) => ({
    name: s,
    value: countStatus(s),
    color: TONE_VAR[riskStatusTone(s)] ?? "var(--slate)",
  }));

  return (
    <div className="flex-col gap-4" style={{ display: "flex" }}>
      <div className="flex flex-wrap gap-4" style={{ alignItems: "stretch" }}>
        <div className="grid" style={{ gridTemplateColumns: "repeat(2, minmax(120px, 1fr))", gap: 14, flex: 1, minWidth: 260 }}>
          <KPI label="Total risks" value={data.length} />
          <KPI label="Open" value={countStatus("Open")} />
          <KPI label="Monitoring" value={countStatus("Monitoring")} />
          <KPI label="Closed" value={countStatus("Closed")} />
        </div>
        <div style={{ flex: 1, minWidth: 300 }}>
          <StatusDonut title="Risks by status" subtitle="Current register position" data={donut} />
        </div>
      </div>

      <Card
        title="Risk register"
        subtitle={data.length ? `${data.length} risk${data.length === 1 ? "" : "s"}` : undefined}
        pad={false}
        style={{ overflow: "auto" }}
        actions={
          canCreate ? (
            <button
              className="btn primary sm"
              onClick={() =>
                navigate(
                  `/risks/new?projId=${encodeURIComponent(projectId)}&projName=${encodeURIComponent(projectName)}`,
                )
              }
            >
              <Icon name="plus" size={12} /> New risk
            </button>
          ) : undefined
        }
      >
        {isLoading ? (
          <Spinner />
        ) : isError ? (
          <Empty icon="shield" title="Couldn't load risks" sub="Something went wrong fetching this project's risks." />
        ) : data.length === 0 ? (
          <Empty icon="shield" title="No risks" sub="No risks logged for this project yet." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Risk ID</th>
                <th>Category</th>
                <th className="num">L</th>
                <th className="num">I</th>
                <th>Owner</th>
                <th>Status</th>
                <th>Raised</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} onClick={() => setSelected(r)}>
                  <td className="strong mono-tnum">{r.ref || "—"}</td>
                  <td>{r.category?.name ? <Tag>{r.category.name}</Tag> : "—"}</td>
                  <td className="num mono-tnum">{r.riskProbability}</td>
                  <td className="num mono-tnum">{r.riskImpact}</td>
                  <td className="muted">{r.personAccountable?.name || "—"}</td>
                  <td>{r.status?.name ? <Tag color={riskStatusTone(r.status.name)}>{r.status.name}</Tag> : "—"}</td>
                  <td className="muted mono-tnum">{r.dateRaised || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {selected && (
        <RiskDrawer
          risk={selected}
          open
          readOnly={mode(selected.personAccountable?.id, selected.access, selected.raisedBy?.id) === "none"}
          ownerOnly={mode(selected.personAccountable?.id, selected.access, selected.raisedBy?.id) === "owner"}
          onClose={() => setSelected(null)}
          onSaved={() => qc.invalidateQueries({ queryKey: ["project-risks", projectId] })}
        />
      )}
    </div>
  );
}
