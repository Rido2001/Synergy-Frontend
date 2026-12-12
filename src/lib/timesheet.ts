/* ============================================================
   Timesheet domain model — section based
   ============================================================ */
import { holidayName, weekendDays as isoWeekendDays } from "@/lib/workweek";

/** A single loggable row (a task, a pre-sales item, a leave type…). */
export type TimesheetLine = {
	id: string;
	name: string;
	/** Small uppercase tag rendered next to the name (e.g. "ADMIN"). */
	badge?: string | null;
	/** Free-form key/value pairs rendered as a sub-label (client, opportunity…). */
	meta?: Record<string, string>;
	/** Active-period start (YYYY-MM-DD). Hours outside [start,end] are flagged. */
	startDate?: string;
	/** Active-period end (YYYY-MM-DD). */
	endDate?: string;
	/** Backend grouping keys for RECORD_TIMESHEETS (project task / opportunity transaction). */
	project?: string;
	transaction?: string;
	/** This resource's allocated/estimated hours on the task (project tasks only).
	 *  The approver detail view shows planned vs actual from this. */
	plannedHours?: number;
	/** This resource's submitted hours on the task across all months (pending + approved). */
	actualHours?: number;
	/** The pending-approval part of `actualHours`. */
	unapprovedHours?: number;
	/** Project tasks only: this resource's allocation type. "1" Hard limits time to [startDate,endDate];
	 *  "2" Soft only blocks dates before startDate (after endDate is just flagged). */
	allocationType?: "1" | "2";
	/** True when time may be logged on dates after today (e.g. administrative time); otherwise
	 *  the line only takes time up to today. Missing counts as false. */
	allowFutureDates?: boolean;
};

/** A reviewer note attached to a timesheet (rejection reason, question…). */
export type TimesheetComment = {
	id: string;
	author: string;
	message: string;
	/** ISO timestamp. */
	project: string;
	status: string;
	createdAt: string;
};

/** A group of lines. When the section is ungrouped, `id` is null and no header row renders. */
export type TimesheetGroup = {
	id: string | null;
	code?: string;
	name?: string;
	meta?: Record<string, string>;
	lines: TimesheetLine[];
};

export type SectionStyle = "neutral" | "accent" | "warning";

export type TimesheetSection = {
	/** Stable machine key: "projects", "presales", "other"… */
	code: string;
	/** Human label shown on the section header row. */
	name: string;
	/** Drives the tint of the section. */
	style?: SectionStyle;
	/** Render group header + subtotal rows. */
	grouped: boolean;
	/** Whether the user may add lines to this section. */
	addable: boolean;
	groups: TimesheetGroup[];
};

export type TimesheetStatus = "draft" | "submitted" | "approved" | "rejected";

/** Flat entry as returned by the API. */
export type TimesheetEntry = {
	lineId: string;
	/** YYYY-MM-DD */
	date: string;
	hours: number;
	/** True when a manager has already approved this day (review/detail view). */
	approved?: boolean;
	/** Free-text note for this line/day cell. */
	memo?: string | null;
};

/** Full API payload. */
export type TimesheetPayload = {
	id: string;
	userId: string;
	year: number;
	/** 0-indexed month. */
	month: number;
	status: TimesheetStatus;
	editable: boolean;
	/** The month was closed by PMO (GET_TASK_FOR_TIMESHEETS). */
	periodClosed?: boolean;
	submittedAt: string | null;
	approvedAt: string | null;
	sections: TimesheetSection[];
	entries: TimesheetEntry[];
	comments?: TimesheetComment[];
	weekendDays?: readonly number[];
	minHoursPerDay?: number;
	maxHoursPerDay?: number;
	serverTotals?: { monthTotal: number };
};

/** entries[`${lineId}:${YYYY-MM-DD}`] = hours */
export type Entries = Record<string, number>;

/** memos[`${lineId}:${YYYY-MM-DD}`] = free-text note for that cell */
export type Memos = Record<string, string>;

/* ---------------- Conversion helpers ---------------- */

export const entriesFromApi = (list: TimesheetEntry[]): Entries => {
	const out: Entries = {};
	for (const e of list) {
		if (e.hours > 0) out[cellKey(e.lineId, e.date)] = e.hours;
	}
	return out;
};

/**
 * Per-cell notes from the returned entries, keyed like `entriesFromApi`.
 * NOTE: this only yields memos once the backend echoes a `memo` on each entry
 * row (GET_TASK_FOR_TIMESHEETS / GET_TIMESHEETS_DETAILS). Until then it is empty
 * and saved notes won't survive a reload — see RECORD_TIMESHEETS backend contract.
 */
export const memosFromApi = (list: TimesheetEntry[]): Memos => {
	const out: Memos = {};
	for (const e of list) {
		const memo = (e.memo ?? "").trim();
		if (memo) out[cellKey(e.lineId, e.date)] = memo;
	}
	return out;
};

/** Cell keys (`lineId:YYYY-MM-DD`) for every entry a manager has already approved. */
export const approvedKeysFromEntries = (list: TimesheetEntry[]): string[] =>
	list.filter((e) => e.approved && e.hours > 0).map((e) => cellKey(e.lineId, e.date));

export const entriesToApi = (entries: Entries): TimesheetEntry[] =>
	Object.entries(entries)
		.filter(([, hours]) => hours > 0)
		.map(([key, hours]) => {
			const idx = key.lastIndexOf(":");
			return { lineId: key.slice(0, idx), date: key.slice(idx + 1), hours };
		});

/** All lines of a section, flattened. */
export const sectionLines = (section: TimesheetSection): TimesheetLine[] =>
	section.groups.flatMap((g) => g.lines);

/** All lines across every section. */
export const allLines = (sections: TimesheetSection[]): TimesheetLine[] =>
	sections.flatMap(sectionLines);

/* ---------------- Date helpers ---------------- */


export const pad = (n: number) => String(n).padStart(2, "0");

export const dateKey = (year: number, month: number, day: number) =>
	`${year}-${pad(month + 1)}-${pad(day)}`;

export const cellKey = (lineId: string, date: string) => `${lineId}:${date}`;

/** Inverse of `cellKey`: split a `lineId:YYYY-MM-DD` key back into an entry. */
export const splitCellKey = (key: string, hours = 0): TimesheetEntry => {
	const idx = key.lastIndexOf(":");
	return { lineId: key.slice(0, idx), date: key.slice(idx + 1), hours };
};

export const daysInMonth = (year: number, month: number) =>
	new Date(year, month + 1, 0).getDate();

/** Weekend days as JS day numbers (0 = Sun … 6 = Sat), sourced from the single
 *  workweek.ts definition (ISO 1–7 → JS 0–6). */
export const getWeekendDaysFromLocale = (): readonly number[] =>
	isoWeekendDays().map((d) => (d === 7 ? 0 : d));

/** True when the date is a weekend day or a work-calendar holiday (`month` is 0-based). */
export const isWeekend = (
	year: number,
	month: number,
	day: number,
	weekendDays: readonly number[] = getWeekendDaysFromLocale(),
) => {
	const d = new Date(year, month, day).getDay();
	const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
	return weekendDays.includes(d) || holidayName(iso) !== undefined;
};

export const MONTH_NAMES = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];

/** Two-letter weekday labels (single letters were ambiguous: S/S, T/T). */
export const WEEKDAY_LETTERS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export const weekdayLetter = (year: number, month: number, day: number) =>
	WEEKDAY_LETTERS[new Date(year, month, day).getDay()];

export const formatHours = (h: number) =>
	h === 0 ? "–" : (Math.round(h * 100) / 100).toFixed(2).replace(/\.00$/, "");

/** Hours as days (8 h = 1 day), formatted like formatHours. */
export const formatDays = (h: number) => formatHours(h / 8);

/** "12 Aug" style short date from a YYYY-MM-DD string. */
const shortDate = (iso: string) => {
	const [y, m, d] = iso.split("-").map(Number);
	if (!y || !m || !d) return iso;
	return `${d} ${MONTH_NAMES[m - 1]?.slice(0, 3) ?? ""}`.trim();
};

/** Human label for a line's active period, or "" when the line has no range. */
export const formatLineRange = (line: TimesheetLine): string => {
	const { startDate, endDate } = line;
	if (!startDate && !endDate) return "";
	if (startDate && endDate) return `${shortDate(startDate)} – ${shortDate(endDate)}`;
	if (startDate) return `From ${shortDate(startDate)}`;
	return `Until ${shortDate(endDate as string)}`;
};

/** True when the date falls in the line's active period (always true if no range). */
export const isDateInLineRange = (line: TimesheetLine, date: string): boolean => {
	const { startDate, endDate } = line;
	if (!startDate && !endDate) return true;
	if (startDate && date < startDate) return false;
	if (endDate && date > endDate) return false;
	return true;
};

/** True when `date` (YYYY-MM-DD) falls before the line's active start date. */
export const isBeforeLineStart = (line: TimesheetLine, date: string): boolean =>
	!!line.startDate && date < line.startDate;

/** Today's date (YYYY-MM-DD) in the user's local time. */
export const todayISO = (): string => {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** True when `date` (YYYY-MM-DD) is after today and the line doesn't allow future dates. */
export const isFutureBlocked = (line: TimesheetLine, date: string): boolean => !line.allowFutureDates && date > todayISO();

/** True when the line may only take time inside its dates: Hard project allocations and presales
 *  (opportunity) task lines. */
export const isLineDateLocked = (line: TimesheetLine): boolean => line.allocationType === "1" || !!line.transaction;

/** True when no time may be logged on `date`: never before the line's start; Hard allocations and
 *  presales lines also not after their end (Soft lines may go past the end, which is only flagged). */
export const isDateBlockedForLine = (line: TimesheetLine, date: string): boolean => {
	if (isFutureBlocked(line, date)) return true;
	if (isLineDateLocked(line)) return !isDateInLineRange(line, date);
	return isBeforeLineStart(line, date);
};

/** Cells whose hours changed between two snapshots (0 = cleared/deleted). */
export const diffEntries = (baseline: Entries, current: Entries): TimesheetEntry[] => {
	const out: TimesheetEntry[] = [];
	const keys = new Set([...Object.keys(baseline), ...Object.keys(current)]);
	for (const key of keys) {
		const before = baseline[key] ?? 0;
		const after = current[key] ?? 0;
		if (before === after) continue;
		const idx = key.lastIndexOf(":");
		out.push({ lineId: key.slice(0, idx), date: key.slice(idx + 1), hours: after });
	}
	return out;
};

/** A changed cell with its full line object attached (sent to the backend). */
export type TimesheetChangedEntry = TimesheetEntry & { line: TimesheetLine };

/** Like diffEntries, but attaches the full line for each changed cell. */
export const diffEntriesWithLines = (
	baseline: Entries,
	current: Entries,
	lineById: Map<string, TimesheetLine>,
): TimesheetChangedEntry[] => {
	const out: TimesheetChangedEntry[] = [];
	const keys = new Set([...Object.keys(baseline), ...Object.keys(current)]);
	for (const key of keys) {
		const before = baseline[key] ?? 0;
		const after = current[key] ?? 0;
		if (before === after) continue;
		const idx = key.lastIndexOf(":");
		const lineId = key.slice(0, idx);
		const date = key.slice(idx + 1);
		out.push({ lineId, date, hours: after, line: lineById.get(lineId) ?? { id: lineId, name: lineId } });
	}
	return out;
};

/** Lines the user added this month, keyed by section code. */
export type AddedLines = Record<string, TimesheetLine[]>;

export type TimesheetDraftRequest = {
	year: number;
	/** 0-indexed month. */
	month: number;
	/** Changed cells since load, each with its full line object. */
	changedEntries: TimesheetChangedEntry[];
	addedLines: AddedLines;
	totalHours: number;
};

export type TimesheetSaveResponse = {
	id: string;
	status: TimesheetPayload["status"];
};

const toRequestBody = (payload: TimesheetDraftRequest) => ({
	year: payload.year,
	month: payload.month,
	addedLines: payload.addedLines,
	changedEntries: payload.changedEntries,
	totalHours: payload.totalHours,
});

export const fetchTimesheet = async (
	year: number,
	month: number,
): Promise<TimesheetPayload> => {
	// TODO: return (await fetch(`${API_BASE}/${year}/${month}`)).json()
	// await delay(200);
	return {
		id: `ts_${year}_${String(month + 1).padStart(2, "0")}`,
		userId: "",
		year,
		month,
		status: "draft",
		editable: true,
		submittedAt: null,
		approvedAt: null,
		sections: [],
		entries: [],
	};
};

export const submitTimesheet = async (
	payload: TimesheetDraftRequest,
): Promise<TimesheetSaveResponse> => {
	const body = toRequestBody(payload);
	// TODO: replace with
	// await fetch(`${API_BASE}/${id}/submit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
	console.info(`[timesheet-api] submit`, body);
	// await delay(400);
	return {
		id: `ts_${payload.year}_${String(payload.month + 1).padStart(2, "0")}`,
		status: "submitted",
	};
};