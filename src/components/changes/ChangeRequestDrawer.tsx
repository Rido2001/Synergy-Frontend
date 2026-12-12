import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Drawer } from "@/components/overlays/Drawer";
import { Tag } from "@/components/ui-kit";
import { FileAttachments } from "@/components/FileAttachments";
import AttachmentPicker, { readAsBase64 } from "@/components/AttachmentPicker";
import { toast } from "@/lib/toast";
import { usePermission } from "@/context/UserContext";
import {
  createProjectChangeRequest,
  getProjectChangeRequestDetails,
  submitChangeRequestApproval,
  type ChangeRequestRow,
} from "@/lib/data-api";
import { crStatusTone } from "@/lib/change-request-ui";

type EditDraft = {
  title: string;
  description: string;
  scopeImpact: string;
  scheduleImpact: string;
  costImpact: string;
  qualityImpact: string;
};

const EMPTY_DRAFT: EditDraft = {
  title: "",
  description: "",
  scopeImpact: "",
  scheduleImpact: "",
  costImpact: "",
  qualityImpact: "",
};

function ReadOnly({ label, text }: { label: string; text?: string }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div style={{ lineHeight: 1.55 }}>{text?.trim() ? text : "—"}</div>
    </div>
  );
}

export function ChangeRequestDrawer({
  row,
  open,
  onClose,
  onSaved,
}: {
  row: ChangeRequestRow;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const canChanges = usePermission("changes");
  const [draft, setDraft] = useState<EditDraft>(EMPTY_DRAFT);
  const [comment, setComment] = useState("");
  // Attachment edits only apply on save: existing files marked for removal, and new files to add.
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);

  const detailsQ = useQuery({
    queryKey: ["cr-details", row.id],
    queryFn: () => getProjectChangeRequestDetails(row.id),
    enabled: open,
  });
  const details = detailsQ.data;

  // Seed the edit form once details arrive.
  useEffect(() => {
    if (!details) return;
    setDraft({
      title: details.title ?? "",
      description: details.description ?? "",
      scopeImpact: details.scopeImpact ?? "",
      scheduleImpact: details.scheduleImpact ?? "",
      costImpact: details.costImpact ?? "",
      qualityImpact: details.qualityImpact ?? "",
    });
    setRemovedIds([]);
    setFiles([]);
  }, [details]);

  const set = <K extends keyof EditDraft>(k: K, v: EditDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const canApprove = !!details?.canApprove;
  const statusName = details?.status?.name ?? row.status;
  const isPending = /pending/i.test(statusName);
  const isApproved = /approve/i.test(statusName) && !isPending;
  // Approvers act via the approve/reject flow; everyone else with the `changes`
  // capability may edit — but not while the CR is Pending Approval (it is in
  // flight, awaiting approvers) nor once it is Approved. Both are locked.
  const editable = !canApprove && canChanges && !isPending && !isApproved;

  const keptAttachments = (details?.attachments ?? []).filter((a) => !removedIds.includes(a.id));

  const saveMutation = useMutation({
    mutationFn: async (subaction: "draft" | "submit") =>
      createProjectChangeRequest({
        subaction,
        id: row.id,
        removedAttachmentIds: removedIds.length ? removedIds : undefined,
        documents: files.length
          ? await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, base64: await readAsBase64(f) })))
          : undefined,
        project: details?.project || { id: '', name: '' },
        title: draft.title.trim(),
        description: draft.description.trim(),
        scopeImpact: draft.scopeImpact.trim(),
        scheduleImpact: draft.scheduleImpact.trim(),
        costImpact: draft.costImpact.trim(),
        qualityImpact: draft.qualityImpact.trim(),
      }),
    onSuccess: (_v, subaction) => {
      if (subaction === "draft") toast.success("Change request saved as draft");
      else toast.success("Change request sent for approval", "Approval will restart from the first approver.");
      onSaved();
      onClose();
    },
    onError: (err) =>
      toast.error("Couldn't update change request", err instanceof Error ? err.message : "Please try again."),
  });

  const decideMutation = useMutation({
    mutationFn: (subaction: "APPROVE" | "REJECT") =>
      submitChangeRequestApproval({ subaction, id: row.id, notes: comment.trim() || undefined }),
    onSuccess: (_v, subaction) => {
      toast.success(`Change request ${subaction === "APPROVE" ? "approved" : "rejected"}`);
      onSaved();
      onClose();
    },
    onError: (err) =>
      toast.error("Couldn't record decision", err instanceof Error ? err.message : "Please try again."),
  });

  const decide = (subaction: "APPROVE" | "REJECT") => {
    if (subaction === "REJECT" && !comment.trim()) {
      toast.error("A comment is required to reject a change request");
      return;
    }
    decideMutation.mutate(subaction);
  };

  const busy = saveMutation.isPending || decideMutation.isPending;

  const footer = canApprove ? (
    <>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn danger" disabled={busy} onClick={() => decide("REJECT")}>
        {decideMutation.isPending ? "Saving…" : "Reject"}
      </button>
      <button className="btn primary" disabled={busy} onClick={() => decide("APPROVE")}>
        {decideMutation.isPending ? "Saving…" : "Approve"}
      </button>
    </>
  ) : editable ? (
    <>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn" disabled={busy || !details} onClick={() => saveMutation.mutate("draft")}>
        {saveMutation.isPending && saveMutation.variables === "draft" ? "Saving…" : "Save as draft"}
      </button>
      <button className="btn primary" disabled={busy || !details} onClick={() => saveMutation.mutate("submit")}>
        {saveMutation.isPending && saveMutation.variables === "submit" ? "Saving…" : "Send for approval"}
      </button>
    </>
  ) : (
    <button className="btn" onClick={onClose}>Close</button>
  );

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={`Change request · ${details?.ref ?? row.reference}`}
      subtitle={
        details
          ? `${details.project?.name ?? "—"} · issued by ${details.issuedBy?.name ?? "—"}`
          : row.project
      }
      footer={footer}
    >
      {detailsQ.isLoading ? (
        <div style={{ display: "grid", placeItems: "center", padding: 48 }}>
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      ) : detailsQ.isError || !details ? (
        <div className="card" style={{ padding: 24, textAlign: "center", color: "var(--red)" }}>
          {detailsQ.error instanceof Error ? detailsQ.error.message : "Couldn't load this change request."}
        </div>
      ) : (
        <div className="flex-col gap-4" style={{ display: "flex" }}>
          <div className="flex items-center gap-2">
            <Tag color={crStatusTone(statusName)}>{statusName || "—"}</Tag>
          </div>

          {editable ? (
            <>
              <label className="field">
                <span className="field-label">Title</span>
                <input className="inp" value={draft.title} onChange={(e) => set("title", e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Description</span>
                <textarea className="inp" rows={4} value={draft.description} onChange={(e) => set("description", e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Scope impact</span>
                <textarea className="inp" rows={3} value={draft.scopeImpact} onChange={(e) => set("scopeImpact", e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Schedule impact</span>
                <textarea className="inp" rows={3} value={draft.scheduleImpact} onChange={(e) => set("scheduleImpact", e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Cost impact</span>
                <textarea className="inp" rows={3} value={draft.costImpact} onChange={(e) => set("costImpact", e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Quality impact</span>
                <textarea className="inp" rows={3} value={draft.qualityImpact} onChange={(e) => set("qualityImpact", e.target.value)} />
              </label>
            </>
          ) : (
            <>
              <ReadOnly label="Title" text={details.title} />
              <ReadOnly label="Description" text={details.description} />
              <ReadOnly label="Scope impact" text={details.scopeImpact} />
              <ReadOnly label="Schedule impact" text={details.scheduleImpact} />
              <ReadOnly label="Cost impact" text={details.costImpact} />
              <ReadOnly label="Quality impact" text={details.qualityImpact} />
            </>
          )}

          {canApprove && (
            <label className="field">
              <span className="field-label">Decision comment (required to reject)</span>
              <textarea
                className="inp"
                rows={3}
                placeholder="Rationale for the decision"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </label>
          )}

          <div className="field">
            <span className="field-label">Attachments</span>
            {editable ? (
              <>
                <FileAttachments
                  attachments={keptAttachments}
                  title="Attachments"
                  emptyTitle="No attachments"
                  onRemove={(a) => setRemovedIds((ids) => [...ids, a.id])}
                />
                {/* 5 files in total, as on the New CR page. */}
                <AttachmentPicker files={files} onChange={setFiles} max={Math.max(0, 5 - keptAttachments.length)} />
              </>
            ) : (
              <FileAttachments
                attachments={details.attachments ?? []}
                title="Attachments"
                emptyTitle="No attachments"
              />
            )}
          </div>

          <div className="field">
            <span className="field-label">Approval history</span>
            {details.approvalNotes.length === 0 ? (
              <div className="muted text-xs">No approval recorded yet.</div>
            ) : (
              <div className="table-wrap" style={{ marginTop: 4 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Approver</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {details.approvalNotes.map((n, i) => (
                      <tr key={i}>
                        <td className="mono-tnum muted">{n.date || "—"}</td>
                        <td>{n.approver?.name || "—"}</td>
                        <td>{n.role || "—"}</td>
                        <td>
                          <Tag color={crStatusTone(n.approvalStatus?.name ?? "")}>
                            {n.approvalStatus?.name || "—"}
                          </Tag>
                        </td>
                        <td>{n.notes || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
