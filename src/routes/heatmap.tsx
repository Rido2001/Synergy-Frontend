// Resource Heatmap — wired to the real backend (GET_RESOURCES_UTILIZATION).
// One row per job resource, one column per work week (13-week rolling view from the
// current week; weeks follow the NetSuite work calendar). Task hours are spread over their
// working days client-side, so any (resource, week) without work renders as 0%.
import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHead, Icon, Card, Empty } from "@/components/ui-kit";
import { getResourceHeatmap, type HeatmapResource } from "@/lib/data-api";
import { buildUtilization, buildWeekColumns, employedInWeek, heatLevel, weekCapacity } from "@/lib/heatmap";
import { getAPIurl } from "@/lib/utils";
import { HeatmapBreakdownModal } from "@/components/overlays/HeatmapBreakdownModal";
import { QueryState } from "@/components/chrome/QueryState";
import { HeatmapFilters, useHeatmapFilters } from "@/components/heatmap/HeatmapFilters";

export default function ResourceHeatmap() {
	const [onlyOver, setOnlyOver] = useState(false);
	const [q, setQ] = useState("");
	const [sel, setSel] = useState<
		{ resource: HeatmapResource; label: string; pct: number; hours: number; capacity: number; dateFrom: string; dateTo: string } | null
	>(null);
	const cols = useMemo(() => buildWeekColumns(13), []);

	// Reused for 2 minutes across visits (App.tsx dashboard defaults) instead of refetching on every
	// mount; it is a full-organisation NetSuite query
	const { data, isPending, isError, refetch } = useQuery({
		queryKey: ["resource-heatmap", cols[0].dateFrom],
		queryFn: () => getResourceHeatmap(cols[0].dateFrom, cols[cols.length - 1].dateTo),
		retry: false,
	});

	const heat = useMemo(
		() => ({
			projectResources: data?.projectResources ?? [],
			utilization: buildUtilization(data?.assignments ?? [], cols, data?.projectResources),
		}),
		[data, cols],
	);

	// % utilisation for a resource in a given week (keyed by the week's first day) — 0 when there's no work.
	const pctFor = (r: HeatmapResource, key: string) => {
		const cell = heat.utilization[key]?.[r.id];
		return cell ? Math.round(cell.estimatedUtilization * 100) : 0;
	};
	const hoursFor = (r: HeatmapResource, key: string) =>
		heat.utilization[key]?.[r.id]?.totalHours ?? 0;

	// Work still allocated in a week the person isn't employed (after leaving, before joining) needs
	// reassigning, so it counts as over-allocated
	const isOver = (r: HeatmapResource) =>
		cols.some((c) => (employedInWeek(c, r) ? pctFor(r, c.key) > 100 : hoursFor(r, c.key) > 0));
	const filters = useHeatmapFilters(heat.projectResources);
	const scoped = filters.filtered;
	const clearFilters = () => {
		filters.clear();
		setOnlyOver(false);
		setQ("");
	};

	const overCount = scoped.filter(isOver).length;
	const needle = q.trim().toLowerCase();
	const rows = scoped
		.filter((r) => (onlyOver ? isOver(r) : true))
		.filter((r) =>
			needle
				? r.name.toLowerCase().includes(needle) ||
					r.jobTitle?.toLowerCase().includes(needle) ||
					r.department?.name.toLowerCase().includes(needle)
				: true,
		);

	// Download the styled Excel from the backend (EXPORT_RESOURCE_UTILIZATION streams the file via
	// response.writeFile). Same-origin + cookie auth, so a plain navigation triggers the download.
	function exportXlsx() {
		const base = getAPIurl("data");
		if (!base) return; // no injected Suitelet URL (e.g. local dev without a backend)
		const url = new URL(base);
		url.searchParams.set("action", "EXPORT_RESOURCE_UTILIZATION");
		url.searchParams.set("exportCSV", "T");
		// Same first work week as the grid, so the file's columns line up with the screen
		url.searchParams.set("dateFrom", cols[0].dateFrom);
		// Same subsidiary / department / resource filters as the screen
		if (filters.subsidiary) url.searchParams.set("subsidiary", filters.subsidiary);
		if (filters.department) url.searchParams.set("department", filters.department);
		if (filters.resource) url.searchParams.set("resourceId", filters.resource);
		window.open(url.toString(), "_blank");
	}

	return (
		<>
			<PageHead
				title="Resource Heatmap"
				subtitle="Weekly utilisation per resource · 13-week rolling view from this week"
				actions={
					<>
						<HeatmapFilters state={filters} />
						<button
							className={`btn sm ${onlyOver ? "primary" : ""}`}
							aria-pressed={onlyOver}
							onClick={() => setOnlyOver((v) => !v)}
						>
							Overallocated only ({overCount})
						</button>
						<button className="btn sm primary" onClick={exportXlsx} disabled={heat.projectResources.length === 0}>
							<Icon name="download" size={13} />
							Export
						</button>
					</>
				}
			/>
			<div className="page-body">
				{isPending || isError ? (
					<QueryState loading={isPending} error={isError} label="resource utilisation" onRetry={() => refetch()} height={320} />
				) : heat.projectResources.length === 0 ? (
					<Card>
						<Empty icon="users" title="No resources" sub="No job resources were found for your subsidiaries." />
					</Card>
				) : rows.length === 0 ? (
					<Card>
						<Empty icon="search" title="No matches" sub="No resources match these filters." />
						{(filters.active || onlyOver || needle) && (
							<div style={{ display: "flex", justifyContent: "center", paddingBottom: 16 }}>
								<button className="btn sm" onClick={clearFilters}>
									Clear filters
								</button>
							</div>
						)}
					</Card>
				) : (
					<Card
						pad={false}
						title="13-week rolling view"
						subtitle="Amber under 60% · Green 60–100% · Red over 100% · empty weeks show 0% · — not employed (hire / release date)"
					>
						<div style={{ overflowX: "auto" }}>
							<div
								style={{
									display: "grid",
									gridTemplateColumns: `260px repeat(${cols.length}, minmax(56px, 1fr))`,
									borderTop: "1px solid var(--border)",
									minWidth: 260 + cols.length * 56,
								}}
							>
								{/* Header row */}
								<div
									style={{
										padding: "10px 14px",
										background: "var(--bg-subtle)",
										borderRight: "1px solid var(--border)",
										borderBottom: "1px solid var(--border)",
										fontSize: 11,
										color: "var(--text-3)",
										textTransform: "uppercase",
										letterSpacing: "0.04em",
									}}
								>
									Resource
								</div>
								{cols.map((c) => (
									<div
										key={c.key}
										style={{
											padding: "10px 6px",
											background: "var(--bg-subtle)",
											borderRight: "1px solid var(--border)",
											borderBottom: "1px solid var(--border)",
											fontSize: 10.5,
											color: "var(--text-3)",
											textAlign: "center",
										}}
									>
										{c.label}
									</div>
								))}

								{/* Body rows */}
								{rows.map((r) => (
									<Fragment key={r.id}>
										<div
											style={{
												padding: "8px 14px",
												display: "flex",
												alignItems: "center",
												gap: 8,
												borderRight: "1px solid var(--border)",
												borderBottom: "1px solid var(--border)",
												background: "var(--bg)",
											}}
										>
											<div style={{ minWidth: 0 }}>
												<div
													className="text-sm strong"
													style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
												>
													{r.name}
												</div>
												<div className="muted text-xs">{r.jobTitle || r.department?.name || "—"}</div>
											</div>
										</div>
										{cols.map((c) => {
											const pct = pctFor(r, c.key);
											const hours = hoursFor(r, c.key);
											const employed = employedInWeek(c, r);
											const open = () =>
												setSel({
													resource: r,
													label: c.label,
													pct,
													hours,
													capacity: weekCapacity(c, r),
													dateFrom: c.dateFrom,
													dateTo: c.dateTo,
												});
											if (!employed && !hours) {
												return (
													<div
														key={c.key}
														className="heatmap-cell"
														style={{ height: "100%", background: "var(--bg-subtle)", color: "var(--text-3)" }}
														title={`${r.name} · week of ${c.label} · not employed this week`}
													>
														—
													</div>
												);
											}
											return (
												<div
													key={c.key}
													className={`heatmap-cell heat-${employed ? heatLevel(pct) : 5}`}
													style={{ height: "100%", cursor: "pointer" }}
													role="button"
													tabIndex={0}
													onClick={open}
													onKeyDown={(e) => {
														if (e.key === "Enter" || e.key === " ") {
															e.preventDefault();
															open();
														}
													}}
													title={
														employed
															? `${r.name} · week of ${c.label} · ${pct}% · ${hours}h`
															: `${r.name} · week of ${c.label} · not employed this week · ${hours}h still allocated`
													}
												>
													{employed ? `${pct}%` : `${hours}h`}
												</div>
											);
										})}
									</Fragment>
								))}
							</div>
						</div>
					</Card>
				)}
			</div>
			{sel && (
				<HeatmapBreakdownModal
					resource={sel.resource}
					weekLabel={sel.label}
					pct={sel.pct}
					cellHours={sel.hours}
					capacityHours={sel.capacity}
					dateFrom={sel.dateFrom}
					dateTo={sel.dateTo}
					onClose={() => setSel(null)}
				/>
			)}
		</>
	);
}
