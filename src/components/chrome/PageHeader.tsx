import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  breadcrumbs?: { label: string; to?: string }[];
  className?: string;
}

/** Page-level header block, matching the design's `.page-head` / `.page-title` / `.crumbs`. */
export function PageHeader({ title, subtitle, actions, breadcrumbs, className }: PageHeaderProps) {
  return (
    <div className={cn("border-b border-border bg-background px-4 pb-4 pt-[18px] md:px-7", className)}>
      {breadcrumbs && (
        <div className="mb-1.5 flex items-center gap-1.5 text-sm text-text-3">
          {breadcrumbs.map((b, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {b.to ? (
                <Link to={b.to} className="hover:text-text-1">
                  {b.label}
                </Link>
              ) : (
                <span className={i === breadcrumbs.length - 1 ? "text-text-1" : undefined}>{b.label}</span>
              )}
              {i < breadcrumbs.length - 1 && <span className="text-text-4">/</span>}
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <h1 className="text-xl font-semibold tracking-tight text-balance text-text">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-text-3">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
    </div>
  );
}
