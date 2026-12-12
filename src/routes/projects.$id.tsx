// Project Detail — wired to the real backend (GET_PROJECT).
// Overview / Phases / Budget are backed by real data; the remaining tabs show
// honest empty states until their backends exist.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	PageHead,
	Tabs,
	Card,
	Icon,
	StatusTag,
	ConsumedBar,
	KPI,
	Empty,
	ConfirmDialog,
} from "@/components/ui-kit";
import { formatAmount } from "@/lib/utils";
import { toast } from "@/lib/toast";
import {
	getProject,
	getBudgetLines,
	getBudgetPerActivityCode,
	getProjectResources,
	getProjectFiles,
	deleteProjectFile,
	getFileContent,
	getProjectStatusReportDetails,
	type Phase,
	type ProjectRow,
	type ProjectFile,
	type NamedRef,
} from "@/lib/data-api";
import { generatePSR, base64ToUint8Array } from "@/lib/generatePSR";
import { PSR_TEMPLATE_B64 } from "@/lib/psr-template";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { ActivityCostChart } from "@/components/project/BudgetCharts";
import { ProjectRisksTab } from "@/components/risks/ProjectRisksTab";
import { ProjectIssuesTab } from "@/components/risks/ProjectIssuesTab";
import { ProjectChangeRequestsTab } from "@/components/changes/ProjectChangeRequestsTab";
import { Avatar } from "@/components/data-display/Avatar";
import { Tag, TagColor } from "@/components/data-display/Tag";
import { RagPill, type RagValue } from "@/components/data-display/RagDot";
import { STATUS_COLOR } from "@/lib/status-color";
import { EmptyState } from "@/components/chrome/EmptyState";
import { ProjectGanttCard } from "@/components/project/ProjectGanttCard";
import { ArrowLeft, DollarSign, Loader2, Trash2, Waypoints } from "lucide-react";
import { MilestonesList } from "@/components/MilestonesList";
import { TasksList } from "@/components/TasksList";
import { FileUploadModal, useProjectFileCategories } from "@/components/project/FileUploadModal";
import { FilterSelect } from "@/components/FilterSelect";
import { RelatedRecordsTab } from "@/components/project/RelatedRecordsTab";
import { ProjectClosureTab } from "@/components/project/ProjectClosureTab";
import { ScheduleStatusBanner } from "@/components/ScheduleStatusBanner";
import { ProjectActivityTab } from "@/components/project/ProjectActivityTab";
import { projectState, isUnderConditionalClosure } from "@/lib/project-status";
import { EditProjectInfoModal } from "@/components/overlays/EditProjectInfoModal";
import { PurchaseRequestModal } from "@/components/project/PurchaseRequestModal";
import { InvoiceRequestModal } from "@/components/project/InvoiceRequestModal";
import { useAuth } from "@/context/AuthContext";
import { usePermission } from "@/context/UserContext";
import { userRoleKey } from "@/lib/roles";

export default function ProjectDetail() {
	const { id } = useParams();
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	// ?tab= opens a tab directly (deep links from the project scorecard)
	const [tab, setTab] = useState(searchParams.get("tab") || "overview");
	const [editInfoOpen, setEditInfoOpen] = useState(false);
	const [purchaseOpen, setPurchaseOpen] = useState(false);
	const [invoiceOpen, setInvoiceOpen] = useState(false);
	const [closeWarnOpen, setCloseWarnOpen] = useState(false);
	const [closureRevealed, setClosureRevealed] = useState(false);
	const [reportBusy, setReportBusy] = useState(false);
	const { user: authUser } = useAuth();
	const canPurchase = usePermission("purchase-request");
	// Raising a change request: PMO, or the project's own PM (see canRaiseCR below).
	const canCreateCR = usePermission("changes");
	// Closure access: PM initiates ("Close Project"), PMO approves. Both may need the Closure tab.
	const canSubmitClosure = usePermission("closure-submit");
	const canApproveClosure = usePermission("closure-approve");
	// Must run before the loading / error early returns below (rules of hooks).
	const canEditProject = usePermission("projects");


	const { data: project, isLoading, isError } = useQuery({
		queryKey: ["project", id],
		queryFn: () => getProject(id!),
		enabled: !!id,
		retry: false
	});

	const openRisks = project?.openRisks || 0;
	const openIssues = project?.openIssues || 0;

	if (isLoading) {
		return (
			<div style={{ display: "grid", placeItems: "center", height: "60vh" }}>
				<div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
			</div>
		);
	}

	if (isError || !project) {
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

	const approved = project.budget?.approved ?? 0;
	const actual = project.budget?.actual ?? 0;
	const committed = project.budget?.committed ?? 0;
	const consumedPct = approved > 0 ? Math.round(((actual + committed) / approved) * 100) : null;
	// Budget-derived health (RAG), matching the app-wide budgetRag thresholds.
	const health: RagValue | null =
		consumedPct == null ? null : consumedPct >= 90 ? "R" : consumedPct >= 75 ? "A" : "G";
	const roleKey = userRoleKey(authUser);
	// Portfolio managers have the same access as PMO
	const isPmo = roleKey === "pmo" || roleKey === "portfolio_manager";
	// Portfolio managers may edit project information, add schedules and raise CRs (nothing else PMO-only).
	const isPortfolioManager = roleKey === "portfolio_manager";
	// Raising a change request is a Project Manager action only.
	const isProjectManager = roleKey === "project_manager";
	// Only the PMO / portfolio manager (and admin) or this project's own PM may raise a change request on it.
	const canRaiseCR =
		canCreateCR && (isPmo || isPortfolioManager || roleKey === "admin" || String(project.projectManager?.id ?? "") === String(authUser?.id ?? ""));
	// "Add schedules" is available to Project Managers, PMO and portfolio managers.
	const canAddSchedules = isPmo || isPortfolioManager || roleKey === "admin" || roleKey === "project_manager";
	// Project files are uploaded / deleted by the PMO (and admin) or this project's own PM.
	const canManageFiles =
		isPmo || roleKey === "admin" || (isProjectManager && String(project.projectManager?.id ?? "") === String(authUser?.id ?? ""));

	// Project-level read-only: users without the `projects` edit capability (view-only
	// roles), OR any user when the project is Closed. Read-only hides the task/milestone
	// status controls and file upload.
	const lifecycle = projectState(project.status);
	const projectClosed = lifecycle === "closed";
	// Under conditional closure (requested or approved) only timesheets, expenses, task updates and
	// billing stay open — tasks stay editable, everything else below is hidden (backend enforces too).
	const projectConditional = isUnderConditionalClosure(lifecycle);
	const readOnly = !canEditProject || projectClosed;
	// Budget (WBS) edits: PMO / portfolio manager (and admin) or this project's own PM, while the
	// project isn't closed or under conditional closure (backend: projectWriteBlocked 'budget').
	const canEditBudget =
		(isPmo || roleKey === "admin" || (isProjectManager && String(project.projectManager?.id ?? "") === String(authUser?.id ?? ""))) &&
		!projectClosed &&
		!projectConditional;
	// Fully open project: schedules, purchase requests, CRs, risks/issues and files. Project-info
	// edits (PMO / portfolio manager) stay available in every state, closed included.
	const projectOpen = !projectClosed && !projectConditional;

	// The Closure tab is hidden until the PM starts closure ("Close Project" + warning), but auto-shows
	// whenever a closure is already in progress (pending, rejected, conditionally closed or closed) so
	// PMO can approve and people can return to it.
	const closureInProgress = lifecycle !== "open";
	const closureAudience = canSubmitClosure || canApproveClosure;
	const showClosureTab = closureAudience && (closureInProgress || closureRevealed);

	// Fetch the report data (PM-only backend action), fill the branded .docx
	// template client-side with docxtemplater, and download it.
	const handleProgressReport = async () => {
		if (reportBusy) return;
		setReportBusy(true);
		try {
			const data = await getProjectStatusReportDetails(project.id);
			const blob = generatePSR(base64ToUint8Array(PSR_TEMPLATE_B64), data);
			const filename = `${((data.project_name || project.name) + " - Progress Report " + new Date().toLocaleDateString()).replace(
				/[\\/:*?"<>|]/g,
				"_",
			)}.docx`;
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = filename;
			document.body.appendChild(a);
			a.click();
			a.remove();
			URL.revokeObjectURL(url);
		} catch (e) {
			toast.error(
				"Couldn't generate report",
				e instanceof Error ? e.message : "Please try again.",
			);
		} finally {
			setReportBusy(false);
		}
	};

	return (
		<>
			<PageHead
				stack
				crumbs={["Projects", project.ref]}
				// breadcrumbs={[{ label: "Intercompany Record", to: "/intercompany-records" }, { label: header.reference }]}
				title={project.name}
				subtitle={
					<>
						<span className="mono-tnum">{project.ref}</span>
						<span style={{ margin: "0 6px" }}>·</span>
						{project.subsidiary?.name}
						<span style={{ margin: "0 6px" }}>·</span>
						<span>PM: {project.projectManager?.name ?? "—"}</span>
					</>
				}
				actions={
					<div className="flex items-center" style={{ gap: 8, width: "100%", minWidth: 0 }}>
					<button className="btn" onClick={() => navigate("/projects")}>
						<ArrowLeft size={14} /> Back
					</button>
					{/* ProjectActions measures its own width, so it gets the remaining space */}
					<div style={{ flex: 1, minWidth: 0 }}>
					<ProjectActions
						items={[
							projectOpen && canAddSchedules && {
								key: "sched",
								label: "Add schedules",
								icon: "gantt",
								onClick: () =>
									navigate(
										`/project-schedule?projId=${encodeURIComponent(project.id)}&projName=${encodeURIComponent(project.name)}`,
									),
							},
							projectOpen && canPurchase && {
								key: "pr",
								label: "Purchase Request",
								onClick: () => setPurchaseOpen(true),
							},
							!projectClosed && isProjectManager && {
								key: "inv",
								label: "Invoice Request",
								onClick: () => setInvoiceOpen(true),
							},
							!projectClosed && isProjectManager && {
								key: "psr",
								label: reportBusy ? "Generating…" : "Progress Report",
								icon: "download",
								disabled: reportBusy,
								onClick: handleProgressReport,
							},
							projectOpen && canRaiseCR && {
								key: "cr",
								label: "New CR",
								icon: "plus",
								onClick: () =>
									navigate(
										`/change-requests/new?projId=${encodeURIComponent(project.id)}&projName=${encodeURIComponent(project.name)}`,
									),
							},
							canSubmitClosure && !closureInProgress && !closureRevealed && {
								key: "close",
								label: "Close Project",
								danger: true,
								onClick: () => setCloseWarnOpen(true),
							},
							(isPmo || isPortfolioManager || roleKey === "admin") && {
								key: "mgr",
								label: "Edit Project Information",
								icon: "users",
								primary: true,
								onClick: () => setEditInfoOpen(true),
							},
						].filter(Boolean) as ProjectAction[]}
					/>
					</div>
					</div>
				}
			/>
			<ConfirmDialog
				open={closeWarnOpen}
				danger
				title="Close this project?"
				message="This starts the project closure process. You'll complete the closure checklist and lessons learned, then submit to the PMO for approval."
				confirmLabel="Close Project"
				onClose={() => setCloseWarnOpen(false)}
				onConfirm={() => {
					setClosureRevealed(true);
					setTab("closure");
					setCloseWarnOpen(false);
				}}
			/>
			<EditProjectInfoModal open={editInfoOpen} onClose={() => setEditInfoOpen(false)} project={project} />
			<PurchaseRequestModal
				open={purchaseOpen}
				project={{ id: project.id, name: `${project.ref} ${project.name}`, ref: project.ref }}
				onClose={() => setPurchaseOpen(false)}
				onSubmitted={() => setPurchaseOpen(false)}
			/>
			<InvoiceRequestModal
				open={invoiceOpen}
				project={{ id: project.id, name: `${project.ref} ${project.name}`, ref: project.ref }}
				onClose={() => setInvoiceOpen(false)}
				onSubmitted={() => setInvoiceOpen(false)}
			/>

			{/* Summary band — real fields only */}
			<div
				style={{
					padding: "14px 28px",
					borderBottom: "1px solid var(--border)",
					background: "var(--bg-subtle)",
				}}
			>
				<div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
					<SummaryStat label="Status" value={<StatusTag status={project.status?.name ?? "—"} wrap />} />
					<SummaryStat label="Health" value={health ? <RagPill value={health} /> : "—"} />
					<SummaryStat label="Start" value={project.startDate} />
					<SummaryStat label="End" value={project.calculateEndDate} />
					<SummaryStat label="% Complete" value={project.percentageComplete} />
					<SummaryStat
						label="Budget consumed"
						value={
							consumedPct == null ? (
								"—"
							) : (
								<div className="flex items-center gap-2">
									<span
										className="mono-tnum strong"
										style={
											{
												color:
													consumedPct > 90
														? "var(--red)"
														: consumedPct > 75
															? "var(--amber)"
															: null,
											} as React.CSSProperties
										}
									>
										{consumedPct}%
									</span>
									<span className="muted text-xs">of {formatAmount(approved)}</span>
								</div>
							)
						}
					/>
					<SummaryStat
						label="Open risks / issues"
						value={
							<span className="flex items-center gap-2">
								<Tag color="red">{openRisks} risks</Tag>
								<Tag color="amber">{openIssues} issues</Tag>
							</span>
						}
					/>
				</div>
			</div>
			
			<div className="p-2">
				<ScheduleStatusBanner progress={project.schedulesProgress} />
			</div>

			<Tabs
				value={tab}
				onChange={setTab}
				tabs={[
					{ id: "overview", label: "Overview" },
					{ id: "gantt", label: "Gantt" },
					{ id: "tasks", label: "Tasks" },
					{ id: "milestones", label: "Milestones" },
					{ id: "risks", label: "Risks" },
					{ id: "issues", label: "Issues" },
					{ id: "change-requests", label: "Change Request" },
					{ id: "team", label: "Team" },
					{ id: "budget", label: "Budget" },
					{ id: "files", label: "Files" },
					{ id: "related", label: "Related records" },
					{ id: "activity", label: "Activity" },
					...(showClosureTab ? [{ id: "closure", label: "Closure" }] : []),
				]}
			/>

			<div className="page-body">
				{tab === "overview" && (
					<ProjectOverview project={project} setTab={setTab} />
				)}
				{tab === "gantt" && <ProjectGanttCard projectId={project.id} />}
				{tab === "budget" && (
					<ProjectBudget
						projectId={project.id}
						approved={approved}
						actual={actual}
						committed={committed}
						onEditBudget={canEditBudget ? () => navigate(`/projects/${project.id}/edit`) : undefined}
					/>
				)}
				{tab === "tasks" && <TaskListCard project={{ id: project.id, name: project.name }} readOnly={readOnly} />}
				{tab === "milestones" && <MilestonesListCard project={{ id: project.id, name: project.name }} readOnly={readOnly} />}
				{tab === "risks" && <ProjectRisksTab projectId={project.id} projectName={project.name} readOnly={!projectOpen} />}
				{tab === "issues" && <ProjectIssuesTab projectId={project.id} projectName={project.name} readOnly={!projectOpen} />}
				{tab === "change-requests" && (
					<ProjectChangeRequestsTab projectId={project.id} projectName={project.name} canCreate={canRaiseCR && projectOpen} />
				)}
				{tab === "team" && <TeamCard projectId={project.id} />}
				{tab === "files" && (
					<FilesCard project={{ id: project.id, name: `${project.ref} ${project.name}` }} readOnly={!canManageFiles || projectClosed || projectConditional} />
				)}
				{tab === "related" && <RelatedRecordsTab projectId={project.id} />}
				{tab === "activity" && <ProjectActivityTab projectId={project.id} />}
				{tab === "closure" && showClosureTab && <ProjectClosureTab project={{ id: project.id, name: `${project.ref} ${project.name}`, status: project.status, lessonsMandatory: project.lessonsMandatory }} />}
			</div>
		</>
	);
}

type ProjectAction = { key: string; label: string; icon?: string; primary?: boolean; danger?: boolean; disabled?: boolean; onClick: () => void };

const ACTIONS_GAP = 8;

function ActionButton({ action }: { action: ProjectAction }) {
	return (
		<button
			className={action.primary ? "btn primary" : "btn"}
			style={action.danger ? { color: "var(--red)" } : undefined}
			onClick={action.onClick}
			disabled={action.disabled}
		>
			{action.icon && <Icon name={action.icon} size={13} />}
			{action.label}
		</button>
	);
}

/**
 * Header actions with priority-plus overflow: as many buttons as fit are shown
 * inline (in order); the rest collapse into a single "Actions" dropdown so the
 * row never wraps. Natural button widths are measured from a hidden mirror, and
 * the split is recomputed whenever the container resizes.
 */
function ProjectActions({ items }: { items: ProjectAction[] }) {
	const containerRef = useRef<HTMLDivElement>(null);
	const measureRef = useRef<HTMLDivElement>(null);
	const [visibleCount, setVisibleCount] = useState(items.length);
	const [menuOpen, setMenuOpen] = useState(false);

	// Recompute when the button set/labels change or the container resizes.
	const sig = items.map((a) => `${a.key}:${a.label}:${a.disabled ? 1 : 0}`).join("|");
	useLayoutEffect(() => {
		const container = containerRef.current;
		const measure = measureRef.current;
		if (!container || !measure) return;

		const compute = () => {
			const available = container.clientWidth;
			const kids = Array.from(measure.children) as HTMLElement[];
			const toggle = kids[kids.length - 1];
			const btns = kids.slice(0, items.length);
			if (!toggle || btns.length !== items.length) return;
			const toggleW = toggle.offsetWidth;

			// Does everything fit inline (no dropdown needed)?
			let total = 0;
			for (let i = 0; i < btns.length; i++) total += btns[i].offsetWidth + (i > 0 ? ACTIONS_GAP : 0);
			let count: number;
			if (total <= available) {
				count = items.length;
			} else {
				// Reserve room for the Actions toggle, then fit as many leading buttons as possible.
				let used = 0;
				count = 0;
				for (let i = 0; i < btns.length; i++) {
					const w = btns[i].offsetWidth + (count > 0 ? ACTIONS_GAP : 0);
					if (used + w + ACTIONS_GAP + toggleW <= available) {
						used += w;
						count++;
					} else break;
				}
			}
			setVisibleCount((c) => (c === count ? c : count));
		};

		compute();
		const ro = new ResizeObserver(compute);
		ro.observe(container);
		return () => ro.disconnect();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [sig]);

	if (items.length === 0) return null;

	const clamped = Math.min(visibleCount, items.length);
	const visible = items.slice(0, clamped);
	const overflow = items.slice(clamped);

	return (
		<>
			{/* Hidden mirror (clipped to zero size so it never affects layout or scroll):
			    all buttons + the Actions toggle at natural size, for measuring. */}
			<div aria-hidden style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}>
				<div ref={measureRef} style={{ position: "absolute", display: "flex", gap: ACTIONS_GAP, whiteSpace: "nowrap" }}>
					{items.map((a) => (
						<ActionButton key={a.key} action={a} />
					))}
					<button className="btn">
						Actions
						<Icon name="chevDown" size={11} />
					</button>
				</div>
			</div>

			<div
				ref={containerRef}
				className="flex items-center"
				style={{ gap: ACTIONS_GAP, flexWrap: "nowrap", width: "100%", justifyContent: "flex-end", minWidth: 0 }}
			>
				{visible.map((a) => (
				<ActionButton key={a.key} action={a} />
			))}

			{overflow.length > 0 && (
				<Popover open={menuOpen} onOpenChange={setMenuOpen}>
					<PopoverTrigger asChild>
						<button className="btn" aria-label="More actions">
							Actions
							<Icon name="chevDown" size={11} />
						</button>
					</PopoverTrigger>
					<PopoverContent align="end" className="w-56 p-0">
						<div style={{ padding: 4 }}>
							{overflow.map((a) => (
								<button
									key={a.key}
									className="cmd-item"
									style={{
										display: "flex",
										alignItems: "center",
										gap: 8,
										width: "100%",
										cursor: a.disabled ? "default" : "pointer",
										color: a.danger ? "var(--red)" : undefined,
										opacity: a.disabled ? 0.5 : 1,
									}}
									disabled={a.disabled}
									onClick={() => {
										setMenuOpen(false);
										a.onClick();
									}}
								>
									{a.icon && <Icon name={a.icon} size={13} />}
									{a.label}
								</button>
							))}
						</div>
					</PopoverContent>
				</Popover>
			)}
			</div>
		</>
	);
}

function SummaryStat({ label, value }: { label: ReactNode; value: ReactNode }) {
	return (
		<div style={{ minWidth: 0 }}>
			<div className="muted text-xs" style={{ marginBottom: 6 }}>
				{label}
			</div>
			<div className="text-sm strong">{value}</div>
		</div>
	);
}

/** Tasks & Milestones share one shape (both are `projecttask` records), so one table serves both. */
function MilestonesListCard({ project, readOnly }: { project: NamedRef; readOnly?: boolean }) {
	const projectId = project.id;

	return (
		<MilestonesList
			showKpi={false}
			params={{ projectId: projectId }}
			readOnly={readOnly}
		/>
	);
}

function TaskListCard({ project, readOnly }: { project: NamedRef; milestone?: boolean; readOnly?: boolean }) {
	const projectId = project.id;


	return (
		<TasksList params={{ projectId: projectId }} readOnly={readOnly} />
	)
}

function Field({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div style={{ minWidth: 0 }}>
			<div className="text-[11.5px] font-medium uppercase tracking-wide text-text-3">{label}</div>
			<div className="mt-1 text-sm text-text-1">{value}</div>
		</div>
	);
}

const PHASE_STATUS_COLOR: Record<string, TagColor> = {
	"Completed": "green",
	"In Progress": "blue",
};

function PhaseTimeline({ phases }: { phases: Phase[] }) {

	const rangeStart = Math.min(...phases.map((p) => new Date(p.start).getTime()));
	const rangeEnd = Math.max(...phases.map((p) => new Date(p.end).getTime()));
	const range = Math.max(rangeEnd - rangeStart, 1);

	return (
		<div className="flex flex-col gap-3">
			{phases.map((ph) => {
				const MIN_WIDTH_PCT = 1.5;
				const rawWidth = ((new Date(ph.end).getTime() - new Date(ph.start).getTime()) / range) * 100;
				const width = Math.max(rawWidth, MIN_WIDTH_PCT);
				const left = Math.min(Math.max(((new Date(ph.start).getTime() - rangeStart) / range) * 100, 0), 100 - width);

				const statusColor = PHASE_STATUS_COLOR[ph.status.name] ?? "slate";
				const barColor = statusColor === "green" ? "bg-green" : statusColor === "blue" ? "bg-blue" : "bg-text-4";
				const pct = Math.max(0, Math.min(100, parseFloat(ph.percentageWorkComplete ?? "") || 0));
				return (
					<div key={ph.id}>
						<div className="mb-1 flex items-center gap-2">
							<span className="flex-1 text-sm font-medium text-text">{ph.name}</span>
							<Tag color={statusColor}>{ph.status.name || "—"}</Tag>
							<span className="text-right text-xs text-text-3 tabular-nums">
								{ph.start} → {ph.end}
							</span>
							<span className="w-10 text-right text-xs font-medium text-text-2 tabular-nums">
								{Math.round(pct)}%
							</span>
						</div>
						<div className="relative h-2 overflow-hidden rounded-full bg-bg-muted">
							<div className={`absolute h-full rounded-full ${barColor}`} style={{ left: `${left}%`, width: `${width}%` }} />
						</div>
					</div>
				);
			})}
		</div>
	);
}

function BudgetMini({ label, value }: { label: string; value: React.ReactNode }) {
	return (
		<div style={{ padding: 8, background: "var(--bg-subtle)", borderRadius: 6, flex: 1 }}>
			<div className="muted text-xs">{label}</div>
			<div className="strong mono-tnum text-sm" style={{ marginTop: 2 }}>
				<b>{value}</b>
			</div>
		</div>
	);
}

function ProjectOverview({
	project
}: {
	project: ProjectRow;
	setTab: any
}) {

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap gap-4">
				<Card title="Project details" style={{ overflow: "auto", flex: 1, minWidth: "300px" }}>
					<Field label="Customer" value={project.customer.name || "—"} />
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
						<Field label="Project Code" value={project.ref || "—"} />
						<Field label="Department" value={project.department || "—"} />
						<Field label="Subsidiary" value={project.subsidiary.name || "—"} />
						<Field label="Baseline Start Date" value={project.startDate} />
						<Field label="Baseline End Date" value={project.calculateEndDate} />
						<Field label="Estimated Day(s)" value={(+project.estiamtedWork || 0) / 8 || "—"} />
						<Field label="Currency" value={project.currency} />
						<Field label="Created" value={project.dateCreated} />
						<Field label="Status" value={
							<Tag color={STATUS_COLOR[project.status.name] ?? "slate"} dot wrap>
								{project.status.name || "—"}
							</Tag>
						} />
						<Field label="Account Manager" value={project?.accountManager?.name || "—"} />
						<Field label="Classification" value={project?.projectClassification?.name || "—"} />
						<Field label="Project Manager" value={project?.projectManager?.name || "—"} />
						<Field label="Opportunity" value={project?.opportunity || "—"} />
					</div>
				</Card>

				<Card title="Budget Summary" style={{ flex: 1, minWidth: "160px", maxWidth: "320px" }}>
					{project.budget.approved > 0 ? (
						<>
							<div>
								<div className="mb-1.5 flex items-center justify-between text-sm">
									<span className="text-text-3">Consumed</span>
									<span className="font-medium text-text-1">
										{Math.round(((project.budget.actual + project.budget.committed) / project.budget.approved) * 100)}%
									</span>
								</div>
								<ConsumedBar
									actual={project.budget.actual}
									committed={project.budget.committed}
									budget={project.budget.approved}
								/>
							</div>
							<div className="flex flex-wrap gap-2 mt-3">
								<BudgetMini label="Approved" value={formatAmount(project.budget.approved)} />
								<BudgetMini label="Actual (GL, ex-tax)" value={formatAmount(project.budget.actual)} />
								<BudgetMini label="Committed (open POs)" value={formatAmount(project.budget.committed)} />
							</div>
						</>
					) : (
						<EmptyState icon={DollarSign} title="No budget entered yet" className="py-6" />
					)}
				</Card>
			</div>

			<Card title="Phases" style={{ overflow: "auto" }}>
				{project.phases.length > 0 ? (
					<PhaseTimeline phases={project.phases} />
				) : (
					<EmptyState icon={Waypoints} title="No phases tracked yet" className="py-6" />
				)}
			</Card>
		</div>
	);
}

function ProjectBudget({
	projectId,
	approved,
	actual,
	committed,
	onEditBudget,
}: {
	projectId: string;
	approved: number;
	actual: number;
	committed: number;
	/** Opens the budget editor; absent when the user can't edit this project's budget. */
	onEditBudget?: () => void;
}) {
	return (
		<div className="flex-col gap-3">
			<BudgetSummary approved={approved} actual={actual} committed={committed} />
			<BudgetPerActivityCard projectId={projectId} />
			<BudgetDetailsCard projectId={projectId} onEditBudget={onEditBudget} />
		</div>
	);
}

function CardSpinner() {
	return (
		<div style={{ display: "grid", placeItems: "center", padding: 40 }}>
			<div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
		</div>
	);
}

function BudgetDetailsCard({ projectId, onEditBudget }: { projectId: string; onEditBudget?: () => void }) {
	const { data = [], isLoading, isError } = useQuery({
		queryKey: ["budget-lines", projectId],
		queryFn: () => getBudgetLines(projectId),
		enabled: !!projectId,
	});
	return (
		<Card
			title="Budget details"
			subtitle={data.length ? `${data.length} approved cost line${data.length === 1 ? "" : "s"}` : undefined}
			actions={
				onEditBudget && (
					<button className="btn sm" onClick={onEditBudget}>
						<Icon name="pencil" size={12} /> {data.length ? "Edit budget" : "Add budget"}
					</button>
				)
			}
			pad={false}
			style={{ overflow: "auto" }}
		>
			{isLoading ? (
				<CardSpinner />
			) : isError ? (
				<Empty icon="dollar" title="Couldn't load budget details" sub="Something went wrong fetching budget details." />
			) : data.length === 0 ? (
				<Empty icon="dollar" title="No budget details" sub="No approved cost lines for this project yet." />
			) : (
				<table className="table">
					<thead>
						<tr>
							<th>Name</th>
							<th>Activity Code</th>
							<th className="num">Estimated Cost</th>
							<th className="num">Estimated Revenue</th>
							<th className="num">Estimated Profit</th>
							<th className="num">Estimated Margin</th>
						</tr>
					</thead>
					<tbody>
						{data.map((l, i) => (
							<tr key={i}>
								<td className="strong">{l.name || "—"}</td>
								<td className="muted">{l.activityCode?.name || "—"}</td>
								<td className="num mono-tnum">{formatAmount(l?.cost || 0)}</td>
								<td className="num mono-tnum">{formatAmount(l?.revenue || 0)}</td>
								<td className="num mono-tnum">{formatAmount(l?.profit || 0)}</td>
								<td className="num mono-tnum">{formatAmount(l?.margin || 0)}%</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</Card>
	);
}

function BudgetPerActivityCard({ projectId }: { projectId: string }) {
	const { data = [], isLoading, isError } = useQuery({
		queryKey: ["budget-per-activity", projectId],
		queryFn: () => getBudgetPerActivityCode(projectId),
		enabled: !!projectId,
	});

	const consumedOf = (l: { approved: number; actual: number; committed: number }) =>
		l.approved > 0 ? Math.round(((l.actual + l.committed) / l.approved) * 100) : 0;
	const consumedColor = (pct: number): TagColor => (pct > 100 ? "red" : pct > 85 ? "amber" : "green");

	const totals = data.reduce(
		(t, l) => ({
			approved: t.approved + l.approved,
			actual: t.actual + l.actual,
			committed: t.committed + l.committed,
		}),
		{ approved: 0, actual: 0, committed: 0 },
	);
	const totalConsumed = consumedOf(totals);

	return (
		<>
			{data.length > 0 && <ActivityCostChart lines={data} />}
			<Card
				title="Cost lines by activity code"
				subtitle="Approved, actual, committed and consumption"
				pad={false}
				style={{ overflow: "auto" }}
			>
				{isLoading ? (
					<CardSpinner />
				) : isError ? (
					<Empty icon="dollar" title="Couldn't load activity costs" sub="Something went wrong fetching budget per activity code." />
				) : data.length === 0 ? (
					<Empty icon="dollar" title="No activity cost lines" sub="No budget per activity code for this project yet." />
				) : (
					<table className="table">
						<thead>
							<tr>
								<th>Activity</th>
								<th className="num">Approved</th>
								<th className="num">Actual (GL)</th>
								<th className="num">Committed (POs)</th>
								<th style={{ width: 170 }}>Consumed %</th>
							</tr>
						</thead>
						<tbody>
							{data.map((l, i) => {
								const consumed = consumedOf(l);
								return (
									<tr key={l.activityCode?.id ?? i}>
										<td className="strong">{l.activityCode?.name || "—"}</td>
										<td className="num mono-tnum">{formatAmount(l.approved)}</td>
										<td className="num mono-tnum">{formatAmount(l.actual)}</td>
										<td className="num mono-tnum muted">{formatAmount(l.committed)}</td>
										<td>
											<div className="flex items-center gap-2">
												{l.approved > 0 ? (
													<ConsumedBar actual={l.actual} committed={l.committed} budget={l.approved} />
												) : (
													<span className="muted text-xs">—</span>
												)}
												<Tag color={consumedColor(consumed)}>{consumed}%</Tag>
											</div>
										</td>
									</tr>
								);
							})}

							<tr>
								<td className="strong">Total</td>
								<td className="num mono-tnum strong">{formatAmount(totals.approved)}</td>
								<td className="num mono-tnum strong">{formatAmount(totals.actual)}</td>
								<td className="num mono-tnum strong">{formatAmount(totals.committed)}</td>
								<td>
									<Tag color={consumedColor(totalConsumed)}>{totalConsumed}%</Tag>
								</td>
							</tr>
						</tbody>
					</table>
				)}
			</Card>
		</>
	);
}

function TeamCard({ projectId }: { projectId: string }) {
	const { data = [], isLoading, isError } = useQuery({
		queryKey: ["project-resources", projectId],
		queryFn: () => getProjectResources(projectId),
		enabled: !!projectId,
	});
	return (
		<Card
			title="Team"
			subtitle={data.length ? `${data.length} allocation${data.length === 1 ? "" : "s"}` : undefined}
			pad={false}
			style={{ overflow: "auto" }}
		>
			{isLoading ? (
				<CardSpinner />
			) : isError ? (
				<Empty icon="users" title="Couldn't load team" sub="Something went wrong fetching resource allocations." />
			) : data.length === 0 ? (
				<Empty icon="users" title="No team allocations" sub="No resources are allocated to this project yet." />
			) : (
				<table className="table">
					<thead>
						<tr>
							<th>Resource</th>
							<th>Task</th>
							<th className="num">Allocation</th>
							<th className="num">Hours</th>
							<th>Period</th>
						</tr>
					</thead>
					<tbody>
						{data.map((r) => (
							<tr key={r.id}>
								<td>
									<div className="flex items-center gap-2">
										{r.resource?.name ? <Avatar name={r.resource.name} size="sm" /> : null}
										<span className="strong">{r.resource?.name || "—"}</span>
									</div>
								</td>
								<td className="muted">{r.task?.name || "—"}</td>
								<td className="num mono-tnum">{r.percentOfTime || "—"}</td>
								<td className="num mono-tnum">{r.numHours || 0}</td>
								<td className="muted mono-tnum">
									{r.startDate || "—"} → {r.endDate || "—"}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</Card>
	);
}

/** NetSuite fileType enum → MIME, for building a Blob to download. Falls back to octet-stream. */
const FILE_TYPE_MIME: Record<string, string> = {
	PDF: "application/pdf",
	JPGIMAGE: "image/jpeg",
	PJPGIMAGE: "image/jpeg",
	PNGIMAGE: "image/png",
	GIFIMAGE: "image/gif",
	PLAINTEXT: "text/plain",
	CSV: "text/csv",
	EXCEL: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	WORD: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function base64ToBlob(base64: string, mime: string): Blob {
	const bin = atob(base64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return new Blob([bytes], { type: mime });
}

function fileTagColor(category: string): TagColor {
	if (category === "Contracts") return "blue";
	if (category === "Deliverables") return "green";
	if (category === "Opportunity") return "violet";
	return "slate";
}

function FileDownloadButton({ file }: { file: ProjectFile }) {
	const [busy, setBusy] = useState(false);
	async function handle() {
		if (busy) return;
		setBusy(true);
		try {
			const content = await getFileContent(file.document.id);
			if (!content.contents) {
				toast.error("Couldn't download", "The file has no content.");
				return;
			}
			const mime = (content.type && FILE_TYPE_MIME[content.type]) || "application/octet-stream";
			const url = URL.createObjectURL(base64ToBlob(content.contents, mime));
			const a = document.createElement("a");
			a.href = url;
			a.download = content.name || file.document.name || "download";
			document.body.appendChild(a);
			a.click();
			a.remove();
			URL.revokeObjectURL(url);
		} catch (e) {
			toast.error("Couldn't download", e instanceof Error ? e.message : "Please try again.");
		} finally {
			setBusy(false);
		}
	}
	return (
		<button
			className="btn ghost sm"
			onClick={handle}
			disabled={busy}
			aria-label={`Download ${file.document.name}`}
			title="Download"
		>
			<Icon name="download" size={14} />
		</button>
	);
}

function FilesCard({ project, readOnly }: { project: NamedRef; readOnly?: boolean }) {
	const projectId = project.id;
	const qc = useQueryClient();
	const [uploadOpen, setUploadOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [categoryFilter, setCategoryFilter] = useState("");
	const [toDelete, setToDelete] = useState<ProjectFile | null>(null);

	const { data = [], isLoading, isError } = useQuery({
		queryKey: ["project-files", projectId],
		queryFn: () => getProjectFiles(projectId),
		enabled: !!projectId,
	});

	const deleteMutation = useMutation({
		mutationFn: (f: ProjectFile) => deleteProjectFile(f.id),
		onSuccess: (_v, f) => {
			toast.success(`"${f.document.name}" removed`);
			qc.invalidateQueries({ queryKey: ["project-files", projectId] });
		},
		onError: (err) => toast.error("Couldn't remove file", err instanceof Error ? err.message : "Please try again."),
	});

	const { categories: uploadCategories } = useProjectFileCategories();
	// The upload categories, plus any other category already on the project's files (e.g. Opportunity)
	const categories = Array.from(new Set([...uploadCategories, ...data.map((f) => f.category).filter(Boolean)]));
	const q = search.trim().toLowerCase();
	const filtered = data.filter(
		(f) =>
			(!categoryFilter || f.category === categoryFilter) &&
			(!q ||
				f.document.name.toLowerCase().includes(q) ||
				f.uploadedBy.name.toLowerCase().includes(q)),
	);

	return (
		<>
			<Card
				title="Document library"
				subtitle="Contracts, deliverables and working files"
				pad={false}
				style={{ overflow: "auto" }}
				actions={
					<>
						<input
							className="inp"
							type="search"
							placeholder="Search documents…"
							value={search}
							onChange={(e) => setSearch(e.target.value)}
							style={{ minWidth: 200 }}
						/>
						<FilterSelect
							label="Category"
							options={categories.map((c) => ({ id: c, name: c }))}
							value={categoryFilter}
							onChange={setCategoryFilter}
						/>
						{!readOnly && (
							<button className="btn primary" onClick={() => setUploadOpen(true)}>
								<Icon name="upload" size={14} />
								Upload
							</button>
						)}
					</>
				}
			>
				{isLoading ? (
					<CardSpinner />
				) : isError ? (
					<Empty icon="file" title="Couldn't load files" sub="Something went wrong fetching project files." />
				) : filtered.length === 0 ? (
					<Empty
						icon="file"
						title={data.length === 0 ? "No documents" : "No matches"}
						sub={
							data.length === 0
								? "Upload a contract, deliverable or working file."
								: "Try a different search or category."
						}
					/>
				) : (
					<table className="table">
						<thead>
							<tr>
								<th>Document</th>
								<th>Category</th>
								<th>Uploaded by</th>
								<th className="num">Uploaded</th>
								<th style={{ width: readOnly ? 48 : 88 }} />
							</tr>
						</thead>
						<tbody>
							{filtered.map((f) => {
								const deleting = deleteMutation.isPending && deleteMutation.variables?.id === f.id;
								return (
								<tr key={f.id} style={deleting ? { opacity: 0.5 } : undefined}>
									<td className="strong">{f.document.name || "—"}</td>
									<td>
										<Tag color={fileTagColor(f.category)}>{f.category || "—"}</Tag>
									</td>
									<td className="muted">{f.uploadedBy.name || "—"}</td>
									<td className="num mono-tnum muted">{f.dateUploaded || "—"}</td>
									<td className="whitespace-nowrap">
										<FileDownloadButton file={f} />
										{/* Opportunity attachments aren't project files, so they can't be removed here */}
										{!readOnly && f.category !== "Opportunity" && (
											<button
												className="btn ghost sm"
												onClick={() => setToDelete(f)}
												disabled={deleteMutation.isPending}
												aria-label={deleting ? `Removing ${f.document.name}` : `Remove ${f.document.name}`}
												title={deleting ? "Removing…" : "Remove"}
											>
												{deleting ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />}
											</button>
										)}
									</td>
								</tr>
								);
							})}
						</tbody>
					</table>
				)}
			</Card>

			{!readOnly && (
				<FileUploadModal
					open={uploadOpen}
					project={project}
					onClose={() => setUploadOpen(false)}
					onUploaded={() => {
						qc.invalidateQueries({ queryKey: ["project-files", projectId] });
						setUploadOpen(false);
					}}
				/>
			)}

			<ConfirmDialog
				open={!!toDelete}
				danger
				title="Remove this file?"
				message={`"${toDelete?.document.name ?? ""}" will be deleted from the project and from NetSuite. This can't be undone.`}
				confirmLabel="Remove file"
				onClose={() => setToDelete(null)}
				onConfirm={() => {
					if (toDelete) deleteMutation.mutate(toDelete);
					setToDelete(null);
				}}
			/>
		</>
	);
}

function BudgetSummary({
	approved,
	actual,
	committed,
}: {
	approved: number;
	actual: number;
	committed: number;
}) {
	const consumedPct = approved > 0 ? Math.round(((actual + committed) / approved) * 100) : null;
	return (
		<div className="flex-col gap-4">
			<div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)", gap: 14 }}>
				<KPI label="Approved" value={formatAmount(approved)} />
				<KPI label="Actual (GL, ex-tax)" value={formatAmount(actual)} />
				<KPI label="Committed (open POs)" value={formatAmount(committed)} />
			</div>
			{approved > 0 && (
				<div>
					<div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
						<span className="muted text-xs">Consumed</span>
						<span className="mono-tnum text-xs strong">{consumedPct}%</span>
					</div>
					<ConsumedBar actual={actual} committed={committed} budget={approved} />
				</div>
			)}
		</div>
	);
}
