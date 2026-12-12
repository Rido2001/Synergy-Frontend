import { useState } from "react";
import { toast } from "@/lib/toast";
import { Icon, Tag } from "@/components/ui-kit";

interface Notif {
  id: number;
  kind: string;
  read: boolean;
  title: string;
  sub: string;
  at: string;
  color: string;
  icon: string;
}

const INITIAL: Notif[] = [
  {
    id: 1,
    kind: "mention",
    read: false,
    title: "Liam Carstens mentioned you",
    sub: "OTC Wave 2 — please review the gate questions",
    at: "9:42 AM",
    color: "indigo",
    icon: "inbox",
  },
  {
    id: 2,
    kind: "approval",
    read: false,
    title: "Timesheet approval needed",
    sub: "Mei Tanaka submitted 41.5h for OTC Wave 2",
    at: "9:18 AM",
    color: "amber",
    icon: "check",
  },
  {
    id: 3,
    kind: "alert",
    read: false,
    title: "Budget threshold passed",
    sub: "ARM Core Build & Cutover crossed 90%",
    at: "8:00 AM",
    color: "rose",
    icon: "dollar",
  },
  {
    id: 4,
    kind: "gate",
    read: true,
    title: "Phase gate approved",
    sub: "Design → Build approved by Portfolio Manager",
    at: "Yesterday",
    color: "violet",
    icon: "shield",
  },
  {
    id: 5,
    kind: "change",
    read: true,
    title: "CR-2026-020 approved",
    sub: "APAC tax engine included in cutover — +$18.9k",
    at: "May 18",
    color: "emerald",
    icon: "swap",
  },
];

export function NotificationPopover({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [items, setItems] = useState<Notif[]>(INITIAL);
  const unread = items.filter((i) => !i.read).length;

  if (!open) return null;

  function markAllRead() {
    setItems(items.map((i) => ({ ...i, read: true })));
    toast.success("All notifications marked as read");
  }
  function markOne(id: number) {
    setItems(items.map((i) => (i.id === id ? { ...i, read: true } : i)));
  }

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 65 }} />
      <div className="popover" style={{ top: 44, right: 78 }}>
        <div className="popover-head">
          <Icon name="bell" size={14} />
          <span className="strong text-sm">Notifications</span>
          {unread > 0 && <Tag color="accent">{unread} unread</Tag>}
          <span className="spacer" />
          <button className="btn ghost sm" onClick={markAllRead}>
            Mark all read
          </button>
        </div>
        <div style={{ maxHeight: 460, overflowY: "auto" }}>
          {items.map((n) => (
            <div
              key={n.id}
              className="flex items-center gap-2"
              onClick={() => markOne(n.id)}
              style={{
                padding: "12px 14px",
                borderBottom: "1px solid var(--border)",
                cursor: "pointer",
                background: n.read ? "transparent" : "var(--bg-subtle)",
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 99,
                  background: n.read ? "transparent" : "var(--accent)",
                  flex: "none",
                }}
              />
              <span
                className={`tile cv-${n.color}`}
                style={{ width: 30, height: 30, borderRadius: 7 }}
              >
                <Icon name={n.icon} size={14} />
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  className="strong text-sm"
                  style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {n.title}
                </div>
                <div
                  className="muted text-xs"
                  style={{
                    marginTop: 2,
                    lineHeight: 1.4,
                    overflow: "hidden",
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                  }}
                >
                  {n.sub}
                </div>
              </div>
              <div className="muted text-xs mono-tnum">{n.at}</div>
            </div>
          ))}
        </div>
        <div
          style={{
            padding: 10,
            borderTop: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <button className="btn ghost sm" style={{ flex: 1 }}>
            Notification preferences
          </button>
        </div>
      </div>
    </>
  );
}
