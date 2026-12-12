// Demo mode only (frontend/demo.html, used for the user manual's screenshots). Never imported by main.tsx.
// The demo world and the app share one "now": Wed 18 Nov 2026, 09:30 local time.

export const DEMO_TODAY = new Date(2026, 10, 18, 9, 30, 0);
export const TODAY = "2026-11-18";

/** Anchor the app's clock on DEMO_TODAY. Time still ticks forward from there. */
export function installDemoClock(): void {
  const RealDate = Date;
  const offset = DEMO_TODAY.getTime() - RealDate.now();
  class DemoDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(RealDate.now() + offset);
      // @ts-expect-error forwarding the native constructor's overloads unchanged
      else super(...args);
    }
    static now(): number {
      return RealDate.now() + offset;
    }
  }
  globalThis.Date = DemoDate as DateConstructor;
}

// ---- Dates (all ISO yyyy-mm-dd, local) ----

const pad = (n: number) => String(n).padStart(2, "0");

export function iso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parse(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(isoDate: string, n: number): string {
  const d = parse(isoDate);
  d.setDate(d.getDate() + n);
  return iso(d);
}

export function addMonths(isoDate: string, n: number): string {
  const d = parse(isoDate);
  d.setMonth(d.getMonth() + n);
  return iso(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);
}

export const minIso = (a: string, b: string) => (a < b ? a : b);
export const maxIso = (a: string, b: string) => (a > b ? a : b);

/** "2026-11" for a date. */
export const monthKey = (isoDate: string) => isoDate.slice(0, 7);

/** Every month key from `from` to `to` inclusive ("2026-01" … "2026-11"). */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endY = Number(to.slice(0, 4));
  const endM = Number(to.slice(5, 7));
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${pad(m)}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export const firstOfMonth = (mk: string) => `${mk}-01`;
export function lastOfMonth(mk: string): string {
  const [y, m] = mk.split("-").map(Number);
  return iso(new Date(y, m, 0));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "Nov 17 2026" — the format NetSuite date columns come back in for task lists and milestones. */
export function fmtMdy(isoDate: string): string {
  if (!isoDate) return "";
  const d = parse(isoDate);
  return `${MONTHS[d.getMonth()]} ${pad(d.getDate())} ${d.getFullYear()}`;
}

/** "17/11/2026" — the user's NetSuite date preference (GET_PROJECT_SCHEDULES, project header dates). */
export function fmtDmy(isoDate: string): string {
  if (!isoDate) return "";
  return `${isoDate.slice(8, 10)}/${isoDate.slice(5, 7)}/${isoDate.slice(0, 4)}`;
}

// ---- Work calendar (Versos works Sunday–Thursday) ----

export const WORKING_DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday"];
export const NON_WORKING_DAY_NAMES = ["friday", "saturday"];
export const HOLIDAYS = [
  { date: "2025-12-25", description: "Company Day" },
  { date: "2026-02-22", description: "Founding Day" },
  { date: "2026-03-19", description: "Eid al-Fitr" },
  { date: "2026-03-22", description: "Eid al-Fitr" },
  { date: "2026-05-26", description: "Eid al-Adha" },
  { date: "2026-05-27", description: "Eid al-Adha" },
  { date: "2026-05-28", description: "Eid al-Adha" },
  { date: "2026-09-23", description: "National Day" },
  { date: "2027-02-22", description: "Founding Day" },
];
const HOLIDAY_SET = new Set(HOLIDAYS.map((h) => h.date));

export function isWorkingDay(isoDate: string): boolean {
  const dow = parse(isoDate).getDay(); // 0 Sunday … 6 Saturday
  return dow <= 4 && !HOLIDAY_SET.has(isoDate);
}

/** Working days from `from` to `to`, both inclusive. */
export function workingDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkingDay(d)) out.push(d);
  return out;
}

export const countWorkingDays = (from: string, to: string) => (from > to ? 0 : workingDays(from, to).length);

/** The date `n` working days after `from` (n = 0 → `from` itself, moved to a working day). */
export function addWorkingDays(from: string, n: number): string {
  let d = from;
  while (!isWorkingDay(d)) d = addDays(d, 1);
  let left = n;
  while (left > 0) {
    d = addDays(d, 1);
    if (isWorkingDay(d)) left -= 1;
  }
  return d;
}
