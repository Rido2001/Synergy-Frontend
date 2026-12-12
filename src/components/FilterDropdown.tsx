// Multi-select filter dropdown (adapted from the reference's shadcn DropdownMenu version
// to this app's Popover + design `.filter-chip` styling).
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Icon } from "@/components/ui-kit";

export interface FilterOption {
	value: string;
	label: string;
}

export function FilterDropdown({
	label,
	options,
	selected,
	onToggle,
	onClear,
}: {
	label: string;
	options: FilterOption[];
	selected: string[];
	onToggle: (value: string) => void;
	onClear: () => void;
}) {
	return (
		<Popover>
			<PopoverTrigger asChild>
				<button className={`filter-chip ${selected.length ? "active" : ""}`}>
					{label}
					{selected.length > 0 && (
						<span
							style={{
								marginLeft: 2,
								minWidth: 16,
								height: 16,
								padding: "0 4px",
								borderRadius: 999,
								background: "var(--accent-soft)",
								color: "var(--accent)",
								fontSize: 10,
								fontWeight: 600,
								display: "inline-grid",
								placeItems: "center",
							}}
						>
							{selected.length}
						</span>
					)}
					<Icon name="chevDown" size={11} />
				</button>
			</PopoverTrigger>
			{/* z-[60]: also usable inside the design's .modal dialogs (z-index 51) */}
			<PopoverContent align="start" className="w-56 p-0 z-[60]">
				<div style={{ maxHeight: 260, overflowY: "auto", padding: 4 }}>
					{options.map((o) => (
						<label
							key={o.value}
							className="cmd-item"
							style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}
						>
							<input
								type="checkbox"
								checked={selected.includes(o.value)}
								onChange={() => onToggle(o.value)}
								style={{ width: 14, height: 14, accentColor: "var(--accent)" }}
							/>
							<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
								{o.label}
							</span>
						</label>
					))}
					{options.length === 0 && (
						<div className="muted" style={{ padding: 8, fontSize: 12 }}>
							No options
						</div>
					)}
				</div>
				{selected.length > 0 && (
					<div style={{ borderTop: "1px solid var(--border)", padding: 4 }}>
						<button className="btn ghost sm" style={{ width: "100%" }} onClick={onClear}>
							Clear {label.toLowerCase()}
						</button>
					</div>
				)}
			</PopoverContent>
		</Popover>
	);
}
