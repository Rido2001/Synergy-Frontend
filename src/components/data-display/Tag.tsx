import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type TagColor = "slate" | "green" | "amber" | "red" | "blue" | "violet" | "pink" | "accent";

const COLOR_CLASS: Record<TagColor, string> = {
  slate: "bg-slate-soft text-slate",
  green: "bg-green-soft text-green",
  amber: "bg-amber-soft text-amber",
  red: "bg-red-soft text-red",
  blue: "bg-blue-soft text-blue",
  violet: "bg-violet-soft text-violet",
  pink: "bg-pink-soft text-pink",
  accent: "bg-accent-soft text-[var(--accent)]",
};

export interface TagProps {
  children: ReactNode;
  color?: TagColor;
  dot?: boolean;
  outline?: boolean;
  /** Let long labels wrap within their container instead of overflowing on one line. */
  wrap?: boolean;
  className?: string;
}

/** Small pill tag matching the design's `.tag` / `.tag-{color}` / `.tag-outline`. */
export function Tag({ children, color = "slate", dot = false, outline = false, wrap = false, className }: TagProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-1.5 rounded-[4px] text-xs font-medium",
        wrap ? "min-h-5 max-w-full py-0.5 leading-snug whitespace-normal" : "h-5 whitespace-nowrap",
        outline ? "bg-transparent border border-border text-text-2" : COLOR_CLASS[color],
        className,
      )}
    >
      {dot && <span className="size-1.5 shrink-0 rounded-full bg-current" />}
      {children}
    </span>
  );
}
