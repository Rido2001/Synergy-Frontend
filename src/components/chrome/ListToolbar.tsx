import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface ListToolbarProps {
  left?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** Toolbar row for list pages (search/filters/actions), matching `.list-toolbar`. */
export function ListToolbar({ left, right, children, className }: ListToolbarProps) {
  return (
    <div className={cn("flex items-center gap-1.5 border-b border-border bg-bg-subtle px-3 py-2", className)}>
      {left}
      {children}
      <span className="flex-1" />
      {right}
    </div>
  );
}
