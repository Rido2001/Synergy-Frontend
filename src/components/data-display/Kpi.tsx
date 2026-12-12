import type { ReactNode } from "react";
import { ArrowUp, ArrowDown, Activity } from "lucide-react";
import { cn } from "@/lib/utils";
import { StatTile, type StatRag } from "./StatTile";

export type DeltaDirection = "up" | "down";

export interface KpiProps {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  delta?: ReactNode;
  deltaDirection?: DeltaDirection;
  rag?: StatRag | null;
  /** Makes the tile a link to the page that explains the figure. */
  to?: string;
  className?: string;
}

/** KPI stat tile for the role dashboards — the shared StatTile, plus an optional delta line. */
export function Kpi({ label, value, sub, delta, deltaDirection, rag, to, className }: KpiProps) {
  const DeltaIcon = deltaDirection === "up" ? ArrowUp : deltaDirection === "down" ? ArrowDown : Activity;
  return (
    <StatTile
      label={label}
      value={value}
      rag={rag}
      to={to}
      className={className}
      sub={
        <>
          {sub}
          {delta != null && (
            <span
              className={cn(
                "mt-1 flex items-center gap-1",
                deltaDirection === "up" ? "text-green" : deltaDirection === "down" ? "text-red" : "text-text-3",
              )}
            >
              <DeltaIcon size={12} aria-hidden />
              {delta}
            </span>
          )}
        </>
      }
    />
  );
}
