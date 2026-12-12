import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useDebounce } from "@/hooks/useDebounce";
import { ArrowUpRight, CalendarDays, CheckCircle2, ChevronDown, List, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { PageHead, AvatarStack, ConfirmDialog, StatusTag } from "@/components/ui-kit";
import { TaskCalendar } from "@/components/TaskCalendar";
import { FilterDropdown } from "@/components/FilterDropdown";
import { StatusSelect } from "@/components/StatusSelect";
import { fmtDate, isOverdue, TASK_STATUSES } from "@/lib/utils";
import { addWorkingDays, outsideWindow, workingDaysBetween } from "@/lib/allocation-holidays";
import {
	addProjectNote,
	getProjectTaskDetails,
	getProjectTasks,
	getTaskProjectSummary,
	updateProjectTask,
	updateProjectTaskStatus,
	type ProjectTaskDetails,
} from "@/lib/data-api";
import { mapTaskApiItems, TaskApiItem } from "@/lib/tasks-api";
import { usePermission, useUser } from "@/context/UserContext";

export interface Task {
	id: string;
	name: string;
	status: string;
	milestone?: boolean;
	summary?: boolean;
	projectId: string;
	projectName: string;
	priority?: string;
	dueDate: string;
	parentId?: string;
	mine?: boolean;
	assignees?: any;
	recordType?: string;
	/** Set at runtime by mapTaskApiItems (not on the wire type). */
	startDate?: string;
	estHours?: number;
	/** 0–100, parsed from the wire's percentageWorkComplete string. */
	percentComplete?: number;
}

const PRIORITIES = ["High", "Medium", "Low"];
const PRIORITY_DOT: Record<string, string> = {
	High: "prio-dot high",
	Medium: "prio-dot med",
	Low: "prio-dot low",
};
const VIEWS = [
	{ id: "all", label: "All" },
	{ id: "mine", label: "Assigned to me" },
	{ id: "overdue", label: "Overdue" },
	{ id: "open", label: "Open" },
];

/** Projects per page in the all-projects list. */
const PROJECTS_PER_PAGE = 25;
/** Expand key of the caller's presales (CRM) tasks section. */
const CRM_KEY = "crm";

const STATUS_ID: Record<string, string> = Object.fromEntries(
	TASK_STATUSES.map((s) => [s.name, s.id]),
);

export function TasksList({
	title = "Tasks",
	crumbs = ["Portfolio", "Tasks"],
	params,
	onChange,
	readOnly = false,
}: {
	title?: string;
	crumbs?: string[];
	params?: { projectId?: string, active?: boolean }
	onChange?: (next: Task[]) => void;
	readOnly?: boolean;
}) {
	const [rows, setRows] = useState<Task[]>([]);

	const [view, setView] = useState("all");
	const [mode, setMode] = useState<"list" | "calendar">("list");

	const [viewOpen, setViewOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [projects, setProjects] = useState<string[]>([]);
	const [assignees, setAssignees] = useState<string[]>([]);
	const [priorities, setPriorities] = useState<string[]>([]);
	const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
	const [pendingStatus, setPendingStatus] = useState<{ task: Task; status: string } | null>(null);

	const navigate = useNavigate();
	// Only PMO/PM (and admin) may edit task fields; every other role is view-only.
	// Adding notes stays open to all roles. `readOnly` (e.g. a closed project or a
	// view-only project context) forces the list into a non-editable state as well.
	const canEdit = usePermission("tasks") && !readOnly;
	// ADD_PROJECT_NOTES is refused for the read-only executive and finance roles.
	const roleId = useUser().user.roleId;
	const canAddNote = roleId !== "executive_director" && roleId !== "finance_team";
	// Task-information modal (loaded on row click via GET_PROJECT_TASK_DETAILS).
	const [editing, setEditing] = useState<Task | null>(null);
	const [detail, setDetail] = useState<ProjectTaskDetails | null>(null);
	const [detailLoading, setDetailLoading] = useState(false);
	const [infoTab, setInfoTab] = useState("Resources");
	const [edit, setEdit] = useState<{ name: string; description: string; startDate: string; estimatedWork: number }>({
		name: "",
		description: "",
		startDate: "",
		estimatedWork: 0,
	});
	// Project-task-only fields (not on CRM tasks); seeded from GET_PROJECT_TASK_DETAILS.
	const EMPTY_EXTRA = { baselineStart: "", baselineEnd: "", isNonBillable: false };
	const [extra, setExtra] = useState(EMPTY_EXTRA);
	const isProjectTask = editing?.recordType !== "task";
	// % complete lives on each resource allocation (keyed by allocation id) and only applies
	// when that allocation's resource type isn't Internal (the default).
	const [allocs, setAllocs] = useState<Record<string, { resourceType: string; percent: number | ""; initial: number | "" }>>({});
	const isExternalType = (type?: string) => !!type && type !== "1";
	const badBaseline = !!(extra.baselineStart && extra.baselineEnd && extra.baselineEnd < extra.baselineStart);
	const [noteDraft, setNoteDraft] = useState("");
	const [savingTask, setSavingTask] = useState(false);
	const [postingNote, setPostingNote] = useState(false);

	const INFO_TABS = ["Resources", "Predecessors", "Notes"];

	// End date is derived from Start date + Estimated work in working days (weekends excluded).
	const computedEndDate = useMemo(() => {
		if (edit.startDate) {
			const end = addWorkingDays(edit.startDate, Number(edit.estimatedWork) || 0);
			if (end) return end;
		}
		return detail?.endDate || editing?.dueDate || "";
	}, [edit.startDate, edit.estimatedWork, detail?.endDate, editing?.dueDate]);

	// The task's dates are the authority: its resources must sit inside them (they're moved on the allocation board).
	const taskStart = edit.startDate;
	const taskEnd = computedEndDate;
	const resourcesOutside =
		detail && isProjectTask
			? detail.resources.filter((r) => outsideWindow(r.startDate, r.endDate, { start: taskStart, end: taskEnd }))
			: [];

	const openTask = (t: Task) => {
		setEditing(t);
		setDetail(null);
		setInfoTab("Resources");
		setNoteDraft("");
		setExtra(EMPTY_EXTRA);
		setAllocs({});
		// Seed editable fields from the already-loaded row; the detail call refines them.
		setEdit({
			name: t.name,
			description: "",
			startDate: t.startDate ?? "",
			estimatedWork: Math.max(0, (t.estHours ?? 0) / 8),
		});
		setDetailLoading(true);
		getProjectTaskDetails(t.id, t.recordType)
			.then((d) => {
				setDetail(d);
				setEdit((prev) => ({
					name: d.name || prev.name,
					description: d.description ?? prev.description,
					startDate: d.startDate || prev.startDate,
					estimatedWork: d.totalDays != null ? d.totalDays : prev.estimatedWork,
				}));
				setExtra({
					baselineStart: d.baselineStart ?? "",
					baselineEnd: d.baselineEnd ?? "",
					isNonBillable: !!d.isNonBillable,
				});
				setAllocs(
					Object.fromEntries(
						d.resources
							.filter((r) => r.allocationId)
							.map((r) => [r.allocationId!, { resourceType: r.resourceType || "1", percent: r.percentComplete ?? "", initial: r.percentComplete ?? "" }]),
					),
				);
			})
			.catch((err) =>
				toast.error("Couldn't load task details", {
					description: err instanceof Error ? err.message : "Please try again.",
				}),
			)
			.finally(() => setDetailLoading(false));
	};

	const closeTask = () => {
		setEditing(null);
		setDetail(null);
	};

	const saveTask = () => {
		if (!editing || !edit.name.trim() || savingTask || badBaseline || resourcesOutside.length) return;
		const target = editing;
		setSavingTask(true);
		updateProjectTask({
			id: target.id,
			name: edit.name.trim(),
			description: edit.description,
			startDate: taskStart,
			endDate: taskEnd || undefined,
			estimatedWork: Number(edit.estimatedWork) || 0,
			// Only send project-task fields once the details have loaded, so a failed load can't blank them.
			...(detail && isProjectTask
				? {
						baselineStart: extra.baselineStart,
						baselineEnd: extra.baselineEnd,
						isNonBillable: extra.isNonBillable,
						// Only changed % on non-internal resources; the backend hands these to the external timesheet MR.
						resourceProgress: Object.entries(allocs)
							.filter(([, a]) => isExternalType(a.resourceType) && a.percent !== "" && a.percent !== a.initial)
							.map(([allocationId, a]) => ({ allocationId, percentComplete: a.percent as number })),
					}
				: {}),
		})
			.then(() => {
				updateRows(
					rows.map((r) =>
						r.id === target.id
							? { ...r, name: edit.name.trim(), startDate: taskStart, estHours: (Number(edit.estimatedWork) || 0) * 8 }
							: r,
					),
				);
				toast.success("Task updated");
				closeTask();
			})
			.catch((err) =>
				toast.error("Couldn't update task", {
					description: err instanceof Error ? err.message : "Please try again.",
				}),
			)
			.finally(() => setSavingTask(false));
	};

	const submitNote = () => {
		if (!editing || !noteDraft.trim() || postingNote) return;
		const taskId = editing.id;
		const recordType = editing.recordType;
		const note = noteDraft.trim();
		setPostingNote(true);
		addProjectNote({ taskId, note })
			.then(() => {
				setNoteDraft("");
				return getProjectTaskDetails(taskId, recordType);
			})
			.then((d) => {
				setDetail(d);
				toast.success("Note added");
			})
			.catch((err) =>
				toast.error("Couldn't add note", {
					description: err instanceof Error ? err.message : "Please try again.",
				}),
			)
			.finally(() => setPostingNote(false));
	};

	const onStatusChange = (task: Task, status: string) => {
		const statusId = STATUS_ID[status];
		if (!statusId || task.status === status) return;
		const prevStatus = task.status;

		setRows((prev) => prev.map((r) => (r.id === task.id ? { ...r, status } : r)));
		updateProjectTaskStatus({ id: task.id, statusId, recordType: task.recordType ?? "projecttask" }).catch((err) => {
			setRows((prev) => prev.map((r) => (r.id === task.id ? { ...r, status: prevStatus } : r)));
			setEditing((e) => (e && e.id === task.id ? { ...e, status: prevStatus } : e));
			toast.error("Couldn't update task status", {
				description: err instanceof Error ? err.message : "Please try again.",
			});
		});
	};

	// All-projects mode lists projects (server-paged, with counts) and loads a project's whole task tree
	// only when it's expanded; a project page loads just that project. Search, priority, view and
	// "Show completed" run on the server, so no request ever loads every task.
	const allProjects = !params?.projectId;
	const [page, setPage] = useState(1);
	const [includeCompleted, setIncludeCompleted] = useState(false);
	const [expanded, setExpanded] = useState<Set<string>>(new Set());
	const debouncedQuery = useDebounce(query.trim(), 400);
	const serverFilters = useMemo(
		() => ({
			q: allProjects ? debouncedQuery : "",
			priority: allProjects ? priorities : [],
			view: (allProjects ? view : "all") as "all" | "mine" | "overdue" | "open",
			includeCompleted,
			active: !!params?.active,
		}),
		[allProjects, debouncedQuery, priorities, view, includeCompleted, params?.active],
	);
	useEffect(() => setPage(1), [serverFilters]);

	const summaryQuery = useQuery({
		queryKey: ["tasks", "summary", serverFilters, page],
		queryFn: () => getTaskProjectSummary({ kind: "task", page, pageSize: PROJECTS_PER_PAGE, ...serverFilters }),
		enabled: allProjects,
	});

	const loadKeys = allProjects ? [...expanded] : [params!.projectId!];
	const taskQueries = useQueries({
		queries: loadKeys.map((key) => ({
			queryKey: ["tasks", "project", key, serverFilters],
			queryFn: () =>
				getProjectTasks(key === CRM_KEY ? { crm: true, ...serverFilters } : { projectId: key, ...serverFilters }),
		})),
	});
	const dataStamp = taskQueries.map((q) => q.dataUpdatedAt).join(",");
	useEffect(() => {
		setRows(mapTaskApiItems(taskQueries.flatMap((q) => q.data ?? []) as unknown as TaskApiItem[]));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [dataStamp, loadKeys.join(",")]);
	const isKeyLoading = (key: string) => !!taskQueries[loadKeys.indexOf(key)]?.isLoading;
	const loading = allProjects ? summaryQuery.isLoading : isKeyLoading(params!.projectId!);
	useEffect(() => {
		if (summaryQuery.isError || taskQueries.some((q) => q.isError)) toast.error("Failed to load tasks");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [summaryQuery.isError, taskQueries.some((q) => q.isError)]);

	const toggleProject = (key: string) =>
		setExpanded((prev) => {
			const next = new Set(prev);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});

	// Calendar: all-projects mode loads one month of due dates at a time (capped server-side).
	const [calMonth, setCalMonth] = useState(() => {
		const now = new Date();
		return { year: now.getUTCFullYear(), month: now.getUTCMonth() };
	});
	const calendarQuery = useQuery({
		queryKey: ["tasks", "calendar", calMonth, serverFilters],
		enabled: allProjects && mode === "calendar",
		queryFn: () => {
			const from = new Date(Date.UTC(calMonth.year, calMonth.month, 1)).toISOString().slice(0, 10);
			const to = new Date(Date.UTC(calMonth.year, calMonth.month + 1, 0)).toISOString().slice(0, 10);
			return getProjectTasks({ from, to, ...serverFilters });
		},
	});

	const updateRows = (next: Task[]) => {
		setRows(next);
		onChange?.(next);
	};

	const setStatus = (task: Task, status: string) => {
		if (status === task.status) return;
		setPendingStatus({ task, status });
	};

	const applyStatus = () => {
		if (!pendingStatus) return;
		const { task, status } = pendingStatus;
		updateRows(rows.map((r) => (r.id === task.id ? { ...r, status } : r)));
		// Keep the open Task Details in step when the change was made from there.
		setEditing((e) => (e && e.id === task.id ? { ...e, status } : e));
		void onStatusChange?.(task, status);
		toast.success(`${task.name} → ${status}`);
		setPendingStatus(null);
	};

	const projectOptions = [...new Set(rows.map((t) => t.projectName))]
		.sort()
		.map((p) => ({ value: p, label: p }));
	const assigneeOptions = [...new Set(rows.flatMap((t) => t.assignees))]
		.sort()
		.map((a) => ({ value: a, label: a }));

	const toggle = (v: string, cur: string[], set: (n: string[]) => void) =>
		set(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
	const activeFilterCount = projects.length + assignees.length + priorities.length;
	const clearAll = () => {
		setProjects([]);
		setAssignees([]);
		setPriorities([]);
		setQuery("");
	};

	const matches = (t: Task) => {
		if (t.milestone) return false;
		if (projects.length && !projects.includes(t.projectName)) return false;
		if (assignees.length && !t.assignees.some((n: any) => assignees.includes(n))) return false;
		if (priorities.length && !priorities.includes(t.priority ?? "")) return false;
		if (query.trim()) {
			const q = query.trim().toLowerCase();
			const inName = t.name.toLowerCase().includes(q);
			const inProject = t.projectName?.toLowerCase().includes(q) ?? false;
			if (!inName && !inProject) return false;
		}
		if (view === "mine" && !t.mine) return false;
		if (view === "overdue" && !isOverdue(t.dueDate, t.status)) return false;
		if (view === "open" && t.status === "Completed") return false;
		return true;
	};

	const calendarTasks = useMemo(() => {
		// Leaf tasks only (summaries roll up their children).
		const source = allProjects
			? mapTaskApiItems((calendarQuery.data ?? []) as unknown as TaskApiItem[])
			: rows;
		const parentIds = new Set(source.map((r) => r.parentId).filter(Boolean));
		return source.filter((t) => matches(t) && !parentIds.has(t.id));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [rows, calendarQuery.data, allProjects, view, query, projects, assignees, priorities]);

	const sections = useMemo(() => {
		const byId = new Map(rows.map((t) => [t.id, t]));
		// keep ancestors of matching tasks so the tree stays intact
		const visibleIds = new Set<string>();
		rows.filter(matches).forEach((t) => {
			visibleIds.add(t.id);
			let p = t.parentId ? byId.get(t.parentId) : undefined;
			const guard = new Set<string>();
			while (p && !guard.has(p.id)) {
				guard.add(p.id);
				visibleIds.add(p.id);
				p = p.parentId ? byId.get(p.parentId) : undefined;
			}
		});
		const visible = rows.filter((t) => visibleIds.has(t.id));
		const childrenOf = new Map<string, Task[]>();
		const roots: Task[] = [];
		visible.forEach((t) => {
			const parent = t.parentId && visibleIds.has(t.parentId) ? t.parentId : "";
			if (!parent) roots.push(t);
			else childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), t]);
		});

		const map = new Map<string, { key: string; title: string; roots: Task[]; count: number }>();
		roots.forEach((t) => {
			const key = `proj-${t.projectId}`;
			if (!map.has(key)) map.set(key, { key, title: t.projectName, roots: [], count: 0 });
			map.get(key)!.roots.push(t);
		});
		map.forEach((sec) => {
			const countTree = (t: Task): number =>
				1 + (childrenOf.get(t.id) ?? []).reduce((n, c) => n + countTree(c), 0);
			sec.count = sec.roots.reduce((n, t) => n + countTree(t), 0);
		});
		return { list: [...map.values()], childrenOf };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [rows, view, query, projects, assignees, priorities]);


	const stats = useMemo(() => {
		const base = rows.filter((t) => !t.milestone);
		return {
			total: base.length,
			progress: base.filter((t) => t.status === "In Progress").length,
			overdue: base.filter((t) => isOverdue(t.dueDate, t.status)).length,
			done: base.filter((t) => t.status === "Completed").length,
		};
	}, [rows]);

	const toggleSection = (key: string) =>
		setCollapsed((prev) => {
			const next = new Set(prev);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});

	/** Sections to render: a project page shows its loaded tree; the all-projects list shows one
	 *  section per summarised project (plus presales), whose tasks load when it's expanded. */
	const displaySections = useMemo(() => {
		if (!allProjects) {
			return sections.list.map((sec) => ({
				...sec,
				overdue: undefined as number | undefined,
				open: !collapsed.has(sec.key),
				onToggle: () => toggleSection(sec.key),
				loading: false,
			}));
		}
		const byKey = new Map(sections.list.map((s) => [s.key, s]));
		const out = (summaryQuery.data?.data ?? []).map((p) => ({
			key: `proj-${p.project.id}`,
			title: p.project.name ?? "",
			roots: (byKey.get(`proj-${p.project.id}`)?.roots ?? []).filter((t) => t.recordType !== "task"),
			count: p.total,
			overdue: p.overdue as number | undefined,
			open: expanded.has(String(p.project.id)),
			onToggle: () => toggleProject(String(p.project.id)),
			loading: isKeyLoading(String(p.project.id)),
		}));
		const crmCount = summaryQuery.data?.crmCount ?? 0;
		if (crmCount > 0) {
			out.unshift({
				key: CRM_KEY,
				title: "Presales tasks",
				roots: sections.list.flatMap((s) => s.roots.filter((t) => t.recordType === "task")),
				count: crmCount,
				overdue: undefined,
				open: expanded.has(CRM_KEY),
				onToggle: () => toggleProject(CRM_KEY),
				loading: isKeyLoading(CRM_KEY),
			});
		}
		return out;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [allProjects, sections, collapsed, summaryQuery.data, expanded, dataStamp]);
	const totalPages = Math.max(1, Math.ceil((summaryQuery.data?.totalCount ?? 0) / PROJECTS_PER_PAGE));

	return (
		<>
			<div className="tasks-page">
				<div className="tasks-bar">
					<div className="tview-seg" role="group" aria-label="View mode">
						<button
							className={mode === "list" ? "on" : ""}
							aria-pressed={mode === "list"}
							onClick={() => setMode("list")}
						>
							<List size={13} />
							List
						</button>
						<button
							className={mode === "calendar" ? "on" : ""}
							aria-pressed={mode === "calendar"}
							onClick={() => setMode("calendar")}
						>
							<CalendarDays size={13} />
							Calendar
						</button>
					</div>

					<div className="view-select">
						<span className="muted text-xs">Task:</span>
						<button className="view-select-btn" onClick={() => setViewOpen((v) => !v)}>
							{VIEWS.find((v) => v.id === view)?.label}
							<ChevronDown size={12} />
						</button>
						{viewOpen && (
							<div className="filter-dd-menu" role="listbox">
								{VIEWS.map((v) => (
									<button
										key={v.id}
										className={`filter-dd-item ${v.id === view ? "on" : ""}`}
										onClick={() => {
											setView(v.id);
											setViewOpen(false);
										}}
									>
										{v.label}
									</button>
								))}
							</div>
						)}
					</div>

					<div className="board-search">
						<Search size={13} />
						<input
							className="inp bare"
							placeholder="Search tasks or projects"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
						/>
						{query && (
							<button className="icon-btn xs" aria-label="Clear search" onClick={() => setQuery("")}>
								<X size={12} />
							</button>
						)}
					</div>
					{/* The all-projects list is already grouped by project (and searchable by project name). */}
					{!allProjects && (
						<FilterDropdown
							label="Project"
							options={projectOptions}
							selected={projects}
							onToggle={(v) => toggle(v, projects, setProjects)}
							onClear={() => setProjects([])}
						/>
					)}
					<FilterDropdown
						label="Assignee"
						options={assigneeOptions}
						selected={assignees}
						onToggle={(v) => toggle(v, assignees, setAssignees)}
						onClear={() => setAssignees([])}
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
						Show completed
					</label>
					{(activeFilterCount > 0 || query) && (
						<button className="btn ghost sm" onClick={clearAll}>
							Clear all
						</button>
					)}
				</div>

				{loading ? (
					<div className="center" style={{ padding: 64 }}>
						<span className="spinner" aria-label="Loading tasks" />
						<div className="muted text-sm" style={{ marginTop: 10 }}>
							Loading tasks…
						</div>
					</div>
				) : mode === "calendar" ? (
					<TaskCalendar
						tasks={calendarTasks}
						onMonthChange={(year, month) => setCalMonth({ year, month })}
					/>
				) : (
					<>
						{displaySections.length === 0 && (
							<div className="muted" style={{ padding: 40, textAlign: "center" }}>
								Nothing here — this view is clear.
							</div>
						)}

						{displaySections.map((sec) => {
							const open = sec.open;
							const renderNode = (t: Task, depth: number): React.ReactNode => {
								const kids = sections.childrenOf.get(t.id) ?? [];
								const done = t.status === "Completed";
								const overdue = isOverdue(t.dueDate, t.status);
								const expanded = !collapsed.has(t.id);
								return (
									<div key={t.id}>
										<div
											className={`trow ${done ? "done" : ""} ${t.summary ? "is-summary" : ""}`}
											style={{ paddingLeft: 10 + depth * 18 }}
											onClick={() => openTask(t)}
										>
											{kids.length > 0 ? (
												<button
													className={`trow-caret ${expanded ? "open" : ""}`}
													aria-label={expanded ? "Collapse" : "Expand"}
													onClick={(e) => {
														e.stopPropagation();
														toggleSection(t.id);
													}}
												>
													<ChevronDown size={13} />
												</button>
											) : (
												<span className="trow-caret ghost" />
											)}
											{canEdit ? (
												<button
													className={`trow-check ${done ? "on" : ""}`}
													aria-label={done ? "Mark as in progress" : "Mark as completed"}
													onClick={(e) => {
														e.stopPropagation();
														setStatus(t, done ? "In Progress" : "Completed");
													}}
												>
													<CheckCircle2 size={16} />
												</button>
											) : (
												<span className={`trow-check ${done ? "on" : ""}`} aria-hidden="true">
													<CheckCircle2 size={16} />
												</span>
											)}
											<span
												className={PRIORITY_DOT[t.priority ?? ""] ?? "prio-dot none"}
												title={t.priority ? `${t.priority} priority` : "No priority"}
											/>
											<span className="trow-name">{t.name}</span>

											<span className="trow-tail">
												<span
													className={`trow-priority ${t.priority ? `prio-${t.priority.toLowerCase()}` : ""}`}
													title={`${t.priority ?? "No"} priority`}
												>
													{t.priority ?? "—"}
												</span>

												<span
													className="trow-pct"
													title={`${Math.round(t.percentComplete ?? (done ? 100 : 0))}% complete`}
												>
													<span className="trow-pct-bar">
														<span
															className="trow-pct-fill"
															style={{ width: `${t.percentComplete ?? (done ? 100 : 0)}%` }}
														/>
													</span>
													<span className="trow-pct-num">
														{Math.round(t.percentComplete ?? (done ? 100 : 0))}%
													</span>
												</span>

												<span className={`trow-date ${overdue ? "over" : ""}`}>
													{fmtDate(t.dueDate)}
												</span>

												<span className="trow-labels" onClick={(e) => e.stopPropagation()}>
													{canEdit ? (
														<StatusSelect value={t.status} onChange={(s) => setStatus(t, s)} />
													) : (
														<StatusTag status={t.status} />
													)}
													{t.assignees.length > 0 && <AvatarStack ids={t.assignees} max={2} />}
												</span>
											</span>
										</div>
										{expanded && kids.map((c) => renderNode(c, depth + 1))}
									</div>
								);
							};
							return (
								<section className="tsec" key={sec.key}>
									<div className="tsec-head">
										<button
											className={`tsec-caret ${open ? "open" : ""}`}
											aria-label={open ? "Collapse section" : "Expand section"}
											onClick={sec.onToggle}
										>
											<ChevronDown size={14} />
										</button>
										<span
											className="tsec-pill"
											role="button"
											tabIndex={0}
											aria-expanded={open}
											style={{ cursor: "pointer" }}
											onClick={sec.onToggle}
											onKeyDown={(e) => {
												if (e.key === "Enter" || e.key === " ") {
													e.preventDefault();
													sec.onToggle();
												}
											}}
										>
											{sec.title}
										</span>
										<span className="tsec-count">{sec.count}</span>
										{!!sec.overdue && <span className="tsec-count" style={{ color: "var(--red)" }}>{sec.overdue} overdue</span>}
										<span className="tsec-spacer" />
										<span className="tsec-col prio">Priority</span>
										<span className="tsec-col">Progress</span>
										<span className="tsec-col">Deadline</span>
										<span className="tsec-col wide">Labels</span>
									</div>

									{open && (
										<div className="tsec-body">
											{sec.loading ? (
												<div className="muted text-xs" style={{ padding: "10px 16px" }}>
													Loading tasks…
												</div>
											) : sec.roots.length === 0 ? (
												<div className="muted text-xs" style={{ padding: "10px 16px" }}>
													No tasks match the filters.
												</div>
											) : (
												sec.roots.map((t) => renderNode(t, 0))
											)}
										</div>
									)}
								</section>
							);
						})}

						{allProjects && totalPages > 1 && (
							<div className="flex items-center justify-end gap-2" style={{ padding: "12px 4px" }}>
								<button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
									Previous
								</button>
								<span className="muted text-xs">
									Page {page} of {totalPages} · {summaryQuery.data?.totalCount ?? 0} projects
								</span>
								<button
									className="btn ghost sm"
									disabled={page >= totalPages}
									onClick={() => setPage((p) => p + 1)}
								>
									Next
								</button>
							</div>
						)}

					</>
				)}
			</div>

			{editing && (
				<div className="scrim">
					<div
						className="modal modal-lg"
						role="dialog"
						aria-modal="true"
						aria-label="Task information"
					>
						<div className="modal-head">
							<div className="min-w-0">
								<div className="modal-title break-words">{edit.name || editing.name || "Task details"}</div>
								<div className="modal-sub break-words">
									{(detail?.project?.name || editing.projectName) ?? "—"} · {editing.status}
								</div>
							</div>
							<span className="spacer" />
							<button className="icon-btn" aria-label="Close task information" onClick={closeTask}>
								<X size={16} />
							</button>
						</div>

						{/* Task info header — editable for PMO/PM, read-only for other roles */}
						<div
							className="task-detail-head"
							style={{ padding: "14px 20px", borderBottom: "1px solid var(--border)", display: "grid", gap: 12 }}
						>
							{detailLoading && !detail ? (
								<span className="muted text-xs">Loading task details…</span>
							) : (
								<>
									<div className="grid" style={{ gap: 12, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
										<label className="field">
											<span className="field-label">Name</span>
											{canEdit ? (
												<input
													className="inp"
													value={edit.name}
													onChange={(e) => setEdit((p) => ({ ...p, name: e.target.value }))}
												/>
											) : (
												<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>
													{edit.name || "—"}
												</div>
											)}
										</label>

										<div className="field">
											<span className="field-label">Status</span>
											{/* Same rules as the list: confirm first, then UPDATE_PROJECT_TASK_STATUS. */}
											<span style={{ paddingTop: 2 }}>
												{canEdit ? (
													<StatusSelect value={editing.status} onChange={(s) => setStatus(editing, s)} />
												) : (
													<StatusTag status={editing.status} />
												)}
											</span>
										</div>
									</div>

									<label className="field">
										<span className="field-label">Description</span>
										{canEdit ? (
											<textarea
												className="inp"
												rows={2}
												value={edit.description}
												onChange={(e) => setEdit((p) => ({ ...p, description: e.target.value }))}
											/>
										) : (
											<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2, whiteSpace: "pre-wrap" }}>
												{edit.description || "—"}
											</div>
										)}
									</label>

									<div className="grid" style={{ gap: 12, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
										<label className="field">
											<span className="field-label">Estimated work (days)</span>
											{/* With resources, the task's work is the sum of its resource lines (the backend won't override it). */}
											{canEdit && !(isProjectTask && detail?.resources.length) ? (
												<input
													className="inp"
													type="number"
													min="0"
													step="0.5"
													value={edit.estimatedWork}
													onChange={(e) => setEdit((p) => ({ ...p, estimatedWork: Number(e.target.value) }))}
												/>
											) : (
												<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>
													{edit.estimatedWork || 0}
													{canEdit && <span className="notes-hint"> · Set by the resource lines</span>}
												</div>
											)}
										</label>
										<label className="field">
											<span className="field-label">Start date</span>
											{canEdit ? (
												<input
													className="inp"
													type="date"
													value={taskStart}
													aria-invalid={resourcesOutside.length > 0}
													onChange={(e) => setEdit((p) => ({ ...p, startDate: e.target.value }))}
												/>
											) : (
												<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>
													{taskStart ? fmtDate(taskStart) : "—"}
												</div>
											)}
										</label>
										<label className="field">
											<span className="field-label">End date</span>
											{canEdit ? (
												// NetSuite derives a task's end date from start + estimated work,
												// so editing the end date recalculates the estimated work.
												<input
													className="inp"
													type="date"
													value={taskEnd}
													min={taskStart || undefined}
													aria-invalid={resourcesOutside.length > 0}
													onChange={(e) => {
														const end = e.target.value;
														if (!end || !edit.startDate || end < edit.startDate) return;
														setEdit((p) => ({ ...p, estimatedWork: workingDaysBetween(p.startDate, end) }));
													}}
												/>
											) : (
												<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>
													{taskEnd ? fmtDate(taskEnd) : "—"}
												</div>
											)}
										</label>
									</div>
									{resourcesOutside.length > 0 && (
										<span className="text-xs" style={{ color: "var(--red)" }}>
											These dates leave allocations outside the task:{" "}
											{resourcesOutside
												.map((r) => `${r.employee?.name || "Resource"} (${fmtDate(r.startDate)} – ${fmtDate(r.endDate)})`)
												.join(", ")}
											. Adjust them on the Resource Allocation board first.
										</span>
									)}

									{detail && isProjectTask && (
										<div className="grid" style={{ gap: 12, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
											<label className="field">
												<span className="field-label">Baseline start</span>
												{canEdit ? (
													<input
														className="inp"
														type="date"
														value={extra.baselineStart}
														onChange={(e) => setExtra((p) => ({ ...p, baselineStart: e.target.value }))}
													/>
												) : (
													<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>
														{extra.baselineStart ? fmtDate(extra.baselineStart) : "—"}
													</div>
												)}
											</label>
											<label className="field">
												<span className="field-label">Baseline end</span>
												{canEdit ? (
													<input
														className="inp"
														type="date"
														value={extra.baselineEnd}
														min={extra.baselineStart || undefined}
														aria-invalid={badBaseline}
														onChange={(e) => setExtra((p) => ({ ...p, baselineEnd: e.target.value }))}
													/>
												) : (
													<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>
														{extra.baselineEnd ? fmtDate(extra.baselineEnd) : "—"}
													</div>
												)}
												{badBaseline && (
													<span className="text-xs" style={{ color: "var(--red)" }}>
														Baseline end can't be before baseline start.
													</span>
												)}
											</label>
											<label className="field">
												<span className="field-label">Actual start</span>
												<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>
													{detail.actualStart ? fmtDate(detail.actualStart) : "—"}
												</div>
											</label>
											<label className="field">
												<span className="field-label">Actual end</span>
												<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>
													{detail.actualEnd ? fmtDate(detail.actualEnd) : "—"}
												</div>
											</label>
											<label className="field">
												<span className="field-label">Actual hours</span>
												<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>
													{detail.actualHours ?? 0}
												</div>
											</label>
											<label className="field">
												<span className="field-label">Is non-billable</span>
												{canEdit ? (
													<span className="flex items-center gap-2 text-sm" style={{ paddingTop: 6 }}>
														<input
															type="checkbox"
															checked={extra.isNonBillable}
															onChange={(e) => setExtra((p) => ({ ...p, isNonBillable: e.target.checked }))}
														/>
														Non-billable
													</span>
												) : (
													<div className="text-sm" style={{ color: "var(--text-1)", paddingTop: 2 }}>{extra.isNonBillable ? "Yes" : "No"}</div>
												)}
											</label>
										</div>
									)}
								</>
							)}
						</div>

						<div className="modal-tabs" role="tablist" aria-label="Task information sections">
							{INFO_TABS.map((tab) => (
								<button
									key={tab}
									role="tab"
									aria-selected={infoTab === tab}
									className={`modal-tab ${infoTab === tab ? "active" : ""}`}
									onClick={() => setInfoTab(tab)}
								>
									{tab}
								</button>
							))}
						</div>

						<div className="modal-body" role="tabpanel" aria-label={infoTab}>
							{detailLoading && !detail ? (
								<div className="center" style={{ padding: 32 }}>
									<span className="spinner" aria-label="Loading task details" />
								</div>
							) : (
								<>
									{infoTab === "Resources" && (
										<>
											<div className="flex items-center justify-between gap-2" style={{ marginBottom: 12 }}>
												<span className="muted text-xs">Resource allocation is managed on the allocation board.</span>
												{canEdit && (
													<button
														className="btn sm"
														onClick={() =>
															navigate(
																`/allocation?projects=${encodeURIComponent(editing.projectId)}&names=${encodeURIComponent(editing.projectName)}`,
															)
														}
													>
														<ArrowUpRight size={14} /> Update allocation
													</button>
												)}
											</div>
											<div className="table-wrap">
												<table className="table">
													<thead>
														<tr>
															<th>Resource</th>
															<th>Description</th>
															<th className="num">Est. work (h)</th>
															<th>Start</th>
															<th>End</th>
															<th className="num">% complete</th>
														</tr>
													</thead>
													<tbody>
														{(detail?.resources?.length ?? 0) === 0 ? (
															<tr>
																<td colSpan={6} className="muted text-xs">No resources allocated.</td>
															</tr>
														) : (
															detail!.resources.map((r, i) => (
																<tr key={i}>
																	<td className="strong">{r.employee?.name || "—"}</td>
																	<td className="muted">{r.description || "—"}</td>
																	<td className="num">{r.estimatedWork ?? "—"}</td>
																	<td>{r.startDate ? fmtDate(r.startDate) : "—"}</td>
																	<td>{r.endDate ? fmtDate(r.endDate) : "—"}</td>
																	{(() => {
																		const a = r.allocationId ? allocs[r.allocationId] : undefined;
																		const type = a?.resourceType || r.resourceType || "1";
																		const external = isExternalType(type);
																		return (
																			<>
																				<td className="num">
																					{/* % complete only applies to non-internal resources. */}
																					{!external ? (
																						<span className="muted">—</span>
																					) : canEdit && a ? (
																						<input
																							className="inp num-inp"
																							type="number"
																							min="0"
																							max="100"
																							step="1"
																							style={{ width: 80 }}
																							aria-label={`% complete for ${r.employee?.name ?? "resource"}`}
																							value={a.percent}
																							onChange={(e) => {
																								const raw = e.target.value;
																								const id = r.allocationId!;
																								setAllocs((p) => ({
																									...p,
																									[id]: { ...p[id]!, percent: raw === "" ? "" : Math.min(100, Math.max(0, Number(raw))) },
																								}));
																							}}
																						/>
																					) : a && a.percent !== "" ? (
																						`${a.percent}%`
																					) : (
																						<span className="muted">—</span>
																					)}
																				</td>
																			</>
																		);
																	})()}
																</tr>
															))
														)}
													</tbody>
												</table>
											</div>
										</>
									)}

									{infoTab === "Notes" && (
										<>
											{canAddNote && <div className="flex-col gap-2" style={{ marginBottom: 14 }}>
												<textarea
													className="inp"
													rows={2}
													placeholder="Add a note…"
													value={noteDraft}
													onChange={(e) => setNoteDraft(e.target.value)}
												/>
												<span>
													<button className="btn primary sm" disabled={!noteDraft.trim() || postingNote} onClick={submitNote}>
														<Plus size={14} /> {postingNote ? "Adding…" : "Add note"}
													</button>
												</span>
											</div>}
											{(detail?.notes?.length ?? 0) ? (
												<ul className="text" style={{ margin: 0, paddingLeft: 20, listStyleType: "disc" }}>
													{detail!.notes.map((n, i) => (
														<li key={i} style={{ marginBottom: 6, color: "var(--text-1)" }}>
															{n}
														</li>
													))}
												</ul>
											) : (
												<p className="muted">No notes added.</p>
											)}
										</>
									)}

									{infoTab === "Predecessors" && (
										<>
											<div className="flex items-center justify-between gap-2" style={{ marginBottom: 12 }}>
												<span className="muted text-xs">Predecessors are managed on the project schedule.</span>
												{canEdit && (
													<button
														className="btn sm"
														onClick={() =>
															navigate(
																`/project-schedule?projId=${encodeURIComponent(editing.projectId)}&projName=${encodeURIComponent(editing.projectName)}`,
															)
														}
													>
														<ArrowUpRight size={14} /> Open in project schedule
													</button>
												)}
											</div>
											<div className="table-wrap">
												<table className="table">
													<thead>
														<tr>
															<th>Task name</th>
															<th>Dependency</th>
															<th className="num">Lag (days)</th>
														</tr>
													</thead>
													<tbody>
														{(detail?.predecessors?.length ?? 0) === 0 ? (
															<tr>
																<td colSpan={3} className="muted text-xs">No predecessors linked.</td>
															</tr>
														) : (
															detail!.predecessors.map((p, i) => (
																<tr key={i}>
																	<td className="strong">{p.predecessor?.name || "—"}</td>
																	<td>{p.type?.name || "—"}</td>
																	<td className="num">{p.lagTime ?? 0}</td>
																</tr>
															))
														)}
													</tbody>
												</table>
											</div>
										</>
									)}
								</>
							)}
						</div>

						<div className="modal-foot flex-wrap justify-end">
							<button className="btn" onClick={closeTask}>Close</button>
							{canEdit && (
								<button className="btn primary" disabled={!edit.name.trim() || savingTask || badBaseline || resourcesOutside.length > 0} onClick={saveTask}>
									{savingTask ? "Saving…" : "Save changes"}
								</button>
							)}
						</div>
					</div>
				</div>
			)}

			<ConfirmDialog
				open={!!pendingStatus}
				title="Change task status?"
				message={
					pendingStatus
						? `"${pendingStatus.task.name}" will move from ${pendingStatus.task.status} to ${pendingStatus.status}. This updates the task for everyone on the project.`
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
