import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type StatRag = "G" | "A" | "R";

const RAIL: Record<StatRag, string> = { G: "var(--green)", A: "var(--amber)", R: "var(--red)" };
const RAG_LABEL: Record<StatRag, string> = { G: "On track", A: "Watch", R: "Off track" };

export interface StatTileProps {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  /** Status rail on the left edge; announced to screen readers as text. */
  rag?: StatRag | null;
  /** Right-aligned extra in the footer row (e.g. a sparkline). */
  aside?: ReactNode;
  /** Makes the whole tile a drill-down link. */
  to?: string;
  /** Makes the whole tile a button (e.g. to filter a list further down the page). */
  onClick?: () => void;
  className?: string;
}

/** The one stat tile for every dashboard (role, exec, PMO, scorecard): uppercase label, display
 *  numeral, sub line, optional RAG rail and drill-down link. */
export function StatTile({ label, value, sub, rag, aside, to, onClick, className }: StatTileProps) {
  const interactive = !!(to || onClick);
  const body = (
    <div
      className={cn(
        "group relative flex h-full flex-col gap-1 overflow-hidden rounded-md border border-border bg-surface px-4 py-3.5 transition-colors",
        interactive && "hover:border-border-strong hover:bg-bg-hover",
        !interactive && className,
      )}
    >
      {rag && (
        <>
          <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: RAIL[rag] }} />
          <span className="sr-only">{RAG_LABEL[rag]}.</span>
        </>
      )}
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 text-xs font-medium uppercase leading-snug tracking-wide text-balance text-text-3">{label}</span>
        {interactive && <ArrowUpRight size={13} aria-hidden className="shrink-0 text-text-4 transition-colors group-hover:text-text-2" />}
      </div>
      <div className="font-display text-[26px] font-semibold leading-tight tracking-tight text-text tabular-nums">{value}</div>
      <div className="flex min-h-[18px] items-end justify-between gap-2">
        <div className="min-w-0 text-xs text-text-3">{sub}</div>
        {aside && <div className="hidden shrink-0 opacity-80 sm:block">{aside}</div>}
      </div>
    </div>
  );
  const wrap = "block h-full rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  if (to) {
    return (
      <Link to={to} className={cn(wrap, className)}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cn(wrap, "w-full text-left", className)}>
        {body}
      </button>
    );
  }
  return body;
}
