import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, UserPlus, X } from "lucide-react";
import {
	ALLOCATION_TYPES,
	RESOURCE_TYPES,
	SHOW_ALLOCATION_DEPARTMENT,
	type AllocationAssignment,
	type AllocationResource,
	type AllocationTask,
	type AllocationType,
	type ResourceType,
} from "@/lib/allocation-data";
import { clampToWindow, outsideWindow, windowMessage, workingDaysBetween } from "@/lib/allocation-holidays";
import { allocationPctFor, peakLoadWith } from "@/lib/allocation-load";
import { fmtDate } from "@/lib/utils";
import SearchDropdown from "../SearchDropdown";
import { getResources, getAllocationBillingItems } from "@/lib/data-api";
import { useProjectDepartmentFetch, useResourceDepartment } from "@/hooks/useProjectDepartmentFetch";

export type AssignmentDraft = Omit<AllocationAssignment, "id"> & { id?: string };

/** Resource type lives on the allocation; new assignments start as Internal. */
function withDefaultResourceType(d: AssignmentDraft): AssignmentDraft {
	return { ...d, resourceType: d.resourceType || "1" };
}

/** Saved estimated work, or the task's working-day duration when none is set (as Schedule Builder starts a line). */
function initialWork(d: AssignmentDraft, task: AllocationTask): number {
	return d.estimatedWorkDays || workingDaysBetween(task.start, task.end);
}

export function AssignmentEditor({
	task,
	draft,
	assignments,
	onClose,
	onSave,
	onDelete,
	readOnly = false,
}: {
	task: AllocationTask;
	draft: AssignmentDraft;
	resources: AllocationResource[];
	assignments: AllocationAssignment[];
	onClose: () => void;
	onSave: (draft: AssignmentDraft) => void | Promise<void>;
	onDelete?: (id: string) => void | Promise<void>;
	/** View only (not the Project Manager): every field is disabled and only Close is offered. */
	readOnly?: boolean;
}) {
	const [form, setForm] = useState<AssignmentDraft>(() => withDefaultResourceType(draft));
	const [includeWeekends, setIncludeWeekends] = useState(false);
	const [workOverride, setWorkOverride] = useState<number | null>(() => initialWork(draft, task));
	const [isSaving, setIsSaving] = useState(false);
	const [isDeleting, setIsDeleting] = useState(false);
	/** Required-field errors stay hidden until the person tries to save. */
	const [attempted, setAttempted] = useState(false);
	// Bumped on a resource type change so the resource/billing pickers remount empty.
	const [resetKey, setResetKey] = useState(0);
	const busy = isSaving || isDeleting;
	const fetchDepartments = useProjectDepartmentFetch(task.projectId);
	const resourceDepartment = useResourceDepartment();

	/** A different resource type means a different person and billing item; everything else stays. */
	const changeResourceType = (resourceType: ResourceType) => {
		setForm((f) => ({ ...f, resourceType, resourceId: "", resourceName: "", billingItem: undefined }));
		setResetKey((k) => k + 1);
	};

	useEffect(() => {
		setForm(withDefaultResourceType(draft));
		setIncludeWeekends(false);
		setWorkOverride(initialWork(draft, task));
		setIsSaving(false);
		setIsDeleting(false);
		setAttempted(false);
	}, [draft, task]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [onClose, busy]);

	const invalidDates = !form.start || !form.end || form.end < form.start;
	// Billing item is only mandatory on billable tasks (nonbillabletask unchecked).
	const billingRequired = !task.isNonBillable;

	/** Working days between start and end (inclusive). Weekends excluded unless included. */
	const autoWorkDays = invalidDates
		? 0
		: workingDaysBetween(form.start, form.end, includeWeekends);
	const estimatedWorkDays = workOverride ?? autoWorkDays;
	const taskDays = workingDaysBetween(task.start, task.end);
	const pct = allocationPctFor({ ...form, estimatedWorkDays }, task);

	/** An assignment can't start before or end after its task. */
	const outside = !invalidDates && outsideWindow(form.start, form.end, task);
	const peak = invalidDates ? null : peakLoadWith(assignments, { ...form, estimatedWorkDays });

	const missingType = !form.resourceType;
	const missingResource = !form.resourceId;
	const missingBilling = billingRequired && !form.billingItem;
	const blocked = invalidDates || outside || missingType || missingResource || missingBilling;

	const field =
		"h-8 w-full rounded-md border border-[var(--grid-strong)] bg-background px-2 text-[12.5px] outline-none focus:border-[var(--accent)]";
	const labelCls = "mb-1 block text-[11.5px] font-medium text-muted-foreground";
	const errorCls = "mt-1 text-[11.5px] text-[var(--red)]";

	async function save() {
		setAttempted(true);
		if (blocked) return;
		setIsSaving(true);
		try {
			await Promise.resolve(onSave({ ...form, estimatedWorkDays }));
		} finally {
			setIsSaving(false);
		}
	}

	return (
		// Clicking the backdrop does not close the editor (avoids losing a half-filled form);
		// use Close / Cancel or Escape.
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
			<div
				role="dialog"
				aria-modal="true"
				aria-label={readOnly ? "Assignment" : form.id ? "Update assignment" : "New assignment"}
				className="flex max-h-[calc(100vh-2rem)] w-full max-w-[440px] flex-col rounded-lg border border-[var(--grid-strong)] bg-card shadow-[var(--shadow-lg)]"
			>
				<header className="flex items-start justify-between gap-3 border-b border-[var(--grid-line)] px-4 py-3">
					<div className="min-w-0">
						<p className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
							<UserPlus className="size-3.5" aria-hidden />
							{readOnly ? "Assignment" : form.id ? "Update assignment" : "New assignment"}
						</p>
						<h2 className="mt-1 truncate text-[15px] font-semibold">{task.name}</h2>
						<p className="truncate text-[11.5px] text-muted-foreground">
							{task.project} · {fmtDate(task.start)} – {fmtDate(task.end)}
						</p>
					</div>
					<button
						type="button"
						onClick={onClose}
						disabled={busy}
						aria-label="Close"
						className="grid size-7 place-items-center rounded-md border border-[var(--grid-strong)] text-muted-foreground hover:text-foreground disabled:opacity-60"
					>
						<X className="size-3.5" />
					</button>
				</header>

				{/* A disabled fieldset disables every field (and the snap button) for view-only users. */}
				<fieldset disabled={readOnly} className="m-0 min-w-0 flex-1 space-y-3.5 overflow-y-auto border-0 px-4 py-4">
					<div className="grid grid-cols-[120px_1fr] gap-3">
						<div>
							<label className={labelCls} htmlFor="ra-resource-type">
								Resource type *
							</label>
							<select
								id="ra-resource-type"
								value={form.resourceType ?? ""}
								onChange={(e) => changeResourceType(e.target.value as ResourceType)}
								className={field}
							>
								<option value="">Select…</option>
								{RESOURCE_TYPES.map((t) => (
									<option key={t.id} value={t.id}>
										{t.name}
									</option>
								))}
							</select>
							{attempted && missingType && <p className={errorCls}>Pick a type.</p>}
						</div>
						<div>
							<span className={labelCls}>Resource *</span>
							<SearchDropdown
								key={`ra-resource-${resetKey}`}
								queryKey={`ra-resource-${task.id}-${form.resourceType || "1"}`}
								size="sm"
								placeholder="Search people…"
								value={form.resourceName || undefined}
								initialFetch={false}
								refetchAllOnOpen={true}
								fetchFn={(q) => getResources(q, form.resourceType || undefined)}
								onSelect={(item) => {
									if (!item) return;
									const resourceId = String(item.id);
									setForm((f) => ({ ...f, resourceId, resourceName: item.name }));
									// An internal resource's own department becomes the default (it can still be changed)
									if (!SHOW_ALLOCATION_DEPARTMENT || (form.resourceType || "1") !== "1") return;
									resourceDepartment(resourceId).then((department) => {
										if (department)
											setForm((f) =>
												f.resourceId === resourceId ? { ...f, department: { id: department.id, name: department.name } } : f,
											);
									});
								}}
							/>
							{attempted && missingResource && <p className={errorCls}>Choose who to assign.</p>}
						</div>
					</div>

					<div>
						<span className={labelCls}>Billing item{billingRequired ? " *" : ""}</span>
						<SearchDropdown
							key={`ra-billing-${resetKey}`}
							queryKey={`ra-billing-${task.projectId ?? task.id}-${form.resourceType || "1"}`}
							size="sm"
							placeholder="Search billing items…"
							value={form.billingItem?.name || undefined}
							initialFetch={false}
							refetchAllOnOpen={true}
							fetchFn={(q) => getAllocationBillingItems(task.projectId ?? "", q, (form.resourceType || "1") === "1")}
							onSelect={(item) =>
								setForm((f) => ({
									...f,
									billingItem: item ? { id: String(item.id), name: item.name } : undefined,
								}))
							}
						/>
						{attempted && missingBilling && (
							<p className={errorCls}>This task is billable, so it needs a billing item.</p>
						)}
					</div>

					{SHOW_ALLOCATION_DEPARTMENT && (
						<div>
							<span className={labelCls}>Department</span>
							<SearchDropdown
								queryKey={`ra-dept-${task.projectId ?? task.id}`}
								size="sm"
								placeholder="Optional: used on this resource's timesheets"
								value={form.department?.name || undefined}
								initialFetch={false}
								refetchAllOnOpen={true}
								fetchFn={fetchDepartments}
								onSelect={(item) =>
									setForm((f) => ({ ...f, department: item ? { id: String(item.id), name: item.name } : null }))
								}
							/>
						</div>
					)}

					<div className="grid grid-cols-2 gap-3">
						<div>
							<label className={labelCls} htmlFor="ra-start">
								Start
							</label>
							<input
								id="ra-start"
								type="date"
								value={form.start}
								min={task.start || undefined}
								max={task.end || undefined}
								onChange={(e) => setForm((f) => ({ ...f, start: e.target.value }))}
								className={field}
							/>
						</div>
						<div>
							<label className={labelCls} htmlFor="ra-end">
								End
							</label>
							<input
								id="ra-end"
								type="date"
								value={form.end}
								min={form.start || task.start || undefined}
								max={task.end || undefined}
								onChange={(e) => setForm((f) => ({ ...f, end: e.target.value }))}
								className={field}
							/>
						</div>
					</div>

					{invalidDates && (
						<p className="rounded-md bg-[var(--red-soft)] px-2.5 py-2 text-[11.5px] text-[var(--red)]">
							End date must be on or after the start date.
						</p>
					)}

					{outside && (
						<div className="space-y-2 rounded-md bg-[var(--red-soft)] px-2.5 py-2 text-[11.5px] text-[var(--red)]">
							<p>{windowMessage(task, fmtDate)}</p>
							<button
								type="button"
								onClick={() => setForm((f) => ({ ...f, ...clampToWindow(f.start, f.end, task) }))}
								className="h-7 rounded-md border border-current px-2 text-[11.5px] font-semibold"
							>
								Snap to task dates
							</button>
						</div>
					)}

					<div className="grid grid-cols-2 gap-3">
						<div>
							<label className={labelCls} htmlFor="ra-work">
								Estimated work (days)
							</label>
							<input
								id="ra-work"
								type="number"
								min={0}
								step={0.5}
								value={estimatedWorkDays}
								onChange={(e) => {
									const v = e.target.value;
									setWorkOverride(v === "" ? null : Math.max(0, Number(v)));
								}}
								className={field}
							/>
						</div>
						<div>
							<label className={labelCls} htmlFor="ra-type">
								Allocation type
							</label>
							<select
								id="ra-type"
								value={form.allocationType ?? "1"}
								onChange={(e) => setForm((f) => ({ ...f, allocationType: e.target.value as AllocationType }))}
								className={field}
							>
								{ALLOCATION_TYPES.map((t) => (
									<option key={t.id} value={t.id}>
										{t.name}
									</option>
								))}
							</select>
						</div>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--bg-subtle)] px-2.5 py-2 text-[12px]">
						<span>
							<span className="text-muted-foreground">Allocation </span>
							<strong className="tabular-nums">{pct}%</strong>
							<span className="text-muted-foreground">
								{" "}
								of the task's {taskDays} working day{taskDays === 1 ? "" : "s"}
							</span>
						</span>
						<label className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
							<input
								type="checkbox"
								checked={includeWeekends}
								onChange={(e) => {
									setIncludeWeekends(e.target.checked);
									setWorkOverride(null);
								}}
							/>
							Include non-working days
						</label>
					</div>

					{peak && peak.pct > 100 && (
						<p className="flex items-start gap-2 rounded-md bg-[var(--amber-soft)] px-2.5 py-2 text-[11.5px] text-[var(--amber)]">
							<AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
							<span>
								{form.resourceName || "This person"} would be at {peak.pct}% in the week of {peak.week} across
								the projects on this board.
							</span>
						</p>
					)}

					<div>
						<label className={labelCls} htmlFor="ra-note">
							Note (optional)
						</label>
						<input
							id="ra-note"
							value={form.note ?? ""}
							onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
							className={field}
							placeholder="e.g. Shared with support rota"
						/>
					</div>
				</fieldset>

				<footer className="flex items-center justify-end gap-2 border-t border-[var(--grid-line)] px-4 py-3">
					{!readOnly && form.id && onDelete && (
						<button
							type="button"
							disabled={busy}
							onClick={async () => {
								if (!form.id) return;
								setIsDeleting(true);
								try {
									await Promise.resolve(onDelete(form.id));
								} finally {
									setIsDeleting(false);
								}
							}}
							className="mr-auto flex h-8 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium text-[var(--red)] hover:bg-[var(--red-soft)] disabled:opacity-60"
						>
							{isDeleting && <Loader2 className="size-3.5 animate-spin" />}
							{isDeleting ? "Removing…" : "Remove"}
						</button>
					)}
					<button
						type="button"
						onClick={onClose}
						disabled={busy}
						className="h-8 rounded-md border border-[var(--grid-strong)] px-3 text-[12.5px] font-medium hover:bg-[var(--bg-hover)] disabled:opacity-60"
					>
						{readOnly ? "Close" : "Cancel"}
					</button>
					{!readOnly && (
						<button
							type="button"
							disabled={busy || (attempted && blocked)}
							onClick={save}
							className="flex h-8 items-center gap-1.5 rounded-md bg-[var(--primary)] px-3 text-[12.5px] font-semibold text-[var(--primary-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
						>
							{isSaving && <Loader2 className="size-3.5 animate-spin" />}
							{isSaving ? "Saving…" : form.id ? "Save changes" : "Assign resource"}
						</button>
					)}
				</footer>
			</div>
		</div>
	);
}
