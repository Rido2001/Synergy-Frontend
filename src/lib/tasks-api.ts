import { Task } from "@/components/TasksList";


export type TaskApiRef = { id?: string | null; name?: string | null };

export type TaskApiResource = {
  employee?: TaskApiRef;
  description?: string;
  unitCost?: number;
  estimatedWork?: number;
  cost?: number;
  startDate?: string;
  endDate?: string;
  assignedToMe?: boolean;
};

export type TaskApiItem = {
  id: string;
  /** NetSuite record type — "projecttask" or "task" (CRM task). */
  recordType?: string;
  parent?: TaskApiRef;
  name: string;
  notes?: string;
  startDate: string; // "MMM d yyyy" or "YYYY-MM-DD"
  endDate: string;
  totalDays: number;
  isSummaryTask?: boolean;
  isMilestones?: boolean;
  status: TaskApiRef;
  priority: TaskApiRef;
  project: TaskApiRef;
  constraintType?: TaskApiRef;
  percentageWorkComplete?: string | null;
  assignees?: TaskApiResource[];
};

export type TaskApiResponse = { statusCode: number; data: TaskApiItem[] };

/** "MMM d yyyy" -> "YYYY-MM-DD" */
export function taskApiDateToIso(date: string): string {
  if (!date) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return "";
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, "0");
  const d = String(parsed.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const STATUS_MAP: Record<string, Task["status"]> = {
  NOTSTART: "Not Started",
  PROGRESS: "In Progress",
  COMPLETE: "Completed",
};

const PRIORITY_MAP: Record<string, NonNullable<Task["priority"]>> = {
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

function mapStatus(ref: TaskApiRef | undefined): Task["status"] {
  const byId = STATUS_MAP[(ref?.id ?? "").toUpperCase()];
  if (byId) return byId;
  const name = (ref?.name ?? "").toLowerCase();
  if (name.includes("complete")) return "Completed";
  if (name.includes("progress")) return "In Progress";
  return "Not Started";
}

function mapPriority(ref: TaskApiRef | undefined): NonNullable<Task["priority"]> {
  const byId = PRIORITY_MAP[(ref?.id ?? "").toUpperCase()];
  if (byId) return byId;
  const name = (ref?.name ?? "").toLowerCase();
  if (name.startsWith("h")) return "High";
  if (name.startsWith("l")) return "Low";
  return "Medium";
}

/** Parse NetSuite's "58.0%" percent string into a clamped 0–100 number, or undefined when absent. */
function pctFromString(raw?: string | null): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : undefined;
}

/** Convert the task API payload into the UI Task shape. */
export function mapTaskApiItems(data: TaskApiItem[]): Task[] {
  return data.map((t) => {
    const resources = t.assignees ?? [];
    const assignees = resources
      .map((r) => (r.employee?.name ?? "").trim())
      .filter(Boolean);
    return {
      id: String(t.id),
      name: (t.name ?? "").trim(),
      projectId: t.project?.id ?? "",
      projectName: t.project?.name ?? "—",
      status: mapStatus(t.status),
      priority: mapPriority(t.priority),
      startDate: taskApiDateToIso(t.startDate),
      dueDate: taskApiDateToIso(t.endDate),
      estHours: Math.max(0, Number(t.totalDays) || 0) * 8,
      assignees,
      mine: resources.some((r) => r.assignedToMe),
      ...(pctFromString(t.percentageWorkComplete) != null
        ? { percentComplete: pctFromString(t.percentageWorkComplete) }
        : {}),
      ...(t.recordType ? { recordType: t.recordType } : {}),
      ...(t.parent?.id ? { parentId: String(t.parent.id) } : {}),
      ...(t.isSummaryTask ? { summary: true } : {}),
      ...(t.isMilestones ? { milestone: true } : {}),
    };
  });
}
