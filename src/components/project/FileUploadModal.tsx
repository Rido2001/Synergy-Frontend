import { useEffect, useRef, useState } from "react";
import { UploadCloud, X } from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { fileSize } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { getProjectFileCategories, uploadProjectFile, type NamedRef, type UploadDocument } from "@/lib/data-api";
import { FilterSelect } from "@/components/FilterSelect";

export const ACCEPT = ".csv,.xls,.xlsx,.png,.doc,.docx,.pdf";
const ALLOWED = /\.(csv|xlsx?|png|docx?|pdf)$/i;
export const MAX_FILES = 5;

/** Category names a project file can be uploaded under (customlist_itbs_ppm_prj_file_category).
 *  Files store the name as text, so only names are returned. */
export function useProjectFileCategories(enabled = true) {
  const query = useQuery({
    queryKey: ["project-file-categories"],
    queryFn: () => getProjectFileCategories(),
    enabled,
    staleTime: 30 * 60_000,
  });
  return { categories: (query.data ?? []).map((c) => c.name), isLoading: query.isLoading };
}

/** Read a File to raw base64 (no `data:` prefix) — the shape UPLOAD_PROJECT_FILE expects. */
function readAsBase64(file: File): Promise<string> {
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

export function FileUploadModal({
  open,
  project,
  onClose,
  onUploaded,
}: {
  open: boolean;
  project: NamedRef;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const [category, setCategory] = useState("");
  const [picked, setPicked] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const { categories, isLoading: categoriesLoading } = useProjectFileCategories(open);

  useEffect(() => {
    if (open) {
      setCategory("");
      setPicked([]);
      setDrag(false);
      setError("");
      if (inputRef.current) inputRef.current.value = "";
    }
  }, [open]);

  const mutation = useMutation({
    mutationFn: async () => {
      const documents: UploadDocument[] = await Promise.all(
        picked.map(async (f) => ({
          name: f.name,
          type: f.type,
          base64: await readAsBase64(f),
          category: category.trim(),
        })),
      );
      return uploadProjectFile({ project, documents });
    },
    onSuccess: () => {
      toast.success(
        picked.length > 1 ? `${picked.length} files uploaded` : `"${picked[0]?.name}" uploaded`,
        project.name || undefined,
      );
      onUploaded();
    },
    onError: (err) => {
      toast.error("Couldn't upload", err instanceof Error ? err.message : "Please try again.");
    },
  });

  if (!open) return null;

  const add = (list: FileList | null) => {
    if (!list?.length) return;
    const incoming = Array.from(list);
    const bad = incoming.filter((f) => !ALLOWED.test(f.name));
    const good = incoming.filter((f) => ALLOWED.test(f.name));
    const next = [...picked, ...good].slice(0, MAX_FILES);
    setPicked(next);
    setError(
      bad.length
        ? `Unsupported file type: ${bad.map((f) => f.name).join(", ")}`
        : picked.length + good.length > MAX_FILES
          ? `Only ${MAX_FILES} files can be uploaded at a time.`
          : "",
    );
    if (inputRef.current) inputRef.current.value = "";
  };

  const canSubmit = !!category.trim() && picked.length > 0 && !mutation.isPending;

  const submit = () => {
    if (mutation.isPending) return;
    if (!category.trim()) {
      setError("Please choose a category.");
      return;
    }
    if (picked.length === 0) {
      setError("Please add at least one file.");
      return;
    }
    setError("");
    mutation.mutate();
  };

  return (
    <>
      {/* Scrim does not close the modal — close only via ✕ / Cancel. */}
      <div className="scrim" />
      <div className="modal" role="dialog" aria-modal="true" aria-label="Upload files">
        <div className="modal-head">
          <div style={{ minWidth: 0 }}>
            <div className="modal-title">Upload documents</div>
            <div className="modal-sub">CSV, Excel, PNG, Word or PDF — up to {MAX_FILES} files</div>
          </div>
          <span style={{ flex: 1 }} />
          <button className="btn ghost sm" onClick={onClose} aria-label="Close" disabled={mutation.isPending}>
            ✕
          </button>
        </div>

        <div className="modal-body notes-body">
          <div className="notes-block">
            <span className="notes-label">Category</span>
            <div>
              {/* Required, so no "All" entry */}
              <FilterSelect
                label={categoriesLoading ? "Loading categories…" : "Select a category"}
                options={categories.map((c) => ({ id: c, name: c }))}
                value={category}
                onChange={setCategory}
                hideClear
                searchPlaceholder="Search categories..."
              />
            </div>
          </div>

          <div className="notes-block">
            <span className="notes-label">
              Files
              <em className="notes-count">
                {picked.length}/{MAX_FILES} selected
              </em>
            </span>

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
                add(e.dataTransfer.files);
              }}
              onClick={() => inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
            >
              <UploadCloud size={20} />
              <div>
                <strong>Drop files here</strong>
                <span className="notes-hint"> or click to browse — CSV, Excel, PNG, Word, PDF</span>
              </div>
            </div>

            <input
              ref={inputRef}
              type="file"
              multiple
              hidden
              accept={ACCEPT}
              onChange={(e) => add(e.target.files)}
            />

            {error && (
              <span className="notes-hint" style={{ color: "var(--red, #c0392b)" }}>
                {error}
              </span>
            )}

            {picked.length > 0 && (
              <div className="attach-list">
                {picked.map((f, i) => (
                  <div className="attach-row" key={`${f.name}-${i}`}>
                    <span className="attach-meta">
                      <span className="attach-name">{f.name}</span>
                      <span className="attach-sub">{fileSize(f.size)}</span>
                    </span>
                    <button
                      className="btn ghost sm danger"
                      aria-label={`Remove ${f.name}`}
                      disabled={mutation.isPending}
                      onClick={() => setPicked((l) => l.filter((_, j) => j !== i))}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="modal-foot">
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={mutation.isPending}
            onClick={submit}
            style={!canSubmit ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
          >
            {mutation.isPending ? "Uploading…" : `Upload ${picked.length || ""}`}
          </button>
        </div>
      </div>
    </>
  );
}

export default FileUploadModal;
