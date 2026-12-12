import type { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: ReactNode;
  description?: ReactNode;
  /** Optional gradient overlay behind the header, e.g. `["var(--c-indigo-soft)", "var(--c-fuchsia-soft)"]`. */
  headGradient?: [string, string];
  children?: ReactNode;
  footer?: ReactNode;
  /** Hides the built-in corner × close button (e.g. while a blocking/loading state is shown). */
  hideCloseButton?: boolean;
  className?: string;
}

/**
 * Centered modal dialog matching the design's `.modal`, built on Radix
 * `ui/dialog.tsx`.
 */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  headGradient,
  children,
  footer,
  hideCloseButton,
  className,
}: ModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "min-w-[min(460px,calc(100vw-2rem))] max-w-[600px] gap-0 rounded-lg border-border bg-surface p-0 shadow-lg",
          hideCloseButton && "[&>button:last-child]:hidden",
          className,
        )}
      >
        {title || description ? (
          <DialogHeader
            className="relative overflow-hidden border-b border-border px-[22px] pb-3.5 pt-[18px] text-left"
            style={
              headGradient
                ? {
                    background: `linear-gradient(135deg, ${headGradient[0]} 0%, ${headGradient[1]} 100%)`,
                  }
                : undefined
            }
          >
            {title && (
              <DialogTitle className="text-base font-semibold text-text-1">{title}</DialogTitle>
            )}
            {description && (
              <DialogDescription className="text-xs text-text-3">{description}</DialogDescription>
            )}
          </DialogHeader>
        ) : (
          // Radix requires a DialogTitle for a11y even when the design has no visible header.
          <DialogTitle className="sr-only">Dialog</DialogTitle>
        )}
        <div className="min-w-0 px-[22px] py-5">{children}</div>
        {footer && (
          <DialogFooter className="gap-2 border-t border-border bg-bg-subtle px-[22px] py-3">
            {footer}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
