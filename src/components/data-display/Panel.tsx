import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Card, CardHead, CardTitle, CardDescription, CardPad } from "@/components/ui/card";
import { FloatingScrollArea } from "@/components/data-display/FloatingScrollArea";

export interface PanelProps {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  /** When true, render children flush (no inner padding) — use for full-bleed `.table`s. */
  flush?: boolean;
  /** With `flush`, use a floating viewport-bottom horizontal scrollbar (like `PaginatedTable`). */
  scrollable?: boolean;
  /**
   * Cap the body height (px or any CSS length) and scroll vertically past it. `.table` headers are
   * `position: sticky` so they stay pinned. When set, this takes precedence over `scrollable`'s
   * floating horizontal bar (the capped container shows its own scrollbars on both axes).
   */
  maxBodyHeight?: number | string;
  className?: string;
  children: ReactNode;
}

/**
 * A titled dashboard card: `CardHead` (title + optional description/actions) over a
 * body. Wraps the `Card` / `CardHead` / `CardPad` idiom used by the dashboard stubs so
 * the role dashboards don't each repeat it.
 */
export function Panel({ title, sub, actions, flush = false, scrollable = false, maxBodyHeight, className, children }: PanelProps) {
  const capStyle =
    maxBodyHeight != null
      ? { maxHeight: typeof maxBodyHeight === "number" ? `${maxBodyHeight}px` : maxBodyHeight }
      : undefined;

  let body: ReactNode;
  if (maxBodyHeight != null) {
    // Capped, self-scrolling container (both axes). Sticky `.table` headers pin to the top.
    const inner = (
      <div style={capStyle} className="overflow-auto">
        {children}
      </div>
    );
    body = flush ? inner : <CardPad>{inner}</CardPad>;
  } else if (flush && scrollable) body = <FloatingScrollArea>{children}</FloatingScrollArea>;
  else if (flush) body = <div className="overflow-x-auto">{children}</div>;
  else body = <CardPad>{children}</CardPad>;

  return (
    <Card className={cn("overflow-hidden", className)}>
      <CardHead>
        <div>
          <CardTitle className="text-sm">{title}</CardTitle>
          {sub != null && <CardDescription>{sub}</CardDescription>}
        </div>
        {actions}
      </CardHead>
      {body}
    </Card>
  );
}
