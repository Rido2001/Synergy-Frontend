import type { TagColor } from "@/components/data-display/Tag";

// Best-effort color hints for common NetSuite job statuses - falls back to
// "slate" for anything not listed, so an unrecognized status still renders fine.
export const STATUS_COLOR: Record<string, TagColor> = {
  "In Progress": "blue",
  "Not Started": "slate",
  "On Hold": "amber",
  "Pending Approval": "amber",
  Approved: "green",
  "Approved by Accounting": "green",
  "Fully Billed": "green",
  "Paid In Full": "green",
  Suspended: "red",
  Closed: "amber",
  "Pending PMO Approval - Closure": "amber",
  "PMO Rejected": "red",
  "Pending PMO Approval - Conditional Closure": "amber",
  "Conditionally Closed": "pink",
  // Purchase requests (Completed once a PO has been created)
  Pending: "amber",
  Completed: "green",
  // Sales-order billing splits: an invoice request has been raised, not yet invoiced
  Requested: "blue",
};
