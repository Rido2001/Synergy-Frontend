import { useRef, useState, type ReactNode } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

// Month and quarter pickers for period filters: a year stepper over a grid of months or quarters.
// Values are "YYYY-MM" month keys; quarters are calendar quarters (Q1 = Jan–Mar).

const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString("en-US", { month: "short" }));
const MONTHS_LONG = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString("en-US", { month: "long" }));

const key = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;

/** "2026-03" → { year: 2026, month: 3 }, or null when it isn't a month key. */
function parse(value: string | undefined): { year: number; month: number } | null {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return null;
  return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) };
}

function quarterRange(year: number, quarter: number): { from: string; to: string } {
  const start = (quarter - 1) * 3 + 1;
  return { from: key(year, start), to: key(year, start + 2) };
}

/** The calendar quarter a from/to range covers exactly, or null. */
function quarterOf(from: string | undefined, to: string | undefined): { year: number; quarter: number } | null {
  const f = parse(from);
  if (!f || (f.month - 1) % 3) return null;
  const quarter = (f.month - 1) / 3 + 1;
  return quarterRange(f.year, quarter).to === to ? { year: f.year, quarter } : null;
}

const trigger =
  "inline-flex h-8 items-center justify-between gap-2 rounded-md border border-[var(--grid-strong)] bg-background px-2 text-sm outline-none transition-colors hover:bg-bg-hover focus-visible:border-[var(--accent)] data-[state=open]:border-[var(--accent)]";

const cell =
  "rounded-[5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Trigger + popover with a year stepper; `children` renders the grid for the year in view. */
function YearGridPopover({
  label,
  placeholder,
  ariaLabel,
  initialYear,
  className,
  children,
}: {
  label: ReactNode;
  /** Shows the label muted, as a placeholder. */
  placeholder?: boolean;
  ariaLabel: string;
  initialYear: number;
  className?: string;
  children: (year: number, close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(initialYear);
  const contentRef = useRef<HTMLDivElement>(null);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        // Every opening starts on the value's year
        if (o) setYear(initialYear);
        setOpen(o);
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" aria-label={ariaLabel} className={cn(trigger, className)}>
          <span className={cn("truncate", placeholder ? "text-text-3" : "text-text")}>{label}</span>
          <CalendarDays size={13} className="shrink-0 text-text-3" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        align="start"
        // Keeps a gutter from the screen edge on phones
        collisionPadding={8}
        className="w-64 rounded-xl border-border/70 p-2 shadow-lg"
        // Keyboard users land on the selected cell rather than the year arrows
        onOpenAutoFocus={(e) => {
          const selected = contentRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
          if (selected) {
            e.preventDefault();
            selected.focus();
          }
        }}
      >
        <div className="mb-1.5 flex items-center justify-between">
          <button type="button" className={cn(cell, "grid size-8 place-items-center text-text-2 hover:bg-bg-hover")} onClick={() => setYear((y) => y - 1)} aria-label="Previous year">
            <ChevronLeft size={15} aria-hidden />
          </button>
          <span className="text-sm font-semibold tabular-nums text-text" aria-live="polite">
            {year}
          </span>
          <button type="button" className={cn(cell, "grid size-8 place-items-center text-text-2 hover:bg-bg-hover")} onClick={() => setYear((y) => y + 1)} aria-label="Next year">
            <ChevronRight size={15} aria-hidden />
          </button>
        </div>
        {children(year, () => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

/** One month ("YYYY-MM"): a year stepper over Jan–Dec. The current month is outlined. */
export function MonthPicker({ value, onChange, ariaLabel, className }: { value: string; onChange: (value: string) => void; ariaLabel: string; className?: string }) {
  const selected = parse(value);
  const now = new Date();
  const current = key(now.getFullYear(), now.getMonth() + 1);

  return (
    <YearGridPopover
      ariaLabel={ariaLabel}
      label={selected ? `${MONTHS[selected.month - 1]} ${selected.year}` : "Month"}
      placeholder={!selected}
      initialYear={selected?.year ?? now.getFullYear()}
      className={cn("w-[132px]", className)}
    >
      {(year, close) => (
        <div className="grid grid-cols-4 gap-1">
          {MONTHS.map((m, i) => {
            const k = key(year, i + 1);
            const isSelected = k === value;
            return (
              <button
                key={m}
                type="button"
                aria-pressed={isSelected}
                aria-current={k === current ? "date" : undefined}
                aria-label={`${MONTHS_LONG[i]} ${year}`}
                onClick={() => {
                  onChange(k);
                  close();
                }}
                className={cn(
                  cell,
                  "h-9 text-xs",
                  isSelected ? "bg-text text-background" : "text-text-2 hover:bg-bg-hover",
                  !isSelected && k === current && "ring-1 ring-inset ring-[var(--accent)]",
                )}
              >
                {m}
              </button>
            );
          })}
        </div>
      )}
    </YearGridPopover>
  );
}

/** A calendar quarter as a from/to month range: a year stepper over Q1–Q4. The trigger names the
 *  quarter when the current range is exactly one, otherwise reads "Quarter". */
export function QuarterPicker({
  from,
  to,
  onChange,
  ariaLabel = "Quarter",
  className,
}: {
  from: string | undefined;
  to: string | undefined;
  onChange: (range: { from: string; to: string }) => void;
  ariaLabel?: string;
  className?: string;
}) {
  const active = quarterOf(from, to);

  return (
    <YearGridPopover
      ariaLabel={ariaLabel}
      label={active ? `Q${active.quarter} ${active.year}` : "Quarter"}
      placeholder={!active}
      initialYear={active?.year ?? parse(to)?.year ?? new Date().getFullYear()}
      className={cn("w-[112px]", className)}
    >
      {(year, close) => (
        <div className="grid grid-cols-2 gap-1">
          {[1, 2, 3, 4].map((q) => {
            const isSelected = active?.year === year && active.quarter === q;
            const first = (q - 1) * 3;
            return (
              <button
                key={q}
                type="button"
                aria-pressed={isSelected}
                aria-label={`Q${q} ${year}, ${MONTHS_LONG[first]} to ${MONTHS_LONG[first + 2]}`}
                onClick={() => {
                  onChange(quarterRange(year, q));
                  close();
                }}
                className={cn(cell, "flex flex-col items-center gap-0.5 py-2", isSelected ? "bg-text text-background" : "text-text hover:bg-bg-hover")}
              >
                <span className="text-sm font-semibold">Q{q}</span>
                <span className={cn("text-xs font-normal", isSelected ? "opacity-75" : "text-text-3")}>
                  {MONTHS[first]} – {MONTHS[first + 2]}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </YearGridPopover>
  );
}
