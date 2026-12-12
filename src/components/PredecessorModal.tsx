import { useEffect, useMemo, useState } from "react";

export type DepType = "FS" | "SS" | "FF" | "SF";

export type Link = { id: string; type: DepType; lag: number };

export const DEP_TYPES: { value: DepType; label: string; hint: string }[] = [
  { value: "FS", label: "Finish-to-Start (FS)", hint: "Successor starts after predecessor finishes" },
  { value: "SS", label: "Start-to-Start (SS)", hint: "Successor starts once predecessor starts" },
  { value: "FF", label: "Finish-to-Finish (FF)", hint: "Successor finishes once predecessor finishes" },
  { value: "SF", label: "Start-to-Finish (SF)", hint: "Successor finishes once predecessor starts" },
];

export function linkLabel(l: Link, wbs: string) {
  const lag = l.lag > 0 ? `+${l.lag}d` : l.lag < 0 ? `${l.lag}d` : "";
  return `${wbs}${l.type}${lag}`;
}

export function PredecessorModal({
  open,
  subtitle,
  options,
  value,
  blocked = {},
  onClose,
  onApply,
}: {
  open: boolean;
  subtitle?: string | undefined;
  options: { id: string; label: string; wbs: string }[];
  value: Link[];
  /** id -> chain of task labels proving that task already depends on this row. */
  blocked?: Record<string, string[]>;
  onClose: () => void;
  onApply: (links: Link[]) => void;
}) {
  const [q, setQ] = useState("");
  const [links, setLinks] = useState<Link[]>(value);
  const [loop, setLoop] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLinks(value);
    setQ("");
    setLoop(null);
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return options;
    return options.filter((o) => o.label.toLowerCase().includes(s) || o.wbs.includes(s));
  }, [q, options]);

  if (!open) return null;

  const linkOf = (id: string) => links.find((l) => l.id === id);
  const blockedPath = (id: string) => blocked[id];
  const toggle = (id: string) => {
    const path = blockedPath(id);
    if (path?.length) {
      const name = options.find((o) => o.id === id)?.label ?? "That task";
      setLoop(
        `${name} can't be a predecessor — it already depends on this task through: ${path.join(" → ")}. Linking it back would create a circular dependency.`,
      );
      return;
    }
    setLoop(null);
    setLinks((ls) =>
      ls.some((l) => l.id === id)
        ? ls.filter((l) => l.id !== id)
        : [...ls, { id, type: "FS" as DepType, lag: 0 }],
    );
  };
  const update = (id: string, p: Partial<Link>) =>
    setLinks((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="modal modal-lg" role="dialog" aria-modal="true" aria-label="Select predecessors">
        <div className="modal-head">
          <div>
            <div className="modal-title">Predecessors</div>
            <div className="modal-sub">
              {subtitle ? `${subtitle} · ` : ""}FS / SS / FF / SF with lag (+) or lead (−) in days
            </div>
          </div>
          <span style={{ flex: 1 }} />
          <button className="btn ghost sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="modal-body" style={{ display: "grid", gap: 10 }}>
          <input
            className="inp"
            placeholder="Search tasks…"
            value={q}
            autoFocus
            onChange={(e) => setQ(e.target.value)}
          />
          {loop && (
            <div className="notice-bar error" role="alert">
              <span>⚠</span>
              <span>{loop}</span>
              <span style={{ flex: 1 }} />
              <button className="btn ghost sm" onClick={() => setLoop(null)} aria-label="Dismiss">
                ✕
              </button>
            </div>
          )}
          <div className="grid-table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th style={{ width: 34 }} />
                  <th style={{ width: 60 }}>ID</th>
                  <th>Task name</th>
                  <th style={{ width: 200 }}>Type</th>
                  <th style={{ width: 110 }} className="num">
                    Lag / lead (d)
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      No earlier tasks yet.
                    </td>
                  </tr>
                ) : (
                  filtered.map((o) => {
                    const l = linkOf(o.id);
                    const path = blockedPath(o.id);
                    const isBlocked = !!path?.length;
                    return (
                      <tr key={o.id} className={isBlocked ? "picker-blocked" : undefined}>
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={!!l}
                            onChange={() => toggle(o.id)}
                            onClick={() => isBlocked && toggle(o.id)}
                            aria-label={`Link ${o.label}`}
                          />
                        </td>
                        <td className="mono-tnum muted">{o.wbs}</td>
                        <td>
                          {o.label}
                          {isBlocked && (
                            <span className="tag tag-red" style={{ marginLeft: 6 }}>
                              would loop
                            </span>
                          )}
                        </td>
                        <td>
                          <select
                            className="sel"
                            disabled={!l || isBlocked}
                            value={l?.type ?? "FS"}
                            onChange={(e) => update(o.id, { type: e.target.value as DepType })}
                          >
                            {DEP_TYPES.map((t) => (
                              <option key={t.value} value={t.value}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="num">
                          <input
                            className="inp num-inp"
                            type="number"
                            disabled={!l || isBlocked}
                            value={l?.lag ?? 0}
                            onChange={(e) => update(o.id, { lag: Number(e.target.value) || 0 })}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="muted text-xs">
            {links.length} linked · positive lag delays the successor, negative lag (lead) overlaps it.
          </div>
        </div>

        <div className="modal-foot">
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onApply(links)}>
            Apply
          </button>
        </div>
      </div>
    </>
  );
}
