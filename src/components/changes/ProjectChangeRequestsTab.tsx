// Project-scoped Change Request register (GET_PROJECT_CHANGE_REQUESTS filtered by project),
// with a row-click drawer (view / edit / approve) — the project-detail counterpart to the
// global Change Requests register.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Card, Empty, Icon, KPI, Tag } from "@/components/ui-kit";
import { getProjectChangeRequests, type ChangeRequestRow } from "@/lib/data-api";
import { crSnippet, crStatusTone } from "@/lib/change-request-ui";
import { ChangeRequestDrawer } from "./ChangeRequestDrawer";

function Spinner() {
  return (
    <div style={{ display: "grid", placeItems: "center", padding: 40 }}>
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  );
}

const matchStatus = (rows: ChangeRequestRow[], re: RegExp) =>
  rows.filter((r) => re.test(r.status || "")).length;

export function ProjectChangeRequestsTab({
  projectId,
  projectName,
  canCreate = false,
}: {
  projectId: string;
  projectName: string;
  /** Only Project Managers may raise a change request. */
  canCreate?: boolean;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<ChangeRequestRow | null>(null);

  const { data = [], isLoading, isError } = useQuery({
    queryKey: ["project-change-requests", projectId],
    queryFn: () => getProjectChangeRequests({ projectId, page: 1, pageSize: 1000 }).then((r) => r.data),
    enabled: !!projectId,
  });

  return (
    <div className="flex-col gap-4" style={{ display: "flex" }}>
      <div className="grid" style={{ gridTemplateColumns: "repeat(4, minmax(120px, 1fr))", gap: 14 }}>
        <KPI label="Total CRs" value={data.length} />
        <KPI label="Pending" value={matchStatus(data, /pending/i)} />
        <KPI label="Approved" value={matchStatus(data, /^(?!.*pending).*approve/i)} />
        <KPI label="Rejected" value={matchStatus(data, /reject/i)} />
      </div>

      <Card
        title="Change request register"
        subtitle={data.length ? `${data.length} change request${data.length === 1 ? "" : "s"}` : undefined}
        pad={false}
        style={{ overflow: "auto" }}
        actions={
          canCreate ? (
            <button
              className="btn primary sm"
              onClick={() =>
                navigate(
                  `/change-requests/new?projId=${encodeURIComponent(projectId)}&projName=${encodeURIComponent(projectName)}`,
                )
              }
            >
              <Icon name="plus" size={12} /> New CR
            </button>
          ) : undefined
        }
      >
        {isLoading ? (
          <Spinner />
        ) : isError ? (
          <Empty icon="file" title="Couldn't load change requests" sub="Something went wrong fetching this project's change requests." />
        ) : data.length === 0 ? (
          <Empty icon="file" title="No change requests" sub="No change requests raised for this project yet." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>CR number</th>
                <th>Title</th>
                <th>Description</th>
                <th>Raised</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} onClick={() => setSelected(r)}>
                  <td className="strong mono-tnum">{r.reference || "—"}</td>
                  <td>{r.title || "—"}</td>
                  <td className="muted">{crSnippet(r.description)}</td>
                  <td className="muted mono-tnum">{r.date || "—"}</td>
                  <td>{r.status ? <Tag color={crStatusTone(r.status)}>{r.status}</Tag> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {selected && (
        <ChangeRequestDrawer
          row={selected}
          open
          onClose={() => setSelected(null)}
          onSaved={() => qc.invalidateQueries({ queryKey: ["project-change-requests", projectId] })}
        />
      )}
    </div>
  );
}
