// Shared table for project tasks & milestones (both are NetSuite `projecttask` records,
// so they share the ProjectTask shape). Used by the project-detail tabs (scoped to one
// project) and the global Tasks/Milestones list pages (unscoped, with a Project column).
import { useMemo } from "react";
import { StatusTag, Bar } from "@/components/ui-kit";
import { AvatarStack } from "@/components/data-display/Avatar";
import type { ProjectTask } from "@/lib/data-api";
import { buildTaskTree, flattenVisible, useTreeExpansion, TreeToggle } from "@/lib/task-tree";

/** Parse NetSuite's "58.0%" percent string into a clamped 0–100 number. */
export function pctValue(raw: string): number {
	const n = parseFloat(raw);
	return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

export function TaskMilestoneTable({
	rows,
	milestone = false,
	showProject = false,
}: {
	rows: ProjectTask[];
	milestone?: boolean;
	showProject?: boolean;
}) {
	const tree = useMemo(() => buildTaskTree(rows), [rows]);
	const { expanded, toggle } = useTreeExpansion(tree);
	const visible = flattenVisible(tree, expanded);
	return (
		<table className="table">
			<thead>
				<tr>
					<th>{milestone ? "Milestone" : "Task"}</th>
					{showProject && <th>Project</th>}
					<th>Status</th>
					<th className="num">Progress</th>
					{milestone ? (
						<th className="num">Due</th>
					) : (
						<>
							<th className="num">Start</th>
							<th className="num">End</th>
							<th className="num">Est. Work</th>
						</>
					)}
					<th>Assignees</th>
				</tr>
			</thead>
			<tbody>
				{visible.map(({ item: t, depth, hasChildren }) => {
					const names = [...new Set(t.resources.map((r) => r.employee.name).filter(Boolean))];
					const est = t.resources.reduce((sum, r) => sum + (r.estimatedWork || 0), 0);
					const pct = pctValue(t.percentageWorkComplete);
					return (
						<tr key={t.id}>
							<td>
								<TreeToggle
									depth={depth}
									hasChildren={hasChildren}
									open={expanded.has(t.id)}
									onToggle={() => toggle(t.id)}
								>
									<span className="strong">{t.name}</span>
								</TreeToggle>
							</td>
							{showProject && <td className="muted">{t.project?.name || "—"}</td>}
							<td>{names.length ? <AvatarStack names={names} /> : <span className="muted">—</span>}</td>
							<td>{t.status?.name ? <StatusTag status={t.status.name} /> : "—"}</td>
							<td style={{ minWidth: 140 }}>
								<div className="flex items-center gap-2">
									<div style={{ flex: 1 }}>
										<Bar value={pct} thin />
									</div>
									<span className="mono-tnum" style={{ width: 36, textAlign: "right" }}>
										{Math.round(pct)}%
									</span>
								</div>
							</td>
							{milestone ? (
								<td className="num muted mono-tnum">{t.endDate || "—"}</td>
							) : (
								<>
									<td className="num muted mono-tnum">{t.startDate || "—"}</td>
									<td className="num muted mono-tnum">{t.endDate || "—"}</td>
									<td className="num mono-tnum">{t.resources.length ? est : "—"}</td>
								</>
							)}
						</tr>
					);
				})}
			</tbody>
		</table>
	);
}
