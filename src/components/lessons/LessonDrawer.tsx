import type { ReactNode } from "react";
import { Drawer } from "@/components/overlays/Drawer";
import { StatusTag, Tag } from "@/components/ui-kit";
import type { LessonLearnedRow } from "@/lib/data-api";
import { fmtDate } from "@/lib/utils";

/** Closure outcome for a lessons-learned row: approved type, else still awaiting PMO. */
export function closureLabel(type: string): { label: string; tone: string } {
  if (type === "closure") return { label: "Closed", tone: "green" };
  if (type === "conditional") return { label: "Conditionally closed", tone: "amber" };
  return { label: "Pending approval", tone: "blue" };
}

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="muted text-xs" style={{ marginBottom: 3 }}>{label}</div>
      <div>{children}</div>
    </div>
  );
}

function Lesson({ label, text }: { label: string; text: string }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div style={{ lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{text.trim() ? text : "—"}</div>
    </div>
  );
}

/** Read-only details of one project's lessons learned (row of GET_LESSONS_LEARNED). */
export function LessonDrawer({ row, open, onClose }: { row: LessonLearnedRow; open: boolean; onClose: () => void }) {
  const closure = closureLabel(row.closureType);

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={`Lessons learned · ${row.project.name || "—"}`}
      subtitle={[row.projectRef, row.customer.name].filter(Boolean).join(" · ")}
      headGradient={["var(--c-cyan-soft)", "var(--c-indigo-soft)"]}
      footer={<button className="btn" onClick={onClose}>Close</button>}
    >
      <div className="flex-col gap-4" style={{ display: "flex" }}>
        <div className="grid" style={{ gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
          <Meta label="Project manager">{row.projectManager.name || "—"}</Meta>
          <Meta label="Lesson classification">{row.lessonClassification?.name || "—"}</Meta>
          <Meta label="Project classification">{row.classification.name || "—"}</Meta>
          <Meta label="Project status">{row.projectStatus.name ? <StatusTag status={row.projectStatus.name} /> : "—"}</Meta>
          <Meta label="Closure">
            <Tag color={closure.tone}>{closure.label}</Tag>
          </Meta>
          <Meta label="Submitted">
            {row.submittedOn ? `${fmtDate(row.submittedOn)} · ${row.submittedBy.name || "—"}` : "—"}
          </Meta>
          <Meta label="Approved">
            {row.approvedOn ? `${fmtDate(row.approvedOn)} · ${row.approvedBy.name || "—"}` : "—"}
          </Meta>
        </div>

        <Lesson label="What went well" text={row.whatWentWell} />
        <Lesson label="What to improve" text={row.whatToImprove} />
        <Lesson label="Recommendation" text={row.recommendation} />
      </div>
    </Drawer>
  );
}
