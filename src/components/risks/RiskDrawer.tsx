import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Drawer } from "@/components/overlays/Drawer";
import { Modal } from "@/components/overlays/Modal";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { toast } from "@/lib/toast";
import { fmtDate } from "@/lib/utils";
import {
  createProjectRisk,
  getEmployees,
  getRiskIssueCategories,
  type NamedRef,
  type RiskRow,
} from "@/lib/data-api";
import { RISK_STATUS, SCALE } from "@/lib/risk-issue";
import { ScoreRing } from "./ScoreRing";

const toItem = (r: NamedRef): DropdownItem => ({ id: r.id, name: r.name });

/** 1–5 range slider with a value read-out and scale, matching the design's drawer style. */
function Slider({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="field">
      <div className="flex items-center justify-between" style={{ marginBottom: 4 }}>
        <span className="field-label" style={{ margin: 0 }}>
          {label}
        </span>
        <span className="strong mono-tnum">{value}</span>
      </div>
      <input
        type="range"
        min={1}
        max={5}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: "100%", accentColor: "var(--accent)" }}
      />
      <div className="flex justify-between muted text-xs" style={{ marginTop: 2 }}>
        {SCALE.map((n) => (
          <span key={n} className={n === value ? "strong" : undefined}>
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}

type Draft = {
  project: NamedRef;
  category: NamedRef;
  description: string;
  probability: number;
  impact: number;
  personAccountable: NamedRef;
  status: string;
  mitigationActions: string;
  contingencyPlan: string;
  additionalComments: string;
  isInactive: boolean;
};

function fromRow(r: RiskRow): Draft {
  return {
    project: r.project ?? { id: "", name: "" },
    category: r.category ?? { id: "", name: "" },
    description: r.description ?? "",
    probability: Math.min(5, Math.max(1, Number(r.riskProbability) || 1)),
    impact: Math.min(5, Math.max(1, Number(r.riskImpact) || 1)),
    personAccountable: r.personAccountable ?? { id: "", name: "" },
    status: r.status?.name ?? "",
    mitigationActions: r.mitigationActions ?? "",
    contingencyPlan: r.contingencyPlan ?? "",
    additionalComments: r.additionalComments ?? "",
    // Lists only return active risks
    isInactive: false,
  };
}

export function RiskDrawer({
  risk,
  open,
  onClose,
  onSaved,
  readOnly = false,
  ownerOnly = false,
}: {
  risk: RiskRow;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** View-only: disables every field and hides Save (e.g. Account Managers). */
  readOnly?: boolean;
  /** Owner (or raiser) who isn't the project's PM / PMO: may edit only Mitigation actions and
   *  Contingency plan; every other field is read-only and only those two are sent. */
  ownerOnly?: boolean;
}) {
  const [draft, setDraft] = useState<Draft>(() => fromRow(risk));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  // Saving a risk as inactive asks for confirmation first
  const [confirmInactive, setConfirmInactive] = useState(false);

  const score = draft.probability * draft.impact;
  // Fields the owner may not change
  const locked = readOnly || ownerOnly;

  const mutation = useMutation({
    mutationFn: () =>
      createProjectRisk(
        ownerOnly
          ? {
              id: risk.id,
              mitigationAction: draft.mitigationActions.trim(),
              contingencyPlan: draft.contingencyPlan.trim(),
            }
          : {
              id: risk.id,
              project: draft.project.id,
              category: draft.category.id,
              description: draft.description.trim(),
              probability: draft.probability,
              impact: draft.impact,
              personAccountable: draft.personAccountable.id,
              status: RISK_STATUS[draft.status] ?? "",
              mitigationAction: draft.mitigationActions.trim(),
              contingencyPlan: draft.contingencyPlan.trim(),
              additionalComments: draft.additionalComments.trim(),
              isInactive: draft.isInactive,
            },
      ),
    onSuccess: () => {
      toast.success(draft.isInactive ? "Risk made inactive" : "Risk updated");
      onSaved();
      onClose();
    },
    onError: (err) =>
      toast.error("Couldn't update risk", err instanceof Error ? err.message : "Please try again."),
  });

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={`Risk details · ${risk.ref}`}
      subtitle={`${draft.category.name || "—"} · ${draft.project.name || "—"}`}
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
        title="Make this risk inactive?"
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
          Risk {risk.ref} will be removed from the risk log, project tabs, dashboards and counts. It
          can only be made active again in NetSuite.
        </p>
      </Modal>
      <fieldset
        disabled={readOnly}
        className="flex-col gap-4"
        style={{ display: "flex", border: 0, padding: 0, margin: 0, minInlineSize: 0 }}
      >
        {ownerOnly && !readOnly && (
          <p className="muted text-xs" style={{ margin: 0 }}>
            As the owner you can update the mitigation actions and contingency plan. Other changes
            are made by the project manager or PMO.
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

        <div
          className="flex items-center gap-4"
          style={{
            padding: "14px 16px",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            background: "var(--bg-subtle)",
          }}
        >
          <ScoreRing score={score} />
          <div>
            <div
              className="muted text-xs"
              style={{ textTransform: "uppercase", letterSpacing: "0.06em" }}
            >
              Computed score
            </div>
            <div className="strong" style={{ fontSize: 15 }}>
              Probability {draft.probability} × Impact {draft.impact}
            </div>
          </div>
        </div>

        <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <Slider
            label="Probability (1–5)"
            value={draft.probability}
            disabled={locked}
            onChange={(v) => set("probability", v)}
          />
          <Slider
            label="Impact (1–5)"
            value={draft.impact}
            disabled={locked}
            onChange={(v) => set("impact", v)}
          />
        </div>

        <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <label className="field">
            <span className="field-label">Category</span>
            <SearchDropdown
              queryKey={`risk-cat-${risk.id}`}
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
                value={draft.personAccountable.name || "—"}
                readOnly
                disabled
                title="Only the project manager or PMO can reassign"
              />
            ) : (
              <SearchDropdown
                queryKey={`risk-owner-${risk.id}`}
                size="sm"
                placeholder="Person accountable…"
                refetchAllOnOpen
                fetchFn={(q) =>
                  getEmployees({ q: q.trim() || undefined }).then((r) => r.map(toItem))
                }
                value={draft.personAccountable.name || undefined}
                onSelect={(item) =>
                  set(
                    "personAccountable",
                    item ? { id: String(item.id), name: item.name } : { id: "", name: "" },
                  )
                }
              />
            )}
          </label>
          <label className="field">
            <span className="field-label">Raised by</span>
            <input className="inp" value={risk.raisedBy?.name || "—"} readOnly disabled />
          </label>
          <label className="field">
            <span className="field-label">Status</span>
            <select
              className="sel"
              value={draft.status}
              disabled={locked}
              onChange={(e) => set("status", e.target.value)}
            >
              <option value="">— Select —</option>
              {Object.keys(RISK_STATUS).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Date raised</span>
            <input className="inp" value={fmtDate(risk.dateRaised)} readOnly disabled />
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
          <span className="field-label">Mitigation actions</span>
          <textarea
            className="inp"
            rows={2}
            value={draft.mitigationActions}
            onChange={(e) => set("mitigationActions", e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Contingency plan</span>
          <textarea
            className="inp"
            rows={2}
            value={draft.contingencyPlan}
            onChange={(e) => set("contingencyPlan", e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Additional comments</span>
          <textarea
            className="inp"
            rows={2}
            value={draft.additionalComments}
            disabled={locked}
            onChange={(e) => set("additionalComments", e.target.value)}
          />
        </label>
      </fieldset>
    </Drawer>
  );
}
