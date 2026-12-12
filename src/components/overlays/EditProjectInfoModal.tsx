import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { Icon } from "@/components/ui-kit";
import SearchDropdown from "@/components/SearchDropdown";
import {
	getEmployees,
	getProjectClassifications,
	updateProjectInformation,
	type NamedRef,
	type ProjectRow,
} from "@/lib/data-api";

const blank = (): NamedRef => ({ id: "", name: "" });
const ref = (r?: NamedRef | null): NamedRef => (r?.id ? { id: r.id, name: r.name } : blank());

/** PMO-only edit of a project's header: managers, customer, classification, start and projected
 *  end date (departments come from the sales orders), and the corrective action shown on the
 *  over-budget list. Only fields that changed are sent to UPDATE_PROJECT_RECORDS. */
export function EditProjectInfoModal({
	open,
	onClose,
	project,
}: {
	open: boolean;
	onClose: () => void;
	project: ProjectRow;
}) {
	const qc = useQueryClient();
	const subsidiaryId = project.subsidiary?.id ?? "";
	const initialStart = project.startDateIso ?? "";
	const initialEnd = project.projectedEndDateIso ?? "";
	const initialAction = project.correctiveAction ?? "";

	const [pm, setPm] = useState<NamedRef>(ref(project.projectManager));
	const [am, setAm] = useState<NamedRef>(ref(project.accountManager));
	const [customer, setCustomer] = useState<NamedRef>(ref(project.customer));
	const [classification, setClassification] = useState(project.projectClassification?.id ?? "");
	const [start, setStart] = useState(initialStart);
	const [end, setEnd] = useState(initialEnd);
	const [action, setAction] = useState(initialAction);

	// Reset to the project's current values each time the modal (re)opens.
	useEffect(() => {
		if (open) {
			setPm(ref(project.projectManager));
			setAm(ref(project.accountManager));
			setCustomer(ref(project.customer));
			setClassification(project.projectClassification?.id ?? "");
			setStart(initialStart);
			setEnd(initialEnd);
			setAction(initialAction);
		}
	}, [open, project.projectManager, project.projectClassification, initialStart, initialEnd, initialAction]);

	// Only send what changed.
	const changes = {
		projectManager: pm.id && pm.id !== (project.projectManager?.id ?? "") ? pm.id : undefined,
		projectClassification:
			classification && classification !== (project.projectClassification?.id ?? "") ? classification : undefined,
		startDate: start && start !== initialStart ? start : undefined,
		endDate: end && end !== initialEnd ? end : undefined,
		// '' clears it, so compare rather than test for a value
		correctiveAction: action.trim() !== initialAction.trim() ? action.trim() : undefined,
	};

	const classificationsQ = useQuery({
		queryKey: ["project-classifications"],
		queryFn: () => getProjectClassifications(),
		enabled: open,
	});

	const mutation = useMutation({
		mutationFn: () => updateProjectInformation({ id: project.id, ...changes }),
		onSuccess: (res) => {
			qc.invalidateQueries({ queryKey: ["project"] });
			toast.success("Project information updated", res.ref || undefined);
			onClose();
		},
		onError: (err) => {
			toast.error("Couldn't update project information", err instanceof Error ? err.message : "Please try again.");
		},
	});

	if (!open) return null;

	const dateErr = start && end && end < start ? "End date can't be before the start date." : "";
	const hasChanges = Object.values(changes).some(Boolean) || changes.correctiveAction !== undefined;
	const canSave = hasChanges && !dateErr && !mutation.isPending;

	const fetchByType = (type: "pm" | "am", managedClassification: any) => (q: string) =>
		subsidiaryId ? getEmployees({ subsidiary: subsidiaryId, type, q: q.trim() || undefined, managedClassification }) : Promise.resolve([]);

	return (
		<>
			<div className="scrim" onClick={onClose} />
			<div className="modal" style={{ width: 640, maxWidth: "calc(100vw - 32px)" }}>
				<div
					className="drawer-head"
					style={{ "--head-c1": "var(--c-indigo-soft)", "--head-c2": "var(--c-blue-soft)" } as CSSProperties}
				>
					<div className="flex items-center gap-2">
						<span className="tile cv-indigo">
							<Icon name="pencil" size={16} />
						</span>
						<div style={{ flex: 1 }}>
							<div className="strong" style={{ fontSize: 16 }}>
								Edit Project Information
							</div>
							<div className="muted text-xs" style={{ marginTop: 2 }}>
								{project.name}
							</div>
						</div>
						<button className="icon-btn" onClick={onClose}>
							<Icon name="close" size={14} />
						</button>
					</div>
				</div>

				<div style={{ padding: 22 }}>
					{!subsidiaryId && (
						<div className="muted text-xs" style={{ marginBottom: 12 }}>
							This project has no subsidiary, so employees and customers can't be looked up.
						</div>
					)}
					<div className="grid" style={{ gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
						<FormRow label="Customer">
							<input
								className="inp"
								value={customer.name}
								readOnly={true}
							/>
						</FormRow>

						<FormRow label="Account Manager">
							<input
								className="inp"
								value={am.name}
								readOnly={true}
							/>
						</FormRow>
						
						<FormRow label="Project Classification">
							<select
								className="inp"
								value={classification}
								onChange={(e) => setClassification(e.target.value)}
							>
								<option value="">Select classification…</option>
								{(classificationsQ.data ?? []).map((c) => (
									<option key={c.id} value={c.id}>
										{c.name}
									</option>
								))}
							</select>
						</FormRow>
						
						<FormRow label="Project Manager">
							<SearchDropdown
								queryKey={`emp-pm-${subsidiaryId}-${classification}`}
								size="sm"
								placeholder="Search project managers…"
								value={pm.name || undefined}
								fetchFn={fetchByType("pm", classification)}
								onSelect={(item) => setPm(item ? { id: String(item.id), name: item.name } : blank())}
							/>
						</FormRow>

						<FormRow label="Start Date">
							<input className="inp" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
						</FormRow>

						<FormRow label="Projected End Date">
							<input
								className="inp"
								type="date"
								value={end}
								min={start || undefined}
								onChange={(e) => setEnd(e.target.value)}
							/>
						</FormRow>
					</div>
					{dateErr && (
						<div className="text-xs" style={{ marginTop: 8, color: "var(--red, #c0392b)" }}>
							{dateErr}
						</div>
					)}
					<div style={{ marginTop: 14 }}>
						<FormRow label="Corrective action">
							<textarea
								className="inp"
								rows={3}
								maxLength={4000}
								value={action}
								placeholder="What is being done to bring the project back within budget or plan…"
								onChange={(e) => setAction(e.target.value)}
								style={{ resize: "vertical" }}
							/>
						</FormRow>
						<div className="muted text-xs" style={{ marginTop: 4 }}>
							Shown on the Exceptions over-budget list.
						</div>
					</div>
				</div>

				<div
					style={{
						padding: "12px 22px",
						borderTop: "1px solid var(--border)",
						display: "flex",
						alignItems: "center",
						gap: 8,
						background: "var(--bg-subtle)",
					}}
				>
					<span className="spacer" />
					<button className="btn" onClick={onClose} disabled={mutation.isPending}>
						Cancel
					</button>
					<button
						className="btn primary"
						onClick={() => mutation.mutate()}
						disabled={!canSave}
						style={!canSave ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
					>
						{!mutation.isPending && <Icon name="check" size={12} />}
						{mutation.isPending ? "Saving…" : "Save"}
					</button>
				</div>
			</div>
		</>
	);
}

function FormRow({ label, children }: { label: ReactNode; children?: ReactNode }) {
	return (
		<div>
			<div className="muted text-xs" style={{ fontWeight: 500, marginBottom: 5 }}>
				{label}
			</div>
			{children}
		</div>
	);
}
