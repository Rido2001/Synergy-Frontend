import { useEffect, useRef, useState } from "react";
import {
  Paperclip
} from "lucide-react";
import {
  ResourceLinesEditor,
  resourceLinesError,
  type ResourceLine,
} from "@/components/ResourceLinesEditor";
import { addWorkingDays, workingDaysBetween } from "@/lib/allocation-holidays";
import { fmtDate } from "@/lib/utils";

export type AdditionalDetails = {
  notes: string;
  /** Task start / finish (ISO). Only applied to the schedule line when the form is saved. */
  start: string;
  end: string;
  /** ISO dates (yyyy-mm-dd). */
  baselineStart: string;
  baselineEnd: string;
  resources: ResourceLine[];
  /** Native nonbillabletask; billing item is required on resource lines when false. */
  isNonBillable: boolean;
};

/** Additional details (dates, notes and resources) for a single task row. Nothing changes on the
 *  schedule line until Save. The task's Start / End are entered here and bound the resource lines:
 *  every resource date must fall within them. Baseline dates aren't edited here; they pass through
 *  unchanged (the schedule builder defaults them to the task's dates). */
export function AdditionalDetailsModal({
  open,
  taskName,
  value,
  projectId,
  showResources,
  resourcesReadOnly = false,
  focus = "notes",
  maxDays,
  onClose,
  onApply,
}: {
  open: boolean;
  taskName?: string | undefined;
  value: AdditionalDetails;
  projectId: string;
  /** Resources only apply to normal tasks (not summary tasks or milestones). */
  showResources: boolean;
  /** Only the Project Manager assigns resources: for anyone else the resource lines are view-only. */
  resourcesReadOnly?: boolean;
  /** Section to bring into view on open (the Resource column opens on "resources"). */
  focus?: "notes" | "resources";
  /** Longest the task may run, in working days. A longer span isn't an error: the end is pulled in on save. */
  maxDays?: number;
  onClose: () => void;
  onApply: (value: AdditionalDetails) => void;
}) {
  // Seeded once per mount — the parent remounts this modal per row (key={uid}),
  // so state can never leak between rows.
  const [text, setText] = useState(value.notes);
  const [start, setStart] = useState(value.start);
  const [end, setEnd] = useState(value.end);
  const [lines, setLines] = useState<ResourceLine[]>(value.resources);
  const [isNonBillable, setIsNonBillable] = useState(value.isNonBillable);
  const resourcesRef = useRef<HTMLDivElement>(null);

  // The task's dates are the authority; resource lines must fall within them.
  const taskStart = start;
  const taskEnd = end;
  // Too long: Save pulls the end in to the cap, so resource lines are held to that end too.
  const tooLong = !!(showResources && maxDays && taskStart && taskEnd >= taskStart && workingDaysBetween(taskStart, taskEnd) > maxDays);
  const effectiveEnd = tooLong ? addWorkingDays(taskStart, maxDays!) : taskEnd;

  const resourceError = showResources ? resourceLinesError(lines, !isNonBillable, { start: taskStart, end: effectiveEnd }) : "";
  const dateError = showResources && taskStart && taskEnd && taskEnd < taskStart ? "End date can't be before the start date." : "";
  const error = dateError || resourceError;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open && focus === "resources") resourcesRef.current?.scrollIntoView({ block: "start" });
  }, [open, focus]);

  if (!open) return null;


  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        className={`modal notes-modal${showResources ? " resource-modal" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Additional Details"
      >
        <div className="modal-head">
          <div className="notes-head-icon">
            <Paperclip size={16} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="modal-title">Additional Details</div>
            <div className="modal-sub notes-sub">{taskName || "Untitled task"}</div>
          </div>
          <span style={{ flex: 1 }} />
          <button className="btn ghost sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="modal-body notes-body">
          <label className="notes-block">
            <span className="notes-label">Notes</span>
            <textarea
              className="txta notes-textarea"
              rows={2}
              autoFocus={focus === "notes"}
              placeholder="Context, assumptions, decisions…"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <span className="notes-hint">{text.trim().length} characters</span>
          </label>

          {showResources && (
            <div className="notes-block">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, maxWidth: 420 }}>
                <label className="notes-block">
                  <span className="notes-label">Start date</span>
                  <input
                    className="inp"
                    type="date"
                    value={taskStart}
                    onChange={(e) => setStart(e.target.value)}
                  />
                </label>
                <label className="notes-block">
                  <span className="notes-label">End date</span>
                  <input
                    className="inp"
                    type="date"
                    value={taskEnd}
                    min={taskStart || undefined}
                    aria-invalid={!!dateError}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                </label>
              </div>
              {tooLong && (
                <span className="notes-hint notes-info" role="status">
                  A task can run up to {maxDays} days (52 weeks), so saving sets the end date to {fmtDate(effectiveEnd)}.
                </span>
              )}
              <span className="notes-hint">Resource dates below must fall within the task dates.</span>
            </div>
          )}

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isNonBillable}
              onChange={(e) => setIsNonBillable(e.target.checked)}
            />
            Is non-billable
          </label>

          {showResources && (
            <div ref={resourcesRef}>
              {resourcesReadOnly && (
                <span className="notes-hint">Only the project manager can assign or change resources.</span>
              )}
              {/* A disabled fieldset locks every resource field and button for view-only users. */}
              <fieldset disabled={resourcesReadOnly} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
                <ResourceLinesEditor
                  projectId={projectId}
                  lines={lines}
                  // A new line starts with the task's dates (as currently entered) and its full duration.
                  defaults={{ startDate: taskStart, endDate: effectiveEnd, estimatedWork: workingDaysBetween(taskStart, effectiveEnd) }}
                  taskWindow={{ start: taskStart, end: effectiveEnd }}
                  billingRequired={!isNonBillable}
                  onLinesChange={setLines}
                />
              </fieldset>
            </div>
          )}
        </div>

        <div className="modal-foot">
          {error && (
            <span className="notes-hint" style={{ color: "var(--red)" }}>
              {error}
            </span>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!!error}
            onClick={() =>
              onApply({
                notes: text,
                start: taskStart,
                end: taskEnd,
                baselineStart: value.baselineStart,
                baselineEnd: value.baselineEnd,
                resources: lines,
                isNonBillable,
              })
            }
          >
            Save
          </button>
        </div>
      </div>
    </>
  );
}
