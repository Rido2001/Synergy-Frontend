// Shared constants + helpers for the Risks and Issues registers.
// Status / severity maps are NAME -> NetSuite custom-list internal id (sent to the CREATE actions).
// Likelihood / impact are a plain 1-5 scale sent as-is.

export const RISK_STATUS: Record<string, number> = {
  Open: 1,
  Monitoring: 2,
  Closed: 3,
  Occured: 4,
};

export const ISSUE_SEVERITY: Record<string, number> = {
  Critical: 1,
  High: 2,
  Medium: 3,
  Low: 4,
};

export const ISSUE_STATUS: Record<string, number> = {
  Open: 1,
  "In Progress": 2,
  Resolved: 3,
  Closed: 4,
};

export const SCALE = [1, 2, 3, 4, 5] as const;

/** NAME -> id map as filter options (`{ id, name }`). */
export function toOptions(map: Record<string, number>): { id: string; name: string }[] {
  return Object.entries(map).map(([name, id]) => ({ id: String(id), name }));
}

/** Risk score band from likelihood x impact (1-25). */
export function scoreBand(score: number): { tone: "green" | "amber" | "red"; label: string } {
  if (score >= 15) return { tone: "red", label: "Critical" };
  if (score >= 8) return { tone: "amber", label: "High" };
  return { tone: "green", label: "Low" };
}

/** Tag colour for a risk status label. */
export function riskStatusTone(status?: string): string {
  switch (status) {
    case "Open":
      return "red";
    case "Monitoring":
      return "amber";
    case "Occured":
    case "Occurred":
      return "blue";
    default:
      return "green"; // Closed / other
  }
}

/** Tag colour for an issue status label. */
export function issueStatusTone(status?: string): string {
  switch (status) {
    case "Open":
      return "red";
    case "In Progress":
      return "amber";
    case "Resolved":
      return "blue";
    default:
      return "green"; // Closed / other
  }
}

/** Tag colour for an issue severity label. */
export function severityTone(severity?: string): string {
  switch (severity) {
    case "Critical":
      return "red";
    case "High":
      return "amber";
    case "Medium":
      return "blue";
    case "Low":
      return "green";
    default:
      return "slate";
  }
}

/** Normalize a backend date value to yyyy-mm-dd for <input type="date">. */
export function toDateInput(value?: string): string {
  if (!value) return "";
  if (!(/^\d{4}-\d{2}-\d{2}$/.test(value))) return value;

  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${day}-${m}-${y}`;
}
