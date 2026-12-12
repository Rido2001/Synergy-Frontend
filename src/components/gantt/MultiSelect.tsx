import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";

export type MultiSelectOption = {
  value: string;
  label: string;
  colorToken?: string | undefined;
};

/** Compact multi-select dropdown used by the Gantt filter panel. */
export function MultiSelect({
  label,
  options,
  selected,
  onChange,
  placeholder = "All",
}: {
  label: string;
  options: MultiSelectOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as globalThis.Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = (v: string) =>
    onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);

  const summary =
    selected.length === 0
      ? placeholder
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? selected[0]!)
        : `${selected.length} selected`;

  return (
    <div className="min-w-0" ref={ref}>
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </p>
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="listbox"
          className={`flex w-full items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
            selected.length
              ? "border-[var(--st-active)] text-foreground"
              : "border-[var(--grid-strong)] text-muted-foreground hover:text-foreground"
          }`}
        >
          <span className="min-w-0 flex-1 truncate text-left">{summary}</span>
          {selected.length > 0 && (
            <span
              role="button"
              tabIndex={0}
              aria-label={`Clear ${label}`}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                onChange([]);
              }}
              className="rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </span>
          )}
          <ChevronDown
            className={`size-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>

        {open && (
          <div
            role="listbox"
            aria-multiselectable
            className="absolute left-0 top-[calc(100%+4px)] z-30 max-h-64 w-full min-w-[200px] overflow-y-auto rounded-lg border border-[var(--grid-strong)] bg-card p-1 shadow-lg"
          >
            {options.length === 0 && (
              <p className="px-2 py-1.5 text-[11px] text-muted-foreground">No options</p>
            )}
            {options.map((o) => {
              const on = selected.includes(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => toggle(o.value)}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] font-medium transition-colors ${
                    on ? "bg-[var(--panel-2)] text-foreground" : "text-muted-foreground hover:bg-[var(--panel-2)] hover:text-foreground"
                  }`}
                >
                  <span
                    className={`flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border ${
                      on
                        ? "border-transparent bg-[var(--st-active)] text-[var(--band-proj-ink)]"
                        : "border-[var(--grid-strong)]"
                    }`}
                  >
                    {on && <Check className="size-2.5" />}
                  </span>
                  {o.colorToken && (
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: `var(--${o.colorToken})` }}
                    />
                  )}
                  <span className="truncate">{o.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
