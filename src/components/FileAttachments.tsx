import { useState } from "react";
import { Paperclip, Eye, X } from "lucide-react";
import { EmptyState } from "@/components/chrome/EmptyState";
import { getFileContent } from "@/lib/data-api";
import { toast } from "@/lib/toast";
import { previewBlob } from "@/lib/file-preview";

interface AttachmentRef {
  id: string;
  name: string;
}

// NetSuite fileType enum → MIME, for building a Blob to open in a new tab.
const FILE_TYPE_MIME: Record<string, string> = {
  PDF: "application/pdf",
  PLAINTEXT: "text/plain",
  HTMLDOC: "text/html",
  XMLDOC: "text/xml",
  CSV: "text/csv",
  JPGIMAGE: "image/jpeg",
  PJPGIMAGE: "image/jpeg",
  PNGIMAGE: "image/png",
  GIFIMAGE: "image/gif",
  BMPIMAGE: "image/bmp",
  TIFFIMAGE: "image/tiff",
  EXCEL: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  WORD: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function mimeFor(type?: string): string {
  return (type && FILE_TYPE_MIME[type]) || "application/octet-stream";
}

/** Decode raw base64 (no `data:` prefix) into a Blob of the given MIME type. */
function base64ToBlob(base64: string, mime: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** A list of file attachments; "Preview" fetches the file (GET_FILE_CONTENT) and opens it in a new
 *  browser tab via the shared previewBlob (same as AttachmentPicker). `emptyTitle` relabels the empty state per caller; `title` is accepted for
 *  call-site compatibility (the file now opens in its own tab, so there is no in-app viewer title). */
export function FileAttachments({
  attachments,
  emptyTitle = "No attachments",
  onRemove,
}: {
  attachments: AttachmentRef[];
  title?: string;
  emptyTitle?: string;
  /** When set, each row gets a remove (X) button. */
  onRemove?: (a: AttachmentRef) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);

  if (attachments.length === 0) {
    return <EmptyState icon={Paperclip} title={emptyTitle} className="py-6" />;
  }

  async function openInNewTab(a: AttachmentRef) {
    if (busyId) return;
    setBusyId(a.id);
    try {
      const data = await getFileContent(a.id);
      if (!data?.contents) {
        toast.error("Couldn't open file", "The file has no content.");
        return;
      }
      previewBlob(base64ToBlob(data.contents, mimeFor(data.type)), data.name || a.name);
    } catch (e) {
      toast.error("Couldn't open file", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ul className="flex flex-col divide-y divide-border">
      {attachments.map((a) => (
        <li key={a.id} className="flex items-center gap-3 py-2.5">
          <Paperclip size={15} className="shrink-0 text-text-3" />
          <span className="min-w-0 flex-1 truncate text-sm text-text-1">{a.name}</span>
          <button
            type="button"
            onClick={() => openInNewTab(a)}
            disabled={busyId === a.id}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-text-1 hover:bg-bg-hover disabled:opacity-60"
          >
            <Eye size={13} /> {busyId === a.id ? "Opening…" : "Preview"}
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(a)}
              aria-label={`Remove ${a.name}`}
              className="inline-flex shrink-0 items-center rounded-md border border-border p-1.5 text-text-3 hover:bg-bg-hover hover:text-text-1"
            >
              <X size={13} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
