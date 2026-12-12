import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type HeatIntensity = 0 | 1 | 2 | 3 | 4 | 5;

const INTENSITY_CLASS: Record<HeatIntensity, string> = {
  0: "bg-background text-text-2",
  1: "bg-green/[0.08] text-text-2",
  2: "bg-green/[0.18] text-text-2",
  3: "bg-amber/[0.25] text-text-1",
  4: "bg-red/[0.30] text-text-1",
  5: "bg-red/[0.55] text-white",
};

export interface HeatmapCellProps {
  intensity: HeatIntensity;
  children?: ReactNode;
  className?: string;
}

/** Resource-heatmap grid cell, matching the design's `.heatmap-cell.heat-{0..5}`. */
export function HeatmapCell({ intensity, children, className }: HeatmapCellProps) {
  return (
    <div
      style={{ height: '100%' }}
      className={cn(
        "grid place-items-center border-b border-r border-border text-xs tabular-nums",
        INTENSITY_CLASS[intensity],
        className,
      )}
    >
      {children}
    </div>
  );
}
