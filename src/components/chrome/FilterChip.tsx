import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FilterChipProps {
  label: ReactNode;
  active?: boolean;
  onClick?: () => void;
  onClear?: () => void;
  className?: string;
}

/** Dashed toggle chip for list-page filters, matching the design's `.filter-chip`. */
export function FilterChip({ label, active = false, onClick, onClear, className }: FilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-[5px] border border-dashed border-border-strong px-2 text-xs text-text-2 hover:bg-bg-hover hover:text-text-1",
        active && "border-solid border-border bg-bg-muted text-text-1",
        className,
      )}
    >
      {label}
      {onClear && active && (
        <span
          role="button"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            onClear();
          }}
          className="ml-0.5 text-text-3 hover:text-text-1"
        >
          <X size={11} />
        </span>
      )}
    </button>
  );
}
