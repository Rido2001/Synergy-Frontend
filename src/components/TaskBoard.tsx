import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Card, Empty, Tag } from "@/components/ui-kit";
import { AvatarStack } from "@/components/data-display/Avatar";
import { FilterDropdown } from "@/components/FilterDropdown";
import { isOverdue, relativeDate } from "@/lib/utils";

/** Board task shape — the component is self-contained; callers map their data to this. */
export type Task = {
	id: string;
	name: string;
	projectName: string;
	status: string;
	assignees: string[];
	priority?: string;
	milestone?: boolean;
	dueDate?: string;
	recordType?: string;
};

export const BOARD_COLUMNS = ["Not Started", "In Progress", "Completed"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

const DOT: Record<BoardColumn, string> = {
	"Not Started": "var(--text-3)",
	"In Progress": "var(--blue)",
	Completed: "var(--green)",
};

const PRIORITIES = ["High", "Medium", "Low"] as const;
type Priority = (typeof PRIORITIES)[number];

const PRIORITY_COLOR: Record<Priority, string> = {
	High: "red",
	Medium: "amber",
	Low: "slate",
};

const PRIORITY_RANK: Record<Priority, number> = { High: 0, Medium: 1, Low: 2 };

export function toBoardColumn(status: string): BoardColumn {
	if (status === "Completed") return "Completed";
	if (status === "Planned" || status === "Not Started") return "Not Started";
	return "In Progress";
}

export type TaskBoardProps = {
	/** Tasks to display (already scoped, e.g. to the current user). */
	tasks: Task[];
	/** Show the full-board loading overlay and block interaction. */
	loading?: boolean;
	/** Task ids whose status change is currently persisting — shows a per-card spinner. */
	savingIds?: string[];
	/** Called when a card is dropped into a new column. */
	onStatusChange?: (taskId: string, status: BoardColumn) => void;
	/** Called when a card is clicked. */
	onTaskClick?: (task: Task) => void;
	/** Hide the toolbar (search + filters) if the parent supplies its own. */
	hideToolbar?: boolean;
	emptyTitle?: string;
	emptySub?: string;
	/** Whether a card may be moved to a column. Omit to allow every move. */
	canMove?: (task: Task, to: BoardColumn) => boolean;
	/** Server totals per column (paged boards); defaults to the number of loaded cards. */
	columnCounts?: Partial<Record<BoardColumn, number>>;
	/** Loads the next page of a column; a "Load more" button shows while cards remain. */
	onLoadMore?: (col: BoardColumn) => void;
	/** Whether a column has another page; when given it decides if "Load more" shows. */
	columnHasMore?: Partial<Record<BoardColumn, boolean>>;
	/** Columns currently loading their next page. */
	loadingMoreColumns?: BoardColumn[];
};

/**
 * Reusable 3-column Kanban board (Not started / In progress / Completed)
 * with search, dropdown filters, priority sorting and drag-and-drop.
 */
export function TaskBoard({
	tasks,
	loading = false,
	savingIds = [],
	onStatusChange,
	onTaskClick,
	hideToolbar = false,
	emptyTitle = "No tasks",
	emptySub = "Adjust your filters.",
	canMove,
	columnCounts,
	onLoadMore,
	columnHasMore,
	loadingMoreColumns = [],
}: TaskBoardProps) {
	const [projects, setProjects] = useState<string[]>([]);
	const [assignees, setAssignees] = useState<string[]>([]);
	const [priorities, setPriorities] = useState<string[]>([]);
	const [q, setQ] = useState("");
	const [sortByPriority, setSortByPriority] = useState(true);
	const [dragId, setDragId] = useState<string | null>(null);
	const [overCol, setOverCol] = useState<BoardColumn | null>(null);

	const projectOptions = useMemo(
		() => [...new Set(tasks.map((t) => t.projectName))].filter(Boolean).sort().map((p) => ({ value: p, label: p })),
		[tasks],
	);
	const priorityOptions = PRIORITIES.map((p) => ({ value: p, label: p }));

	const toggle = (v: string, cur: string[], set: (n: string[]) => void) =>
		set(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);

	const visible = tasks.filter(
		(t) =>
			(projects.length === 0 || projects.includes(t.projectName)) &&
			(assignees.length === 0 || t.assignees.some((a) => assignees.includes(a))) &&
			(priorities.length === 0 || priorities.includes(t.priority ?? "Medium")) &&
			(!q.trim() || t.name.toLowerCase().includes(q.trim().toLowerCase())),
	);

	const byColumn = (col: BoardColumn) => {
		const cards = visible.filter((t) => toBoardColumn(t.status) === col);
		if (sortByPriority) {
			return [...cards].sort(
				(a, b) =>
					PRIORITY_RANK[(a.priority ?? "Medium") as Priority] -
					PRIORITY_RANK[(b.priority ?? "Medium") as Priority],
			);
		}
		return cards;
	};

	const filtered = projects.length > 0 || assignees.length > 0 || priorities.length > 0 || !!q.trim();

	const allowed = (t: Task, to: BoardColumn) => !canMove || canMove(t, to);
	/** A card can be dragged only if at least one other column accepts it. */
	const movable = (t: Task) =>
		BOARD_COLUMNS.some((c) => c !== toBoardColumn(t.status) && allowed(t, c));

	const drop = (col: BoardColumn) => {
		const t = tasks.find((x) => x.id === dragId);
		if (t && allowed(t, col)) onStatusChange?.(t.id, col);
		setDragId(null);
		setOverCol(null);
	};

	return (
		<Card pad={false}>
			{!hideToolbar && (
				<div className="list-toolbar">
					<label className="board-search">
						<Search size={14} />
						<input
							className="inp bare"
							placeholder="Search tasks by name"
							value={q}
							onChange={(e) => setQ(e.target.value)}
							aria-label="Search tasks by name"
						/>
					</label>
					<span className="spacer" style={{ flex: 1 }} />
					<FilterDropdown
						label="Project"
						options={projectOptions}
						selected={projects}
						onToggle={(v) => toggle(v, projects, setProjects)}
						onClear={() => setProjects([])}
					/>
					<FilterDropdown
						label="Priority"
						options={priorityOptions}
						selected={priorities}
						onToggle={(v) => toggle(v, priorities, setPriorities)}
						onClear={() => setPriorities([])}
					/>
					<button
						className={`btn ghost sm ${sortByPriority ? "active" : ""}`}
						onClick={() => setSortByPriority((v) => !v)}
						aria-pressed={sortByPriority}
						title="Sort cards by priority (highest first)"
					>
						Sort: Priority {sortByPriority ? "↓" : "—"}
					</button>
					{filtered && (
						<button
							className="btn ghost sm"
							onClick={() => {
								setProjects([]);
								setAssignees([]);
								setPriorities([]);
								setQ("");
							}}
						>
							Clear
						</button>
					)}
				</div>
			)}

			<div className="board-scroll" style={{ padding: 12, position: "relative" }}>
				<div className={`kanban kanban-3 ${loading ? "board-busy" : ""}`}>
					{BOARD_COLUMNS.map((col) => {
						const cards = byColumn(col);
						const total = columnCounts?.[col] ?? cards.length;
						const remaining = Math.max(0, total - cards.length);
						const hasMore = columnHasMore?.[col] ?? remaining > 0;
						return (
							<div
								key={col}
								className={`kanban-col ${overCol === col ? "dropping" : ""}`}
								onDragOver={(e) => {
									// Only accept (and highlight) columns this card may move to.
									const t = tasks.find((x) => x.id === dragId);
									if (t && !allowed(t, col)) return;
									e.preventDefault();
									setOverCol(col);
								}}
								onDragLeave={() => setOverCol((c) => (c === col ? null : c))}
								onDrop={(e) => {
									e.preventDefault();
									drop(col);
								}}
							>
								<div className="kanban-col-head">
									<span
										style={{
											width: 7,
											height: 7,
											borderRadius: 99,
											background: DOT[col],
											display: "inline-block",
										}}
									/>
									<span className="name">{col}</span>
									<span className="count">{total}</span>
								</div>
								<div className="kanban-cards">
									{cards.length === 0 ? (
										<div className="muted text-xs" style={{ padding: "10px 4px" }}>
											Drop tasks here
										</div>
									) : (
										cards.map((t) => {
											const overdue = isOverdue(t.dueDate, t.status);
											const prio = (t.priority ?? "Medium") as Priority;
											const saving = savingIds.includes(t.id);
											return (
												<div
													key={t.id}
													className={`kcard ${dragId === t.id ? "dragging" : ""} ${saving ? "saving" : ""}`}
													draggable={!loading && !saving && movable(t)}
													onDragStart={() => setDragId(t.id)}
													onDragEnd={() => {
														setDragId(null);
														setOverCol(null);
													}}
													onClick={() => !loading && !saving && onTaskClick?.(t)}
												>
													{saving && (
														<span
															className="kcard-spinner"
															style={{ position: "absolute", top: 8, right: 8 }}
															role="status"
															aria-label="Saving status"
														/>
													)}
													<div className="title">{t.name}</div>
													<div className="meta" style={{ marginBottom: 8 }}>
														{t.projectName}
													</div>
													<div className="meta">
														<Tag color={PRIORITY_COLOR[prio]}>{prio}</Tag>
														{t.milestone && <Tag color="violet">Milestone</Tag>}
														<span
															className="mono-tnum"
															style={{ color: overdue ? "var(--red)" : undefined }}
														>
															{relativeDate(t.dueDate)}
														</span>
														<span className="spacer" style={{ flex: 1 }} />
														<AvatarStack names={t.assignees} max={2} />
													</div>
												</div>
											);
										})
									)}
									{onLoadMore && hasMore && (
										<button
											type="button"
											className="btn ghost sm"
											style={{ width: "100%", justifyContent: "center" }}
											disabled={loadingMoreColumns.includes(col)}
											onClick={() => onLoadMore(col)}
										>
											{loadingMoreColumns.includes(col)
												? "Loading…"
												: remaining > 0
													? `Load more (${remaining} left)`
													: "Load more"}
										</button>
									)}
								</div>
							</div>
						);
					})}
				</div>
				{loading && (
					<div className="board-overlay" role="status" aria-label="Loading tasks">
						<span className="board-overlay-spinner" />
					</div>
				)}
				{visible.length === 0 && !loading && <Empty title={emptyTitle} sub={emptySub} />}
			</div>
		</Card>
	);
}
