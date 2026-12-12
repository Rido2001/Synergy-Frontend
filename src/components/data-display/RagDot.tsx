import { cn } from "@/lib/utils";

export type RagValue = "G" | "A" | "R";

const RAG_LABEL: Record<RagValue, string> = { G: "On Track", A: "At Risk", R: "Off Track" };
const DOT_CLASS: Record<RagValue, string> = { G: "bg-green", A: "bg-amber", R: "bg-red" };
const PILL_CLASS: Record<RagValue, string> = {
  G: "bg-green-soft text-green",
  A: "bg-amber-soft text-amber",
  R: "bg-red-soft text-red",
};

/** Small health/RAG status dot, matching the design's `.rag-dot`. Announced by its status name. */
export function RagDot({ value, className }: { value: RagValue; className?: string }) {
  return (
    <span
      role="img"
      aria-label={RAG_LABEL[value]}
      title={RAG_LABEL[value]}
      className={cn("inline-block size-2 rounded-full align-middle", DOT_CLASS[value], className)}
    />
  );
}

/** RAG status pill with label, matching the design's `.health-pill`. With a custom `label` (e.g. a
 *  count) the status name is kept as a tooltip and screen-reader text, so colour isn't the only cue. */
export function RagPill({ value, label, className }: { value: RagValue; label?: string; className?: string }) {
  return (
    <span
      title={label != null ? RAG_LABEL[value] : undefined}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full py-0.5 pl-1.5 pr-2 text-xs font-medium",
        PILL_CLASS[value],
        className,
      )}
    >
      <span aria-hidden className={cn("inline-block size-2 rounded-full", DOT_CLASS[value])} />
      {label ?? RAG_LABEL[value]}
      {label != null && <span className="sr-only"> {RAG_LABEL[value]}</span>}
    </span>
  );
}
