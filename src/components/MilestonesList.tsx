import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Flag, Loader2, Search, X } from "lucide-react";
import { ConfirmDialog, StatusTag } from "@/components/ui-kit";
import { FilterDropdown } from "@/components/FilterDropdown";
import { StatusSelect } from "@/components/StatusSelect";
import { fmtDate, isOverdue, relativeDate, TASK_STATUSES } from "@/lib/utils";

import { toast } from "sonner";
import { getProjectMilestones, getTaskProjectSummary, updateProjectTaskStatus } from "@/lib/data-api";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermission } from "@/context/UserContext";
import { mapMilestoneApiItems, MilestoneApiItem } from "@/lib/milestones-api";

export interface Milestone {
	id: string;
	name: string;
	status: string;
	milestone?: boolean;
	projectId: string;
	projectName: string;
	priority?: string;
	dueDate: string;
	parentId?: string;
}

const PRIORITIES = ["High", "Medium", "Low"];
const PRIORITY_DOT: Record<string, string> = {
	High: "prio-dot high",
	Medium: "prio-dot med",
	Low: "prio-dot low",
};

const STATUS_ID: Record<string, string> = Object.fromEntries(
	TASK_STATUSES.map((s) => [s.name, s.id]),
);

/** Projects per page in the all-projects list. */
const PROJECTS_PER_PAGE = 25;

export interface MilestonesListProps {
	params?: { projectId?: string, active?: boolean }
	showKpi?: boolean;
	emptyMessage?: string;
	readOnly?: boolean;
}

/**
 * Milestones grouped by project. On a project page it loads that project's milestones; the
 * all-projects page lists projects server-paged (with counts) and loads a project's milestones
 * only when it's expanded, so no request ever loads every milestone.
 */
export function MilestonesList({
	params,
	showKpi = true,
	emptyMessage = "No milestones match these filters.",
	readOnly: readOnlyProp = false,
}: MilestonesListProps) {
	// Only PM / PMO (holders of "tasks") may change milestone status; everyone else sees it as text.
	const canChangeStatus = usePermission("tasks");
	const readOnly = readOnlyProp || !canChangeStatus;
	const qc = useQueryClient();

	const allProjects = !params?.projectId;
	const [query, setQuery] = useState("");
	const [statuses, setStatuses] = useState<string[]>([]);
	const [priorities, setPriorities] = useState<string[]>([]);
	const [includeCompleted, setIncludeCompleted] = useState(false);
	const [page, setPage] = useState(1);
	const [expanded, setExpanded] = useState<Set<string>>(new Set());
	const [pendingStatus, setPendingStatus] = useState<{ milestone: Milestone; status: string } | null>(null);

	// Search / priority / "Show completed" run on the server; the status filter refines loaded rows.
	const debouncedQuery = useDebounce(query.trim(), 400);
	const serverFilters = useMemo(
		() => ({ q: debouncedQuery, priority: priorities, includeCompleted, active: !!params?.active }),
		[debouncedQuery, priorities, includeCompleted, params?.active],
	);
	useEffect(() => setPage(1), [serverFilters]);

	const summaryQuery = useQuery({
		queryKey: ["milestones", "summary", serverFilters, page],
		queryFn: () => getTaskProjectSummary({ kind: "milestone", page, pageSize: PROJECTS_PER_PAGE, ...serverFilters }),
		enabled: allProjects,
	});

	const loadKeys = allProjects ? [...expanded] : [params!.projectId!];
	const milestoneQueries = useQueries({
		queries: loadKeys.map((projectId) => ({
			queryKey: ["milestones", "project", projectId, serverFilters],
			queryFn: () => getProjectMilestones({ projectId, ...serverFilters }),
		})),
	});
	const dataStamp = milestoneQueries.map((q) => q.dataUpdatedAt).join(",");
	const rows = useMemo(
		() => mapMilestoneApiItems(milestoneQueries.flatMap((q) => q.data ?? []) as unknown as MilestoneApiItem[]),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[dataStamp, loadKeys.join(",")],
	);
	// Status changes are shown immediately, before the server confirms.
	const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
	useEffect(() => setStatusOverrides({}), [dataStamp]);

	const isKeyLoading = (key: string) => !!milestoneQueries[loadKeys.indexOf(key)]?.isLoading;
	const loading = allProjects ? summaryQuery.isLoading : isKeyLoading(params!.projectId!);
	useEffect(() => {
		if (summaryQuery.isError || milestoneQueries.some((q) => q.isError)) toast.error("Failed to load milestones");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [summaryQuery.isError, milestoneQueries.some((q) => q.isError)]);

	const onStatusChange = (milestone: Milestone, status: string) => {
		const statusId = STATUS_ID[status];
		if (!statusId || milestone.status === status) return;

		setStatusOverrides((o) => ({ ...o, [milestone.id]: status }));
		updateProjectTaskStatus({ id: milestone.id, statusId, recordType: "projecttask" })
			.then(() => qc.invalidateQueries({ queryKey: ["milestones"] }))
			.catch((err) => {
				setStatusOverrides((o) => {
					const next = { ...o };
					delete next[milestone.id];
					return next;
				});
				toast.error("Couldn't update milestone status", {
					description: err instanceof Error ? err.message : "Please try again.",
				});
			});
	};

	const milestones = useMemo(
		() =>
			rows
				.filter((t) => t.milestone)
				.map((m) => (statusOverrides[m.id] ? { ...m, status: statusOverrides[m.id]! } : m)),
		[rows, statusOverrides],
	);

	const TODAY = new Date()

	const statusOptions = [...new Set(milestones.map((m) => m.status))]
		.sort()
		.map((s) => ({ value: s, label: s }));

	const toggle = (v: string, cur: string[], set: (n: string[]) => void) =>
		set(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
	const hasFilters = statuses.length + priorities.length > 0 || !!query;
	const clearAll = () => {
		setStatuses([]);
		setPriorities([]);
		setQuery("");
	};

	const visible = useMemo(
		() =>
			milestones
				.filter((m) => {
					if (statuses.length && !statuses.includes(m.status)) return false;
					if (priorities.length && !priorities.includes(m.priority ?? "")) return false;
					if (query.trim()) {
						const q = query.trim().toLowerCase();
						const inName = m.name.toLowerCase().includes(q);
						const inProject = m.projectName?.toLowerCase().includes(q) ?? false;
						if (!inName && !inProject) return false;
					}
					return true;
				})
				.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
		[milestones, statuses, priorities, query],
	);

	/** Groups to render: one per summarised project (all-projects) or per project in the loaded rows. */
	const groups = useMemo(() => {
		const byProject = new Map<string, Milestone[]>();
		visible.forEach((m) => {
			if (!byProject.has(m.projectId)) byProject.set(m.projectId, []);
			byProject.get(m.projectId)!.push(m);
		});
		if (allProjects) {
			return (summaryQuery.data?.data ?? []).map((p) => {
				const id = String(p.project.id);
				return {
					key: id,
					label: p.project.name ?? "",
					items: byProject.get(id) ?? [],
					count: p.total,
					open: expanded.has(id),
					loading: isKeyLoading(id),
				};
			});
		}
		return [...byProject.entries()]
			.map(([id, items]) => ({
				key: id,
				label: items[0]?.projectName ?? "",
				items,
				count: items.length,
				open: true,
				loading: false,
			}))
			.sort((a, b) => a.label.localeCompare(b.label));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [visible, allProjects, summaryQuery.data, expanded, dataStamp]);

	const stats = useMemo(() => {
		if (allProjects) {
			const t = summaryQuery.data?.totals;
			return { total: t?.total ?? 0, done: t?.completed ?? 0, overdue: t?.overdue ?? 0, upcoming: t?.upcoming ?? 0 };
		}
		const soon = new Date(TODAY.getTime() + 30 * 86400000);
		return {
			total: milestones.length,
			done: milestones.filter((m) => m.status === "Completed").length,
			overdue: milestones.filter((m) => isOverdue(m.dueDate, m.status)).length,
			upcoming: milestones.filter(
				(m) =>
					m.status !== "Completed" &&
					new Date(m.dueDate) >= TODAY &&
					new Date(m.dueDate) <= soon,
			).length,
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [milestones, allProjects, summaryQuery.data]);

	const toggleProject = (id: string) =>
		setExpanded((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	const totalPages = Math.max(1, Math.ceil((summaryQuery.data?.totalCount ?? 0) / PROJECTS_PER_PAGE));

	const applyStatus = () => {
		if (!pendingStatus) return;
		const { milestone, status } = pendingStatus;
		onStatusChange?.(milestone, status);
		toast.success(`${milestone.name} → ${status}`);
		setPendingStatus(null);
	};

	if (loading) {
		return (
			<div className="ms-loading" role="status" aria-live="polite">
				<Loader2 size={28} className="spin" />
				<span>Loading milestones…</span>
			</div>
		);
	}

	return (
		<>
			{showKpi &&
				<div className="ms-stats mb-4">
					<div className="ms-stat">
						<span className="ms-stat-val">{stats.total}</span>
						<span className="ms-stat-lbl">Total</span>
					</div>
					<div className="ms-stat">
						<span className="ms-stat-val">{stats.upcoming}</span>
						<span className="ms-stat-lbl">Next 30 days</span>
					</div>
					<div className="ms-stat over">
						<span className="ms-stat-val">{stats.overdue}</span>
						<span className="ms-stat-lbl">Overdue</span>
					</div>
					<div className="ms-stat done">
						<span className="ms-stat-val">{stats.done}</span>
						<span className="ms-stat-lbl">Achieved</span>
					</div>
				</div>
			}

			<div className="tasks-bar">
				<div className="board-search">
					<Search size={13} />
					<input
						className="inp bare"
						placeholder="Search milestones or projects"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
					/>
					{query && (
						<button className="icon-btn xs" aria-label="Clear search" onClick={() => setQuery("")}>
							<X size={12} />
						</button>
					)}
				</div>
				<FilterDropdown
					label="Status"
					options={statusOptions}
					selected={statuses}
					onToggle={(v) => toggle(v, statuses, setStatuses)}
					onClear={() => setStatuses([])}
				/>
				<FilterDropdown
					label="Priority"
					options={PRIORITIES.map((p) => ({ value: p, label: p }))}
					selected={priorities}
					onToggle={(v) => toggle(v, priorities, setPriorities)}
					onClear={() => setPriorities([])}
				/>
				<label className="flex items-center gap-1.5 text-xs muted" style={{ whiteSpace: "nowrap" }}>
					<input
						type="checkbox"
						checked={includeCompleted}
						onChange={(e) => setIncludeCompleted(e.target.checked)}
					/>
					Show achieved
				</label>
				{hasFilters && (
					<button className="btn ghost sm" onClick={clearAll}>
						Clear all
					</button>
				)}
			</div>

			{groups.length === 0 && (
				<div className="muted" style={{ padding: 40, textAlign: "center" }}>
					{emptyMessage}
				</div>
			)}

			{groups.map((g) => (
				<section className="ms-group mt-4" key={g.key}>
					<div className="ms-group-head">
						{allProjects && (
							<button
								className={`tsec-caret ${g.open ? "open" : ""}`}
								aria-label={g.open ? "Collapse project" : "Expand project"}
								onClick={() => toggleProject(g.key)}
							>
								<ChevronDown size={14} />
							</button>
						)}
						{allProjects ? (
							<span
								className="ms-group-title"
								role="button"
								tabIndex={0}
								aria-expanded={g.open}
								style={{ cursor: "pointer" }}
								onClick={() => toggleProject(g.key)}
								onKeyDown={(e) => {
									if (e.key === "Enter" || e.key === " ") {
										e.preventDefault();
										toggleProject(g.key);
									}
								}}
							>
								{g.label}
							</span>
						) : (
							<span className="ms-group-title">{g.label}</span>
						)}
						<span className="ms-group-count">{g.count}</span>
						<span className="ms-group-rule" />
					</div>

					{g.open && (g.loading ? (
						<div className="muted text-xs" style={{ padding: "10px 4px" }}>
							Loading milestones…
						</div>
					) : g.items.length === 0 ? (
						<div className="muted text-xs" style={{ padding: "10px 4px" }}>
							{emptyMessage}
						</div>
					) : (
						<ol className="ms-timeline">
							{g.items.map((m) => {
								const done = m.status === "Completed";
								const over = isOverdue(m.dueDate, m.status);
								return (
									<li
										className={`ms-item ${done ? "done" : ""} ${over ? "over" : ""}`}
										key={m.id}
										style={{ cursor: "auto" }}
									>
										<span className="ms-marker" aria-hidden>
											<Flag size={11} />
										</span>
										<div className="ms-main">
											<div className="ms-title-row">
												<span
													className={PRIORITY_DOT[m.priority ?? ""] ?? "prio-dot none"}
													title={m.priority ? `${m.priority} priority` : "No priority"}
												/>
												<span className="ms-name">{m.name}</span>
											</div>
										</div>
										<div className="ms-meta">
											<span className="ms-date">
												<strong className={over ? "over" : ""}>{fmtDate(m.dueDate)}</strong>
												<em>{done ? "Achieved" : relativeDate(m.dueDate)}</em>
											</span>
											<div className="ms-actions" onClick={(e) => e.stopPropagation()}>
												{readOnly ? (
													<StatusTag status={m.status} />
												) : (
													<StatusSelect
														disabled={done}
														value={m.status}
														onChange={(s) => s !== m.status && setPendingStatus({ milestone: m, status: s })}
													/>
												)}
											</div>
										</div>
									</li>
								);
							})}
						</ol>
					))}
				</section>
			))}

			{allProjects && totalPages > 1 && (
				<div className="flex items-center justify-end gap-2" style={{ padding: "12px 4px" }}>
					<button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
						Previous
					</button>
					<span className="muted text-xs">
						Page {page} of {totalPages} · {summaryQuery.data?.totalCount ?? 0} projects
					</span>
					<button className="btn ghost sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
						Next
					</button>
				</div>
			)}

			<ConfirmDialog
				open={!!pendingStatus}
				title="Change milestone status?"
				message={
					pendingStatus
						? `"${pendingStatus.milestone.name}" will move from ${pendingStatus.milestone.status} to ${pendingStatus.status}. This updates the milestone for everyone on the project.`
						: ""
				}
				confirmLabel="Change status"
				danger={false}
				onClose={() => setPendingStatus(null)}
				onConfirm={applyStatus}
			/>
		</>
	);
}
