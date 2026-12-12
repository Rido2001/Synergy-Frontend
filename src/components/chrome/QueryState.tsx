import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

export interface QueryStateProps {
  loading?: boolean;
  error?: boolean;
  /** What is being loaded, in running text: "the portfolio", "overdue invoices". */
  label: string;
  /** Shows a Try again button on error (pass the query's refetch). */
  onRetry?: () => void;
  /** Bare: no card border, for use inside a Panel body. */
  bare?: boolean;
  /** Skeleton height in px while loading, so the layout doesn't jump when data arrives. */
  height?: number;
  className?: string;
}

/** Loading / error / empty state shared by every dashboard: a skeleton while loading, the problem
 *  plus Try again on error, and an empty-selection line otherwise. */
export function QueryState({ loading, error, label, onRetry, bare, height = 160, className }: QueryStateProps) {
  const frame = bare ? "" : "rounded-md border border-border bg-surface";

  if (loading && !error) {
    return (
      <div className={cn(frame, "p-4", className)} role="status" aria-live="polite">
        <span className="sr-only">Loading {label}…</span>
        <div aria-hidden className="h-full animate-pulse space-y-2.5 motion-reduce:animate-none" style={{ minHeight: height - 32 }}>
          <div className="h-3 w-1/3 rounded bg-bg-muted" />
          <div className="h-3 w-2/3 rounded bg-bg-muted" />
          <div className="h-3 w-1/2 rounded bg-bg-muted" />
        </div>
      </div>
    );
  }

  return (
    <div className={cn(frame, "px-4 py-10 text-center text-sm text-text-3", className)} role={error ? "alert" : undefined}>
      {error ? (
        <>
          <div className="text-text-2">Couldn't load {label} from NetSuite.</div>
          {onRetry && (
            <button type="button" className="btn sm mt-3" onClick={onRetry}>
              <RefreshCw size={12} aria-hidden />
              Try again
            </button>
          )}
        </>
      ) : (
        `No ${label.replace(/^the /, "")} for this selection.`
      )}
    </div>
  );
}
