import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** Empty/no-access placeholder panel, matching the design's `Empty`/`NoAccess`. */
export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn("px-5 py-[60px] text-center text-text-3", className)}>
      <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-bg-muted">
        <Icon size={22} />
      </div>
      <div className="text-sm font-medium text-text-1">{title}</div>
      {description && <div className="mt-1 text-sm">{description}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
