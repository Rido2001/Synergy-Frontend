import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { StatusTag } from "@/components/ui-kit";

export const TASK_STATUSES = ["Not Started", "In Progress", "Completed"] as const;

const STATUS_DOT: Record<string, string> = {
  Completed: "green",
  "In Progress": "blue",
  "Not Started": "slate",
};

/** Inline status picker rendered as a clickable status tag with a dropdown menu. */
export function StatusSelect({
  value,
  onChange,
  options = TASK_STATUSES as unknown as string[],
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  options?: string[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const place = () => {
      const r = btnRef.current!.getBoundingClientRect();
      const w = menuRef.current?.offsetWidth ?? 180;
      const h = menuRef.current?.offsetHeight ?? 200;
      const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
      const below = r.bottom + 4;
      const top = below + h > window.innerHeight - 8 ? Math.max(8, r.top - 4 - h) : below;
      setPos({ top, left });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  return (
    <div className="status-select" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        ref={btnRef}
        className="status-select-btn"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Change status, currently ${value}`}
        onClick={() => setOpen((v) => !v)}
      >
        <StatusTag status={value} />
        <ChevronDown size={12} className="status-select-caret" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="filter-dd-menu status-select-menu floating"
            role="listbox"
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
            onClick={(e) => e.stopPropagation()}
          >
            {options.map((s, i) => {
              const on = s === value;
              return (
                <div key={s} className="status-opt-wrap">
                  {s === "Completed" && i > 0 && <div className="status-opt-sep" />}
                  <button
                    role="option"
                    aria-selected={on}
                    className={`status-opt ${on ? "on" : ""}`}
                    onClick={() => {
                      setOpen(false);
                      if (!on) onChange(s);
                    }}
                  >
                    <span className={`status-opt-dot ${STATUS_DOT[s] ?? "slate"}`} />
                    <span className="status-opt-label">{s}</span>
                    {on && <Check size={14} className="status-opt-check" />}
                  </button>
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
