import * as ProgressPrimitive from "@radix-ui/react-progress";
import { cn } from "@/lib/utils";

export type BarColor = "accent" | "green" | "amber" | "red";

const FILL_CLASS: Record<BarColor, string> = {
  accent: "bg-accent-brand",
  green: "bg-green",
  amber: "bg-amber",
  red: "bg-red",
};

export interface BarProps {
  value: number;
  max?: number;
  color?: BarColor;
  thin?: boolean;
  /** Renders a translucent second segment (e.g. "committed" on top of "actual"). */
  secondary?: number;
  className?: string;
}

/** Progress bar matching the design's `.bar` / `.bar.thin`, built on Radix Progress. */
export function Bar({ value, max = 100, color = "accent", thin = false, secondary, className }: BarProps) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <ProgressPrimitive.Root
      value={pct}
      className={cn("relative block w-full overflow-hidden rounded-full bg-bg-muted", thin ? "h-1" : "h-1.5", className)}
    >
      <ProgressPrimitive.Indicator
        className={cn("block h-full rounded-full transition-transform", FILL_CLASS[color])}
        style={{ width: "100%", transform: `translateX(-${100 - pct}%)` }}
      />
      {secondary != null && (
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-text-4 opacity-35"
          style={{ width: `${Math.max(0, Math.min(100, (secondary / max) * 100))}%` }}
        />
      )}
    </ProgressPrimitive.Root>
  );
}

export interface ConsumedBarProps {
  actual: number;
  committed: number;
  budget: number;
  className?: string;
}

/** Budget-consumption bar (actual + committed vs. budget) with a red/amber/green tone threshold. */
export function ConsumedBar({ actual, committed, budget, className }: ConsumedBarProps) {
  const a = (actual / budget) * 100;
  const c = (committed / budget) * 100;
  const total = a + c;
  const color: BarColor = total >= 90 ? "red" : total >= 75 ? "amber" : "green";
  return (
    <span className={cn("relative block h-1.5 w-full overflow-hidden rounded-full bg-bg-muted", className)}>
      <i className={cn("absolute inset-y-0 left-0 block rounded-full", FILL_CLASS[color])} style={{ width: `${Math.min(100, a)}%` }} />
      <i
        className={cn("absolute inset-y-0 block rounded-full opacity-45", FILL_CLASS[color])}
        style={{ left: `${Math.min(100, a)}%`, width: `${Math.min(100 - Math.min(100, a), c)}%` }}
      />
    </span>
  );
}
