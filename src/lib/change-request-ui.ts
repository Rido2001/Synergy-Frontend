// Shared UI helpers for the Change Request register/drawer.

/** CR approval status NAME -> NetSuite internal id (mirrors backend helpers.APPROVAL_STATUS). */
export const CR_APPROVAL_STATUS: Record<string, number> = {
  "Pending Approval": 1,
  Approved: 2,
  Rejected: 3,
};

/** Map a CR approval status text to a Tag color. */
export function crStatusTone(status: string): string {
  const s = (status || "").toLowerCase();
  if (s.includes("approve")) return "green"; // "Approved"
  if (s.includes("reject")) return "red"; // "Rejected"
  if (s.includes("pending")) return "amber"; // "Pending Approval"
  return "slate";
}

/** Truncate free text for a table cell. */
export function crSnippet(text: string, len = 48): string {
  if (!text) return "—";
  return text.length > len ? `${text.slice(0, len).trim()}…` : text;
}
