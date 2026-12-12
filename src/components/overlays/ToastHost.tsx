import { useEffect, useState } from "react";
import { subscribeToasts, removeToast, type ToastItem } from "@/lib/toast";
import { Icon } from "@/components/ui-kit";

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => subscribeToasts(setItems), []);
  if (items.length === 0) return null;
  const ico: Record<string, string> = {
    success: "check",
    info: "inbox",
    warn: "flag",
    error: "triangle",
  };
  return (
    <div className="toast-host">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span className="toast-icon">
            <Icon name={ico[t.kind]} size={12} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="strong text-sm">{t.title}</div>
            {t.sub && (
              <div className="muted text-xs" style={{ marginTop: 1 }}>
                {t.sub}
              </div>
            )}
          </div>
          <button
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            onClick={() => removeToast(t.id)}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
