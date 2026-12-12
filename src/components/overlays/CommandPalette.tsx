import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui-kit";
import { NAV, PERMS, navVisible } from "@/lib/permissions";
import type { RoleKey } from "@/lib/roles";
import { useSettings } from "@/context/SettingsContext";

interface CmdItem {
  kind: "page" | "action";
  icon: string;
  label: string;
  meta?: string;
  action: () => void;
}

export function CommandPalette({
  onNav,
  onClose,
  onAction,
}: {
  onNav: (target: string, payload?: string) => void;
  onClose: () => void;
  onAction: (a: string) => void;
}) {
  const { role } = useSettings();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setActive(0);
  }, [q]);

  // Derived from the single NAV source and filtered to the current role, so the
  // palette can never offer a page the sidebar hides or that no longer exists.
  const navTargets: CmdItem[] = NAV.flatMap((section) => section.items)
    .filter((it) => navVisible(it, role.id as RoleKey, role.subCode) === "visible")
    .map((it) => ({
      kind: "page" as const,
      icon: it.icon,
      label: it.label,
      action: () => onNav(it.id),
    }));

  const perms = PERMS[role.id as RoleKey] ?? [];
  const actions: CmdItem[] = [
    ...(perms.includes("*") || perms.includes("projects:create")
      ? [
          {
            kind: "action" as const,
            icon: "plus",
            label: "New Project",
            meta: "Project information and budget",
            action: () => onAction("newProject"),
          },
        ]
      : []),
    {
      kind: "action",
      icon: "sun",
      label: "Toggle theme",
      meta: "Light / Dark",
      action: () => onAction("toggleTheme"),
    },
  ];

  const all: CmdItem[] = [...navTargets, ...actions];

  const term = q.trim().toLowerCase();
  const filtered = !term
    ? all.slice(0, 16)
    : all
        .filter(
          (x) =>
            x.label.toLowerCase().includes(term) || (x.meta || "").toLowerCase().includes(term),
        )
        .slice(0, 30);

  const groups: Record<string, CmdItem[]> = {};
  filtered.forEach((it) => {
    (groups[it.kind] = groups[it.kind] || []).push(it);
  });

  const kindLabel: Record<string, string> = {
    page: "Navigate",
    action: "Quick actions",
  };

  function pick(item: CmdItem) {
    item.action();
    onClose();
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(filtered.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[active]) pick(filtered[active]);
    }
  }

  let runningIdx = -1;
  return (
    <>
      <div className="cmd-scrim" onClick={onClose} />
      <div className="cmd" onKeyDown={handleKey}>
        <div style={{ position: "relative" }}>
          <span className="cmd-search-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            ref={inputRef}
            className="cmd-input"
            placeholder="Type a page or command…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="cmd-list">
          {filtered.length === 0 && (
            <div style={{ padding: 30, textAlign: "center", color: "var(--text-3)", fontSize: 13 }}>
              Nothing matches "{q}"
            </div>
          )}
          {Object.keys(groups).map((k) => (
            <div key={k}>
              <div className="cmd-section-label">{kindLabel[k]}</div>
              {groups[k].map((it) => {
                runningIdx++;
                const idx = runningIdx;
                const isActive = idx === active;
                return (
                  <div
                    key={idx}
                    className={`cmd-item ${isActive ? "active" : ""}`}
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => pick(it)}
                  >
                    <span
                      className={`tile sm ${it.kind === "action" ? "cv-amber" : "cv-slate"}`}
                    >
                      <Icon name={it.icon} size={13} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {it.label}
                      </div>
                      {it.meta && (
                        <div
                          className="meta"
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {it.meta}
                        </div>
                      )}
                    </div>
                    {isActive && <Icon name="arrowR" size={13} className="muted" />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="cmd-foot">
          <span>
            <span className="kbd">↑</span> <span className="kbd">↓</span> Navigate
          </span>
          <span>
            <span className="kbd">↵</span> Open
          </span>
          <span>
            <span className="kbd">esc</span> Close
          </span>
          <span style={{ marginLeft: "auto" }} className="muted">
            {filtered.length} result{filtered.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>
    </>
  );
}
