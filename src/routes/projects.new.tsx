// Create Project: one page in two parts. (1) Project information creates the NetSuite project
// (CREATE_PROJECT, PMO / portfolio manager). (2) Budget saves its WBS lines (SAVE_PROJECT_WBS).
// /projects/:id/edit reopens the same page: PMO and portfolio managers edit both parts, the
// project's own PM edits the budget only. Customer, subsidiary and account manager are set at
// creation and shown read-only afterwards (as in the Edit Project Information modal).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Lock } from "lucide-react";
import { PageHead, Card, Empty, Icon } from "@/components/ui-kit";
import { Stepper } from "@/components/overlays/Stepper";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { Select } from "@/components/ui/select";
import {
	BudgetLinesEditor,
	blankBudgetLine,
	budgetLineFromWbs,
	budgetLinesError,
	type BudgetLineRow,
} from "@/components/project/BudgetLinesEditor";
import { useAuth } from "@/context/AuthContext";
import { useFormValidation } from "@/hooks/useFormValidation";
import { required } from "@/lib/validation";
import { userRoleKey } from "@/lib/roles";
import { projectState, isUnderConditionalClosure } from "@/lib/project-status";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
	NEW_PROJECT_STATUSES,
	createProject,
	getCustomers,
	getDepartments,
	getEmployees,
	getProject,
	getProjectClassifications,
	getProjectWbs,
	getSubsidiaries,
	saveProjectWbs,
	updateProjectInformation,
	type CustomerRef,
	type NamedRef,
	type ProjectRow,
} from "@/lib/data-api";

interface InfoForm {
	subsidiary: NamedRef;
	customer: NamedRef;
	name: string;
	status: string;
	projectClassification: string;
	projectManager: NamedRef;
	accountManager: NamedRef;
	department: NamedRef;
	startDate: string;
	endDate: string;
}

const SCHEMA = {
	subsidiary: required("Select a subsidiary"),
	name: required("Enter the project name"),
	status: required("Select a status"),
	projectClassification: required("Select a classification"),
	projectManager: required("Select a project manager"),
	department: required("Select a department"),
	startDate: required("Enter the start date"),
	endDate: required("Enter the estimated end date"),
};

const blank = (): NamedRef => ({ id: "", name: "" });
const ref = (r?: NamedRef | null): NamedRef => (r?.id ? { id: String(r.id), name: r.name } : blank());
const pick = (item: DropdownItem | null): NamedRef => (item ? { id: String(item.id), name: item.name } : blank());

const EMPTY_FORM: InfoForm = {
	subsidiary: blank(),
	customer: blank(),
	name: "",
	status: "",
	projectClassification: "",
	projectManager: blank(),
	accountManager: blank(),
	department: blank(),
	startDate: "",
	endDate: "",
};

function formFromProject(p: ProjectRow): InfoForm {
	return {
		subsidiary: ref(p.subsidiary),
		customer: ref(p.customer),
		name: p.name ?? "",
		status: String(p.status?.id ?? ""),
		projectClassification: String(p.projectClassification?.id ?? ""),
		projectManager: ref(p.projectManager),
		accountManager: ref(p.accountManager),
		department: ref(p.departmentRefs?.[0]),
		startDate: p.startDateIso ?? "",
		endDate: p.projectedEndDateIso ?? "",
	};
}

/** Budget rows without their React keys, to tell whether anything changed since loading. */
const linesSignature = (rows: BudgetLineRow[]) =>
	JSON.stringify(rows.map((r) => [r.index ?? null, r.name.trim(), r.activityCode?.id ?? "", Number(r.cost) || 0, Number(r.revenue) || 0]));

/** Remounts per project, so moving from /projects/new to the created project's edit page
 *  starts from fresh state (React would otherwise reuse the instance across the two routes). */
export default function CreateProject() {
	const { id } = useParams();
	return <ProjectSetup key={id ?? "new"} projectId={id} />;
}

function ProjectSetup({ projectId }: { projectId?: string }) {
	const editing = !!projectId;
	const navigate = useNavigate();
	const qc = useQueryClient();
	const { user: authUser } = useAuth();
	const roleKey = userRoleKey(authUser);
	const isPmo = roleKey === "pmo" || roleKey === "portfolio_manager" || roleKey === "admin";

	const projectQ = useQuery({
		queryKey: ["project", projectId],
		queryFn: () => getProject(projectId!),
		enabled: editing,
		retry: false,
	});
	const wbsQ = useQuery({
		queryKey: ["project-wbs", projectId],
		queryFn: () => getProjectWbs(projectId!),
		enabled: editing,
		retry: false,
	});
	const subsidiariesQ = useQuery({
		queryKey: ["subsidiary-options"],
		queryFn: () => getSubsidiaries(),
		staleTime: 1000 * 60 * 10,
	});
	const classificationsQ = useQuery({
		queryKey: ["project-classifications"],
		queryFn: () => getProjectClassifications(),
		enabled: isPmo,
	});
	const project = projectQ.data;

	// ---- Part 1: project information ----
	const [form, setForm] = useState<InfoForm>(EMPTY_FORM);
	const [editingInfo, setEditingInfo] = useState(!editing);
	const validation = useFormValidation(form, SCHEMA);
	const initial = useMemo(() => (project ? formFromProject(project) : null), [project]);

	const set = <K extends keyof InfoForm>(k: K, v: InfoForm[K]) => {
		setForm((f) => ({ ...f, [k]: v }));
		validation.touch(k);
	};
	// The subsidiary scopes the customer, manager and department lists, so a new one clears them
	const pickSubsidiary = (item: DropdownItem | null) => {
		setForm((f) => ({
			...f,
			subsidiary: pick(item),
			customer: blank(),
			projectManager: blank(),
			accountManager: blank(),
			department: blank(),
		}));
		validation.touch("subsidiary");
	};
	// The customer's sales rep is its account manager: default it when the customer has one
	const pickCustomer = (item: DropdownItem | null) => {
		const am = (item as CustomerRef | null)?.accountManager;
		setForm((f) => ({ ...f, customer: pick(item), ...(am?.id ? { accountManager: ref(am) } : {}) }));
		validation.touch("customer");
		if (am?.id) validation.touch("accountManager");
	};
	// Project managers are filtered by the classifications they manage
	const pickClassification = (id: string) => {
		setForm((f) => ({ ...f, projectClassification: id, projectManager: blank() }));
		validation.touch("projectClassification");
	};

	const dateErr = form.startDate && form.endDate && form.endDate < form.startDate ? "Must be on or after the start date" : "";

	// Edit mode: only what changed is sent (customer, subsidiary and AM stay as created)
	const changes = initial
		? {
				name: form.name.trim() !== initial.name ? form.name.trim() : undefined,
				status: form.status !== initial.status ? form.status : undefined,
				projectClassification:
					form.projectClassification !== initial.projectClassification ? form.projectClassification : undefined,
				projectManager: form.projectManager.id !== initial.projectManager.id ? form.projectManager.id : undefined,
				startDate: form.startDate !== initial.startDate ? form.startDate : undefined,
				endDate: form.endDate !== initial.endDate ? form.endDate : undefined,
				departments: form.department.id !== initial.department.id ? [form.department.id] : undefined,
			}
		: {};
	const hasChanges = Object.values(changes).some((v) => v !== undefined);

	const createM = useMutation({
		mutationFn: () =>
			createProject({
				name: form.name.trim(),
				customer: form.customer.id,
				projectManager: form.projectManager.id,
				accountManager: form.accountManager.id,
				status: form.status,
				startDate: form.startDate,
				endDate: form.endDate,
				subsidiary: form.subsidiary.id,
				projectClassification: form.projectClassification,
				departments: [form.department.id],
			}),
		onSuccess: (res) => {
			toast.success(res.ref ? `Project ${res.ref} created` : "Project created", "Now enter its budget.");
			// replace: going back or refreshing can't create the project a second time
			navigate(`/projects/${res.id}/edit`, { replace: true });
		},
		onError: (err) =>
			toast.error("Couldn't create the project", err instanceof Error ? err.message : "Please try again."),
	});

	const updateM = useMutation({
		mutationFn: () => updateProjectInformation({ id: projectId!, ...changes }),
		onSuccess: (res) => {
			qc.invalidateQueries({ queryKey: ["project", projectId] });
			toast.success("Project information updated", res.ref || undefined);
			setEditingInfo(false);
		},
		onError: (err) =>
			toast.error("Couldn't update project information", err instanceof Error ? err.message : "Please try again."),
	});
	const infoBusy = createM.isPending || updateM.isPending;

	function startInfoEdit() {
		if (!project) return;
		setForm(formFromProject(project));
		setEditingInfo(true);
	}

	function submitInfo() {
		if (!validation.valid || dateErr) {
			validation.touchAll();
			return;
		}
		if (editing) updateM.mutate();
		else createM.mutate();
	}

	// ---- Part 2: budget ----
	const [lines, setLines] = useState<BudgetLineRow[]>([]);
	const [budgetTried, setBudgetTried] = useState(false);
	const prefilledRef = useRef(false);
	useEffect(() => {
		if (!wbsQ.data || prefilledRef.current) return;
		prefilledRef.current = true;
		setLines(wbsQ.data.lines.length ? wbsQ.data.lines.map(budgetLineFromWbs) : [blankBudgetLine()]);
	}, [wbsQ.data]);

	const loadedSignature = useMemo(
		() => (wbsQ.data ? linesSignature(wbsQ.data.lines.map(budgetLineFromWbs)) : ""),
		[wbsQ.data],
	);
	const hasWbs = !!wbsQ.data?.wbsId;
	const budgetDirty = linesSignature(lines) !== loadedSignature;
	const budgetErr = budgetLinesError(lines);

	const saveBudgetM = useMutation({
		mutationFn: () =>
			saveProjectWbs({
				projectId: projectId!,
				lineCount: wbsQ.data?.lineCount ?? 0,
				lines: lines.map((l) => ({
					index: l.index,
					originalName: l.originalName,
					name: l.name.trim(),
					activityCode: l.activityCode?.id ?? "",
					cost: Number(l.cost),
					revenue: Number(l.revenue),
				})),
			}),
		onSuccess: () => {
			["project-wbs", "budget-lines", "budget-per-activity", "project"].forEach((k) =>
				qc.invalidateQueries({ queryKey: [k, projectId] }),
			);
			toast.success(hasWbs ? "Budget updated" : "Budget created", "The project's WBS is saved in NetSuite.");
			navigate(`/projects/${projectId}?tab=budget`);
		},
		onError: (err) => toast.error("Couldn't save the budget", err instanceof Error ? err.message : "Please try again."),
	});

	function submitBudget() {
		setBudgetTried(true);
		if (budgetErr) return;
		saveBudgetM.mutate();
	}

	// ---- Access ----
	const lifecycle = projectState(project?.status);
	// Mirrors permissions.projectWriteBlocked: closed, or under conditional closure
	const budgetLocked = lifecycle === "closed" || isUnderConditionalClosure(lifecycle);
	const isOwnPm =
		roleKey === "project_manager" && !!project && String(project.projectManager?.id ?? "") === String(authUser?.id ?? "");
	const canEditBudget = (isPmo || isOwnPm) && !budgetLocked;

	const currency = subsidiariesQ.data?.find((s) => String(s.id) === (form.subsidiary.id || String(project?.subsidiary?.id ?? "")))
		?.currency?.name;
	const backTo = editing ? `/projects/${projectId}` : "/projects";

	if (editing && (projectQ.isLoading || wbsQ.isLoading)) {
		return (
			<div style={{ display: "grid", placeItems: "center", height: "60vh" }}>
				<div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
			</div>
		);
	}

	if (editing && (projectQ.isError || !project)) {
		return (
			<div className="page-body">
				<Card>
					<Empty
						icon="folder"
						title="Project not found"
						sub="We couldn't load this project. It may have been removed or is outside your access."
					/>
				</Card>
			</div>
		);
	}

	const showStepper = !editing || (wbsQ.isSuccess && !hasWbs);

	return (
		<>
			<PageHead
				crumbs={editing ? ["Delivery", "Projects", project!.ref || project!.name, "Edit"] : ["Delivery", "Projects", "New project"]}
				title={editing ? project!.name : "New project"}
				subtitle={
					editing
						? isPmo
							? "Update the project's information and budget."
							: "Update the project's budget."
						: "Set up the project in NetSuite, then enter its budget."
				}
				actions={
					<button className="btn" onClick={() => navigate(backTo)}>
						<ArrowLeft size={14} /> {editing ? "Back to project" : "Back"}
					</button>
				}
			/>

			<div className="page-body">
				{showStepper && (
					<Stepper steps={["Project information", "Budget"]} activeIndex={editing ? 1 : 0} className="mb-4" />
				)}

				{editingInfo ? (
					<div className="card" style={{ marginBottom: 16 }}>
						<div className="card-head">
							<div>
								<div className="card-title">Project information</div>
								<div className="card-sub">
									{editing
										? "Customer, subsidiary and account manager are kept as created."
										: "Creates the project in NetSuite."}
								</div>
							</div>
						</div>
						<div className="card-pad">
							<div className="project-form-grid">
								<Field label="Subsidiary" error={validation.errorFor("subsidiary")} locked={editing}>
									{editing ? (
										<input className="inp" value={form.subsidiary.name} disabled />
									) : (
										<SearchDropdown
											queryKey="new-project-subsidiary"
											size="sm"
											placeholder="Select subsidiary…"
											refetchAllOnOpen
											fetchFn={(q) => getSubsidiaries(q.trim() || undefined)}
											value={form.subsidiary.name || undefined}
											error={!!validation.errorFor("subsidiary")}
											onSelect={pickSubsidiary}
										/>
									)}
								</Field>

								<Field label="Customer" error={validation.errorFor("customer")} locked={editing} optional>
									{editing ? (
										<input className="inp" value={form.customer.name} disabled />
									) : (
										<SearchDropdown
											key={`customer-${form.subsidiary.id}`}
											queryKey={`new-project-customer-${form.subsidiary.id}`}
											size="sm"
											placeholder={form.subsidiary.id ? "Select customer…" : "Select a subsidiary first"}
											disabled={!form.subsidiary.id}
											refetchAllOnOpen
											fetchFn={(q) => getCustomers({ subsidiary: form.subsidiary.id, q: q.trim() || undefined, isInternalCustomer: true })}
											value={form.customer.name || undefined}
											error={!!validation.errorFor("customer")}
											onSelect={pickCustomer}
										/>
									)}
								</Field>

								<Field label="Project name" error={validation.errorFor("name")}>
									<input
										className="inp"
										placeholder="e.g. ERP rollout phase 2"
										value={form.name}
										onChange={(e) => set("name", e.target.value)}
										aria-invalid={!!validation.errorFor("name")}
									/>
								</Field>

								<Field label="Status" error={validation.errorFor("status")}>
									<Select
										ariaLabel="Status"
										className={SELECT_CLASS}
										contentClassName={SELECT_LIST_CLASS}
										value={form.status}
										placeholder="Select status…"
										options={statusOptions(project).map((s) => ({ value: String(s.id), label: s.name }))}
										onChange={(v) => set("status", v)}
										disabled={editing && lifecycle !== "open"}
										invalid={!!validation.errorFor("status")}
									/>
								</Field>

								<Field label="Project classification" error={validation.errorFor("projectClassification")}>
									<Select
										ariaLabel="Project classification"
										className={SELECT_CLASS}
										contentClassName={SELECT_LIST_CLASS}
										value={form.projectClassification}
										placeholder={classificationsQ.isLoading ? "Loading…" : "Select classification…"}
										options={(classificationsQ.data ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
										onChange={pickClassification}
										invalid={!!validation.errorFor("projectClassification")}
									/>
								</Field>

								<Field label="Project manager" error={validation.errorFor("projectManager")}>
									<SearchDropdown
										key={`pm-${form.subsidiary.id}-${form.projectClassification}`}
										queryKey={`new-project-pm-${form.subsidiary.id}-${form.projectClassification}`}
										size="sm"
										placeholder={form.subsidiary.id ? "Select project manager…" : "Select a subsidiary first"}
										disabled={!form.subsidiary.id}
										refetchAllOnOpen
										fetchFn={(q) =>
											getEmployees({
												subsidiary: form.subsidiary.id,
												type: "pm",
												q: q.trim() || undefined,
												managedClassification: form.projectClassification || undefined,
											})
										}
										value={form.projectManager.name || undefined}
										error={!!validation.errorFor("projectManager")}
										onSelect={(item) => set("projectManager", pick(item))}
									/>
								</Field>

								<Field label="Account manager" error={validation.errorFor("accountManager")} locked={editing} optional>
									{editing ? (
										<input className="inp" value={form.accountManager.name} disabled />
									) : (
										<SearchDropdown
											key={`am-${form.subsidiary.id}`}
											queryKey={`new-project-am-${form.subsidiary.id}`}
											size="sm"
											placeholder={form.subsidiary.id ? "Select account manager…" : "Select a subsidiary first"}
											disabled={!form.subsidiary.id}
											refetchAllOnOpen
											fetchFn={(q) =>
												getEmployees({ subsidiary: form.subsidiary.id, type: "am", q: q.trim() || undefined })
											}
											value={form.accountManager.name || undefined}
											error={!!validation.errorFor("accountManager")}
											onSelect={(item) => set("accountManager", pick(item))}
										/>
									)}
								</Field>

								<Field label="Start date" error={validation.errorFor("startDate")}>
									<input
										className="inp"
										type="date"
										value={form.startDate}
										onChange={(e) => set("startDate", e.target.value)}
										aria-invalid={!!validation.errorFor("startDate")}
									/>
								</Field>

								<Field label="Estimated end date" error={validation.errorFor("endDate") || (dateErr || undefined)}>
									<input
										className="inp"
										type="date"
										min={form.startDate || undefined}
										value={form.endDate}
										onChange={(e) => set("endDate", e.target.value)}
										aria-invalid={!!validation.errorFor("endDate") || !!dateErr}
									/>
								</Field>

								<Field label="Department" error={validation.errorFor("department")}>
									<SearchDropdown
										key={`department-${form.subsidiary.id}`}
										queryKey={`new-project-department-${form.subsidiary.id}`}
										size="sm"
										placeholder={form.subsidiary.id ? "Select department…" : "Select a subsidiary first"}
										disabled={!form.subsidiary.id}
										refetchAllOnOpen
										fetchFn={(q) => getDepartments({ subsidiary: form.subsidiary.id, q: q.trim() || undefined, fetchAll: true, internalProjectDept: true })}
										value={form.department.name || undefined}
										error={!!validation.errorFor("department")}
										onSelect={(item) => set("department", pick(item))}
									/>
								</Field>
							</div>
						</div>
						<div className="form-card-foot">
							<span className="hint">Fields marked * are required.</span>
							<span className="spacer" />
							{editing && (
								<button className="btn" onClick={() => setEditingInfo(false)} disabled={infoBusy}>
									Cancel
								</button>
							)}
							<button
								className="btn primary"
								onClick={submitInfo}
								disabled={infoBusy || (editing && !hasChanges)}
							>
								{editing
									? updateM.isPending
										? "Saving…"
										: "Save project information"
									: createM.isPending
										? "Creating…"
										: "Create project"}
							</button>
						</div>
					</div>
				) : (
					<Card
						title="Project information"
						subtitle={<span className="mono-tnum">{project!.ref}</span>}
						actions={
							isPmo && (
								<button className="btn sm" onClick={startInfoEdit}>
									<Icon name="pencil" size={12} /> Edit
								</button>
							)
						}
						style={{ marginBottom: 16 }}
					>
						<dl className="project-facts">
							<Fact label="Customer">{project!.customer?.name}</Fact>
							<Fact label="Subsidiary">{project!.subsidiary?.name}</Fact>
							<Fact label="Status">{project!.status?.name}</Fact>
							<Fact label="Project classification">{project!.projectClassification?.name}</Fact>
							<Fact label="Project manager">{project!.projectManager?.name}</Fact>
							<Fact label="Account manager">{project!.accountManager?.name}</Fact>
							<Fact label="Start date">{project!.startDate}</Fact>
							<Fact label="Estimated end date">{project!.projectedEndDate}</Fact>
							<Fact label="Departments">
								{project!.departmentRefs?.length
									? project!.departmentRefs.map((d) => d.name).join(", ")
									: project!.department}
							</Fact>
						</dl>
					</Card>
				)}

				{!editing ? (
					<Card title="Budget" subtitle="Work Breakdown Structure" pad={false}>
						<div className="budget-locked">
							<Lock size={16} aria-hidden />
							<div>
								<div className="strong" style={{ color: "var(--text-1)" }}>
									Available once the project is created
								</div>
								Budget lines are saved to the project's WBS in NetSuite, so the project has to exist first.
							</div>
						</div>
					</Card>
				) : (
					<div className="card">
						<div className="card-head">
							<div>
								<div className="card-title">Budget</div>
								<div className="card-sub">
									Work Breakdown Structure{currency ? ` · amounts in ${currency}` : ""}
								</div>
							</div>
						</div>
						{budgetLocked && (
							<div className="budget-locked">
								<Lock size={16} aria-hidden />
								<div>
									This project is {lifecycle === "closed" ? "closed" : "under conditional closure"}, so its budget
									can't be changed.
								</div>
							</div>
						)}
						{wbsQ.isError ? (
							<Empty icon="dollar" title="Couldn't load the budget" sub="Something went wrong fetching the WBS." />
						) : (
							<BudgetLinesEditor
								lines={lines}
								onLinesChange={setLines}
								showErrors={budgetTried}
								readOnly={!canEditBudget}
								currency={currency}
							/>
						)}
						{canEditBudget && !wbsQ.isError && (
							<div className="form-card-foot">
								<span className={cn("hint", budgetTried && budgetErr && "is-error")} role={budgetTried && budgetErr ? "alert" : undefined}>
									{budgetTried && budgetErr
										? budgetErr
										: "Each line needs a unique name, an activity code, and amounts of 0 or more."}
								</span>
								<span className="spacer" />
								{!hasWbs && (
									<button className="btn" onClick={() => navigate(`/projects/${projectId}`)} disabled={saveBudgetM.isPending}>
										Skip for now
									</button>
								)}
								<button
									className="btn primary"
									onClick={submitBudget}
									disabled={saveBudgetM.isPending || (hasWbs && !budgetDirty)}
								>
									{saveBudgetM.isPending ? "Saving…" : "Save budget"}
								</button>
							</div>
						)}
					</div>
				)}
			</div>
		</>
	);
}

/** The statuses offered: the open ones, plus the project's current status when it's another one
 *  (so the select can show it). */
// Sized like the form's inputs and search dropdowns; the open list matches the field's width
const SELECT_CLASS = "h-8 rounded-[6px] bg-[var(--surface)] px-[9px] text-[12.5px]";
const SELECT_LIST_CLASS = "w-[var(--radix-popover-trigger-width)]";

function statusOptions(project?: ProjectRow): NamedRef[] {
	const current = project?.status;
	if (!current?.id || NEW_PROJECT_STATUSES.some((s) => s.id === String(current.id))) return NEW_PROJECT_STATUSES;
	return [...NEW_PROJECT_STATUSES, { id: String(current.id), name: current.name }];
}

function Field({
	label,
	error,
	locked = false,
	optional = false,
	children,
}: {
	label: string;
	error?: string;
	/** Shown but not editable (no required mark). */
	locked?: boolean;
	/** May be left empty (no required mark). */
	optional?: boolean;
	children: ReactNode;
}) {
	return (
		<label className="field">
			<span className="field-label">
				{label}
				{locked || optional ? "" : " *"}
			</span>
			{children}
			<FieldError msg={error} />
		</label>
	);
}

function FieldError({ msg }: { msg?: string }) {
	return msg ? <span className="field-error">{msg}</span> : null;
}

function Fact({ label, children }: { label: string; children?: ReactNode }) {
	return (
		<div>
			<dt>{label}</dt>
			<dd>{children || "—"}</dd>
		</div>
	);
}
