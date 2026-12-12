import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { isOverdue } from "@/lib/utils";
import { isNonWorkingDay } from "@/lib/workweek";
import { Task } from "./TasksList";

const PRIORITY_DOT: Record<string, string> = {
  High: "prio-dot high",
  Medium: "prio-dot med",
  Low: "prio-dot low",
};

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** Monday-first grid of 6 weeks covering the given month. */
function monthGrid(year: number, month: number): Date[] {
  const first = new Date(Date.UTC(year, month, 1));
  const jsDay = first.getUTCDay();
  const offset = jsDay === 0 ? 6 : jsDay - 1;
  const start = new Date(first);
  start.setUTCDate(start.getUTCDate() - offset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    return d;
  });
}

type Props = {
  tasks: Task[];
  onSelect?: (task: Task) => void;
  /** Called with the visible month (0-based) whenever it changes, so callers can load that month. */
  onMonthChange?: (year: number, month: number) => void;
};

export function TaskCalendar({ tasks, onSelect, onMonthChange }: Props) {
  const today = new Date();
  const [cursor, setCursor] = useState(() => ({
    year: today.getUTCFullYear(),
    month: today.getUTCMonth(),
  }));
  useEffect(() => {
    onMonthChange?.(cursor.year, cursor.month);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor]);

  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    tasks.forEach((t) => {
      if (!t.dueDate) return;
      const key = t.dueDate.slice(0, 10);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    });
    return map;
  }, [tasks]);

  const days = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);
  const monthLabel = new Date(Date.UTC(cursor.year, cursor.month, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });
  const todayIso = iso(today);
  const scheduled = days.filter((d) => d.getUTCMonth() === cursor.month)
    .reduce((n, d) => n + (byDay.get(iso(d))?.length ?? 0), 0);

  const shift = (delta: number) =>
    setCursor((c) => {
      const d = new Date(Date.UTC(c.year, c.month + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    });

  return (
    <div className="tcal">
      <div className="tcal-head">
        <button className="icon-btn xs" aria-label="Previous month" onClick={() => shift(-1)}>
          <ChevronLeft size={14} />
        </button>
        <span className="tcal-title">{monthLabel}</span>
        <button className="icon-btn xs" aria-label="Next month" onClick={() => shift(1)}>
          <ChevronRight size={14} />
        </button>
        <button
          className="btn ghost sm"
          onClick={() =>
            setCursor({ year: today.getUTCFullYear(), month: today.getUTCMonth() })
          }
        >
          Today
        </button>
        <span className="muted text-xs tcal-count">{scheduled} deadlines this month</span>
      </div>

      <div className="tcal-dow">
        {DAY_LABELS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>

      <div className="tcal-grid">
        {days.map((d) => {
          const key = iso(d);
          const items = byDay.get(key) ?? [];
          const outside = d.getUTCMonth() !== cursor.month;
          const weekend = isNonWorkingDay(key);
          return (
            <div
              key={key}
              className={`tcal-cell ${outside ? "out" : ""} ${weekend ? "we" : ""} ${
                key === todayIso ? "today" : ""
              }`}
            >
              <span className="tcal-daynum">{d.getUTCDate()}</span>
              <div className="tcal-items">
                {items.map((t) => (
                  <button
                    key={t.id}
                    className={`tcal-item ${t.status === "Completed" ? "done" : ""} ${
                      isOverdue(t.dueDate, t.status) ? "over" : ""
                    }`}
                    title={`${t.name} · ${t.projectName} · ${t.status}`}
                    onClick={() => onSelect?.(t)}
                  >
                    <span className={PRIORITY_DOT[t.priority ?? ""] ?? "prio-dot none"} />
                    <span className="tcal-item-name">{t.name}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
