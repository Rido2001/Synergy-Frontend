import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { PPMData } from "@/lib/ppm-data";
import { NamedRef } from "./data-api";
import { DropdownItem } from "@/components/SearchDropdown";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Reads the API bridge span injected by the NetSuite Suitelet (see index.html's AUTH_API_URL/DATA_API_URL comments). */
export function getDataAPIurl(): string {
  return document.getElementById("itbs-data-api-url")?.textContent?.trim() ?? "";
}

export function getAuthAPIurl(): string {
  return document.getElementById("itbs-auth-api-url")?.textContent?.trim() ?? "";
}

export const formatCurrency = (n: number, c = "SAR") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: c, currencyDisplay: "narrowSymbol", minimumFractionDigits: 2 }).format(n);

export const formatNumber = (n: number) => new Intl.NumberFormat("en-US", { style: "decimal" }).format(n);

export const formatAmount = (n: number) => new Intl.NumberFormat("en-US", { style: "decimal", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

// ============ Design-layer helpers (ported from the design's lib/utils) ============

/**
 * Reads the live Suitelet URL from the injected span (see index.html).
 * Returns "" outside NetSuite (fixtures-only build), so callers can no-op.
 */
export function getAPIurl(kind: "data" | "auth" = "data"): string {
  const id = kind === "auth" ? "itbs-auth-api-url" : "itbs-data-api-url";
  const el = typeof document !== "undefined" ? document.getElementById(id) : null;
  const raw = el?.textContent?.trim() ?? "";
  if (!raw || raw.includes("API_URL")) return "";
  return raw;
}

// ---- Formatting ----
export function fmtMoney(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  // Thresholds at the rounding points, so 999,600 reads 1.00M (not 1000k) and 999.6 reads 1k
  const s = a >= 999_500 ? `${(a / 1_000_000).toFixed(2)}M` : a >= 999.5 ? `${(a / 1_000).toFixed(0)}k` : a.toFixed(0);
  // No "-0" for small negatives that round to zero
  return v < 0 && /[1-9]/.test(s) ? `-${s}` : s;
}

export function fmtMoneyFull(v: number | null | undefined): string {
  if (v == null) return "—";
  return v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

export function fmtDate(s: string | null | undefined): string {
  if (!s) return "—";
  const d = new Date(s);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function fmtDateShort(s: string | null | undefined): string {
  if (!s) return "—";
  const d = new Date(s);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** "YYYY-MM-DD" as a local date (new Date() reads it as UTC midnight); other strings as given. */
function localDate(s: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
}

export function relativeDate(s: string | null | undefined): string {
  if (!s) return "—";
  // Whole calendar days between the date and today (local midnights), so a task due today reads
  // "Today" all day
  const d = localDate(s);
  d.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return diff < 0 ? `${-diff}d ago` : `in ${diff}d`;
}

export function pct(n: number, max = 100): string {
  return `${Math.round((n / max) * 100)}%`;
}

/** A task/milestone is overdue if its end date is before today and it isn't Completed (due today isn't overdue). */
export function isOverdue(endDate: string | null | undefined, statusName: string | null | undefined): boolean {
  if (!endDate) return false;
  // Date-only ISO strings parse as UTC midnight; read them as a local date instead.
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(endDate) ? `${endDate}T00:00:00` : endDate);
  if (Number.isNaN(d.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return d.getTime() < today.getTime() && statusName !== "Completed";
}

// ---- Fixture lookups ----
export function projectById(id: string) {
  return PPMData.projects.find((p) => p.id === id);
}
export function personById(id: string) {
  return PPMData.people.find((p) => p.id === id);
}
export function subById(id: string) {
  return PPMData.subsidiaries.find((s) => s.id === id);
}

export function staticFetch(list: NamedRef[]) {
  return (q: string): Promise<DropdownItem[]> => {
    const term = q.trim().toLowerCase();
    const items = term ? list.filter((i) => i.name.toLowerCase().includes(term)) : list;
    return Promise.resolve(items.map((i) => ({ id: i.id, name: i.name })));
  };
}

export const TASK_STATUSES: NamedRef[] = [
  { id: "NOTSTART", name: "Not Started" },
  { id: "PROGRESS", name: "In Progress" },
  { id: "COMPLETE", name: "Completed" },
];

export const CONSTRAINT_TYPES: NamedRef[] = [
  { id: "FIXEDSTART", name: "Fixed Start" },
  { id: "ASAP", name: "As Soon As Possible" },
];

export const TASK_PRIORITIES: NamedRef[] = [
  { id: "HIGH", name: "High" },
  { id: "MEDIUM", name: "Medium" },
  { id: "LOW", name: "Low" },
];

/** Human-readable file size (B / KB / MB). */
export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}
