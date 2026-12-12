import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { VIBRANT_SOFT_CLASS, type VibrantColor } from "@/lib/vibrant-colors";

export interface ColorChipProps {
  color: VibrantColor;
  label: ReactNode;
  icon?: LucideIcon;
  className?: string;
}

/** Vibrant-system tag, matching the design's `.tag.tag-c-{color}`. */
export function ColorChip({ color, label, icon: Icon, className }: ColorChipProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 h-5 rounded-[4px] text-xs font-medium whitespace-nowrap",
        Icon ? "pl-1 pr-1.5" : "px-1.5",
        VIBRANT_SOFT_CLASS[color],
        className,
      )}
    >
      {Icon && <Icon size={11} />}
      {label}
    </span>
  );
}
