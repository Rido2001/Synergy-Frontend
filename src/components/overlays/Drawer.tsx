import type { ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Optional gradient overlay behind the header, e.g. `["var(--c-cyan-soft)", "var(--c-indigo-soft)"]`. */
  headGradient?: [string, string];
  width?: number;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/** Slide-over drawer matching the design's `.drawer` / `.drawer-head`, built on `ui/sheet.tsx`. */
export function Drawer({ open, onOpenChange, title, subtitle, headGradient, width = 680, children, footer, className }: DrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className={cn("flex flex-col gap-0 border-border bg-surface p-0 sm:max-w-none", className)}
        style={{ width, maxWidth: "100vw" }}
      >
        {title || subtitle ? (
          <SheetHeader className="relative shrink-0 overflow-hidden border-b border-border px-[22px] pb-3.5 pt-[18px] text-left">
            {headGradient && (
              <div
                className="pointer-events-none absolute inset-0 opacity-50"
                style={{
                  background: `linear-gradient(135deg, ${headGradient[0]} 0%, ${headGradient[1]} 100%)`,
                }}
              />
            )}
            <div className="relative">
              <SheetTitle className={cn("text-base font-semibold text-text-1", !title && "sr-only")}>
                {title ?? "Drawer"}
              </SheetTitle>
              {subtitle && (
                <SheetDescription className="mt-1.5 text-xs text-text-3">{subtitle}</SheetDescription>
              )}
            </div>
          </SheetHeader>
        ) : (
          // Radix requires a SheetTitle for a11y even when the design has no visible header.
          <SheetTitle className="sr-only">Drawer</SheetTitle>
        )}
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <SheetFooter className="shrink-0 gap-2 border-t border-border px-5 py-3">{footer}</SheetFooter>}
      </SheetContent>
    </Sheet>
  );
}
