// Editable WBS budget lines (Name, Activity code, Est. cost, Est. revenue) with derived profit and
// margin per line and in total. Controlled: the page owns the rows and saves them through
// SAVE_PROJECT_WBS. Amounts stay strings while typing; budgetLinesError() checks them before a save.
import SearchDropdown from "@/components/SearchDropdown";
import { Icon } from "@/components/ui-kit";
import { formatAmount } from "@/lib/utils";
import { getActivityCodes, type NamedRef, type WbsLine } from "@/lib/data-api";

export interface BudgetLineRow {
	key: string;
	/** Position on the WBS record when loaded; absent for a new line. */
	index?: number;
	/** Name when loaded (the server's stale check). */
	originalName?: string;
	name: string;
	activityCode: NamedRef | null;
	cost: string;
	revenue: string;
}

/** WBS line names must stay under 300 characters (NetSuite's limit, as the SO sync enforces). */
const MAX_NAME = 299;

const rowKey = () => Math.random().toString(36).slice(2, 9);

export const blankBudgetLine = (): BudgetLineRow => ({
	key: rowKey(),
	name: "",
	activityCode: null,
	cost: "",
	revenue: "",
});

export const budgetLineFromWbs = (l: WbsLine): BudgetLineRow => ({
	key: rowKey(),
	index: l.index,
	originalName: l.name,
	name: l.name,
	activityCode: l.activityCode?.id ? l.activityCode : null,
	cost: String(l.cost ?? 0),
	revenue: String(l.revenue ?? 0),
});

const amountOk = (v: string) => v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) >= 0;
const nameKey = (v: string) => v.trim().toLowerCase();

type RowErrors = { name?: boolean; activityCode?: boolean; cost?: boolean; revenue?: boolean };

function rowErrors(lines: BudgetLineRow[]): Record<string, RowErrors> {
	const counts = new Map<string, number>();
	lines.forEach((l) => {
		const k = nameKey(l.name);
		if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
	});
	return Object.fromEntries(
		lines.map((l) => [
			l.key,
			{
				name: !l.name.trim() || l.name.trim().length > MAX_NAME || (counts.get(nameKey(l.name)) ?? 0) > 1,
				activityCode: !l.activityCode?.id,
				cost: !amountOk(l.cost),
				revenue: !amountOk(l.revenue),
			},
		]),
	);
}

/** The first problem with the lines, or "" when they can be saved. */
export function budgetLinesError(lines: BudgetLineRow[]): string {
	if (!lines.length) return "Add at least one budget line.";
	if (lines.some((l) => !l.name.trim())) return "Every line needs a name.";
	if (lines.some((l) => l.name.trim().length > MAX_NAME)) return `Line names must be under ${MAX_NAME + 1} characters.`;
	const seen = new Set<string>();
	for (const l of lines) {
		const k = nameKey(l.name);
		if (seen.has(k)) return `"${l.name.trim()}" is used on more than one line. Line names must be unique.`;
		seen.add(k);
	}
	if (lines.some((l) => !l.activityCode?.id)) return "Every line needs an activity code.";
	if (lines.some((l) => !amountOk(l.cost) || !amountOk(l.revenue))) return "Estimated cost and revenue must be 0 or more.";
	return "";
}

const num = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const marginPct = (cost: number, revenue: number) => (revenue > 0 ? ((revenue - cost) / revenue) * 100 : 0);

export function BudgetLinesEditor({
	lines,
	onLinesChange,
	showErrors,
	readOnly = false,
	currency,
}: {
	lines: BudgetLineRow[];
	onLinesChange: (lines: BudgetLineRow[]) => void;
	/** Mark invalid cells (after a blocked save). */
	showErrors: boolean;
	readOnly?: boolean;
	/** Shown next to the totals. */
	currency?: string;
}) {
	const errors = showErrors ? rowErrors(lines) : {};
	const update = (key: string, patch: Partial<BudgetLineRow>) =>
		onLinesChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
	const remove = (key: string) => onLinesChange(lines.filter((l) => l.key !== key));

	const totalCost = lines.reduce((s, l) => s + num(l.cost), 0);
	const totalRevenue = lines.reduce((s, l) => s + num(l.revenue), 0);
	const invalid = (bad?: boolean) => (bad ? { "aria-invalid": true as const } : {});

	return (
		<div className="budget-lines">
			<div className="exp-table-wrap">
				<table className="table exp-table budget-table">
					<thead>
						<tr>
							<th style={{ minWidth: 240 }}>Name{readOnly ? "" : " *"}</th>
							<th style={{ minWidth: 200 }}>Activity code{readOnly ? "" : " *"}</th>
							<th className="num" style={{ minWidth: 130 }}>Est. cost{readOnly ? "" : " *"}</th>
							<th className="num" style={{ minWidth: 130 }}>Est. revenue{readOnly ? "" : " *"}</th>
							<th className="num" style={{ minWidth: 110 }}>Profit</th>
							<th className="num" style={{ minWidth: 80 }}>Margin</th>
							{!readOnly && <th style={{ width: 44 }} aria-label="Actions" />}
						</tr>
					</thead>
					<tbody>
						{lines.length === 0 && (
							<tr>
								<td colSpan={readOnly ? 6 : 7} className="muted text-xs" style={{ padding: "14px 12px" }}>
									No budget lines yet.
								</td>
							</tr>
						)}
						{lines.map((l, i) => {
							const e = errors[l.key] ?? {};
							const cost = num(l.cost);
							const revenue = num(l.revenue);
							const profit = revenue - cost;
							return (
								<tr key={l.key}>
									<td>
										{readOnly ? (
											<span className="strong">{l.name || "—"}</span>
										) : (
											<input
												className="inp"
												aria-label={`Line ${i + 1} name`}
												placeholder="e.g. Implementation services"
												maxLength={MAX_NAME}
												value={l.name}
												onChange={(ev) => update(l.key, { name: ev.target.value })}
												{...invalid(e.name)}
											/>
										)}
									</td>
									<td>
										{readOnly ? (
											<span className="muted">{l.activityCode?.name || "—"}</span>
										) : (
											<SearchDropdown
												queryKey="wbs-activity-code"
												size="sm"
												placeholder="Activity code…"
												refetchAllOnOpen
												fetchFn={(q) => getActivityCodes(q.trim() || undefined)}
												value={l.activityCode?.name || undefined}
												error={!!e.activityCode}
												onSelect={(item) =>
													update(l.key, { activityCode: item ? { id: String(item.id), name: item.name } : null })
												}
											/>
										)}
									</td>
									<td className="num">
										{readOnly ? (
											<span className="mono-tnum">{formatAmount(cost)}</span>
										) : (
											<input
												className="inp num-inp"
												type="number"
												inputMode="decimal"
												min={0}
												step="0.01"
												placeholder="0.00"
												aria-label={`Line ${i + 1} estimated cost`}
												value={l.cost}
												onChange={(ev) => update(l.key, { cost: ev.target.value })}
												{...invalid(e.cost)}
											/>
										)}
									</td>
									<td className="num">
										{readOnly ? (
											<span className="mono-tnum">{formatAmount(revenue)}</span>
										) : (
											<input
												className="inp num-inp"
												type="number"
												inputMode="decimal"
												min={0}
												step="0.01"
												placeholder="0.00"
												aria-label={`Line ${i + 1} estimated revenue`}
												value={l.revenue}
												onChange={(ev) => update(l.key, { revenue: ev.target.value })}
												{...invalid(e.revenue)}
											/>
										)}
									</td>
									<td className={`num mono-tnum ${profit < 0 ? "budget-neg" : "muted"}`}>{formatAmount(profit)}</td>
									<td className={`num mono-tnum ${profit < 0 ? "budget-neg" : "muted"}`}>
										{formatAmount(marginPct(cost, revenue))}%
									</td>
									{!readOnly && (
										<td>
											<button
												type="button"
												className="icon-btn"
												aria-label={`Remove line ${i + 1}`}
												title="Remove line"
												onClick={() => remove(l.key)}
												disabled={lines.length === 1}
											>
												<Icon name="close" size={13} />
											</button>
										</td>
									)}
								</tr>
							);
						})}
					</tbody>
					{lines.length > 0 && (
						<tfoot>
							<tr>
								<td className="strong">Total{currency ? ` (${currency})` : ""}</td>
								<td className="muted text-xs">
									{lines.length} line{lines.length === 1 ? "" : "s"}
								</td>
								<td className="num mono-tnum strong">{formatAmount(totalCost)}</td>
								<td className="num mono-tnum strong">{formatAmount(totalRevenue)}</td>
								<td className={`num mono-tnum strong ${totalRevenue - totalCost < 0 ? "budget-neg" : ""}`}>
									{formatAmount(totalRevenue - totalCost)}
								</td>
								<td className={`num mono-tnum strong ${totalRevenue - totalCost < 0 ? "budget-neg" : ""}`}>
									{formatAmount(marginPct(totalCost, totalRevenue))}%
								</td>
								{!readOnly && <td />}
							</tr>
						</tfoot>
					)}
				</table>
			</div>
			{!readOnly && (
				<div className="budget-lines-add">
					<button type="button" className="btn sm" onClick={() => onLinesChange([...lines, blankBudgetLine()])}>
						<Icon name="plus" size={12} />
						Add line
					</button>
				</div>
			)}
		</div>
	);
}
