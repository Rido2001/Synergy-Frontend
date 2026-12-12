import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Drawer } from "@/components/overlays/Drawer";
import { Modal } from "@/components/overlays/Modal";
import { Tag } from "@/components/ui-kit";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { toast } from "@/lib/toast";
import { fmtDate } from "@/lib/utils";
import {
  createProjectIssue,
  getEmployees,
  getProjectRisks,
  getRiskIssueCategories,
  type IssueRow,
  type NamedRef,
} from "@/lib/data-api";
import { ISSUE_SEVERITY, ISSUE_STATUS, severityTone } from "@/lib/risk-issue";

const toItem = (r: NamedRef): DropdownItem => ({ id: r.id, name: r.name });

type Draft = {
  linkedRisk: NamedRef;
  category: NamedRef;
  description: string;
  severity: string;
  status: string;
  assignedTo: NamedRef;
  resolutionPlan: string;
  businessImpact: string;
  targetResolutionDate: string;
  resolutionDate: string;
  escalated: any;
  additionalComments: string;
  isInactive: boolean;
};

function fromRow(r: IssueRow): Draft {
  return {
    linkedRisk: r.linkedRisk ?? { id: "", name: "" },
    category: r.category ?? { id: "", name: "" },
    description: r.description ?? "",
    severity: r.severity?.name ?? "",
    status: r.status?.name ?? "",
    assignedTo: r.assignedTo ?? { id: "", name: "" },
    resolutionPlan: r.resolutionPlan ?? "",
    businessImpact: r.businessImpact ?? "",
    targetResolutionDate: r.resolutionTargetDate,
    resolutionDate: r.resolutionDate,
    escalated: r.escalated === "T" || r.escalated === "true" || r.escalated === true,
    additionalComments: r.additionalComments ?? "",
    // Lists only return active issues
    isInactive: false,
  };
}

export function IssueDrawer({
  issue,
  open,
  onClose,
  onSaved,
  readOnly = false,
  ownerOnly = false,
}: {
  issue: IssueRow;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** View-only: disables every field and hides Save (e.g. Account Managers). */
  readOnly?: boolean;
  /** Owner (or raiser) who isn't the project's PM / PMO: may edit only Resolution plan, Resolution
   *  date and Additional comments; every other field is read-only and only those are sent. */
  ownerOnly?: boolean;
}) {
  const [draft, setDraft] = useState<Draft>(() => fromRow(issue));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  // Saving an issue as inactive asks for confirmation first
  const [confirmInactive, setConfirmInactive] = useState(false);
  // Fields the owner may not change
  const locked = readOnly || ownerOnly;

  const mutation = useMutation({
    mutationFn: () =>
      createProjectIssue(
        ownerOnly
          ? {
              id: issue.id,
              resolutionPlan: draft.resolutionPlan.trim(),
              resolutionDate: draft.resolutionDate,
              additionalComments: draft.additionalComments.trim(),
            }
          : {
              id: issue.id,
              project: issue.project?.id ?? "",
              status: ISSUE_STATUS[draft.status] ?? "",
              linkedRisk: draft.linkedRisk.id,
              category: draft.category.id,
              description: draft.description.trim(),
              severity: ISSUE_SEVERITY[draft.severity] ?? "",
              assignedTo: draft.assignedTo.id,
              resolutionPlan: draft.resolutionPlan.trim(),
              businessImpact: draft.businessImpact.trim(),
              targetResolutionDate: draft.targetResolutionDate,
              resolutionDate: draft.resolutionDate,
              escalationFlag: draft.escalated,
              additionalComments: draft.additionalComments.trim(),
              isInactive: draft.isInactive,
            },
      ),
    onSuccess: () => {
      toast.success(draft.isInactive ? "Issue made inactive" : "Issue updated");
      onSaved();
      onClose();
    },
    onError: (err) =>
      toast.error(
        "Couldn't update issue",
        err instanceof Error ? err.message : "Please try again.",
      ),
  });

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={`Issue details · ${issue.ref}`}
      subtitle={`${draft.category.name || "—"} · ${issue.project?.name || "—"}`}
      footer={
        readOnly ? (
          <button className="btn" onClick={onClose}>
            Close
          </button>
        ) : (
          <>
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={mutation.isPending}
              onClick={() => (draft.isInactive ? setConfirmInactive(true) : mutation.mutate())}
            >
              {mutation.isPending ? "Saving…" : "Save changes"}
            </button>
          </>
        )
      }
    >
      <Modal
        open={confirmInactive}
        onOpenChange={setConfirmInactive}
        title="Make this issue inactive?"
        footer={
          <>
            <button className="btn" onClick={() => setConfirmInactive(false)}>
              Cancel
            </button>
            <button
              className="btn danger"
              onClick={() => {
                setConfirmInactive(false);
                mutation.mutate();
              }}
            >
              Make inactive and save
            </button>
          </>
        }
      >
        <p className="text-sm" style={{ margin: 0 }}>
          Issue {issue.ref} will be removed from the issue log, project tabs, dashboards and counts.
          It can only be made active again in NetSuite.
        </p>
      </Modal>
      <fieldset
        disabled={readOnly}
        className="flex-col gap-4"
        style={{ display: "flex", border: 0, padding: 0, margin: 0, minInlineSize: 0 }}
      >
        <div className="flex items-center gap-2">
          <Tag color={severityTone(draft.severity)}>{draft.severity || "—"}</Tag>
          <span className="muted text-sm">{draft.status || "—"}</span>
        </div>

        {ownerOnly && !readOnly && (
          <p className="muted text-xs" style={{ margin: 0 }}>
            As the owner you can update the resolution plan, resolution date and comments. Other
            changes are made by the project manager or PMO.
          </p>
        )}
        <label className="field">
          <span className="field-label">Description</span>
          <textarea
            className="inp"
            rows={3}
            value={draft.description}
            disabled={locked}
            onChange={(e) => set("description", e.target.value)}
          />
        </label>

        <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <label className="field">
            <span className="field-label">Severity</span>
            <select
              className="sel"
              value={draft.severity}
              disabled={locked}
              onChange={(e) => set("severity", e.target.value)}
            >
              <option value="">— Select —</option>
              {Object.keys(ISSUE_SEVERITY).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Status</span>
            <select
              className="sel"
              value={draft.status}
              disabled={locked}
              onChange={(e) => {
                set("status", e.target.value);
                // Closing stamps today's resolution date (the server does the same)
                if (e.target.value === "Closed") set("resolutionDate", new Date().toISOString().slice(0, 10));
              }}
            >
              <option value="">— Select —</option>
              {Object.keys(ISSUE_STATUS).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Category</span>
            <SearchDropdown
              queryKey={`issue-cat-${issue.id}`}
              size="sm"
              placeholder="Category…"
              refetchAllOnOpen
              fetchFn={(q) =>
                getRiskIssueCategories(q.trim() || undefined).then((r) => r.map(toItem))
              }
              value={draft.category.name || undefined}
              disabled={locked}
              onSelect={(item) =>
                set(
                  "category",
                  item ? { id: String(item.id), name: item.name } : { id: "", name: "" },
                )
              }
            />
          </label>
          <label className="field">
            <span className="field-label">Owner</span>
            {ownerOnly ? (
              <input
                className="inp"
                value={draft.assignedTo.name || "—"}
                readOnly
                disabled
                title="Only the project manager or PMO can reassign"
              />
            ) : (
              <SearchDropdown
                queryKey={`issue-owner-${issue.id}`}
                size="sm"
                placeholder="Assigned to…"
                refetchAllOnOpen
                fetchFn={(q) =>
                  getEmployees({ q: q.trim() || undefined }).then((r) => r.map(toItem))
                }
                value={draft.assignedTo.name || undefined}
                onSelect={(item) =>
                  set(
                    "assignedTo",
                    item ? { id: String(item.id), name: item.name } : { id: "", name: "" },
                  )
                }
              />
            )}
          </label>
          <label className="field">
            <span className="field-label">Raised by</span>
            <input className="inp" value={issue.raisedBy?.name || "—"} readOnly disabled />
          </label>
          <label className="field">
            <span className="field-label">Date raised</span>
            <input className="inp" value={fmtDate(issue.dateRaised)} readOnly disabled />
          </label>
          <label className="field">
            <span className="field-label">Linked risk</span>
            <SearchDropdown
              queryKey={`issue-risk-${issue.id}`}
              size="sm"
              placeholder="Linked risk…"
              refetchAllOnOpen
              fetchFn={(q) =>
                getProjectRisks({
                  page: 1,
                  pageSize: 20,
                  search: q.trim() || undefined,
                  projectId: issue.project?.id || undefined,
                  isLinkedRisks: true,
                }).then((r) =>
                  r.data.map((x) => ({
                    id: x.id,
                    name: `${x.ref} — ${x.description.slice(0, 40)}`,
                  })),
                )
              }
              value={draft.linkedRisk.name || undefined}
              disabled={locked}
              onSelect={(item) =>
                set(
                  "linkedRisk",
                  item ? { id: String(item.id), name: item.name } : { id: "", name: "" },
                )
              }
            />
          </label>
          <label className="field">
            <span className="field-label">Escalated</span>
            <select
              className="sel"
              value={draft.escalated ? "Yes" : "No"}
              disabled={locked}
              onChange={(e) => set("escalated", e.target.value === "Yes")}
            >
              <option value="No">No</option>
              <option value="Yes">Yes</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Target resolution date</span>
            <input
              className="inp"
              type="date"
              value={draft.targetResolutionDate}
              disabled={locked}
              onChange={(e) => set("targetResolutionDate", e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Resolution date</span>
            <input
              className="inp"
              type="date"
              value={draft.resolutionDate}
              disabled={draft.status === "Closed"}
              onChange={(e) => set("resolutionDate", e.target.value)}
            />
          </label>
          {!locked && (
            <label className="flex items-center gap-2 text-sm" style={{ alignSelf: "end", paddingBottom: 8 }}>
              <input
                type="checkbox"
                checked={draft.isInactive}
                onChange={(e) => set("isInactive", e.target.checked)}
              />
              Inactive
            </label>
          )}
        </div>

        <label className="field">
          <span className="field-label">Business impact</span>
          <textarea
            className="inp"
            rows={2}
            value={draft.businessImpact}
            disabled={locked}
            placeholder="Effect on the client, revenue, schedule or delivery"
            onChange={(e) => set("businessImpact", e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Resolution plan</span>
          <textarea
            className="inp"
            rows={2}
            value={draft.resolutionPlan}
            onChange={(e) => set("resolutionPlan", e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Additional comments</span>
          <textarea
            className="inp"
            rows={2}
            value={draft.additionalComments}
            onChange={(e) => set("additionalComments", e.target.value)}
          />
        </label>
      </fieldset>
    </Drawer>
  );
}
