import { useRef, useState, useCallback } from "react";
import { Upload, FileText, X, Image as ImageIcon, FileArchive } from "lucide-react";
import { cn } from "@/lib/utils";

export interface UploadedDoc {
  id: string;
  name: string;
  size: number;
  type: string;
  file: File;
  base64: string;
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      // strip data URL prefix if present: "data:<mime>;base64,<data>"
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

interface DocumentUploadProps {
  value?: UploadedDoc[];
  onChange?: (files: UploadedDoc[]) => void;
  accept?: string;
  multiple?: boolean;
  maxSizeMB?: number;
  maxFiles?: number;
  hint?: string;
  className?: string;
}

function formatBytes(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}

function iconFor(type: string) {
  if (type.startsWith("image/")) return ImageIcon;
  if (type.includes("zip") || type.includes("compressed")) return FileArchive;
  return FileText;
}

export function DocumentUpload({
  value,
  onChange,
  accept = ".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg",
  multiple = true,
  maxSizeMB = 20,
  maxFiles,
  hint = "PDF, DOCX, XLSX or images up to " ,
  className,
}: DocumentUploadProps) {
  const [internal, setInternal] = useState<UploadedDoc[]>([]);
  const files = value ?? internal;
  const atLimit = maxFiles !== undefined && files.length >= maxFiles;
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (next: UploadedDoc[]) => {
    if (onChange) onChange(next);
    else setInternal(next);
  };

  const filesRef = useRef<UploadedDoc[]>(files);
  filesRef.current = files;

  const addFiles = useCallback(
    async (list: FileList | null) => {
      if (!list || list.length === 0) return;
      setError(null);
      const maxBytes = maxSizeMB * 1024 * 1024;
      const accepted: File[] = [];
      for (const f of Array.from(list)) {
        if (f.size > maxBytes) {
          setError(`${f.name} exceeds ${maxSizeMB}MB limit`);
          continue;
        }
        accepted.push(f);
      }
      if (accepted.length === 0) return;
      const incoming: UploadedDoc[] = await Promise.all(
        accepted.map(async (f) => ({
          id: `${f.name}-${f.size}-${f.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          size: f.size,
          type: f.type,
          file: f,
          base64: await readAsBase64(f),
        }))
      );
      const merged = multiple ? [...filesRef.current, ...incoming] : incoming.slice(0, 1);
      const next = maxFiles !== undefined ? merged.slice(0, maxFiles) : merged;
      if (maxFiles !== undefined && merged.length > maxFiles) {
        setError(`Maximum ${maxFiles} file${maxFiles === 1 ? "" : "s"} allowed`);
      }
      if (onChange) onChange(next);
      else setInternal(next);
    },
    [multiple, maxSizeMB, maxFiles, onChange]
  );

  const remove = (id: string) => update(files.filter((f) => f.id !== id));

  const openPicker = () => inputRef.current?.click();

  return (
    <div className={cn("space-y-3", className)}>
      <div
        role="button"
        tabIndex={atLimit ? -1 : 0}
        onClick={atLimit ? undefined : openPicker}
        onKeyDown={(e) => { if (!atLimit && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openPicker(); } }}
        onDragOver={(e) => { if (!atLimit) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!atLimit) addFiles(e.dataTransfer.files);
        }}
        className={cn(
          "flex flex-col items-center justify-center gap-1.5 h-24 rounded-md border border-dashed transition-colors px-4 text-center",
          atLimit
            ? "border-border bg-surface-2 text-muted-foreground opacity-50 cursor-not-allowed"
            : dragging
            ? "border-primary bg-primary/5 text-primary cursor-pointer"
            : "border-border bg-surface-2 text-muted-foreground hover:border-primary hover:text-primary cursor-pointer"
        )}
      >
        <Upload className="size-4" />
        <div className="text-sm font-medium">
          {atLimit ? "Maximum files reached" : dragging ? "Drop to upload" : "Drop files or click to upload"}
        </div>
        <div className="text-[11px] opacity-80">
          {hint}{maxSizeMB}MB{maxFiles !== undefined ? ` · max ${maxFiles} file${maxFiles === 1 ? "" : "s"}` : ""}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={atLimit}
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            if (inputRef.current) inputRef.current.value = "";
          }}
        />
      </div>

      {error && (
        <div className="text-xs text-destructive">{error}</div>
      )}

      {files.length > 0 && (
        <ul className="space-y-1.5">
          {files.map((f) => {
            const Icon = iconFor(f.type);
            return (
              <li
                key={f.id}
                className="flex items-center gap-2.5 rounded-md border border-border bg-surface px-3 py-2 text-sm"
              >
                <Icon className="size-4 text-muted-foreground shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-foreground">{f.name}</div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">{formatBytes(f.size)}</div>
                </div>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); remove(f.id); }}
                  className="size-7 grid place-items-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-destructive transition-colors"
                  aria-label={`Remove ${f.name}`}
                >
                  <X className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default DocumentUpload;
