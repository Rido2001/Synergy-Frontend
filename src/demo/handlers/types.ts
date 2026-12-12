// Shared shapes for the demo's backend handlers: one function per Suitelet action.
import type { Session } from "../world";

/** The Suitelet envelope: statusCode 200 = success, anything else shows `message` in the UI. */
export interface Envelope {
  statusCode: number;
  data?: unknown;
  message?: string;
  totalCount?: number;
  summary?: unknown;
  ref?: string;
  id?: string;
  [extra: string]: unknown;
}

export interface Req {
  action: string;
  /** Query-string parameters (GET) — always strings. */
  params: Record<string, string>;
  /** Parsed JSON body (POST writes); {} for reads. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  session: Session;
}

export type Handler = (req: Req) => Envelope;
export type HandlerMap = Record<string, Handler>;

export const ok = (data: unknown, extra: Partial<Envelope> = {}): Envelope => ({ statusCode: 200, data, ...extra });
export const fail = (message: string, statusCode = 400): Envelope => ({ statusCode, message });

/** Case-insensitive "contains" over any of the fields; an empty query matches everything. */
export function matches(q: string | undefined, ...fields: (string | undefined | null)[]): boolean {
  if (!q) return true;
  const needle = q.trim().toLowerCase();
  return fields.some((f) => (f ?? "").toLowerCase().includes(needle));
}

/** Page through rows with the `page` (1-based) and `pageSize` params; returns the slice + total. */
export function paginate<T>(rows: T[], params: Record<string, string>, defaultSize = 20): { rows: T[]; totalCount: number } {
  const page = Math.max(1, Number(params.page) || 1);
  const size = Math.max(1, Number(params.pageSize) || defaultSize);
  return { rows: rows.slice((page - 1) * size, page * size), totalCount: rows.length };
}

export const truthy = (v: unknown) => v === true || v === "T" || v === "true" || v === "1";
