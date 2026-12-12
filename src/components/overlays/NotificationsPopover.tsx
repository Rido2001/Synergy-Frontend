import type { ReactNode } from "react";
import { Bell } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Tag } from "@/components/data-display/Tag";
import { Tile } from "@/components/data-display/Tile";
import type { VibrantColor } from "@/lib/vibrant-colors";
import { cn } from "@/lib/utils";

export interface NotificationItem {
  id: string | number;
  title: ReactNode;
  sub?: ReactNode;
  at?: ReactNode;
  read?: boolean;
  color?: VibrantColor;
  icon?: LucideIcon;
}

export interface NotificationsPopoverProps {
  /** The bell button (or any trigger element) that opens the popover. */
  trigger: ReactNode;
  items: NotificationItem[];
  onMarkAllRead?: () => void;
  onItemClick?: (id: NotificationItem["id"]) => void;
}

/** Notification bell dropdown, matching the design's `.popover` / `NotificationPopover`. */
export function NotificationsPopover({ trigger, items, onMarkAllRead, onItemClick }: NotificationsPopoverProps) {
  const unread = items.filter((i) => !i.read).length;
  return (
    <Popover>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[380px] overflow-hidden rounded-[11px] p-0 shadow-lg">
        <div className="flex items-center gap-2 border-b border-border bg-bg-subtle px-3.5 py-2.5">
          <Bell size={14} />
          <span className="text-sm font-semibold text-text-1">Notifications</span>
          {unread > 0 && <Tag color="accent">{unread} unread</Tag>}
          <span className="flex-1" />
          {onMarkAllRead && (
            <button type="button" onClick={onMarkAllRead} className="text-xs text-text-2 hover:text-text-1">
              Mark all read
            </button>
          )}
        </div>
        <div className="max-h-[460px] overflow-y-auto">
          {items.length === 0 && <div className="px-4 py-8 text-center text-sm text-text-3">No notifications</div>}
          {items.map((n) => (
            <div
              key={n.id}
              onClick={() => onItemClick?.(n.id)}
              className={cn(
                "flex cursor-pointer items-center gap-2 border-b border-border px-3.5 py-3 last:border-b-0",
                !n.read && "bg-bg-subtle",
              )}
            >
              <span className={cn("size-1.5 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-accent-brand")} />
              {n.icon && <Tile icon={n.icon} color={n.color ?? "slate"} size={30} />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-text-1">{n.title}</div>
                {n.sub && <div className="mt-0.5 line-clamp-2 text-xs leading-snug text-text-3">{n.sub}</div>}
              </div>
              {n.at && <div className="shrink-0 text-xs tabular-nums text-text-3">{n.at}</div>}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
