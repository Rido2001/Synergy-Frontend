// Controlled file-attachment picker: a drag/drop + click-to-browse dropzone with a
// removable file list. Restricted to the MIME types the backend can store today
// (helpers.MIME_TYPE): PDF, JPEG, PNG, CSV, Excel and Word. Lifted from the expense
// report form so create pages can share one implementation. Each selected file can be
// previewed (opened in a new tab) before submitting.
import React, { useRef, useState } from "react";
import { Eye, UploadCloud, X } from "lucide-react";
import { fileSize } from "@/lib/utils";
import { previewBlob } from "@/lib/file-preview";

export const ATTACH_ACCEPT = ".pdf,.png,.jpg,.jpeg,.csv,.xls,.xlsx,.docx";
const ATTACH_ALLOWED = /\.(pdf|png|jpe?g|csv|xlsx?|docx)$/i;

/** Read a File to raw base64 (no `data:` prefix) — the shape the backend `documents` field expects. */
export function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function AttachmentPicker({
  files,
  onChange,
  max = 5,
  rowExtra,
  hint = "PDF, image, CSV, Excel or Word",
}: {
  files: File[];
  onChange: (files: File[]) => void;
  max?: number;
  /** Optional extra content rendered in each selected file's row (e.g. a category input). */
  rowExtra?: (file: File, index: number) => React.ReactNode;
  /** Dropzone helper text after "or click to browse — ". */
  hint?: string;
}) {
  const [fileErr, setFileErr] = useState("");
  const [drag, setDrag] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const incoming = Array.from(list);
    const good = incoming.filter((f) => ATTACH_ALLOWED.test(f.name));
    const bad = incoming.filter((f) => !ATTACH_ALLOWED.test(f.name));
    onChange([...files, ...good].slice(0, max));
    setFileErr(
      bad.length
        ? `Unsupported file type: ${bad.map((f) => f.name).join(", ")}`
        : files.length + good.length > max
          ? `Only ${max} files can be attached.`
          : "",
    );
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeFile(i: number) {
    onChange(files.filter((_, j) => j !== i));
    setFileErr("");
  }

  return (
    <>
      <div
        className={`dropzone ${drag ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          addFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInputRef.current?.click()}
      >
        <UploadCloud size={20} />
        <div>
          <strong>Drop files here</strong>
          <span className="notes-hint"> or click to browse — {hint}</span>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple={max > 1}
        hidden
        accept={ATTACH_ACCEPT}
        onChange={(e) => addFiles(e.target.files)}
      />

      {fileErr && (
        <span className="notes-hint" style={{ color: "var(--red, #c0392b)" }}>
          {fileErr}
        </span>
      )}

      {files.length > 0 && (
        <div className="attach-list">
          {files.map((f, i) => (
            <div className="attach-row" key={`${f.name}-${i}`}>
              <span className="attach-meta">
                <span className="attach-name">{f.name}</span>
                <span className="attach-sub">{fileSize(f.size)}</span>
              </span>
              {rowExtra?.(f, i)}
              <button
                type="button"
                className="btn ghost sm"
                aria-label={`Preview ${f.name}`}
                title="Preview"
                onClick={() => previewBlob(f, f.name)}
              >
                <Eye size={14} />
              </button>
              <button
                type="button"
                className="btn ghost sm danger"
                aria-label={`Remove ${f.name}`}
                onClick={() => removeFile(i)}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
