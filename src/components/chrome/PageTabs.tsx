import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { cn } from "@/lib/utils";

export interface PageTab {
  label: ReactNode;
  count?: number;
  /** Route-driven tab — renders a NavLink and derives active state from the URL. */
  to?: string;
  /** With `to`: active only on that exact path, not its children. */
  end?: boolean;
  /** Locally-controlled tab — used when `to` is omitted. */
  active?: boolean;
  onClick?: () => void;
}

const TAB_CLASS =
  "-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-text-2 hover:text-text-1";
const TAB_ACTIVE_CLASS = "border-text text-text";

function Count({ count }: { count?: number }) {
  if (count == null) return null;
  return (
    <span className="ml-1.5 inline-block rounded-[4px] bg-bg-muted px-1.5 py-px text-xs tabular-nums text-text-3">
      {count}
    </span>
  );
}

/** Sticky underline page-level tabs, matching the design's `.page-tabs` / `.page-tab`. */
export function PageTabs({ tabs, className }: { tabs: PageTab[]; className?: string }) {
  return (
    <div className={cn("sticky top-0 z-[5] flex items-stretch gap-0 border-b border-border bg-background px-7", className)}>
      {tabs.map((tab, i) =>
        tab.to ? (
          <NavLink key={i} to={tab.to} end={tab.end} className={({ isActive }) => cn(TAB_CLASS, isActive && TAB_ACTIVE_CLASS)}>
            {tab.label}
            <Count count={tab.count} />
          </NavLink>
        ) : (
          <button key={i} type="button" onClick={tab.onClick} className={cn(TAB_CLASS, tab.active && TAB_ACTIVE_CLASS)}>
            {tab.label}
            <Count count={tab.count} />
          </button>
        ),
      )}
    </div>
  );
}
