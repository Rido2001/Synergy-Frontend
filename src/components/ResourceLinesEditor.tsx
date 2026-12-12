import { useRef } from "react";
import SearchDropdown from "@/components/SearchDropdown";
import { getResources, getAllocationBillingItems } from "@/lib/data-api";
import { useProjectDepartmentFetch, useResourceDepartment } from "@/hooks/useProjectDepartmentFetch";
import { outsideWindow, type DateWindow } from "@/lib/allocation-holidays";
import { fmtDate } from "@/lib/utils";
import {
  ALLOCATION_TYPES,
  RESOURCE_TYPES,
  SHOW_ALLOCATION_DEPARTMENT,
  type AllocationType,
  type ResourceType,
} from "@/lib/allocation-data";

/** One resource line captured for a schedule row (sent with the schedule payload). */
export type ResourceLine = {
  key: string;
  /** Existing resource allocation this line was loaded from (absent for new lines). */
  allocationId?: string;
  /** custevent_itbs_ppm_resource_type for this allocation; Internal ("1") by default. */
  resourceType: ResourceType;
  resource: { id: string; name: string } | null;
  billingItem: { id: string; name: string } | null;
  /** ISO date (yyyy-mm-dd). */
  startDate: string;
  /** Estimated work in days. */
  estimatedWork: number;
  /** ISO date (yyyy-mm-dd). */
  endDate: string;
  /** Allocation percentage. Not edited: derived on save as estimated work / task duration × 100. */
  allocation: number | null;
  allocationType: AllocationType;
  notes: string;
  /** Optional department (custevent_itbs_ppm_allocation_dept); the resource's timesheet lines use it. */
  department: { id: string; name: string } | null;
};

const lineKey = () => Math.random().toString(36).slice(2, 9);

/** Allocation % of a line: its estimated work as a share of the task's duration (days), 2 dp. */
export function allocationPercent(estimatedWork: number, taskDuration: number): number {
  return taskDuration > 0 ? Math.round((estimatedWork / taskDuration) * 10000) / 100 : 0;
}

/** Earliest allocation start and latest allocation end over the dated lines, or null when none are dated. */
export function allocationSpan(lines: Pick<ResourceLine, "startDate" | "endDate">[] | undefined): { start: string; end: string } | null {
  const dated = (lines ?? []).filter((l) => l.startDate && l.endDate && l.endDate >= l.startDate);
  if (!dated.length) return null;
  return {
    start: dated.map((l) => l.startDate).sort()[0]!,
    end: dated.map((l) => l.endDate).sort()[dated.length - 1]!,
  };
}

/** Validation message for the resource section, or "" when it can be saved. Lines must sit inside the task window. */
export function resourceLinesError(lines: ResourceLine[], billingRequired: boolean, taskWindow?: DateWindow): string {
  if (lines.some((l) => !l.resource)) return "Every resource line needs a resource.";
  if (billingRequired && lines.some((l) => !l.billingItem))
    return "Every resource line needs a billing item (billable task).";
  if (lines.some((l) => !l.startDate || !l.endDate)) return "Every resource line needs a start and end date.";
  if (lines.some((l) => l.endDate < l.startDate)) return "Resource end date can't be before its start date.";
  // Each date on its own, so a start after the task end (or an end before its start) is caught too.
  if (taskWindow && lines.some((l) => outsideWindow(l.startDate, l.startDate, taskWindow) || outsideWindow(l.endDate, l.endDate, taskWindow)))
    return `Resource dates must be within the task (${fmtDate(taskWindow.start)} – ${fmtDate(taskWindow.end)}).`;
  return "";
}

/** Resource lines grid (each with its own resource type) for a single schedule row. Controlled. */
export function ResourceLinesEditor({
  projectId,
  lines,
  defaults,
  taskWindow,
  billingRequired,
  onLinesChange,
}: {
  projectId: string;
  lines: ResourceLine[];
  /** Seed values for a newly added line (the task's own dates/duration). Edits afterwards are independent. */
  defaults: { startDate: string; endDate: string; estimatedWork: number };
  /** The task's dates; line dates can't leave them. */
  taskWindow: DateWindow;
  /** Billing item is mandatory on every line for billable tasks. */
  billingRequired: boolean;
  onLinesChange: (lines: ResourceLine[]) => void;
}) {
  const update = (key: string, p: Partial<ResourceLine>) =>
    onLinesChange(lines.map((l) => (l.key === key ? { ...l, ...p } : l)));

  /** A fresh line with the task's defaults. A new key remounts the row so its dropdowns clear too. */
  const blankLine = (resourceType: ResourceType = "1"): ResourceLine => ({
    key: lineKey(),
    resourceType,
    resource: null,
    billingItem: null,
    startDate: defaults.startDate,
    estimatedWork: defaults.estimatedWork,
    endDate: defaults.endDate,
    allocation: null,
    allocationType: "1",
    notes: "",
    department: null,
  });

  const addLine = () => onLinesChange([...lines, blankLine()]);
  const fetchDepartments = useProjectDepartmentFetch(projectId);
  const resourceDepartment = useResourceDepartment();
  // The lines as last rendered, for updates that land after an await
  const linesRef = useRef(lines);
  linesRef.current = lines;

  /** Picking an internal resource defaults the line's department to theirs (when they have one); it can be changed. */
  const pickResource = (key: string, resource: { id: string; name: string } | null, resourceType: ResourceType) => {
    update(key, { resource });
    if (!SHOW_ALLOCATION_DEPARTMENT || !resource || resourceType !== "1") return;
    resourceDepartment(resource.id).then((department) => {
      if (!department) return;
      onLinesChange(
        linesRef.current.map((l) =>
          l.key === key && l.resource?.id === resource.id ? { ...l, department: { id: department.id, name: department.name } } : l,
        ),
      );
    });
  };

  /** Changing the resource type resets the line (the department isn't tied to the type, so it stays). */
  const changeType = (key: string, resourceType: ResourceType) =>
    onLinesChange(
      lines.map((l) =>
        // Keep the allocation id so a loaded allocation is still updated, not duplicated.
        l.key === key
          ? { ...blankLine(resourceType), department: l.department, ...(l.allocationId ? { allocationId: l.allocationId } : {}) }
          : l,
      ),
    );

  return (
    <div className="notes-block">
      <span className="notes-label">Resources</span>

      <div className="resource-lines">
        <table className="table compact">
          <thead>
            <tr>
              <th style={{ minWidth: 190 }}>Resource type</th>
              <th style={{ minWidth: 200 }}>Resource *</th>
              <th style={{ minWidth: 200 }}>Billing item{billingRequired ? " *" : ""}</th>
              {SHOW_ALLOCATION_DEPARTMENT && <th style={{ minWidth: 190 }}>Department</th>}
              <th style={{ minWidth: 140 }}>Start date</th>
              <th style={{ minWidth: 140 }}>End date</th>
              <th style={{ minWidth: 100 }} className="num">Estimated work (d)</th>
              <th style={{ minWidth: 110 }}>Allocation type</th>
              <th style={{ minWidth: 180 }}>Notes</th>
              <th style={{ width: 40 }} />
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 && (
              <tr>
                <td colSpan={SHOW_ALLOCATION_DEPARTMENT ? 10 : 9} className="muted text-xs">
                  No resources yet.
                </td>
              </tr>
            )}
            {lines.map((l) => (
              <tr key={l.key}>
                <td>
                  {/* Picks this line's Resource list: Internal -> employees, External -> vendors. */}
                  <select
                    className="inp"
                    aria-label="Resource type"
                    value={l.resourceType || "1"}
                    onChange={(e) => changeType(l.key, e.target.value as ResourceType)}
                  >
                    {RESOURCE_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <SearchDropdown
                    queryKey={`sched-resource-${l.key}-${l.resourceType || "1"}`}
                    size="sm"
                    placeholder="Search resource.."
                    value={l.resource?.name || undefined}
                    refetchAllOnOpen
                    fetchFn={(q) => getResources(q, l.resourceType || "1")}
                    error={!l.resource}
                    onSelect={(item) =>
                      pickResource(l.key, item ? { id: String(item.id), name: item.name } : null, l.resourceType || "1")
                    }
                  />
                </td>
                <td>
                  <SearchDropdown
                    queryKey={`sched-billing-${projectId}-${l.key}-${l.resourceType || "1"}`}
                    size="sm"
                    placeholder="Search billing item.."
                    value={l.billingItem?.name || undefined}
                    refetchAllOnOpen
                    fetchFn={(q) => getAllocationBillingItems(projectId, q, (l.resourceType || "1") === "1")}
                    error={billingRequired && !l.billingItem}
                    onSelect={(item) =>
                      update(l.key, {
                        billingItem: item ? { id: String(item.id), name: item.name } : null,
                      })
                    }
                  />
                </td>
                {SHOW_ALLOCATION_DEPARTMENT && (
                  <td>
                    {/* Optional: when set, the resource's timesheet lines on this task use this department */}
                    <SearchDropdown
                      queryKey={`sched-dept-${projectId}`}
                      size="sm"
                      placeholder="Department (optional)"
                      value={l.department?.name || undefined}
                      refetchAllOnOpen
                      fetchFn={fetchDepartments}
                      onSelect={(item) =>
                        update(l.key, {
                          department: item ? { id: String(item.id), name: item.name } : null,
                        })
                      }
                    />
                  </td>
                )}
                <td>
                  <input
                    className="inp"
                    type="date"
                    value={l.startDate}
                    min={taskWindow.start || undefined}
                    max={taskWindow.end || undefined}
                    aria-invalid={!l.startDate || outsideWindow(l.startDate, l.startDate, taskWindow)}
                    onChange={(e) => update(l.key, { startDate: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="inp"
                    type="date"
                    value={l.endDate}
                    min={l.startDate || taskWindow.start || undefined}
                    max={taskWindow.end || undefined}
                    aria-invalid={!l.endDate || l.endDate < l.startDate || outsideWindow(l.endDate, l.endDate, taskWindow)}
                    onChange={(e) => update(l.key, { endDate: e.target.value })}
                  />
                </td>
                <td className="num">
                  <input
                    className="inp num-inp"
                    type="number"
                    min={0}
                    step={0.5}
                    value={l.estimatedWork}
                    onChange={(e) => update(l.key, { estimatedWork: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </td>
                <td>
                  <select
                    className="inp"
                    value={l.allocationType}
                    onChange={(e) =>
                      update(l.key, { allocationType: e.target.value as AllocationType })
                    }
                  >
                    {ALLOCATION_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    className="inp"
                    value={l.notes}
                    onChange={(e) => update(l.key, { notes: e.target.value })}
                  />
                </td>
                <td>
                  <button
                    className="btn ghost sm danger"
                    aria-label="Remove resource line"
                    title="Remove"
                    onClick={() => onLinesChange(lines.filter((x) => x.key !== l.key))}
                  >
                    🗑
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <button className="btn sm" onClick={addLine}>
          ＋ Add resource
        </button>
      </div>
    </div>
  );
}
