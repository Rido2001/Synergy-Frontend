import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Card, Empty, Icon, KPI, Tag } from "@/components/ui-kit";
import { useRiskIssueAccess, type RiskIssueEditMode } from "@/hooks/useRiskIssueAccess";
import { getProjectIssues, type IssueRow } from "@/lib/data-api";
import { ISSUE_SEVERITY, issueStatusTone, severityTone } from "@/lib/risk-issue";
import { StatusDonut } from "./RegisterCharts";
import { IssueDrawer } from "./IssueDrawer";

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

export function ProjectIssuesTab({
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
  const [selected, setSelected] = useState<IssueRow | null>(null);

  const { data = [], isLoading, isError } = useQuery({
    queryKey: ["project-issues", projectId],
    queryFn: () => getProjectIssues({ projectId, page: 1, pageSize: 1000 }).then((r) => r.data),
    enabled: !!projectId,
  });

  const countStatus = (s: string) => data.filter((i) => i.status?.name === s).length;
  const countSeverity = (s: string) => data.filter((i) => i.severity?.name === s).length;
  const escalated = data.filter((i) => i.escalated === "T" || i.escalated == true).length;
  const donut = Object.keys(ISSUE_SEVERITY).map((s) => ({
    name: s,
    value: countSeverity(s),
    color: TONE_VAR[severityTone(s)] ?? "var(--slate)",
  }));

  return (
    <div className="flex-col gap-4" style={{ display: "flex" }}>
      <div className="flex flex-wrap gap-4" style={{ alignItems: "stretch" }}>
        <div className="grid" style={{ gridTemplateColumns: "repeat(2, minmax(120px, 1fr))", gap: 14, flex: 1, minWidth: 260 }}>
          <KPI label="Total issues" value={data.length} />
          <KPI label="Open" value={countStatus("Open")} />
          <KPI label="Critical" value={countSeverity("Critical")} />
          <KPI label="Escalated" value={escalated} />
        </div>
        <div style={{ flex: 1, minWidth: 300 }}>
          <StatusDonut title="Issues by severity" subtitle="All logged issues" data={donut} />
        </div>
      </div>

      <Card
        title="Issue log"
        subtitle={data.length ? `${data.length} issue${data.length === 1 ? "" : "s"}` : undefined}
        pad={false}
        style={{ overflow: "auto" }}
        actions={
          canCreate ? (
            <button
              className="btn primary sm"
              onClick={() =>
                navigate(
                  `/issues/new?projId=${encodeURIComponent(projectId)}&projName=${encodeURIComponent(projectName)}`,
                )
              }
            >
              <Icon name="plus" size={12} /> New issue
            </button>
          ) : undefined
        }
      >
        {isLoading ? (
          <Spinner />
        ) : isError ? (
          <Empty icon="bug" title="Couldn't load issues" sub="Something went wrong fetching this project's issues." />
        ) : data.length === 0 ? (
          <Empty icon="bug" title="No issues" sub="No issues logged for this project yet." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Issue ID</th>
                <th>Category</th>
                <th>Severity</th>
                <th>Owner</th>
                <th>Status</th>
                <th>Target</th>
                <th>Escalated</th>
              </tr>
            </thead>
            <tbody>
              {data.map((i) => (
                <tr key={i.id} onClick={() => setSelected(i)}>
                  <td className="strong mono-tnum">{i.ref || "—"}</td>
                  <td>{i.category?.name ? <Tag>{i.category.name}</Tag> : "—"}</td>
                  <td>{i.severity?.name ? <Tag color={severityTone(i.severity.name)}>{i.severity.name}</Tag> : "—"}</td>
                  <td className="muted">{i.assignedTo?.name || "—"}</td>
                  <td>{i.status?.name ? <Tag color={issueStatusTone(i.status.name)}>{i.status.name}</Tag> : "—"}</td>
                  <td className="muted mono-tnum">{i.resolutionTargetDate || "—"}</td>
                  <td>{i.escalated === "T" || i.escalated == true ? <Tag color="red">Yes</Tag> : <span className="muted">No</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {selected && (
        <IssueDrawer
          issue={selected}
          open
          readOnly={mode(selected.assignedTo?.id, selected.access, selected.raisedBy?.id) === "none"}
          ownerOnly={mode(selected.assignedTo?.id, selected.access, selected.raisedBy?.id) === "owner"}
          onClose={() => setSelected(null)}
          onSaved={() => qc.invalidateQueries({ queryKey: ["project-issues", projectId] })}
        />
      )}
    </div>
  );
}
