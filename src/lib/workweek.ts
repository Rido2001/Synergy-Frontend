/**
 * Working-day calendar from NetSuite's default work calendar (GET_WORK_CALENDAR),
 * loaded once after sign-in (see WorkCalendarGate in App.tsx) via setWorkCalendar.
 *
 * Weekend days are ISO numbered (1 = Monday … 7 = Sunday). Until the calendar
 * loads — or if it fails — we fall back to Friday + Saturday with no holidays.
 */
import type { WorkCalendar } from "@/lib/data-api";

const FALLBACK: number[] = [5, 6];
const ISO_DAY: Record<string, number> = {
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  sunday: 7,
};

let weekend: number[] = FALLBACK;
let holidays = new Map<string, string>();

/** Apply the NetSuite work calendar: weekly non-working days plus dated holidays. */
export function setWorkCalendar(cal: WorkCalendar): void {
  weekend = cal.nonWorkingDay
    .map((d) => ISO_DAY[d.toLowerCase()])
    .filter(Boolean)
    .sort((a, b) => a - b);
  holidays = new Map(cal.holidays.map((h) => [h.date, h.description]));
}

/** Weekly non-working days, ISO numbered (1 = Mon … 7 = Sun). */
export function weekendDays(): number[] {
  return weekend;
}

/** True when a JS day index (0 = Sun … 6 = Sat) is a weekly non-working day. */
export function isWeekendDay(jsDay: number): boolean {
  const isoDay = jsDay === 0 ? 7 : jsDay;
  return weekendDays().includes(isoDay);
}

/** Holiday description for an ISO date (yyyy-mm-dd), or undefined when it isn't a holiday. */
export function holidayName(iso: string): string | undefined {
  return holidays.get(iso);
}

/** True when the ISO date (yyyy-mm-dd) is a weekend day or a holiday. */
export function isNonWorkingDay(iso: string): boolean {
  if (!iso) return false;
  return holidays.has(iso) || isWeekendDay(new Date(iso + "T00:00:00Z").getUTCDay());
}

/** Human label for the current weekend, e.g. "Fri, Sat". */
export function weekendLabel(): string {
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return weekendDays()
    .map((d) => names[d - 1] ?? "")
    .filter(Boolean)
    .join(", ");
}

// ---- Work-week maths (heatmaps, expected hours) ----

const DAY_MS = 86400000;

function parseIso(iso: string): Date {
  return new Date(iso + "T00:00:00Z");
}

function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** JS day (0 = Sun … 6 = Sat) the work week starts on: the day after the last weekly
 *  non-working day (Fri + Sat → Sunday). Monday when the calendar has no weekend. */
export function weekStartDay(): number {
  const days = weekendDays();
  if (!days.length) return 1;
  return ((days[days.length - 1] % 7) + 1) % 7; // ISO day after the last weekend day, as a JS day
}

/** ISO date (yyyy-mm-dd) of the work-week start on or before `iso`. */
export function startOfWorkWeek(iso: string): string {
  const d = parseIso(iso);
  const back = (d.getUTCDay() - weekStartDay() + 7) % 7;
  return toIso(new Date(d.getTime() - back * DAY_MS));
}

/** Working days (ISO dates) from `fromIso` to `toIso` inclusive, per the work calendar. */
export function workingDaysBetween(fromIso: string, toIso_: string): string[] {
  const out: string[] = [];
  const end = parseIso(toIso_).getTime();
  for (let t = parseIso(fromIso).getTime(); t <= end; t += DAY_MS) {
    const iso = toIso(new Date(t));
    if (!isNonWorkingDay(iso)) out.push(iso);
  }
  return out;
}

/** Working days from `fromIso` to `toIso` while employed: clipped to the hire and release dates
 *  (`YYYY-MM-DD`; empty or missing = no limit). Mirrors workweek.js `employedDays`. */
export function employedDays(fromIso: string, toIso_: string, hireIso?: string, releaseIso?: string): number {
  const from = hireIso && hireIso > fromIso ? hireIso : fromIso;
  const to = releaseIso && releaseIso < toIso_ ? releaseIso : toIso_;
  return from <= to ? workingDaysBetween(from, to).length : 0;
}

/** Working days in a calendar month (`month` is 1–12). */
export function workingDaysInMonth(year: number, month: number): number {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return workingDaysBetween(`${year}-${mm}-01`, `${year}-${mm}-${String(last).padStart(2, "0")}`).length;
}
