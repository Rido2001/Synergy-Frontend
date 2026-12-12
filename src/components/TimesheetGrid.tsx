import * as React from "react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
	AlertTriangle,
	CalendarDays,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	Loader2,
	Lock,
	MessageSquare,
	MoreHorizontal,
	Plus,
	Search,
	Send,
	Save,
	X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog, KPI, Tag } from "@/components/ui-kit";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select } from "@/components/ui/select";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import {
	MONTH_NAMES,
	allLines,
	cellKey,
	dateKey,
	daysInMonth,
	diffEntriesWithLines,
	formatDays,
	formatHours,
	formatLineRange,
	getWeekendDaysFromLocale,
	isDateInLineRange,
	isDateBlockedForLine,
	isLineDateLocked,
	isFutureBlocked,
	isWeekend,
	splitCellKey,
	todayISO,
	weekdayLetter,
	type AddedLines,
	type Entries,
	type Memos,
	type SectionStyle,
	type TimesheetChangedEntry,
	type TimesheetComment,
	type TimesheetLine,
	type TimesheetSection,
	type TimesheetStatus,
} from "@/lib/timesheet";
import {
	saveTimesheetDraft,
	submitTimesheet,
} from "@/lib/timesheet-api";
import { fetchAdminOtherLines } from "@/lib/data-api";
import { holidayName, weekStartDay } from "@/lib/workweek";


export type { TimesheetStatus };

export type TimesheetSubmission = {
	year: number;
	/** 0-indexed month. */
	month: number;
	/** Only the cells changed since load (hours 0 = delete server-side). Each includes the full line object. */
	changedEntries: TimesheetChangedEntry[];
	addedLines: AddedLines;
	totalHours: number;
};

export type TimesheetGridProps = {
	/** Sections rendered top to bottom (projects, pre-sales, admin…). */
	sections?: TimesheetSection[];
	/** Heading label above the month title. */
	title?: string;
	/** Initial month shown (defaults to current month). */
	initialYear?: number;
	initialMonth?: number;
	/** Entries loaded from the API; used when nothing is cached locally. */
	initialEntries?: Entries;
	/** Per-cell notes loaded from the API, keyed by `lineId:YYYY-MM-DD`. */
	initialMemos?: Memos;
	/** Cell keys (`lineId:YYYY-MM-DD`) already approved by a manager. */
	approvedKeys?: string[];
	/** Reviewer comments (rejection reasons, questions…). */
	comments?: TimesheetComment[];

	/** Called whenever the displayed month/year changes (fetch the period's data). */
	onPeriodChange?: (period: { year: number; month: number }) => void;
	/** Hide the month navigation header. */
	showHeader?: boolean;
	/** Notified whenever hour entries change. */
	onEntriesChange?: (entries: Entries) => void;
	/** Called when the user saves a draft. Return a promise to show a spinner. */
	onSaveDraft?: (payload: TimesheetSubmission) => unknown | Promise<unknown>;
	/** Called when the user submits for approval. */
	onSubmit?: (payload: TimesheetSubmission) => unknown | Promise<unknown>;
	/** Current status of the timesheet (drives button states). */
	status?: TimesheetStatus;
	/** Review mode: read-only grid with no Save/Submit (an approver viewing a resource's sheet). */
	readOnly?: boolean;
	/** The month was closed by PMO: no edits, saves or submits. */
	periodClosed?: boolean;
	className?: string;
};

const SECTION_HEADER_CLASS: Record<SectionStyle, string> = {
	neutral: "section-head-neutral text-foreground",
	accent: "section-head-accent text-primary",
	warning: "section-head-warning text-destructive",
};

const SECTION_ROW_CLASS: Record<SectionStyle, string> = {
	neutral: "",
	accent: "bg-primary/[0.03]",
	warning: "bg-destructive/[0.03]",
};

const SECTION_BADGE_CLASS: Record<SectionStyle, string> = {
	neutral: "bg-secondary text-foreground/70",
	accent: "bg-primary/10 text-primary",
	warning: "bg-destructive/10 text-destructive",
};

const SECTION_INPUT_CLASS: Record<SectionStyle, string> = {
	neutral: "",
	accent: "text-primary",
	warning: "text-destructive",
};

/** Header tag per timesheet status (unknown values fall back to a slate tag of the raw text). */
const STATUS_TAG: Record<TimesheetStatus, { label: string; color: string }> = {
	draft: { label: "Draft", color: "slate" },
	submitted: { label: "Submitted", color: "amber" },
	approved: { label: "Approved", color: "green" },
	rejected: { label: "Rejected", color: "red" },
};

/** Capacity per working day, in hours (same 8 h the KPI row and formatDays use). */
const HOURS_PER_DAY = 8;

/** Project label as the backend formats group names (textFormatter: last " : " segment), for
 *  matching reviewer comments (raw NetSuite project text) to project groups. */
const projectLabel = (text: string) => {
	const idx = text.lastIndexOf(" : ");
	return (idx === -1 ? text : text.slice(idx + 3)).trim().toLowerCase();
};

/** Below this width the grid shows one work week at a time instead of the whole month. */
const NARROW_QUERY = "(max-width: 639px)";

const metaLabel = (meta?: Record<string, string>) =>
	meta ? Object.values(meta).filter(Boolean).join(" · ") : "";

/**
 * Day-cell hour input. Holds its own text state so partial decimals ("1.")
 * survive keystrokes, enforces a 0–24 range, and commits the raw string up
 * to the parent's setHours (which parses, warns, and updates entries).
 */
type NavDirection = "up" | "down" | "left" | "right";

function HourInput({
	value,
	disabled,
	invalid,
	ariaLabel,
	className,
	row,
	day,
	cellId,
	onCommit,
	onNavigate,
	onOpenNote,
}: {
	value: number;
	disabled?: boolean;
	invalid?: boolean;
	ariaLabel: string;
	className: string;
	/** Visible-row index and day number — used to find neighbouring cells. */
	row: number;
	day: number;
	/** `lineId:YYYY-MM-DD`, so other UI (e.g. the out-of-range notice) can focus this cell. */
	cellId: string;
	onCommit: (raw: string) => void;
	onNavigate: (direction: NavDirection) => void;
	onOpenNote: () => void;
}) {
	const [text, setText] = useState(value === 0 ? "" : String(value));
	const editing = useRef(false);
	// Resync from the source of truth when not actively editing (period change, reset).
	useEffect(() => {
		if (!editing.current) setText(value === 0 ? "" : String(value));
	}, [value]);
	return (
		<input
			aria-label={ariaLabel}
			aria-invalid={invalid || undefined}
			inputMode="decimal"
			disabled={disabled}
			value={text}
			data-row={row}
			data-day={day}
			data-cell={cellId}
			onFocus={(e) => {
				editing.current = true;
				e.target.select(); // typing replaces the value, like a spreadsheet
			}}
			onKeyDown={(e) => {
				if (e.key === "Enter" && e.shiftKey) {
					e.preventDefault();
					onOpenNote();
					return;
				}
				const el = e.currentTarget;
				const start = el.selectionStart ?? 0;
				const end = el.selectionEnd ?? 0;
				const all = start === 0 && end === el.value.length;
				const direction: NavDirection | null =
					e.key === "ArrowUp"
						? "up"
						: e.key === "ArrowDown" || e.key === "Enter"
							? "down"
							: e.key === "ArrowLeft" && (all || (start === 0 && end === 0))
								? "left"
								: e.key === "ArrowRight" && (all || start === el.value.length)
									? "right"
									: null;
				if (direction) {
					e.preventDefault();
					onNavigate(direction);
				}
			}}
			onBlur={() => {
				editing.current = false;
				setText(value === 0 ? "" : String(value));
			}}
			onChange={(e) => {
				const raw = e.target.value;
				if (!/^\d*\.?\d*$/.test(raw)) return; // digits + one optional dot only
				const num = raw === "" || raw === "." ? 0 : Number(raw);
				if (Number.isNaN(num) || num > 24) return; // enforce max 24 → keep prior text
				setText(raw); // preserve "1." etc. while typing
				onCommit(raw);
			}}
			className={className}
		/>
	);
}

/**
 * Dialog shell for the grid's own dialogs (same look as ui-kit's ConfirmDialog): role/aria,
 * Esc to close, and focus moved into the dialog on open and back to the opener on close.
 * (Not the Radix Modal: its outside-pointer lock blocks SearchDropdown's portalled list.)
 */
function GridDialog({
	title,
	sub,
	onClose,
	children,
	footer,
}: {
	title: string;
	sub?: string;
	onClose: () => void;
	children?: React.ReactNode;
	footer: React.ReactNode;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const titleId = React.useId();
	const closeRef = useRef(onClose);
	closeRef.current = onClose;
	useEffect(() => {
		const opener = document.activeElement as HTMLElement | null;
		const target = ref.current?.querySelector<HTMLElement>(
			"textarea, input, button.btn.primary, button.btn.accent",
		);
		(target ?? ref.current)?.focus();
		const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("keydown", onKey);
			opener?.focus?.();
		};
	}, []);
	return (
		<>
			<div className="scrim" onClick={onClose} />
			<div
				ref={ref}
				tabIndex={-1}
				className="modal outline-none"
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
			>
				<div className="modal-head">
					<div className="min-w-0">
						<div id={titleId} className="modal-title">
							{title}
						</div>
						{sub && <div className="modal-sub mt-0.5 truncate">{sub}</div>}
					</div>
					<span style={{ flex: 1 }} />
					<button className="btn ghost sm" onClick={onClose} aria-label="Close">
						<X className="size-3.5" />
					</button>
				</div>
				{children != null && <div className="modal-body">{children}</div>}
				<div className="modal-foot">
					<span style={{ flex: 1 }} />
					{footer}
				</div>
			</div>
		</>
	);
}

const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

/** Prev / "Nov 2026 ▾" (month grid + year stepper) / next, plus a "This month" shortcut. */
function MonthPicker({
	year,
	month,
	onChange,
}: {
	year: number;
	month: number;
	onChange: (year: number, month: number) => void;
}) {
	const [open, setOpen] = useState(false);
	const [viewYear, setViewYear] = useState(year);
	const now = new Date();
	const isCurrent = year === now.getFullYear() && month === now.getMonth();
	const shift = (delta: number) => {
		const d = new Date(year, month + delta, 1);
		onChange(d.getFullYear(), d.getMonth());
	};
	const navBtn =
		"inline-flex size-9 shrink-0 items-center justify-center transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";
	return (
		<div className="flex items-center gap-2">
			<div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-md border border-border sm:flex-none">
				<button aria-label="Previous month" onClick={() => shift(-1)} className={navBtn}>
					<ChevronLeft className="size-4" />
				</button>
				<Popover
					open={open}
					onOpenChange={(next) => {
						setOpen(next);
						if (next) setViewYear(year);
					}}
				>
					<PopoverTrigger asChild>
						<button
							aria-label={`Choose month (${MONTH_NAMES[month]} ${year})`}
							className="num inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 border-x border-border px-3 text-sm font-medium transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70 sm:w-[9.5rem] sm:flex-none"
						>
							<CalendarDays className="size-3.5 text-muted-foreground" />
							{MONTH_SHORT[month]} {year}
							<ChevronDown className="size-3.5 text-muted-foreground" />
						</button>
					</PopoverTrigger>
					<PopoverContent align="center" className="w-64 p-3">
						<div className="mb-2 flex items-center justify-between">
							<button
								aria-label="Previous year"
								onClick={() => setViewYear((y) => y - 1)}
								className="btn ghost sm"
							>
								<ChevronLeft className="size-3.5" />
							</button>
							<span className="num text-sm font-semibold">{viewYear}</span>
							<button
								aria-label="Next year"
								onClick={() => setViewYear((y) => y + 1)}
								className="btn ghost sm"
							>
								<ChevronRight className="size-3.5" />
							</button>
						</div>
						<div className="grid grid-cols-3 gap-1">
							{MONTH_SHORT.map((label, index) => {
								const selected = viewYear === year && index === month;
								const thisMonth = viewYear === now.getFullYear() && index === now.getMonth();
								return (
									<button
										key={label}
										aria-pressed={selected}
										onClick={() => {
											setOpen(false);
											onChange(viewYear, index);
										}}
										className={`h-8 rounded-md text-xs font-medium transition-colors ${
											selected
												? "bg-primary text-primary-foreground"
												: `hover:bg-secondary ${thisMonth ? "text-primary ring-1 ring-inset ring-primary/60" : ""}`
										}`}
									>
										{label}
									</button>
								);
							})}
						</div>
					</PopoverContent>
				</Popover>
				<button aria-label="Next month" onClick={() => shift(1)} className={navBtn}>
					<ChevronRight className="size-4" />
				</button>
			</div>
			{!isCurrent && (
				<button className="btn sm" onClick={() => onChange(now.getFullYear(), now.getMonth())}>
					This month
				</button>
			)}
		</div>
	);
}

export function TimesheetGrid({
	sections = [],
	title = "Monthly timesheet",
	initialYear,
	initialMonth,
	initialEntries,
	initialMemos,
	approvedKeys = [],
	comments = [],
	showHeader = true,
	onPeriodChange,
	onEntriesChange,
	onSaveDraft = saveTimesheetDraft,
	onSubmit = submitTimesheet,
	status = "draft",
	readOnly = false,
	periodClosed = false,
	className = "",
}: TimesheetGridProps = {}) {
	const now = new Date();
	const [year, setYear] = useState(initialYear ?? now.getFullYear());
	const [month, setMonth] = useState(initialMonth ?? now.getMonth());
	const [entries, setEntries] = useState<Entries>({});
	/** Snapshot of the entries as loaded from the API — powers the dirty state. */
	const [baseline, setBaseline] = useState<Entries>({});
	/** Per-cell notes, keyed like entries (`lineId:YYYY-MM-DD`). */
	const [memos, setMemos] = useState<Memos>({});
	/** Snapshot of the notes as loaded — a memo-only edit counts as dirty against this. */
	const [memoBaseline, setMemoBaseline] = useState<Memos>({});
	/** Cell whose note dialog is open. */
	const [memoCell, setMemoCell] = useState<{ line: TimesheetLine; date: string } | null>(null);
	const [memoDraft, setMemoDraft] = useState("");
	const [weekendDays, setWeekendDays] = useState<readonly number[]>(getWeekendDaysFromLocale());
	const [addedLines, setAddedLines] = useState<AddedLines>({});
	const [addSection, setAddSection] = useState<TimesheetSection | null>(null);
	const [pendingLine, setPendingLine] = useState<TimesheetLine | null>(null);
	const [busy, setBusy] = useState<null | "draft" | "submit">(null);
	const [query, setQuery] = useState("");
	const [sectionFilter, setSectionFilter] = useState("all");
	/** Period the user asked for while there were unsaved changes. */
	const [pendingPeriod, setPendingPeriod] = useState<{ year: number; month: number } | null>(null);
	/** Save draft waiting on the "you are editing approved entries" confirmation. */
	const [approvedConfirm, setApprovedConfirm] = useState(false);
	/** Submit waiting on the pre-submit summary. */
	const [submitConfirm, setSubmitConfirm] = useState(false);
	/** Phone-width screen: the grid shows one work week (weekIndex) at a time. */
	const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(NARROW_QUERY).matches);
	const [weekIndex, setWeekIndex] = useState(0);
	useEffect(() => {
		const mql = window.matchMedia(NARROW_QUERY);
		const onChange = () => setNarrow(mql.matches);
		mql.addEventListener("change", onChange);
		return () => mql.removeEventListener("change", onChange);
	}, []);
	/** Cell (`lineId:YYYY-MM-DD`) to focus after the next render (e.g. from the out-of-range notice). */
	const [focusTarget, setFocusTarget] = useState<string | null>(null);

	const approvedSet = useMemo(() => new Set(approvedKeys), [approvedKeys]);
	/** Approved cells already warned about — the toast fires once per cell, not per keystroke. */
	const approvedWarned = useRef<Set<string>>(new Set());

	/** Full lines from the most recent addable-line fetch, keyed by id. */
	const catalogRef = useRef<Map<string, TimesheetLine>>(new Map());

	/** Ask the parent to load the period whenever month/year changes. */
	useEffect(() => {
		onPeriodChange?.({ year, month });
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [year, month]);

	useEffect(() => {
		setWeekendDays(getWeekendDaysFromLocale());
	}, []);

	useEffect(() => {
		setEntries(initialEntries ?? {});
		setBaseline(initialEntries ?? {});
	}, [initialEntries]);

	useEffect(() => {
		setMemos(initialMemos ?? {});
		setMemoBaseline(initialMemos ?? {});
	}, [initialMemos]);

	/** Opens the note dialog for a cell. */
	const openMemo = (line: TimesheetLine, date: string) => {
		setMemoCell({ line, date });
		setMemoDraft(memos[cellKey(line.id, date)] ?? "");
	};

	/** Saves (or clears) the note of the cell being edited. */
	const saveMemo = () => {
		if (!memoCell) return;
		const key = cellKey(memoCell.line.id, memoCell.date);
		const text = memoDraft.trim();
		setMemos((prev) => {
			const next = { ...prev };
			if (text) next[key] = text;
			else delete next[key];
			return next;
		});
		setMemoCell(null);
	};


	/** Added lines are scoped per section AND per month/user timesheet. */
	const bucketKey = (sectionCode: string) =>
		`${sectionCode}@${year}-${String(month + 1).padStart(2, "0")}`;

	/** Added lines that belong to the month currently displayed, keyed by section code. */
	const addedLinesForMonth = useMemo(() => {
		const suffix = `@${year}-${String(month + 1).padStart(2, "0")}`;
		const out: AddedLines = {};
		for (const [key, lines] of Object.entries(addedLines)) {
			if (key.endsWith(suffix)) out[key.slice(0, -suffix.length)] = lines;
		}
		return out;
	}, [addedLines, year, month]);

	/** True when the line has any hours logged in the displayed month. */
	const lineHasHours = (lineId: string) => {
		const prefix = `${lineId}:${year}-${String(month + 1).padStart(2, "0")}-`;
		return Object.entries(entries).some(([key, hours]) => hours > 0 && key.startsWith(prefix));
	};


	/** Server lines + user-added lines, resolved per section. */
	const resolvedSections = useMemo(
		() =>
			sections.map((section) => {
				const seen = new Set(section.groups.flatMap((g) => g.lines.map((l) => l.id)));
				const extras: TimesheetLine[] = [];
				for (const extra of addedLinesForMonth[section.code] ?? []) {
					if (seen.has(extra.id)) continue; // never render the same line twice
					seen.add(extra.id);
					extras.push(extra);
				}
				const groups = section.groups.map((group, index) =>
					index === section.groups.length - 1
						? { ...group, lines: [...group.lines, ...extras] }
						: group,
				);
				return { ...section, groups };
			}),
		[sections, addedLinesForMonth],
	);

	/** Ids already on the grid for a section (server-provided or added). */
	const usedLineIds = (sectionCode: string) => {
		const section = resolvedSections.find((s) => s.code === sectionCode);
		return new Set((section?.groups ?? []).flatMap((g) => g.lines.map((l) => l.id)));
	};

	const addLine = (sectionCode: string, line: TimesheetLine) => {
		// Guard: the same line can only exist once per section for this month.
		if (usedLineIds(sectionCode).has(line.id)) {
			setAddSection(null);
			setPendingLine(null);
			return;
		}
		setAddedLines((prev) => {
			const key = bucketKey(sectionCode);
			const current = prev[key] ?? [];
			return current.some((l) => l.id === line.id)
				? prev
				: { ...prev, [key]: [...current, line] };
		});
		setAddSection(null);
		setPendingLine(null);
	};

	const removeLine = (sectionCode: string, lineId: string) => {
		if (lineHasHours(lineId)) return; // lines with logged time cannot be removed
		setAddedLines((prev) => {
			const key = bucketKey(sectionCode);
			return { ...prev, [key]: (prev[key] ?? []).filter((x) => x.id !== lineId) };
		});
	};

	const isAddedLine = (sectionCode: string, lineId: string) =>
		(addedLinesForMonth[sectionCode] ?? []).some((l) => l.id === lineId);

	/**
	 * Addable-line catalogue for the SearchDropdown. Fetches via the injected
	 * loader, drops lines already on the grid, applies the typed query, and
	 * caches the full TimesheetLine objects so onSelect can recover badge/meta.
	 */
	const loadOptions = async (q: string): Promise<DropdownItem[]> => {
		if (!addSection) return [];
		const list = await Promise.resolve(fetchAdminOtherLines(q));
		const used = usedLineIds(addSection.code);
		const needle = q.trim().toLowerCase();
		const matches = (line: TimesheetLine) =>
			!needle ||
			line.name.toLowerCase().includes(needle) ||
			(line.badge ?? "").toLowerCase().includes(needle) ||
			Object.values(line.meta ?? {}).some((v) => v.toLowerCase().includes(needle));
		const available = list.filter((l) => !used.has(l.id)).filter(matches);
		catalogRef.current = new Map(available.map((l) => [l.id, l]));
		return available.map((l) => ({
			id: l.id,
			name: l.name
		}));
	};



	const days = useMemo(
		() => Array.from({ length: daysInMonth(year, month) }, (_, i) => i + 1),
		[year, month],
	);

	const setHours = (line: TimesheetLine, date: string, raw: string) => {
		const value = raw.trim() === "" ? 0 : Number(raw);
		if (Number.isNaN(value) || value < 0 || value > 24) return;
		// Hard block: never before the start; Hard allocations also not after the end.
		if (value > 0 && isDateBlockedForLine(line, date)) return;
		const key = cellKey(line.id, date);
		const previous = entries[key] ?? 0;
		if (approvedSet.has(key) && value !== previous && !approvedWarned.current.has(key)) {
			approvedWarned.current.add(key);
			toast.warn(
				`${line.name}: ${date} was already approved`,
				"Changing it will send the day back for re-approval.",
			);
		}
		const hasRange = !!(line.startDate || line.endDate);
		if (hasRange && value > 0 && previous === 0 && !isDateInLineRange(line, date)) {
			const range = formatLineRange(line);
			toast.warn(
				`${line.name}: ${date} is outside the task period`,
				range ? `Active period: ${range}` : undefined,
			);
		}
		// Warn when this entry takes the day (all lines) over the working day; once per crossing, not per keystroke
		const dayBefore = fullDayTotal(date);
		const dayAfter = dayBefore - previous + value;
		if (dayAfter > HOURS_PER_DAY && dayBefore <= HOURS_PER_DAY) {
			toast.warn(
				`${date}: ${formatHours(dayAfter)} h logged`,
				`That's over the ${HOURS_PER_DAY} h working day. Check the hours before you submit.`,
			);
		}

		setEntries((prev) => {
			const next = { ...prev };
			if (value === 0) delete next[key];
			else next[key] = value;
			onEntriesChange?.(next);
			return next;
		});
	};

	const hoursFor = (lineId: string, day: number) =>
		entries[cellKey(lineId, dateKey(year, month, day))] ?? 0;

	const lineTotal = (lineId: string) =>
		days.reduce((sum, day) => sum + hoursFor(lineId, day), 0);

	/** Compact hours label (e.g. "12h", "7.5h") — unlike formatHours, shows 0 as "0h". */
	const hoursLabel = (h: number) => `${Math.round(h * 100) / 100}h`;

	/** Sections after the section filter and the name search. */
	const visibleSections = useMemo(() => {
		const q = query.trim().toLowerCase();
		const matches = (line: TimesheetLine) =>
			!q ||
			line.name.toLowerCase().includes(q) ||
			(line.badge ?? "").toLowerCase().includes(q) ||
			Object.values(line.meta ?? {}).some((v) => v.toLowerCase().includes(q));

		const scoped =
			sectionFilter === "all"
				? resolvedSections
				: resolvedSections.filter((s) => s.code === sectionFilter);

		if (!q) return scoped;
		return scoped.map((section) => {
			const groupMatches = (name?: string, code?: string) =>
				(name ?? "").toLowerCase().includes(q) || (code ?? "").toLowerCase().includes(q);
			const groups = section.groups
				.map((g) =>
					groupMatches(g.name, g.code) ? g : { ...g, lines: g.lines.filter(matches) },
				)
				.filter((g) => g.lines.length > 0);
			return { ...section, groups };
		});
	}, [resolvedSections, query, sectionFilter]);

	const filtering = query.trim() !== "" || sectionFilter !== "all";

	const flatLines = useMemo(
		() => visibleSections.flatMap((s) => s.groups.flatMap((g) => g.lines)),
		[visibleSections],
	);


	const dayTotal = (day: number) =>
		flatLines.reduce((sum, line) => sum + hoursFor(line.id, day), 0);


	const monthTotal = days.reduce((sum, day) => sum + dayTotal(day), 0);

	/** Hours logged in the displayed month for one section code — independent of the
	 *  section filter / search (uses resolvedSections, not the visible subset). */
	const sectionHours = (code: string) => {
		const section = resolvedSections.find((s) => s.code === code);
		if (!section) return 0;
		return section.groups.reduce(
			(sum, g) => sum + g.lines.reduce((acc, l) => acc + lineTotal(l.id), 0),
			0,
		);
	};
	const projectHours = sectionHours("projects");
	const presalesHours = sectionHours("opportunitytask");
	const adminHours = sectionHours("other");
	const totalLoggedHours = resolvedSections.reduce(
		(sum, s) => sum + s.groups.reduce((a, g) => a + g.lines.reduce((b, l) => b + lineTotal(l.id), 0), 0),
		0,
	);
	/** Business days in the displayed month (the shaded weekend excluded); capacity is 8 h each. */
	const workingDays = days.filter((day) => !isWeekend(year, month, day, weekendDays)).length;
	const utilisation = workingDays ? `${Math.round((totalLoggedHours / (workingDays * 8)) * 1000) / 10}%` : "–";

	/** Line lookup (server + user-added), used to attach full line details to changed cells. */
	const lineById = useMemo(() => {
		const map = new Map<string, TimesheetLine>();
		for (const line of allLines(resolvedSections)) map.set(line.id, line);
		return map;
	}, [resolvedSections]);

	/** Cells changed since load — powers the dirty state and the approved check.
	 *  A cell whose note changed is included too, even when the hours are unchanged. */
	const changedEntries = useMemo(() => {
		const base = diffEntriesWithLines(baseline, entries, lineById);
		const seen = new Set(base.map((e) => cellKey(e.lineId, e.date)));
		const extras: TimesheetChangedEntry[] = [];
		for (const key of new Set([...Object.keys(memos), ...Object.keys(memoBaseline)])) {
			if (seen.has(key)) continue;
			if ((memos[key] ?? "") === (memoBaseline[key] ?? "")) continue;
			const entry = splitCellKey(key, entries[key] ?? 0);
			const line = lineById.get(entry.lineId);
			if (!line) continue;
			extras.push({ ...entry, line });
		}
		return [...base, ...extras].map((e) => ({
			...e,
			memo: memos[cellKey(e.lineId, e.date)] ?? null,
		}));
	}, [baseline, entries, lineById, memos, memoBaseline]);
	const hasAddedLines = Object.values(addedLinesForMonth).some((l) => l.length > 0);
	const isDirty = changedEntries.length > 0 || hasAddedLines;

	// Warn before closing or reloading the tab with unsaved changes. (In-app navigation can't
	// be intercepted: the app uses HashRouter, which has no route blocker.)
	useEffect(() => {
		if (!isDirty || readOnly) return;
		const warn = (e: BeforeUnloadEvent) => {
			e.preventDefault();
			e.returnValue = "";
		};
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [isDirty, readOnly]);
	/** Approved cells the user has touched. */
	const touchedApproved = useMemo(
		() => changedEntries.filter((e) => approvedSet.has(cellKey(e.lineId, e.date))),
		[changedEntries, approvedSet],
	);

	const buildPayload = (): TimesheetSubmission => ({
		year,
		month,
		changedEntries,
		addedLines: addedLinesForMonth,
		totalHours: monthTotal,
	});

	const runAction = async (
		kind: "draft" | "submit",
		handler: ((payload: TimesheetSubmission) => unknown | Promise<unknown>) | undefined,
		successMessage: string,
	) => {
		setBusy(kind);
		try {
			await handler?.(buildPayload());
			setBaseline(entries);
			setMemoBaseline(memos);
			toast.success(successMessage);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Something went wrong");
		} finally {
			setBusy(null);
		}
	};

	/** Save asks first when approved days are affected; Submit always shows a summary first. */
	const requestAction = (kind: "draft" | "submit") => {
		if (kind === "submit") {
			setSubmitConfirm(true);
			return;
		}
		if (touchedApproved.length > 0) {
			setApprovedConfirm(true);
			return;
		}
		void runAction("draft", onSaveDraft, "Draft saved");
	};

	const locked = status === "submitted" || status === "approved";
	/** Cells are non-editable while locked, in review mode, or when PMO closed the month. */
	const inputsDisabled = locked || readOnly || periodClosed;

	/** Changes the period, warning first when there are unsaved changes. */
	const requestPeriod = (nextYear: number, nextMonth: number) => {
		if (nextYear === year && nextMonth === month) return;
		if (isDirty) {
			setPendingPeriod({ year: nextYear, month: nextMonth });
			return;
		}
		setYear(nextYear);
		setMonth(nextMonth);
	};

	const isToday = (day: number) =>
		now.getFullYear() === year && now.getMonth() === month && now.getDate() === day;

	const dayColumnBg = (day: number) => {
		const classes = [];
		if (isWeekend(year, month, day, weekendDays)) classes.push("bg-weekend");
		if (isToday(day)) classes.push("bg-today");
		return classes.join(" ");
	};

	const footerDayClass = (day: number) => {
		const isSpecial = isWeekend(year, month, day, weekendDays) || isToday(day);
		return isSpecial
			? dayColumnBg(day)
			: "bg-secondary";
	};

	/** Hours logged on days outside a line's active period (warning, not a block). */
	const outOfRangeEntries = useMemo(() => {
		const flagged: { line: TimesheetLine; date: string; hours: number }[] = [];
		for (const section of resolvedSections) {
			for (const group of section.groups) {
				for (const line of group.lines) {
					if (!(line.startDate || line.endDate)) continue;
					for (const day of days) {
						const date = dateKey(year, month, day);
						const hours = entries[cellKey(line.id, date)] ?? 0;
						if (hours > 0 && !isDateInLineRange(line, date)) flagged.push({ line, date, hours });
					}
				}
			}
		}
		return flagged;
	}, [resolvedSections, entries, days, year, month]);


	const scrollRef = useRef<HTMLDivElement>(null);
	const [dragging, setDragging] = useState(false);

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
		const el = scrollRef.current;
		if (!el || e.button !== 0) return;
		// don't hijack drags starting on inputs/buttons
		if ((e.target as HTMLElement).closest("input, button, a, select, textarea")) return;

		const startX = e.clientX;
		const startScroll = el.scrollLeft;
		let moved = false;

		const onMove = (ev: PointerEvent) => {
			const dx = ev.clientX - startX;
			if (!moved && Math.abs(dx) > 3) {
				moved = true;
				setDragging(true);
			}
			if (moved) el.scrollLeft = startScroll - dx;
		};
		const onUp = () => {
			setDragging(false);
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
	};

	/** Every line id on the grid (server + added), regardless of the filter/search. */
	const allLineIds = useMemo(() => [...lineById.keys()], [lineById]);
	/** Hours on one date across every line — the footer flags use this, not the filtered total. */
	const fullDayTotal = (date: string, source: Entries = entries) =>
		allLineIds.reduce((sum, id) => sum + (source[cellKey(id, date)] ?? 0), 0);
	const isWorkingDay = (day: number) => !isWeekend(year, month, day, weekendDays);
	const today = todayISO();

	/** Footer flag per day: over capacity (any day), or a past working day with nothing / too little logged. */
	const dayFlag = (day: number): null | "missing" | "short" | "over" => {
		const date = dateKey(year, month, day);
		const total = fullDayTotal(date);
		if (total > HOURS_PER_DAY) return "over";
		if (!isWorkingDay(day) || date >= today) return null;
		if (total === 0) return "missing";
		return total < HOURS_PER_DAY ? "short" : null;
	};
	const missingDays = days.filter((day) => dayFlag(day) === "missing");

	/** Row index per visible line — the keyboard navigation walks this. */
	const rowIndexById = useMemo(() => new Map(flatLines.map((line, index) => [line.id, index])), [flatLines]);

	/** Arrow keys / Enter: focus the next enabled cell in that direction. */
	const navigate = (row: number, day: number, direction: NavDirection) => {
		const [dRow, dDay] =
			direction === "up" ? [-1, 0] : direction === "down" ? [1, 0] : direction === "left" ? [0, -1] : [0, 1];
		const root = scrollRef.current;
		if (!root) return;
		const first = shownDays[0] ?? 1;
		const last = shownDays[shownDays.length - 1] ?? days.length;
		for (let r = row + dRow, d = day + dDay; r >= 0 && r < flatLines.length && d >= first && d <= last; r += dRow, d += dDay) {
			const el = root.querySelector<HTMLInputElement>(`input[data-row="${r}"][data-day="${d}"]`);
			if (el && !el.disabled) {
				el.focus();
				el.scrollIntoView({ block: "nearest", inline: "nearest" });
				return;
			}
		}
	};

	/** Clears the filter/search so the cell is on screen, then focuses it after the render. */
	const jumpToCell = (lineId: string, date: string) => {
		setQuery("");
		setSectionFilter("all");
		const week = weeks.findIndex((w) => w.includes(Number(date.slice(8))));
		if (week >= 0) setWeekIndex(week);
		setFocusTarget(cellKey(lineId, date));
	};
	useEffect(() => {
		if (!focusTarget) return;
		const el = scrollRef.current?.querySelector<HTMLInputElement>(`input[data-cell="${CSS.escape(focusTarget)}"]`);
		el?.focus();
		el?.scrollIntoView({ block: "nearest", inline: "center" });
		setFocusTarget(null);
	}, [focusTarget, visibleSections]);

	/** Row menu: put the remaining capacity (8 h minus other lines) on each empty, open working day. */
	const fillRow = (line: TimesheetLine) => {
		const next = { ...entries };
		let filled = 0;
		for (const day of days) {
			if (!isWorkingDay(day)) continue;
			const date = dateKey(year, month, day);
			if (isDateBlockedForLine(line, date) || !isDateInLineRange(line, date)) continue;
			const key = cellKey(line.id, date);
			if (next[key]) continue;
			const remaining = HOURS_PER_DAY - fullDayTotal(date, next);
			if (remaining <= 0) continue;
			next[key] = remaining;
			filled++;
		}
		if (!filled) {
			toast.info(`${line.name}: nothing to fill`, "Every open working day already has hours.");
			return;
		}
		setEntries(next);
		onEntriesChange?.(next);
		toast.success(`${line.name}: filled ${filled} ${filled === 1 ? "day" : "days"}`);
	};

	/** Row menu: clear the line's hours for this month. Approved days are kept. */
	const clearRow = (line: TimesheetLine) => {
		const next = { ...entries };
		let kept = 0;
		for (const day of days) {
			const key = cellKey(line.id, dateKey(year, month, day));
			if (!next[key]) continue;
			if (approvedSet.has(key)) {
				kept++;
				continue;
			}
			delete next[key];
		}
		setEntries(next);
		onEntriesChange?.(next);
		if (kept) toast.info(`${line.name}: kept ${kept} approved ${kept === 1 ? "day" : "days"}`);
	};

	/** Bring today's column into view when the current month opens; other months start at day 1. */
	const scrolledFor = useRef<string | null>(null);
	useEffect(() => {
		const root = scrollRef.current;
		const period = `${year}-${month}`;
		if (!root || sections.length === 0 || scrolledFor.current === period) return;
		scrolledFor.current = period;
		const th = root.querySelector<HTMLElement>("th[data-today]");
		const sticky = root.querySelector<HTMLElement>("thead th")?.offsetWidth ?? 0;
		root.scrollLeft = th ? Math.max(0, th.offsetLeft - sticky - th.offsetWidth * 3) : 0;
	}, [year, month, sections]);

	const stickyCell = "sticky left-0 z-10 min-w-[6.5rem] sm:min-w-[12rem] lg:min-w-[15rem] sm:px-4";

	const statusTag = STATUS_TAG[status] ?? { label: String(status), color: "slate" };
	const unsavedCells = changedEntries.length;

	/** Holiday name per day of the displayed month (undefined on ordinary days). */
	const holidayByDay = useMemo(
		() => new Map(days.map((day) => [day, holidayName(dateKey(year, month, day))])),
		[days, year, month],
	);
	/** First day of each work week (after the weekend) gets a stronger left divider. */
	const weekStart = weekStartDay();
	const isWeekStart = (day: number) => day !== 1 && new Date(year, month, day).getDay() === weekStart;

	/** The month split into work weeks (the first and last may be partial). */
	const weeks = useMemo(() => {
		const out: number[][] = [];
		for (const day of days) {
			if (out.length === 0 || new Date(year, month, day).getDay() === weekStart) out.push([]);
			out[out.length - 1]?.push(day);
		}
		return out;
	}, [days, year, month, weekStart]);
	/** Phones open on the week holding today (current month) or the first week. */
	useEffect(() => {
		const current = now.getFullYear() === year && now.getMonth() === month;
		const found = weeks.findIndex((w) => w.includes(current ? now.getDate() : 1));
		setWeekIndex(Math.max(0, found));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [year, month]);
	/** Day columns on screen: one week on phones, the whole month otherwise. Totals still use `days`. */
	const shownDays = narrow ? (weeks[Math.min(weekIndex, weeks.length - 1)] ?? days) : days;

	/** Rejection comments per project group, while the sheet can still be corrected. */
	const rejectedByGroup = useMemo(() => {
		const map = new Map<string, string[]>();
		for (const c of comments) {
			if (c.status !== "rejected" || !c.project) continue;
			const key = projectLabel(c.project);
			map.set(key, [...(map.get(key) ?? []), c.message]);
		}
		return map;
	}, [comments]);

	/** Save draft / Submit — in the header (when shown) and again under the grid. */
	const actionButtons = !readOnly && !periodClosed && (
		<div className="flex gap-2">
			<button
				className="btn"
				disabled={locked || busy !== null || !isDirty}
				onClick={() => requestAction("draft")}
			>
				{busy === "draft" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
				Save draft
			</button>
			<span
				className="inline-flex"
				title={!locked && monthTotal === 0 ? "Log some hours before submitting" : undefined}
			>
				<button
					className="btn primary"
					disabled={locked || busy !== null || monthTotal === 0}
					onClick={() => requestAction("submit")}
				>
					{busy === "submit" ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
					Submit
				</button>
			</span>
		</div>
	);

	return (
		<div className={`space-y-4 ${className}`}>
			{showHeader && (
				<header className="card flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-4 sm:px-6">
					<div className="min-w-0 flex-[1_1_14rem]">
						<p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
							{title}
						</p>

						<div className="mt-0.5 flex flex-wrap items-center gap-2">
							<h1 className="truncate text-xl font-bold leading-tight sm:text-2xl">
								{MONTH_NAMES[month]} {year}
							</h1>
							<Tag color={statusTag.color}>{statusTag.label}</Tag>
							{periodClosed && (
								<Tag color="slate">
									<Lock className="size-3" /> Closed
								</Tag>
							)}
							{isDirty && !locked && (
								<span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
									Unsaved changes
									{unsavedCells > 0 && ` · ${unsavedCells} ${unsavedCells === 1 ? "cell" : "cells"}`}
								</span>
							)}
						</div>
					</div>
					<div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:justify-end">
						<MonthPicker year={year} month={month} onChange={requestPeriod} />
						{actionButtons && <div className="sm:border-l sm:border-border sm:pl-3">{actionButtons}</div>}
					</div>
				</header>
			)}

			<div
				className="ts-kpis"
				style={{
					display: "grid",
					gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
					gap: 12,
				}}
			>
				<KPI label="Total days logged" value={formatDays(totalLoggedHours)} accent />
				<KPI label="Presales days" value={formatDays(presalesHours)} />
				<KPI label="Project days" value={formatDays(projectHours)} />
				<KPI label="Admin days" value={formatDays(adminHours)} />
				<KPI label="Working days" value={workingDays} />
				<KPI label="Utilisation" value={utilisation} sub="Total days ÷ working days" />
			</div>

			{comments.length > 0 && (
				<details
					open={status === "rejected"}
					className={`group/comments rounded-xl border px-4 py-3 shadow-sm sm:px-6 ${
						status === "rejected" ? "border-destructive/30 bg-destructive/5" : "border-border bg-card"
					}`}
				>
					<summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground [&::-webkit-details-marker]:hidden">
						<MessageSquare className="size-3.5" />
						{status === "rejected" ? "Rejection comments" : "Comments"} ({comments.length})
						<ChevronDown className="ml-auto size-3.5 transition-transform group-open/comments:rotate-180" />
					</summary>
					<ul className="mt-2 max-h-52 space-y-2 overflow-y-auto pr-1">
						{comments.map((c, ci) => {
							const cs = c.status;
							const tone =
								cs === "approved"
									? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
									: cs === "rejected"
										? "bg-destructive/10 text-destructive"
										: "bg-secondary text-secondary-foreground";

							return (
								<li key={c.id ?? `${c.createdAt}-${ci}`} className="rounded-md border border-border bg-background px-3 py-2">
									<p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
										<span className="font-medium text-foreground">{c.author}</span>
										<span>·</span>
										<span>{c.createdAt}</span>
										{cs && (
											<>
												<span>·</span>
												<span className={`rounded px-1.5 py-0.5 font-medium ${tone}`}>{cs}</span>
											</>
										)}
										{c.project && (
											<>
												<span>·</span>
												<span className="rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary">
													{c.project}
												</span>
											</>
										)}
									</p>
									<p className="text-sm">{c.message}</p>
								</li>
							);
						})}
					</ul>
				</details>
			)}

			{!readOnly &&
				(periodClosed || approvedKeys.length > 0 || outOfRangeEntries.length > 0 || missingDays.length > 0) && (
					<section
						role="status"
						aria-label="Timesheet notices"
						className="divide-y divide-border rounded-xl border border-border bg-card text-sm shadow-sm"
					>
						{periodClosed && (
							<div className="flex items-start gap-2 px-4 py-2.5 sm:px-6">
								<Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
								<p>
									{MONTH_NAMES[month]} {year} is closed for timesheet entry. Contact PMO to reopen it.
								</p>
							</div>
						)}
						{outOfRangeEntries.length > 0 && (
							<div className="flex items-start gap-2 px-4 py-2.5 text-destructive sm:px-6">
								<AlertTriangle className="mt-0.5 size-4 shrink-0" />
								<div className="min-w-0">
									<p className="font-medium">
										{outOfRangeEntries.length}{" "}
										{outOfRangeEntries.length === 1 ? "entry is" : "entries are"} outside the task period
									</p>
									<p className="flex flex-wrap gap-x-2 text-xs">
										{outOfRangeEntries.slice(0, 4).map((e) => (
											<button
												key={cellKey(e.line.id, e.date)}
												onClick={() => jumpToCell(e.line.id, e.date)}
												className="underline decoration-destructive/40 underline-offset-2 hover:decoration-destructive"
											>
												{e.line.name} · {e.date}
											</button>
										))}
										{outOfRangeEntries.length > 4 && <span>+{outOfRangeEntries.length - 4} more</span>}
									</p>
								</div>
							</div>
						)}
						{missingDays.length > 0 && (
							<div className="flex items-start gap-2 px-4 py-2.5 text-amber-700 dark:text-amber-400 sm:px-6">
								<AlertTriangle className="mt-0.5 size-4 shrink-0" />
								<p>
									<span className="font-medium">
										{missingDays.length} working {missingDays.length === 1 ? "day has" : "days have"} no
										hours
									</span>{" "}
									<span className="text-xs">
										({missingDays
											.slice(0, 8)
											.map((day) => `${MONTH_SHORT[month]} ${day}`)
											.join(", ")}
										{missingDays.length > 8 ? ` +${missingDays.length - 8} more` : ""})
									</span>
								</p>
							</div>
						)}
						{approvedKeys.length > 0 && (
							<div className="flex items-start gap-2 px-4 py-2.5 text-muted-foreground sm:px-6">
								<Lock className="mt-0.5 size-4 shrink-0" />
								<p>
									{approvedKeys.length} {approvedKeys.length === 1 ? "day has" : "days have"} already been
									approved. Editing them sends those days back for re-approval.
								</p>
							</div>
						)}
					</section>
				)}

			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="w-full sm:w-56">
					<Select
						ariaLabel="Filter by section"
						value={sectionFilter}
						options={[
							{ value: "all", label: "All sections" },
							...resolvedSections.map((s) => ({ value: s.code, label: s.name })),
						]}
						onChange={setSectionFilter}
					/>
				</div>
				<div className="relative w-full sm:w-64">
					<Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
					<input
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Search tasks, client, opportunity…"
						aria-label="Search lines"
						className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-8 text-sm outline-none transition-colors focus:ring-2 focus:ring-ring/70"
					/>
					{query && (
						<button
							aria-label="Clear search"
							onClick={() => setQuery("")}
							className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
						>
							<X className="size-3.5" />
						</button>
					)}
				</div>
			</div>

			<ul
				aria-label="Legend"
				className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground"
			>
				<li className="inline-flex items-center gap-1.5">
					<span className="size-3 rounded-sm border border-border bg-weekend" />
					Non-working day
				</li>
				<li className="inline-flex items-center gap-1.5">
					<span className="size-1.5 rounded-full bg-primary" />
					Holiday (hover the date for its name)
				</li>
				<li className="inline-flex items-center gap-1.5">
					<span className="size-3 rounded-sm border border-border bg-today" />
					Today
				</li>
				<li className="inline-flex items-center gap-1.5">
					<span className="relative size-3 rounded-sm border border-border">
						<span className="absolute inset-x-0.5 bottom-0.5 h-0.5 rounded-full bg-emerald-600" />
					</span>
					Approved
				</li>
				<li className="inline-flex items-center gap-1.5">
					<span className="size-3 rounded-sm border border-border bg-muted/60" />
					Outside task period
				</li>
				<li className="inline-flex items-center gap-1.5">
					<span className="size-3 rounded-sm border border-destructive/40 bg-destructive/10" />
					Hours outside task period
				</li>
				<li className="inline-flex items-center gap-1.5">
					<span className="relative size-3 overflow-hidden rounded-sm border border-border">
						<span className="absolute right-0 top-0 size-0 border-l-[6px] border-t-[6px] border-l-transparent border-t-primary" />
					</span>
					Has a note
				</li>
				<li className="inline-flex items-center gap-1.5">
					<span className="size-1.5 rounded-full bg-amber-500" />
					Daily total: day missing or short of {HOURS_PER_DAY} h
				</li>
				<li className="inline-flex items-center gap-1.5">
					<span className="text-[10px] font-semibold text-destructive">9</span>
					Daily total in red: over {HOURS_PER_DAY} h
				</li>
				{!inputsDisabled && (
					<li className="ml-auto hidden lg:block">
						Arrows / Enter move between cells · Shift+Enter adds a note
					</li>
				)}
			</ul>

			{narrow && weeks.length > 1 && (
				<div className="flex items-center justify-between rounded-md border border-border bg-card">
					<button
						aria-label="Previous week"
						disabled={weekIndex === 0}
						onClick={() => setWeekIndex((i) => Math.max(0, i - 1))}
						className="inline-flex size-9 items-center justify-center disabled:opacity-40"
					>
						<ChevronLeft className="size-4" />
					</button>
					<span className="num text-sm font-medium">
						{MONTH_SHORT[month]} {shownDays[0]}–{shownDays[shownDays.length - 1]}
						<span className="ml-1.5 text-xs font-normal text-muted-foreground">
							{hoursLabel(shownDays.reduce((sum, day) => sum + dayTotal(day), 0))} · week {weekIndex + 1} of{" "}
							{weeks.length}
						</span>
					</span>
					<button
						aria-label="Next week"
						disabled={weekIndex >= weeks.length - 1}
						onClick={() => setWeekIndex((i) => Math.min(weeks.length - 1, i + 1))}
						className="inline-flex size-9 items-center justify-center disabled:opacity-40"
					>
						<ChevronRight className="size-4" />
					</button>
				</div>
			)}

			<div
				ref={scrollRef}
				onPointerDown={onPointerDown}
				className={`max-h-[65vh] overflow-y-auto overflow-x-auto border border-border bg-card shadow-sm sm:max-h-[75vh] ${dragging ? "cursor-grabbing select-none" : ""
					}`}
			>
				<table className="w-full border-collapse text-sm">
					<thead>
						<tr className="sticky top-0 z-20 border-b border-border bg-secondary">
							<th
								className="sticky top-0 left-0 z-30 min-w-[6.5rem] border-r border-border bg-secondary px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:min-w-[12rem] lg:min-w-[15rem] sm:px-4 sm:py-3"
							>
								Line
							</th>
							{shownDays.map((day) => {
								const holiday = holidayByDay.get(day);
								return (
									<th
										key={day}
										title={holiday}
										data-today={isToday(day) || undefined}
										className={`sticky top-0 z-20 min-w-[30px] sm:min-w-10 bg-secondary px-0 py-2 text-center text-[11px] font-semibold sm:px-1 ${isWeekStart(day) ? "border-l-2 border-l-border" : ""} ${dayColumnBg(day)}`}
									>
										<span className="block font-medium text-muted-foreground">
											{weekdayLetter(year, month, day)}
										</span>
										<span className="num block">{day}</span>
										{holiday && (
											<span
												aria-label={`Holiday: ${holiday}`}
												className="mx-auto mt-0.5 block size-1.5 rounded-full bg-primary"
											/>
										)}
									</th>
								);
							})}
							<th className="sticky top-0 right-0 z-30 hidden w-20 border-l border-border bg-[var(--bg-active)] px-1 py-2 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:table-cell sm:px-2">
								Total
							</th>
						</tr>
					</thead>
					<tbody>
						{visibleSections.map((section) => {
							const style: SectionStyle = section.style ?? "neutral";
							const lines = section.groups.flatMap((g) => g.lines);
							const hasLines = lines.length > 0;
							const canAdd = section.addable;
							if (!hasLines && !canAdd) return null;

							return (
								<Fragment key={section.code}>
									{hasLines && (
										<tr className="border-b border-border">
											<td
												colSpan={shownDays.length + 2}
												className={`${stickyCell} px-3 py-2 text-xs font-semibold uppercase tracking-wider ${SECTION_HEADER_CLASS[style]}`}
											>
												{section.name}
											</td>
										</tr>
									)}

									{section.groups.map((group) => {
										if (group.lines.length === 0) return null;
										const showGroupRows = section.grouped && group.id !== null;
										const rejectedNotes =
											showGroupRows && !locked ? rejectedByGroup.get(projectLabel(group.name ?? "")) : undefined;
										return (
											<Fragment key={`${section.code}:${group.id ?? "flat"}`}>
												{showGroupRows && (
													<tr className="border-b border-border bg-muted/70">
														<td
															colSpan={shownDays.length + 1}
															title={rejectedNotes?.join("\n")}
															className={`${stickyCell} ${rejectedNotes ? "section-head-warning" : "bg-muted"} px-3 py-2 text-xs font-semibold uppercase tracking-wider`}
														>
															{group.code && (
																<span className="mr-2 rounded bg-primary px-1.5 py-0.5 text-[10px] text-primary-foreground">
																	{group.code}
																</span>
															)}
															{group.name}
															{rejectedNotes && (
																<span className="ml-2 inline-flex max-w-full items-center gap-1 rounded bg-destructive/15 px-1.5 py-0.5 align-middle text-[10px] text-destructive">
																	<AlertTriangle className="size-3 shrink-0" />
																	Rejected
																	<span className="max-w-[6rem] truncate font-normal normal-case tracking-normal sm:max-w-[16rem]">
																		— {rejectedNotes[0]}
																	</span>
																	{rejectedNotes.length > 1 && <span className="shrink-0">(+{rejectedNotes.length - 1})</span>}
																</span>
															)}
															{metaLabel(group.meta) && (
																<span className="ml-2 font-normal normal-case tracking-normal text-muted-foreground">
																	{metaLabel(group.meta)}
																</span>
															)}
														</td>
														<td className={`num sticky right-0 z-10 hidden border-l border-border px-1 text-center sm:table-cell text-xs font-semibold sm:px-2 ${rejectedNotes ? "section-head-warning" : "bg-muted"}`}>
															{formatHours(group.lines.reduce((sum, l) => sum + lineTotal(l.id), 0))}
														</td>
													</tr>
												)}

												{group.lines.map((line) => (
													<tr
														key={line.id}
														className={`border-b border-border last:border-0 ${SECTION_ROW_CLASS[style]}`}
													>
														<td
															className={`group ${stickyCell} border-r border-border bg-card px-3 py-1.5 text-left ${inputsDisabled ? "" : "pr-8 sm:pr-9"} ${rejectedNotes ? "shadow-[inset_3px_0_0_var(--color-destructive)]" : ""}`}
														>
															{!inputsDisabled && (
																<Popover>
																	<PopoverTrigger asChild>
																		<button
																			aria-label={`Row actions for ${line.name}`}
																			className="absolute right-1.5 top-1.5 inline-flex size-6 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-secondary hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
																		>
																			<MoreHorizontal className="size-4" />
																		</button>
																	</PopoverTrigger>
																	<PopoverContent align="start" className="w-60 p-1">
																		<PopoverClose asChild>
																			<button
																				onClick={() => fillRow(line)}
																				className="flex w-full flex-col items-start rounded px-2.5 py-1.5 text-left text-sm hover:bg-secondary"
																			>
																				Fill empty working days
																				<span className="text-[11px] text-muted-foreground">
																					Tops each open day up to {HOURS_PER_DAY} h
																				</span>
																			</button>
																		</PopoverClose>
																		<PopoverClose asChild>
																			<button
																				onClick={() => clearRow(line)}
																				disabled={!lineHasHours(line.id)}
																				className="flex w-full flex-col items-start rounded px-2.5 py-1.5 text-left text-sm text-destructive hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-50"
																			>
																				Clear this month
																				<span className="text-[11px] text-muted-foreground">Approved days are kept</span>
																			</button>
																		</PopoverClose>
																	</PopoverContent>
																</Popover>
															)}
															<span className="mr-2">{line.name}</span>
															{/* break opportunity: lets a narrow column wrap the badge below the name */}
															<wbr />
															{line.badge && (
																<span
																	className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${SECTION_BADGE_CLASS[style]}`}
																>
																	{line.badge}
																</span>
															)}
															{!inputsDisabled && isAddedLine(section.code, line.id) &&
																!lineHasHours(line.id) && (
																	<button
																		aria-label={`Remove ${line.name}`}
																		onClick={() => removeLine(section.code, line.id)}
																		className="ml-2 inline-flex size-4 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
																	>
																		<X className="size-3" />
																	</button>
																)}
															{metaLabel(line.meta) && (
																<span className="mt-0.5 block text-[11px] text-muted-foreground">
																	{metaLabel(line.meta)}
																</span>
															)}
															{formatLineRange(line) && (
																<span className="mt-0.5 block text-[11px] text-muted-foreground">
																	{formatLineRange(line)}
																</span>
															)}
															{readOnly && line.plannedHours != null && (
																<span className="mt-0.5 block text-[11px] text-muted-foreground">
																	Planned{" "}
																	<span className="font-medium text-foreground">
																		{hoursLabel(line.plannedHours)}
																	</span>
																	{" · "}Actual{" "}
																	<span
																		className={`font-medium ${(line.actualHours ?? lineTotal(line.id)) > line.plannedHours ? "text-destructive" : "text-foreground"}`}
																	>
																		{hoursLabel(line.actualHours ?? lineTotal(line.id))}
																	</span>
																	{(line.unapprovedHours ?? 0) > 0 && (
																		<>
																			{" · "}Unapproved{" "}
																			<span className="font-medium text-amber-600">
																				{hoursLabel(line.unapprovedHours ?? 0)}
																			</span>
																		</>
																	)}
																</span>
															)}
														</td>
														{shownDays.map((day) => {
															const value = hoursFor(line.id, day);
															const date = dateKey(year, month, day);
															const hasRange = !!(line.startDate || line.endDate);
															const inRange = isDateInLineRange(line, date);
															const blocked = isDateBlockedForLine(line, date);
															const flagged = hasRange && !inRange && value > 0;
															const approved = approvedSet.has(cellKey(line.id, date));
															const memo = memos[cellKey(line.id, date)];
															return (
																<td
																	key={day}
																	className={`group/cell relative min-w-[30px] sm:min-w-10 p-0 ${isWeekStart(day) ? "border-l-2 border-l-border" : "border-l border-border/60"} ${dayColumnBg(day)} ${hasRange
																		? inRange
																			? ""
																			: value > 0
																				? "bg-destructive/10"
																				: "bg-muted/60"
																		: ""
																		}`}
																	title={
																		blocked
																			? isFutureBlocked(line, date)
																				? "Future dates aren't open for this task"
																				: isLineDateLocked(line)
																				? `Time can only be logged within ${formatLineRange(line) || "the task period"}`
																				: `Cannot log time before the task start date${line.startDate ? ` (${line.startDate})` : ""}`
																			: memo
																			? memo
																			: approved
																				? "Already approved — editing reopens this day"
																				: hasRange && !inRange
																					? `Outside task period${formatLineRange(line) ? ` (${formatLineRange(line)})` : ""}`
																					: holidayByDay.get(day)
																	}
																>
																	<HourInput
																		value={value}
																		// A blocked cell stays editable while it holds hours, so old entries can be cleared.
																		disabled={inputsDisabled || (blocked && value === 0)}
																		invalid={flagged}
																		ariaLabel={`${line.name} on ${date}${approved ? " (approved)" : ""}`}
																		className={`num h-9 w-full bg-transparent text-center text-xs outline-none transition-colors focus:bg-accent/25 disabled:cursor-not-allowed ${flagged
																			? "font-semibold text-destructive"
																			: SECTION_INPUT_CLASS[style]
																			}`}
																		row={rowIndexById.get(line.id) ?? 0}
																		day={day}
																		cellId={cellKey(line.id, date)}
																		onCommit={(raw) => setHours(line, date, raw)}
																		onNavigate={(direction) => navigate(rowIndexById.get(line.id) ?? 0, day, direction)}
																		onOpenNote={() => {
																			if (memo || !inputsDisabled) openMemo(line, date);
																		}}
																	/>
																	{approved && (
																		<span
																			aria-hidden
																			className="pointer-events-none absolute inset-x-1.5 bottom-1 h-0.5 rounded-full bg-emerald-600"
																		/>
																	)}
																	{(memo || !inputsDisabled) && (
																		<button
																			type="button"
																			tabIndex={-1}
																			aria-label={`${memo ? "Edit" : "Add"} note for ${line.name} on ${date}`}
																			onClick={() => openMemo(line, date)}
																			className={`absolute right-0 top-0 inline-flex size-4 items-start justify-end text-muted-foreground transition-opacity hover:text-primary ${
																				memo
																					? "opacity-100"
																					: "opacity-0 group-hover/cell:opacity-100 group-focus-within/cell:opacity-100"
																			}`}
																		>
																			{memo ? (
																				<span className="size-0 border-l-[7px] border-t-[7px] border-l-transparent border-t-primary" />
																			) : (
																				<MessageSquare className="m-0.5 size-2.5" />
																			)}
																		</button>
																	)}
																</td>
															);
														})}
														<td className="num sticky right-0 z-10 hidden border-l border-border bg-[var(--bg-active)] px-1 sm:table-cell text-center text-xs font-semibold sm:px-2">
															{formatHours(lineTotal(line.id))}
														</td>
													</tr>
												))}
											</Fragment>
										);
									})}

									{section.addable && !inputsDisabled && !filtering && (
										<tr className="border-b border-border last:border-0">
											<td
												colSpan={shownDays.length + 2}
												className={`${stickyCell} bg-card px-3 py-2`}
											>
												<button
													onClick={() => setAddSection(section)}
													disabled={!canAdd}
													className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-border/80 bg-secondary/80 px-2.5 py-1.5 text-xs font-medium text-foreground/80 transition-colors hover:border-primary/60 hover:bg-secondary hover:text-primary disabled:opacity-50"
												>
													<Plus className="size-3.5" />
													Add {(section.name.split("—")[0] ?? section.name).trim().toLowerCase()}{" "}
													line
												</button>
											</td>
										</tr>
									)}
								</Fragment>
							);
						})}
						{flatLines.length === 0 && (
							<tr>
								<td
									colSpan={shownDays.length + 2}
									className={`${stickyCell} bg-card px-3 py-6 text-center text-sm text-muted-foreground`}
								>
									No lines match this filter.
								</td>
							</tr>
						)}
					</tbody>
					<tfoot>
						<tr className="bg-secondary text-foreground">
							<td
								className="sticky left-0 bottom-0 z-30 min-w-[6.5rem] border-r border-border bg-secondary shadow-[inset_0_2px_0_var(--border)] px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider sm:min-w-[12rem] sm:px-4 sm:py-2.5 lg:min-w-[15rem]"
							>
								Daily total
							</td>
							{shownDays.map((day) => {
								// Flags use every line's hours, so they're hidden while a filter/search narrows the grid.
								const flag = filtering ? null : dayFlag(day);
								const total = dayTotal(day);
								const full = fullDayTotal(dateKey(year, month, day));
								return (
									<td
										key={day}
										title={
											flag === "missing"
												? "No hours logged on this working day"
												: flag === "short"
													? `${formatHours(full)} of ${HOURS_PER_DAY} h logged`
													: flag === "over"
														? `${formatHours(full)} h — over ${HOURS_PER_DAY} h`
														: holidayByDay.get(day)
										}
										className={`num sticky bottom-0 z-20 min-w-[30px] sm:min-w-10 px-0 py-2 text-center text-xs font-semibold shadow-[inset_0_2px_0_var(--border)] sm:px-1 sm:py-2.5 ${isWeekStart(day) ? "border-l-2 border-l-border" : ""} ${footerDayClass(day)} ${
											flag === "over"
												? "text-destructive"
												: flag === "short"
													? "text-amber-700 dark:text-amber-400"
													: ""
										}`}
									>
										{total === 0 ? (
											flag === "missing" ? (
												<span aria-label="No hours logged" className="mx-auto block size-1.5 rounded-full bg-amber-500" />
											) : (
												""
											)
										) : (
											formatHours(total)
										)}
									</td>
								);
							})}
							<td className="num sticky right-0 bottom-0 z-30 hidden border-l border-border bg-[var(--bg-active)] shadow-[inset_0_2px_0_var(--border)] px-1 text-center text-sm font-bold sm:table-cell sm:px-2">
								{formatHours(monthTotal)}
							</td>
						</tr>
					</tfoot>
				</table>
			</div>

			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<p className="text-xs text-muted-foreground">
					{periodClosed
						? `${MONTH_NAMES[month]} ${year} is closed for timesheet entry.`
						: locked
						? status === "approved"
							? "This timesheet has been approved."
							: "Submitted — waiting for approval."
						: `Total ${formatHours(monthTotal)} h for ${MONTH_NAMES[month]} ${year}`}
				</p>
				{actionButtons && (
					<div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:justify-end">
						{isDirty && !locked && (
							<span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
								Unsaved changes
								{unsavedCells > 0 && ` · ${unsavedCells} ${unsavedCells === 1 ? "cell" : "cells"}`}
							</span>
						)}
						{actionButtons}
					</div>
				)}
			</div>

			{addSection !== null && (
				<GridDialog
					title="Add line"
					sub={`Choose a line to add to “${addSection.name}”.`}
					onClose={() => {
						setAddSection(null);
						setPendingLine(null);
					}}
					footer={
						<>
							<button
								className="btn"
								onClick={() => {
									setAddSection(null);
									setPendingLine(null);
								}}
							>
								Cancel
							</button>
							<button
								className="btn accent"
								disabled={!pendingLine}
								onClick={() => {
									if (pendingLine) addLine(addSection.code, pendingLine);
								}}
							>
								Add line
							</button>
						</>
					}
				>
					<SearchDropdown
						key={addSection.code}
						queryKey={`addable:${addSection.code}:${year}-${month + 1}`}
						fetchFn={loadOptions}
						placeholder="Search a line…"
						size="sm"
						onSelect={(item) =>
							setPendingLine(item ? catalogRef.current.get(String(item.id)) ?? null : null)
						}
					/>
				</GridDialog>
			)}

			<ConfirmDialog
				open={pendingPeriod !== null}
				title="Discard unsaved changes?"
				message={`You have unsaved hours for ${MONTH_NAMES[month]} ${year}. Changing the period will discard them.`}
				cancelLabel="Keep editing"
				confirmLabel="Discard and continue"
				danger
				onClose={() => setPendingPeriod(null)}
				onConfirm={() => {
					if (pendingPeriod) {
						// The grid stays mounted across months, so drop this month's edits explicitly.
						const suffix = `@${year}-${String(month + 1).padStart(2, "0")}`;
						setEntries(baseline);
						setMemos(memoBaseline);
						setAddedLines((prev) =>
							Object.fromEntries(Object.entries(prev).filter(([key]) => !key.endsWith(suffix))),
						);
						setYear(pendingPeriod.year);
						setMonth(pendingPeriod.month);
					}
					setPendingPeriod(null);
				}}
			/>

			<ConfirmDialog
				open={approvedConfirm}
				title="Some days were already approved"
				message={`${touchedApproved.length} ${
					touchedApproved.length === 1 ? "approved day" : "approved days"
				} will be reopened and need approval again. Continue?`}
				confirmLabel="Save draft"
				onClose={() => setApprovedConfirm(false)}
				onConfirm={() => {
					setApprovedConfirm(false);
					void runAction("draft", onSaveDraft, "Draft saved");
				}}
			/>

			{submitConfirm && (
				<GridDialog
					title={`Submit ${MONTH_NAMES[month]} ${year} for approval?`}
					sub={`${formatHours(monthTotal)} h logged across ${
						flatLines.filter((l) => lineTotal(l.id) > 0).length
					} lines`}
					onClose={() => setSubmitConfirm(false)}
					footer={
						<>
							<button className="btn" onClick={() => setSubmitConfirm(false)}>
								Cancel
							</button>
							<button
								className="btn primary"
								onClick={() => {
									setSubmitConfirm(false);
									void runAction("submit", onSubmit, "Submitted for approval");
								}}
							>
								<Send className="size-4" />
								Submit for approval
							</button>
						</>
					}
				>
					{missingDays.length === 0 && outOfRangeEntries.length === 0 && touchedApproved.length === 0 ? (
						<p className="text-sm text-muted-foreground">
							Every working day so far has hours, and nothing is outside a task period.
						</p>
					) : (
						<ul className="space-y-2 text-sm">
							{missingDays.length > 0 && (
								<li className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
									<AlertTriangle className="mt-0.5 size-4 shrink-0" />
									<span>
										{missingDays.length} working {missingDays.length === 1 ? "day has" : "days have"} no
										hours ({missingDays.map((day) => `${MONTH_SHORT[month]} ${day}`).join(", ")}).
									</span>
								</li>
							)}
							{outOfRangeEntries.length > 0 && (
								<li className="flex items-start gap-2 text-destructive">
									<AlertTriangle className="mt-0.5 size-4 shrink-0" />
									<span>
										{outOfRangeEntries.length}{" "}
										{outOfRangeEntries.length === 1 ? "entry is" : "entries are"} outside the task period.
									</span>
								</li>
							)}
							{touchedApproved.length > 0 && (
								<li className="flex items-start gap-2 text-muted-foreground">
									<Lock className="mt-0.5 size-4 shrink-0" />
									<span>
										{touchedApproved.length}{" "}
										{touchedApproved.length === 1 ? "approved day" : "approved days"} will be reopened
										for approval.
									</span>
								</li>
							)}
						</ul>
					)}
					{isDirty && (
						<p className="mt-3 text-xs text-muted-foreground">Unsaved changes are included in the submission.</p>
					)}
				</GridDialog>
			)}

			{memoCell !== null && (
				<GridDialog
					title="Note"
					sub={`${memoCell.line.name} — ${memoCell.date}`}
					onClose={() => setMemoCell(null)}
					footer={
						<>
							<button className="btn" onClick={() => setMemoCell(null)}>
								{inputsDisabled ? "Close" : "Cancel"}
							</button>
							{!inputsDisabled && (
								<button className="btn accent" onClick={saveMemo}>
									Save note
								</button>
							)}
						</>
					}
				>
					<textarea
						value={memoDraft}
						onChange={(e) => setMemoDraft(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !inputsDisabled) {
								e.preventDefault();
								saveMemo();
							}
						}}
						rows={4}
						readOnly={inputsDisabled}
						aria-label="Note"
						placeholder="What did you work on that day?"
						className="w-full resize-y rounded-md border border-border bg-background p-2.5 text-[13px] leading-normal text-foreground outline-none focus:ring-2 focus:ring-ring/70"
					/>
				</GridDialog>
			)}
		</div>
	);
}
