// Project detail → "Closure" tab.
//  1. System checks (information only, never blocking) in a collapsible panel: tasks & milestones,
//     billing, collection, timesheets & expenses — each expandable to the outstanding records.
//  2. Lessons learned.
//  3. Closure request: Closure or Conditional closure (grace period 3/6/9/12 months). A signed
//     document is required; other files can be added with a category. A reason is required when
//     any check is flagged or the closure is conditional.
//  4. While Conditionally Closed: expiry banner; from 30 days before expiry the PM can request an
//     extension or submit the final closure.
//  5. PMO validation: request details + flagged checks, approve / reject.
// Wired to GET_PROJECT_CLOSURE_DETAILS / GET_PROJECT_CLOSURE_CHECKLIST / CREATE_PROJECT_CLOSURE_RECORD /
// PROJECT_CLOSURE_APPROVAL. Closure state comes from the project's status (lib/project-status).
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { Card, Tag, Empty } from "@/components/ui-kit";
import { Select } from "@/components/ui/select";
import { FileAttachments } from "@/components/FileAttachments";
import AttachmentPicker, { readAsBase64 } from "@/components/AttachmentPicker";
import { useProjectFileCategories } from "@/components/project/FileUploadModal";
import { usePermission } from "@/context/UserContext";
import { toast } from "@/lib/toast";
import { formatAmount } from "@/lib/utils";
import { projectState, type ProjectState } from "@/lib/project-status";
import {
	getProjectClosureDetails,
	getProjectClosureChecklist,
	createProjectClosureRecord,
	getLessonsLearnedClassifications,
	projectClosureApproval,
	type ClosureChecklistCategory,
	type ClosureChecklistResult,
	type ClosureRequestType,
	type NamedRef,
} from "@/lib/data-api";

const CHECKS: { id: ClosureChecklistCategory; label: string; flaggedLabel: string }[] = [
	{ id: "taskAndMilestones", label: "All tasks & milestones completed", flaggedLabel: "Open tasks or milestones" },
	{ id: "billing", label: "Billing complete", flaggedLabel: "Unbilled orders" },
	{ id: "collection", label: "Collection complete", flaggedLabel: "Unpaid invoices" },
	{ id: "timesheetsAndExpenses", label: "All timesheets & expenses approved", flaggedLabel: "Pending timesheets or expenses" },
];

const PERIODS = [3, 6, 9, 12];
const DEFAULT_WINDOW_DAYS = 30;

const REQUEST_LABEL: Record<ClosureRequestType, string> = {
	closure: "Closure",
	conditional: "Conditional closure",
	extension: "Conditional closure extension",
};

type CheckState = { result?: ClosureChecklistResult; error?: boolean };

function Spinner() {
	return (
		<div style={{ display: "grid", placeItems: "center", padding: 40 }}>
			<div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
		</div>
	);
}

/** YYYY-MM-DD → Date (local), or null. */
function parseDay(s?: string): Date | null {
	if (!s) return null;
	const [y, m, d] = s.split("-").map(Number);
	return y && m && d ? new Date(y, m - 1, d) : null;
}

function addMonths(date: Date, months: number): Date {
	const d = new Date(date.getFullYear(), date.getMonth(), 1);
	d.setMonth(d.getMonth() + months);
	const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
	d.setDate(Math.min(date.getDate(), last));
	return d;
}

function fmtDay(d: Date | null): string {
	return d ? d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
}

function countOf(result?: ClosureChecklistResult): number {
	if (!result) return 0;
	return (["tasks", "milestones", "orders", "invoices", "timesheets", "expenses"] as const).reduce(
		(n, k) => n + (result[k]?.length ?? 0),
		0,
	);
}

/** Compact scrollable sub-table for a check's outstanding records. */
function DetailTable({ title, headers, rows }: { title: string; headers: string[]; rows: (string | number)[][] }) {
	if (!rows.length) return null;
	return (
		<div style={{ marginTop: 8 }}>
			<div className="muted text-xs strong" style={{ marginBottom: 4 }}>
				{title} ({rows.length})
			</div>
			<div style={{ overflowX: "auto" }}>
				<table className="table" style={{ fontSize: 12 }}>
					<thead>
						<tr>
							{headers.map((h) => (
								<th key={h}>{h}</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.map((r, i) => (
							<tr key={i}>
								{r.map((c, j) => (
									<td key={j}>{c}</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}

function CheckDetails({ id, result }: { id: ClosureChecklistCategory; result: ClosureChecklistResult }) {
	if (id === "taskAndMilestones") {
		return (
			<>
				<DetailTable
					title="Open tasks"
					headers={["Name", "End date", "Est. work", "Actual work"]}
					rows={(result.tasks ?? []).map((t) => [t.name, t.endDate, t.estimatedWork ?? 0, t.actualWork ?? 0])}
				/>
				<DetailTable title="Open milestones" headers={["Name", "End date"]} rows={(result.milestones ?? []).map((m) => [m.name, m.endDate])} />
			</>
		);
	}
	if (id === "billing") {
		return (
			<DetailTable
				title="Unbilled orders"
				headers={["Ref", "Date", "Unbilled"]}
				rows={(result.orders ?? []).map((o) => [o.ref, o.date, formatAmount(o.unbilledAmount)])}
			/>
		);
	}
	if (id === "collection") {
		return (
			<DetailTable
				title="Unpaid invoices"
				headers={["Ref", "Due date", "Amount", "Outstanding", "Overdue days"]}
				rows={(result.invoices ?? []).map((inv) => [
					inv.ref,
					inv.dueDate,
					formatAmount(inv.amount),
					formatAmount(inv.outstanding ?? inv.amount),
					inv.overdueDays,
				])}
			/>
		);
	}
	return (
		<>
			<DetailTable
				title="Pending timesheets"
				headers={["Employee", "Month", "Year"]}
				rows={(result.timesheets ?? []).map((t) => [t.employee, t.month, t.year])}
			/>
			<DetailTable
				title="Pending expenses"
				headers={["Employee", "Ref", "Date", "Amount"]}
				rows={(result.expenses ?? []).map((e) => [e.employee, e.ref, e.date, formatAmount(e.amount)])}
			/>
		</>
	);
}

/** Collapsible, information-only system checks. */
function SystemChecks({
	checks,
	loading,
	onRerun,
}: {
	checks: Partial<Record<ClosureChecklistCategory, CheckState>>;
	loading: boolean;
	onRerun: () => void;
}) {
	const [open, setOpen] = useState(false);
	const [expanded, setExpanded] = useState<Partial<Record<ClosureChecklistCategory, boolean>>>({});
	const flagged = CHECKS.filter((c) => checks[c.id]?.result && !checks[c.id]!.result!.passed).length;
	const errored = CHECKS.filter((c) => checks[c.id]?.error).length;
	const passed = CHECKS.filter((c) => checks[c.id]?.result?.passed).length;

	return (
		<Card
			title={
				<button
					type="button"
					onClick={() => setOpen((v) => !v)}
					aria-expanded={open}
					style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: 0, padding: 0, cursor: "pointer", font: "inherit", color: "inherit" }}
				>
					{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
					System checks
				</button>
			}
			subtitle="For information only — flagged items don't block closure, but a reason is required"
			actions={
				<div className="flex items-center gap-2">
					{loading ? (
						<Tag>Checking…</Tag>
					) : (
						<>
							{passed > 0 && <Tag color="green">{passed} passed</Tag>}
							{flagged > 0 && <Tag color="amber">{flagged} flagged</Tag>}
							{errored > 0 && <Tag color="red">{errored} couldn't run</Tag>}
						</>
					)}
					<button type="button" className="btn ghost sm" onClick={onRerun} disabled={loading} title="Re-run checks" aria-label="Re-run checks">
						<RefreshCw size={13} />
					</button>
				</div>
			}
			pad={open}
		>
			{open && (
				<div className="flex-col gap-2" style={{ display: "flex" }}>
					{CHECKS.map((c) => {
						const st = checks[c.id];
						const isFlagged = !!st?.result && !st.result.passed;
						const count = countOf(st?.result);
						const isOpen = !!expanded[c.id];
						return (
							<div key={c.id} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", background: st?.result?.passed ? "var(--green-soft)" : "transparent" }}>
								<button
									type="button"
									disabled={!isFlagged}
									onClick={() => setExpanded((p) => ({ ...p, [c.id]: !p[c.id] }))}
									style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px", background: "none", border: 0, textAlign: "left", cursor: isFlagged ? "pointer" : "default", font: "inherit", color: "inherit" }}
								>
									<span style={{ flex: "none", display: "grid", placeItems: "center", width: 16 }}>
										{loading && !st ? (
											<div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
										) : st?.error ? (
											<AlertCircle size={16} style={{ color: "var(--red)" }} />
										) : isFlagged ? (
											<AlertCircle size={16} style={{ color: "var(--amber)" }} />
										) : st?.result?.passed ? (
											<CheckCircle2 size={16} style={{ color: "var(--green)" }} />
										) : null}
									</span>
									<span className="text-sm strong" style={{ flex: 1 }}>
										{isFlagged ? c.flaggedLabel : c.label}
										{st?.error && <span className="muted text-xs" style={{ fontWeight: 400 }}> — couldn't run this check</span>}
									</span>
									{isFlagged && (
										<>
											<Tag color="amber">{count}</Tag>
											{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
										</>
									)}
								</button>
								{isFlagged && isOpen && (
									<div style={{ padding: "0 12px 10px 38px" }}>
										<CheckDetails id={c.id} result={st!.result!} />
									</div>
								)}
							</div>
						);
					})}
				</div>
			)}
		</Card>
	);
}

const STATUS_TAG: Record<ProjectState, { label: string; color: string }> = {
	open: { label: "Not submitted", color: "slate" },
	pendingPmo: { label: "Pending PMO Approval - Closure", color: "amber" },
	pmoRejected: { label: "PMO Rejected", color: "red" },
	pendingConditional: { label: "Pending PMO Approval - Conditional Closure", color: "amber" },
	conditional: { label: "Conditionally Closed", color: "pink" },
	closed: { label: "Closed", color: "green" },
};

export function ProjectClosureTab({
	project,
}: {
	project: { id: string; name: string; status?: NamedRef; lessonsMandatory?: boolean };
}) {
	const qc = useQueryClient();
	const canSubmit = usePermission("closure-submit");
	const canApprove = usePermission("closure-approve");
	const state = projectState(project.status);

	const { data: details, isLoading, isError } = useQuery({
		queryKey: ["project-closure", project.id],
		queryFn: () => getProjectClosureDetails(project.id),
		enabled: !!project.id,
	});

	const windowDays = details?.actionWindowDays ?? DEFAULT_WINDOW_DAYS;
	const expiry = parseDay(details?.expiry);
	const daysToExpiry = details?.daysToExpiry ?? null;
	const inWindow = state === "conditional" && daysToExpiry != null && daysToExpiry <= windowDays;
	const pending = state === "pendingPmo" || state === "pendingConditional";

	// What the PM can request right now.
	const modes: ClosureRequestType[] = !canSubmit
		? []
		: state === "open" || state === "pmoRejected"
			? ["closure", "conditional"]
			: inWindow
				? ["extension", "closure"]
				: [];
	const editable = modes.length > 0;
	const [mode, setMode] = useState<ClosureRequestType>("closure");
	// Default to the first option whenever the available options change (e.g. extension first once
	// the conditional window opens).
	useEffect(() => {
		if (modes.length) setMode(modes[0]);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [modes.join(",")]);

	// --- System checks (PM preparing a closure, or PMO reviewing one) ---
	const runChecks = (editable && mode !== "extension") || (canApprove && pending);
	const checksQuery = useQuery({
		queryKey: ["project-closure-checks", project.id],
		enabled: !!project.id && runChecks,
		staleTime: 60_000,
		queryFn: async () => {
			const out: Partial<Record<ClosureChecklistCategory, CheckState>> = {};
			await Promise.all(
				CHECKS.map(async (c) => {
					try {
						out[c.id] = { result: await getProjectClosureChecklist(project.id, c.id) };
					} catch {
						out[c.id] = { error: true };
					}
				}),
			);
			return out;
		},
	});
	const checks = checksQuery.data ?? {};
	const flaggedCount = CHECKS.filter((c) => checks[c.id]?.result && !checks[c.id]!.result!.passed).length;
	const checksErrored = CHECKS.some((c) => checks[c.id]?.error);

	// --- Form state ---
	const [lessons, setLessons] = useState({ whatWentWell: "", whatToImprove: "", recommendation: "" });
	const [lessonClass, setLessonClass] = useState("");
	const [reason, setReason] = useState("");
	const [months, setMonths] = useState<number | "">("");
	const [signed, setSigned] = useState<File[]>([]);
	const [others, setOthers] = useState<File[]>([]);
	const [categories, setCategories] = useState<string[]>([]);
	const [rejecting, setRejecting] = useState(false);
	const [rejectReason, setRejectReason] = useState("");

	const prefilledRef = useRef(false);
	useEffect(() => {
		prefilledRef.current = false;
	}, [project.id]);
	useEffect(() => {
		if (!details || prefilledRef.current) return;
		prefilledRef.current = true;
		setLessons({
			whatWentWell: details.whatWentWell ?? "",
			whatToImprove: details.whatToImprove ?? "",
			recommendation: details.recommendation ?? "",
		});
		setLessonClass(details.lessonClassification?.id ?? "");
	}, [details]);

	// Keep one category per "other" file.
	useEffect(() => {
		setCategories((prev) => others.map((_, i) => prev[i] ?? ""));
	}, [others]);

	const { categories: fileCategories } = useProjectFileCategories(editable);
	const categorySuggestions = useMemo(() => {
		const fromFiles = (details?.files ?? []).map((f) => f.category).filter(Boolean) as string[];
		return Array.from(new Set([...fileCategories, ...fromFiles]));
	}, [fileCategories, details?.files]);

	const needsPeriod = mode === "conditional" || mode === "extension";
	const needsSigned = mode !== "extension";
	const needsLessons = mode !== "extension";
	// Lessons are always captured on a closure, but only block submission when the project's
	// classification marks them mandatory
	const lessonsRequired = needsLessons && !!project.lessonsMandatory;
	const reasonRequired = needsPeriod || flaggedCount > 0;

	const lessonClassesQuery = useQuery({
		queryKey: ["lessons-learned-classifications"],
		queryFn: () => getLessonsLearnedClassifications(),
		enabled: editable && needsLessons,
		staleTime: 30 * 60_000,
	});
	const lessonClasses = lessonClassesQuery.data ?? [];

	const submitMut = useMutation({
		mutationFn: async () => {
			const signedDocument = signed[0]
				? { name: signed[0].name, type: signed[0].type, base64: await readAsBase64(signed[0]) }
				: undefined;
			const documents = await Promise.all(
				others.map(async (f, i) => ({ name: f.name, type: f.type, base64: await readAsBase64(f), category: categories[i]?.trim() || "Closure" })),
			);
			return createProjectClosureRecord({
				project: { id: project.id, name: project.name },
				requestType: mode,
				reason: reason.trim() || undefined,
				months: needsPeriod ? Number(months) : undefined,
				...(needsLessons
					? {
						lessonClassification: lessonClass
							? { id: lessonClass, name: lessonClasses.find((c) => String(c.id) === lessonClass)?.name ?? "" }
							: undefined,
						whatWentWell: lessons.whatWentWell.trim(),
						whatToImprove: lessons.whatToImprove.trim(),
						recommendation: lessons.recommendation.trim(),
					}
					: {}),
				signedDocument,
				documents: documents.length ? documents : undefined,
			});
		},
		onSuccess: () => {
			toast.success(`${REQUEST_LABEL[mode]} submitted`, "The request is now awaiting PMO approval.");
			setSigned([]);
			setOthers([]);
			setReason("");
			setMonths("");
			qc.invalidateQueries({ queryKey: ["project-closure", project.id] });
			qc.invalidateQueries({ queryKey: ["project", project.id] });
		},
		onError: (e) => toast.error("Couldn't submit", e instanceof Error ? e.message : "Please try again."),
	});

	const decideMut = useMutation({
		mutationFn: (vars: { subaction: "APPROVE" | "REJECT"; rejectReason?: string }) =>
			projectClosureApproval({ subaction: vars.subaction, project: { id: project.id, name: project.name }, rejectReason: vars.rejectReason }),
		onSuccess: (_r, vars) => {
			if (vars.subaction === "APPROVE") toast.success("Approved", REQUEST_LABEL[(details?.request || "closure") as ClosureRequestType]);
			else toast.warn("Returned to PM", vars.rejectReason ? `Reason: ${vars.rejectReason}` : undefined);
			setRejecting(false);
			setRejectReason("");
			qc.invalidateQueries({ queryKey: ["project-closure", project.id] });
			qc.invalidateQueries({ queryKey: ["project", project.id] });
		},
		onError: (e) => toast.error("Couldn't save decision", e instanceof Error ? e.message : "Please try again."),
	});

	if (isLoading) {
		return (
			<Card title="Closure">
				<Spinner />
			</Card>
		);
	}
	if (isError) {
		return (
			<Card title="Closure">
				<Empty icon="flag" title="Couldn't load closure" sub="Something went wrong fetching the closure record." />
			</Card>
		);
	}

	const lessonsFilled = !!lessons.whatWentWell.trim() && !!lessons.whatToImprove.trim() && !!lessons.recommendation.trim();
	const missing: string[] = [];
	if (lessonsRequired && !lessonClass) missing.push("a lessons-learned classification");
	if (lessonsRequired && !lessonsFilled) missing.push("all three lessons-learned fields");
	if (needsPeriod && !months) missing.push("a grace period");
	if (reasonRequired && !reason.trim()) missing.push("a reason");
	if (needsSigned && !signed.length) missing.push("the signed closure document");
	const canDoSubmit = editable && !missing.length && !submitMut.isPending && !(runChecks && checksQuery.isLoading);

	function doSubmit() {
		if (submitMut.isPending) return;
		if (runChecks && checksQuery.isLoading) {
			toast.error("Still checking", "Wait for the system checks to finish.");
			return;
		}
		if (missing.length) {
			toast.error("Missing information", `Please add ${missing.join(", ")}.`);
			return;
		}
		submitMut.mutate();
	}

	const tag = STATUS_TAG[state];
	const existingFiles = (details?.files ?? [])
		.filter((f) => f.document?.id)
		.map((f) => ({ id: f.document.id, name: f.category ? `${f.document.name} · ${f.category}` : f.document.name }));
	const isConditionalRecord = details?.type === "conditional";
	const pendingRequest = (details?.request || "closure") as ClosureRequestType;

	// Expiry the PMO's approval would set (conditional: today + months; extension: current expiry + months).
	const approvalExpiry =
		pendingRequest === "conditional" && details?.months
			? addMonths(new Date(), details.months)
			: pendingRequest === "extension" && details?.months && expiry
				? addMonths(expiry, details.months)
				: null;
	const windowOpensOn = expiry ? new Date(expiry.getTime() - windowDays * 86400000) : null;

	return (
		<div className="flex-col gap-4" style={{ display: "flex" }}>
			{/* Status */}
			<Card title="Closure status" subtitle="PMO approval is required for every closure request">
				<div className="flex items-center gap-3" style={{ flexWrap: "wrap" }}>
					<Tag color={tag.color}>{tag.label}</Tag>
					{pending && details?.request && <Tag outline>{REQUEST_LABEL[pendingRequest]}</Tag>}
					{!canSubmit && !canApprove && <span className="muted text-sm">You have read-only access to this closure.</span>}
				</div>
				{(details?.submittedOn || details?.submittedBy?.id) && (
					<div className="muted text-xs" style={{ marginTop: 10 }}>
						Last submitted by {details?.submittedBy?.name || "—"}
						{details?.submittedOn ? ` on ${details.submittedOn}` : ""}
						{details?.approvedOn && (
							<>
								{" · "}Approved by {details?.approvedBy?.name || "—"} on {details.approvedOn}
							</>
						)}
					</div>
				)}
				{details?.remarks && (state === "pmoRejected" || state === "conditional") && (
					<div className="text-sm" style={{ marginTop: 8 }}>
						<span className="muted">PMO remarks: </span>
						{details.remarks}
					</div>
				)}
			</Card>

			{/* Conditional closure banner */}
			{isConditionalRecord && (state === "conditional" || state === "pendingConditional") && (
				<Card title="Conditional closure" subtitle={details?.reason ? `Reason: ${details.reason}` : undefined}>
					<div className="flex items-center gap-3" style={{ flexWrap: "wrap" }}>
						<div className="text-sm">
							Approved <span className="strong">{fmtDay(parseDay(details?.conditionalApprovedOn))}</span>
							{" · "}Grace period expires <span className="strong">{fmtDay(expiry)}</span>
						</div>
						{daysToExpiry != null && (
							<Tag color={daysToExpiry < 0 ? "red" : daysToExpiry <= windowDays ? "amber" : "slate"}>
								{daysToExpiry < 0 ? `Overdue by ${-daysToExpiry} day${daysToExpiry === -1 ? "" : "s"}` : daysToExpiry === 0 ? "Expires today" : `${daysToExpiry} day${daysToExpiry === 1 ? "" : "s"} left`}
							</Tag>
						)}
						{!!details?.extensionCount && <Tag outline>{details.extensionCount} extension{details.extensionCount === 1 ? "" : "s"}</Tag>}
					</div>
					<div className="muted text-xs" style={{ marginTop: 8 }}>
						While conditionally closed, only timesheets, expenses, task updates and billing are allowed.
						{state === "conditional" && canSubmit && !inWindow && windowOpensOn && (
							<> From {fmtDay(windowOpensOn)} you can request an extension or submit the final closure.</>
						)}
					</div>
				</Card>
			)}

			{/* System checks */}
			{runChecks && <SystemChecks checks={checks} loading={checksQuery.isFetching} onRerun={() => checksQuery.refetch()} />}

			{/* PMO validation */}
			{canApprove && pending && (
				<Card title="PMO validation" subtitle={`${REQUEST_LABEL[pendingRequest]} request`}>
					<div className="flex-col gap-3" style={{ display: "flex" }}>
						<div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
							<div>
								<div className="muted text-xs">Request</div>
								<div className="text-sm strong">{REQUEST_LABEL[pendingRequest]}</div>
							</div>
							{(pendingRequest === "conditional" || pendingRequest === "extension") && (
								<div>
									<div className="muted text-xs">Grace period</div>
									<div className="text-sm strong">
										{details?.months} months → expires {fmtDay(approvalExpiry)}
									</div>
								</div>
							)}
							{isConditionalRecord && (
								<div>
									<div className="muted text-xs">Extensions so far</div>
									<div className="text-sm strong">{details?.extensionCount ?? 0}</div>
								</div>
							)}
						</div>
						<div>
							<div className="muted text-xs">Flagged checks at submission</div>
							{details?.flags?.length ? (
								<div className="flex items-center gap-2" style={{ flexWrap: "wrap", marginTop: 4 }}>
									{details.flags.map((f) => (
										<Tag key={f.check} color="amber">
											{f.label} ({f.count})
										</Tag>
									))}
								</div>
							) : (
								<div className="text-sm">None</div>
							)}
						</div>
						{details?.reason && (
							<div>
								<div className="muted text-xs">Reason</div>
								<div className="text-sm" style={{ whiteSpace: "pre-wrap" }}>
									{details.reason}
								</div>
							</div>
						)}
						{details?.signedDocument?.id && (
							<div>
								<div className="muted text-xs" style={{ marginBottom: 4 }}>
									Signed closure document
								</div>
								<FileAttachments attachments={[{ id: details.signedDocument.id, name: details.signedDocument.name }]} />
							</div>
						)}
						{rejecting && (
							<label className="notes-block">
								<span className="notes-label">Reject reason</span>
								<textarea
									className="inp"
									rows={3}
									autoFocus
									placeholder="Explain why the request is being returned to the PM"
									value={rejectReason}
									onChange={(e) => setRejectReason(e.target.value)}
								/>
							</label>
						)}
						<div className="flex items-center gap-2">
							<span style={{ flex: 1 }} />
							{rejecting ? (
								<>
									<button className="btn" onClick={() => setRejecting(false)} disabled={decideMut.isPending}>
										Cancel
									</button>
									<button
										className="btn danger"
										disabled={!rejectReason.trim() || decideMut.isPending}
										onClick={() => decideMut.mutate({ subaction: "REJECT", rejectReason: rejectReason.trim() })}
									>
										{decideMut.isPending ? "Rejecting…" : "Return to PM"}
									</button>
								</>
							) : (
								<>
									<button className="btn danger" onClick={() => setRejecting(true)} disabled={decideMut.isPending}>
										Reject
									</button>
									<button className="btn primary" onClick={() => decideMut.mutate({ subaction: "APPROVE" })} disabled={decideMut.isPending}>
										{decideMut.isPending ? "Approving…" : `Approve ${REQUEST_LABEL[pendingRequest].toLowerCase()}`}
									</button>
								</>
							)}
						</div>
					</div>
				</Card>
			)}
			{!canApprove && pending && (
				<Card title="PMO validation">
					<div className="muted text-sm">
						{REQUEST_LABEL[pendingRequest]} awaiting PMO approval{details?.submittedOn ? ` since ${details.submittedOn}` : ""}.
					</div>
				</Card>
			)}

			{/* Closure request */}
			{editable && (
				<Card
					title={state === "conditional" ? "Extend or close" : "Closure"}
					subtitle={
						state === "conditional"
							? "Request more time from the PMO, or submit the final closure"
							: "Choose a full closure, or a conditional closure while a customer dependency is outstanding"
					}
				>
					<div className="flex-col gap-4" style={{ display: "flex" }}>
						<div className="seg" role="radiogroup" aria-label="Closure type" style={{ alignSelf: "flex-start" }}>
							{modes.map((m) => (
								<button
									key={m}
									type="button"
									role="radio"
									aria-checked={mode === m}
									className={`seg-btn ${mode === m ? "active" : ""}`}
									onClick={() => setMode(m)}
								>
									{m === "closure" && state === "conditional" ? "Final closure" : m === "extension" ? "Request extension" : REQUEST_LABEL[m]}
								</button>
							))}
						</div>

						{needsPeriod && (
							<label className="notes-block" style={{ maxWidth: 260 }}>
								<span className="notes-label">{mode === "extension" ? "Extend by *" : "Grace period *"}</span>
								<select className="inp" value={months} onChange={(e) => setMonths(e.target.value ? Number(e.target.value) : "")}>
									<option value="">Select…</option>
									{PERIODS.map((p) => (
										<option key={p} value={p}>
											{p} months
										</option>
									))}
								</select>
								<span className="notes-hint">
									{mode === "extension" && expiry && months
										? `New expiry if approved: ${fmtDay(addMonths(expiry, Number(months)))}`
										: mode === "conditional"
											? "The grace period starts when the PMO approves."
											: ""}
								</span>
							</label>
						)}

						<label className="notes-block">
							<span className="notes-label">Reason{reasonRequired ? " *" : ""}</span>
							<textarea
								className="inp"
								rows={3}
								placeholder={
									mode === "closure"
										? "Explain any flagged checks (e.g. invoices due after closure)"
										: "Describe the customer dependency (e.g. DR site hardware not yet available)"
								}
								value={reason}
								onChange={(e) => setReason(e.target.value)}
							/>
							<span className="notes-hint">
								{needsPeriod
									? "Required for conditional closures and extensions."
									: flaggedCount > 0
										? `Required because ${flaggedCount} system check${flaggedCount === 1 ? " is" : "s are"} flagged.`
										: checksErrored
											? "Some checks couldn't run — the server will verify them on submit."
											: "Optional — all system checks passed."}
							</span>
						</label>

						<div className="notes-block">
							<span className="notes-label">
								Signed closure document{needsSigned ? " *" : " (optional)"}
							</span>
							<AttachmentPicker files={signed} onChange={setSigned} max={1} hint="the signed closure report (PDF, image or Word)" />
						</div>

						<div className="notes-block">
							<span className="notes-label">Other files (optional)</span>
							<AttachmentPicker
								files={others}
								onChange={setOthers}
								max={5}
								rowExtra={(f, i) => (
									<input
										className="inp"
										list="closure-file-categories"
										aria-label={`Category for ${f.name}`}
										placeholder="Category"
										value={categories[i] ?? ""}
										onChange={(e) => setCategories((prev) => prev.map((c, j) => (j === i ? e.target.value : c)))}
										style={{ width: 170, height: 28 }}
									/>
								)}
							/>
							<datalist id="closure-file-categories">
								{categorySuggestions.map((c) => (
									<option key={c} value={c} />
								))}
							</datalist>
						</div>
					</div>
				</Card>
			)}

			{/* Closure documents */}
			{existingFiles.length > 0 && (
				<Card title="Closure documents" subtitle={`${existingFiles.length} file${existingFiles.length === 1 ? "" : "s"}`}>
					<FileAttachments attachments={existingFiles} title="Closure documents" emptyTitle="No closure documents" />
				</Card>
			)}


			{/* Lessons learned */}
			<Card title="Lessons learned" subtitle={editable && needsLessons ? (lessonsRequired ? "Required before submission" : "Optional for this project") : undefined}>
				<div className="flex-col gap-4" style={{ display: "flex" }}>
					<div className="notes-block">
						<span className="notes-label">
							Classification
							{editable && lessonsRequired ? " *" : ""}
						</span>
						{editable && needsLessons ? (
							<div style={{ maxWidth: 360 }}>
								<Select
									ariaLabel="Lessons-learned classification"
									value={lessonClass}
									options={[
										{ value: "", label: lessonClassesQuery.isLoading ? "Loading…" : "Select…" },
										...lessonClasses.map((c) => ({ value: String(c.id), label: c.name })),
									]}
									onChange={setLessonClass}
									contentClassName="w-[360px]"
								/>
							</div>
						) : (
							<div className="text-sm" style={{ color: "var(--text-1)" }}>
								{details?.lessonClassification?.name || <span className="muted">—</span>}
							</div>
						)}
					</div>
					{(
						[
							["whatWentWell", "What went well", "What worked well on this project?"],
							["whatToImprove", "What to improve", "What could have been done better?"],
							["recommendation", "Recommendation", "Recommendations for future projects"],
						] as const
					).map(([key, label, placeholder]) => (
						<label key={key} className="notes-block">
							<span className="notes-label">
								{label}
								{editable && lessonsRequired ? " *" : ""}
							</span>
							{editable && needsLessons ? (
								<textarea
									className="inp"
									rows={3}
									placeholder={placeholder}
									value={lessons[key]}
									onChange={(e) => setLessons((prev) => ({ ...prev, [key]: e.target.value }))}
								/>
							) : (
								<div className="text-sm" style={{ whiteSpace: "pre-wrap", color: "var(--text-1)" }}>
									{lessons[key] || <span className="muted">—</span>}
								</div>
							)}
						</label>
					))}
				</div>

				<div className="flex items-center gap-2 mt-2">
					{missing.length > 0 && <span className="muted text-xs">Still needed: {missing.join(", ")}.</span>}
					<span style={{ flex: 1 }} />
					<button
						className="btn primary"
						disabled={submitMut.isPending}
						style={!canDoSubmit ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
						onClick={doSubmit}
					>
						{submitMut.isPending
							? "Submitting…"
							: mode === "conditional"
								? "Request conditional closure"
								: mode === "extension"
									? "Request extension"
									: "Submit closure"}
					</button>
				</div>
			</Card>
		</div>
	);
}

export default ProjectClosureTab;
