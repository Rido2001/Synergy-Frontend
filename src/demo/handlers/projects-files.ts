// Project document library: project files plus the source opportunity's attachments, file content
// (always the sample PDF), upload and delete.
import type { FileContent, ProjectFile as FileRow } from "@/lib/data-api";
import { TODAY } from "../clock";
import { SAMPLE_PDF_BASE64, W, canSeeProject, nextId, personRef, type Project, type ProjectFile, type Session } from "../world";
import { notFound, projectRef, scopedProject, writeBlocked } from "./projects-common";
import { fail, ok, type HandlerMap } from "./types";

/** The document id is the file record's own id in the demo. */
export function fileRow(f: ProjectFile, p: Project): FileRow {
  const opp = p.opportunity.split(" ")[0];
  return {
    id: f.id,
    ref: f.opportunity ? f.name : `PF-${f.id}`,
    category: f.category,
    dateUploaded: f.uploaded,
    project: f.opportunity ? { id: "", name: opp } : projectRef(p),
    uploadedBy: personRef(f.uploadedById),
    document: { id: f.id, name: f.name },
  };
}

/** Saves uploaded documents as project files (post_utils.saveProjectFiles); returns the new records. */
export function addFiles(p: Project, docs: { name: string; category?: string }[], s: Session, category?: string): ProjectFile[] {
  const added = docs.map((d) => ({
    id: nextId(),
    projectId: p.id,
    name: d.name,
    category: category ?? (String(d.category ?? "").trim() || "Other"),
    uploadedById: s.employeeId,
    uploaded: TODAY,
  }));
  W.files.push(...added);
  return added;
}

/** A known name for any file id the app may ask for (project, expense and change-request files). */
function fileName(id: string): string | undefined {
  return (
    W.files.find((f) => f.id === id)?.name ??
    W.expenses.flatMap((e) => e.attachments).find((a) => a.id === id)?.name ??
    W.changeRequests.flatMap((c) => c.attachments).find((a) => a.id === id)?.name
  );
}

export const projectFiles: HandlerMap = {
  GET_PROJECT_FILES: ({ params, session }) => {
    if (!params.projectId) return ok([]);
    const p = scopedProject(session, params.projectId);
    if (!p) return notFound("Project");
    const files = W.files.filter((f) => f.projectId === p.id);
    return ok([...files.filter((f) => !f.opportunity), ...files.filter((f) => f.opportunity)].map((f) => fileRow(f, p)));
  },

  // Every file opens as the sample PDF, named accordingly.
  GET_FILE_CONTENT: ({ params, session }) => {
    if (!params.fileId) return ok({});
    const own = W.files.find((f) => f.id === params.fileId);
    if (own && !canSeeProject(session, own.projectId)) return notFound("File");
    const name = (fileName(params.fileId) ?? "Document").replace(/\.\w+$/, "");
    return ok({ name: `${name}.pdf`, type: "PDF", contents: SAMPLE_PDF_BASE64 } satisfies FileContent);
  },

  UPLOAD_PROJECT_FILE: ({ body, session }) => {
    const p = body.project?.id ? scopedProject(session, String(body.project.id)) : undefined;
    if (!body.project?.id) return fail("No project found.");
    if (!p) return notFound("Project");
    const blocked = writeBlocked(p, "file");
    if (blocked) return blocked;
    if (!body.documents?.length) return fail("No files to upload.");
    addFiles(p, body.documents, session);
    return { statusCode: 200, message: "File(s) uploaded." };
  },

  DELETE_PROJECT_FILE: ({ body, session }) => {
    if (!body.id) return fail("No document found");
    const f = W.files.find((x) => x.id === String(body.id) && !x.opportunity);
    const p = f && scopedProject(session, f.projectId);
    if (!f || !p) return notFound("Document");
    const blocked = writeBlocked(p, "file");
    if (blocked) return blocked;
    W.files.splice(W.files.indexOf(f), 1);
    return { statusCode: 200, message: "File(s) deleted." };
  },
};
