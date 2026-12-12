import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StepperProps {
  steps: string[];
  activeIndex: number;
  className?: string;
}

/** Numbered wizard step indicator, matching the design's `.stepper`. */
export function Stepper({ steps, activeIndex, className }: StepperProps) {
  return (
    <div className={cn("flex items-center", className)}>
      {steps.map((label, i) => {
        const done = i < activeIndex;
        const active = i === activeIndex;
        return (
          <div key={label} className={cn("flex items-center", i > 0 && "ml-3")}>
            {i > 0 && <span className="mr-3 h-px w-9 bg-border" />}
            <div className="flex items-center gap-2 text-[12.5px] text-text-3">
              <span
                className={cn(
                  "grid size-[22px] shrink-0 place-items-center rounded-full bg-bg-muted text-[11px] font-semibold text-text-2",
                  active && "bg-text text-background",
                  done && "bg-c-emerald text-white",
                )}
              >
                {done ? <Check size={12} /> : i + 1}
              </span>
              <span className={cn(active && "font-medium text-text-1")}>{label}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
