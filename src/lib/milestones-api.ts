import { Milestone } from "@/components/MilestonesList";

/**
 * Milestone payload returned by the NetSuite search API.
 * Nested ref objects are used for project, status and priority.
 */
export type MilestoneApiRef = { id?: string | null; name?: string | null };

export type MilestoneApiItem = {
  id: string;
  name: string;
  project: MilestoneApiRef;
  status: MilestoneApiRef;
  priority: MilestoneApiRef;
  dueDate: string; // "MMM d yyyy" or "YYYY-MM-DD"
  milestone: true;
  summary: false;
};

export type MilestoneApiResponse = { statusCode: number; data: MilestoneApiItem[] };

/** "MMM d yyyy" -> "YYYY-MM-DD" */
export function milestoneApiDateToIso(date: string): string {
  if (!date) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return "";
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, "0");
  const d = String(parsed.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const STATUS_MAP: Record<string, Milestone["status"]> = {
  NOTSTART: "Not Started",
  PROGRESS: "In Progress",
  COMPLETE: "Completed",
};

const PRIORITY_MAP: Record<string, NonNullable<Milestone["priority"]>> = {
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

function mapStatus(ref: MilestoneApiRef): Milestone["status"] {
  const byId = STATUS_MAP[(ref.id ?? "").toUpperCase()];
  if (byId) return byId;
  const name = (ref.name ?? "").toLowerCase();
  if (name.includes("complete")) return "Completed";
  if (name.includes("progress")) return "In Progress";
  return "Not Started";
}

function mapPriority(ref: MilestoneApiRef): NonNullable<Milestone["priority"]> {
  const byId = PRIORITY_MAP[(ref.id ?? "").toUpperCase()];
  if (byId) return byId;
  const name = (ref.name ?? "").toLowerCase();
  if (name.startsWith("h")) return "High";
  if (name.startsWith("l")) return "Low";
  if (name.startsWith("m")) return "Medium";
  return "Medium";
}


/** Convert the milestone API payload into the UI Task shape. */
export function mapMilestoneApiItems(data: MilestoneApiItem[]): Milestone[] {
  return data.map((m) => ({
    id: String(m.id),
    projectId: m.project?.id ?? "",
    projectName: m.project?.name ?? "—",
    name: (m.name ?? "").trim(),
    status: mapStatus(m.status),
    priority: mapPriority(m.priority),
    dueDate: milestoneApiDateToIso(m.dueDate),
    estHours: 0,
    assignees: [],
    milestone: true,
    summary: false,
  }));
}
