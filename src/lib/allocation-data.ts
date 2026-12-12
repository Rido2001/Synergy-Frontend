// Data contract + mock fixtures for the Resource Allocation Gantt.
// Self-contained mock data (like the other design-layer routes) so the board
// can be exercised without the NetSuite backend.

export type AllocationPriority = "High" | "Medium" | "Low";

export type AllocationStatus = "Planned" | "In progress" | "At risk" | "Done";

export type AllocationTask = {
  id: string;
  name: string;
  project: string;
  /** Project internal id (needed by endpoints like GET_ALLOCATION_BILLING_ITEM). */
  projectId?: string;
  status: AllocationStatus;
  priority: AllocationPriority;
  /** ISO date (yyyy-mm-dd). */
  start: string;
  /** ISO date (yyyy-mm-dd), inclusive. */
  end: string;
  /** Native nonbillabletask on the project task; billing item is only required when false. */
  isNonBillable?: boolean;
};

export type AllocationResource = {
  id: string;
  name: string;
  role: string;
};

/** NetSuite resource allocation type: "1" = Hard, "2" = Soft. */
export type AllocationType = "1" | "2";

export const ALLOCATION_TYPES: { id: AllocationType; name: string }[] = [
  { id: "1", name: "Hard" },
  { id: "2", name: "Soft" },
];

/** NetSuite list customlist PPM Resource Type (custevent_itbs_ppm_resource_type). Ids match helpers.RESOURCE_TYPE
 *  on the backend: Internal resources are employees, External resources are vendors. */
export type ResourceType = "1" | "2";

/** Shows the allocation Department field (custevent_itbs_ppm_allocation_dept) in the Schedule Builder and the
 *  Resource Allocation editor. Hidden for now; saved departments are still loaded and sent back unchanged. */
export const SHOW_ALLOCATION_DEPARTMENT = false;

export const RESOURCE_TYPES: { id: ResourceType; name: string }[] = [
  { id: "1", name: "Internal" },
  { id: "2", name: "External" },
];

export type AllocationAssignment = {
  id: string;
  taskId: string;
  resourceId: string;
  /** Display name filled in by the resource picker; drafts from the board may omit it. */
  resourceName?: string;
  role: string;
  /** ISO date (yyyy-mm-dd). */
  start: string;
  /** ISO date (yyyy-mm-dd), inclusive. */
  end: string;
  /** Hard ("1") or soft ("2") allocation; treated as Hard when absent. */
  allocationType?: AllocationType;
  /** Estimated effort in working days (saved as hours ÷ 8). The allocation % is derived from it
   *  (see allocation-load.allocationPctFor), the same way Schedule Builder does. */
  estimatedWorkDays?: number;
  /** Mandatory billing item chosen in the editor (from GET_ALLOCATION_BILLING_ITEM). */
  billingItem?: { id: string; name: string };
  /** Resource type chosen in the editor; saved on the resource allocation (Internal by default). */
  resourceType?: ResourceType | "";
  note?: string;
  /** Optional department (custevent_itbs_ppm_allocation_dept); the resource's timesheet lines on the task use it. */
  department?: { id: string; name: string } | null;
};

/** Index 0 is used as the fallback default (see AllocationGantt.editorTaskFallback). */
export const ALLOCATION_STATUSES = [
  "Planned",
  "In progress",
  "At risk",
  "Done",
] as const satisfies readonly AllocationStatus[];

export const ALLOCATION_PRIORITIES = [
  "High",
  "Medium",
  "Low",
] as const satisfies readonly AllocationPriority[];

/** Maps a priority to its CSS token stem, consumed as var(--${token}) / var(--${token}-bg). */
export const PRIORITY_TOKEN: Record<AllocationPriority, string> = {
  High: "prio-high",
  Medium: "prio-medium",
  Low: "prio-low",
};

/** Coerce free NetSuite priority text into the board's priority union (default Medium). */
export function toAllocationPriority(text: string | null | undefined): AllocationPriority {
  const t = (text ?? "").trim().toLowerCase();
  if (t === "high") return "High";
  if (t === "low") return "Low";
  return "Medium";
}

/** Coerce free NetSuite status text into the board's status union (default Planned). */
export function toAllocationStatus(text: string | null | undefined): AllocationStatus {
  const t = (text ?? "").trim().toLowerCase();
  if (t.includes("progress")) return "In progress";
  if (t.includes("complete") || t.includes("done")) return "Done";
  if (t.includes("risk")) return "At risk";
  return "Planned";
}
