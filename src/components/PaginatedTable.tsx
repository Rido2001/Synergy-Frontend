import { useState, ReactNode, useEffect, useRef } from "react";
import type { DropdownItem } from "@/components/SearchDropdown";
import { FilterSelect } from "@/components/FilterSelect";
import { cn } from "@/lib/utils";

export interface ColumnDefinition<T> {
	key: string;
	header: string;
	render?: (value: T[keyof T], row: T) => ReactNode;
	className?: string;
}

export interface FilterDefinition {
	key: string;
	label: string;
	options?: any[];
	/** Options fetched from the API as the user types (same pattern as SearchDropdown) - used instead of `options`. */
	fetchFn?: (query: string) => Promise<DropdownItem[]>;
}

export interface TableState {
	page: number;
	pageSize: number;
	search: string;
	filters: Record<string, string>;
}

interface DataTableProps<T extends { id: number | string }> {
	data: T[];
	totalCount: number;
	columns: ColumnDefinition<T>[];
	filters?: FilterDefinition[];
	searchKeys?: string[];
	searchPlaceholder?: string;
	pageSizeOptions?: number[];
	defaultPageSize?: number;
	loading?: boolean;
	onStateChange?: (state: TableState) => void;
	onRowClick?: (row: T) => void;
	isRowClickable?: (row: T) => boolean;
	/**
	 * Bump this value (e.g. increment a counter) to force the table back to page 1
	 * and refetch — useful for external filters (like a date range) applied by the parent.
	 * A refetch fires even when already on page 1.
	 */
	resetSignal?: number;
	/** Adds From / To date inputs to the filter row; their ISO values arrive as `filters.dateFrom` / `filters.dateTo`. */
	addDateFilter?: boolean;
}

interface DateFilterProps {
	label: string;
	value: string;
	min?: string;
	max?: string;
	onChange: (value: string) => void;
}

/** Date input styled like a FilterCombobox trigger (highlighted while set). */
const DateFilter = ({ label, value, min, max, onChange }: DateFilterProps) => (
	<label
		className={cn(
			"inline-flex items-center gap-1.5 px-3 py-1 rounded-md border text-sm transition-colors focus-within:ring-2 focus-within:ring-ring/30",
			value
				? "border-primary bg-primary/5 text-text-1"
				: "border-border bg-background text-text-3"
		)}
	>
		<span>{label}</span>
		<input
			type="date"
			aria-label={`${label} date`}
			value={value}
			min={min || undefined}
			max={max || undefined}
			onChange={(e) => onChange(e.target.value)}
			className="bg-transparent text-sm text-text-1 outline-none"
		/>
	</label>
);

interface FilterComboboxProps {
	filter: FilterDefinition;
	value: string;
	onChange: (key: string, value: string) => void;
}

/** A table filter, rendered with the shared FilterSelect (also usable on its own outside tables). */
export const FilterCombobox = ({ filter, value, onChange }: FilterComboboxProps) => (
	<FilterSelect
		label={filter.label}
		options={filter.options}
		fetchFn={filter.fetchFn}
		cacheKey={filter.key}
		value={value}
		onChange={(v) => onChange(filter.key, v)}
	/>
);

const PaginatedTable = <T extends { id: number | string }>({
	data,
	totalCount,
	columns,
	filters: filterDefinitions = [],
	searchKeys = [],
	searchPlaceholder = "Search...",
	pageSizeOptions = [10, 20, 50],
	defaultPageSize = 10,
	loading = false,
	onStateChange,
	onRowClick,
	isRowClickable,
	resetSignal,
	addDateFilter = false,
}: DataTableProps<T>) => {
	const [searchInput, setSearchInput] = useState("");
	const [debouncedSearch, setDebouncedSearch] = useState("");
	const [currentPage, setCurrentPage] = useState(1);
	const [pageSize, setPageSize] = useState(defaultPageSize);
	const [activeFilters, setActiveFilters] = useState<Record<string, string>>({});
	const debounceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const scrollRef = useRef<HTMLDivElement>(null);
	const wrapperRef = useRef<HTMLDivElement>(null);
	const floatingScrollRef = useRef<HTMLDivElement>(null);
	const [floatingScrollbar, setFloatingScrollbar] = useState({
		visible: false,
		left: 0,
		width: 0,
		contentWidth: 0,
	});
	// Debounce search input
	useEffect(() => {
		debounceTimer.current = setTimeout(() => {
			setDebouncedSearch(searchInput);
			setCurrentPage(1);
		}, 700);
		return () => clearTimeout(debounceTimer.current);
	}, [searchInput]);

	// Latest notify payload, kept in a ref so the reset effect can read fresh values
	// without re-running whenever those values change.
	const latestArgsRef = useRef<TableState>({ page: currentPage, pageSize, search: debouncedSearch, filters: activeFilters });
	latestArgsRef.current = { page: currentPage, pageSize, search: debouncedSearch, filters: activeFilters };

	// Notify parent of state changes
	useEffect(() => {
		onStateChange?.({
			page: currentPage,
			pageSize,
			search: debouncedSearch,
			filters: activeFilters,
		});
	}, [currentPage, pageSize, debouncedSearch, activeFilters, onStateChange]);

	// External reset trigger: go back to page 1 and refetch. If already on page 1, the
	// page-change won't fire the notify effect, so notify directly to guarantee a refetch.
	const skipFirstReset = useRef(true);
	useEffect(() => {
		if (skipFirstReset.current) {
			skipFirstReset.current = false;
			return;
		}
		if (latestArgsRef.current.page !== 1) {
			setCurrentPage(1);
		} else {
			onStateChange?.({ ...latestArgsRef.current, page: 1 });
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [resetSignal]);

	// Keep a floating horizontal scrollbar pinned to the viewport bottom while the
	// table's own scrollbar (at the bottom of its content) is off-screen.
	useEffect(() => {
		const updateFloatingScrollbar = () => {
			const scrollEl = scrollRef.current;
			const wrapperEl = wrapperRef.current;
			if (!scrollEl || !wrapperEl) return;

			const overflowing = scrollEl.scrollWidth > scrollEl.clientWidth + 1;
			const rect = wrapperEl.getBoundingClientRect();
			const viewportHeight = window.innerHeight;
			const visible = overflowing && rect.top < viewportHeight && rect.bottom > viewportHeight;

			setFloatingScrollbar({
				visible,
				left: rect.left,
				width: rect.width,
				contentWidth: scrollEl.scrollWidth,
			});
		};

		let ticking = false;
		const onScrollOrResize = () => {
			if (ticking) return;
			ticking = true;
			requestAnimationFrame(() => {
				updateFloatingScrollbar();
				ticking = false;
			});
		};

		updateFloatingScrollbar();
		window.addEventListener("scroll", onScrollOrResize, { passive: true });
		window.addEventListener("resize", onScrollOrResize);
		return () => {
			window.removeEventListener("scroll", onScrollOrResize);
			window.removeEventListener("resize", onScrollOrResize);
		};
	}, [data, columns]);

	const handleMainScroll = () => {
		const scrollEl = scrollRef.current;
		const floatEl = floatingScrollRef.current;
		if (!scrollEl || !floatEl) return;
		if (floatEl.scrollLeft !== scrollEl.scrollLeft) floatEl.scrollLeft = scrollEl.scrollLeft;
	};

	const handleFloatingScroll = () => {
		const scrollEl = scrollRef.current;
		const floatEl = floatingScrollRef.current;
		if (!scrollEl || !floatEl) return;
		if (scrollEl.scrollLeft !== floatEl.scrollLeft) scrollEl.scrollLeft = floatEl.scrollLeft;
	};

	const handleFilterChange = (key: string, value: string) => {
		setActiveFilters((prev) => {
			const next = { ...prev };
			if (value === "") delete next[key];
			else next[key] = value;
			return next;
		});
		setCurrentPage(1);
	};

	const handleSearchChange = (val: string) => {
		setSearchInput(val);
	};

	const handlePageSizeChange = (size: number) => {
		setPageSize(size);
		setCurrentPage(1);
	};

	const clearAllFilters = () => {
		setActiveFilters({});
		setSearchInput("");
    	setDebouncedSearch("");
		setCurrentPage(1);
	};

	const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
	const safePage = Math.min(currentPage, totalPages);
	const activeFilterCount = Object.keys(activeFilters).length;

	const rangeStart = totalCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
	const rangeEnd = Math.min(safePage * pageSize, totalCount);

	const getPageNumbers = () => {
		const pages: (number | "...")[] = [];
		if (totalPages <= 7) {
			for (let i = 1; i <= totalPages; i++) pages.push(i);
		} else {
			pages.push(1);
			if (safePage > 3) pages.push("...");
			for (let i = Math.max(2, safePage - 1); i <= Math.min(totalPages - 1, safePage + 1); i++) {
				pages.push(i);
			}
			if (safePage < totalPages - 2) pages.push("...");
			pages.push(totalPages);
		}
		return pages;
	};

	return (
		<div className="w-full">
			{/* Toolbar */}
			<div className="mb-4 flex flex-col gap-3">
				<div className="flex flex-wrap items-start sm:items-center justify-between gap-3">
					{searchKeys.length > 0 && (
						<input
							type="text"
							placeholder={searchPlaceholder}
							value={searchInput}
							onChange={(e) => handleSearchChange(e.target.value)}
							className="w-full max-w-xs px-3 py-2 rounded-md border border-border bg-background text-text-1 text-sm placeholder:text-text-3 focus:outline-none focus:ring-2 focus:ring-ring/30 transition-shadow"
						/>
					)}
					<div className="flex items-center gap-2 text-sm text-text-3 ml-auto">
						<span>Rows per page:</span>
						<select
							value={pageSize}
							onChange={(e) => handlePageSizeChange(Number(e.target.value))}
							className="px-2 py-1.5 rounded-md border border-border bg-background text-text-1 text-sm focus:outline-none focus:ring-2 focus:ring-ring/30 cursor-pointer"
						>
							{pageSizeOptions.map((s) => (
								<option key={s} value={s}>{s}</option>
							))}
						</select>
					</div>
				</div>

				{/* Filters */}
				{(filterDefinitions.length > 0 || addDateFilter) && (
					<div className="flex flex-wrap items-center gap-2">
						{filterDefinitions.map((filter) => (
							<FilterCombobox
								key={filter.key}
								filter={filter}
								value={activeFilters[filter.key] ?? ""}
								onChange={handleFilterChange}
							/>
						))}
						{addDateFilter && (
							<>
								<DateFilter
									label="From"
									value={activeFilters.dateFrom ?? ""}
									max={activeFilters.dateTo}
									onChange={(v) => handleFilterChange("dateFrom", v)}
								/>
								<DateFilter
									label="To"
									value={activeFilters.dateTo ?? ""}
									min={activeFilters.dateFrom}
									onChange={(v) => handleFilterChange("dateTo", v)}
								/>
							</>
						)}
						{(activeFilterCount > 0 || searchInput) && (
							<button
								onClick={clearAllFilters}
								className="px-3 py-1.5 rounded-md text-xs text-destructive hover:bg-destructive/10 transition-colors"
							>
								Clear all
							</button>
						)}
					</div>
				)}
			</div>

			{/* Table */}
			<div ref={wrapperRef} className="overflow-hidden rounded-md border border-border relative">
				{loading && (
					<div className="absolute inset-0 bg-background/60 flex items-center justify-center z-10">
						<div className="h-5 w-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
					</div>
				)}
				<div ref={scrollRef} onScroll={handleMainScroll} className="overflow-x-auto">
					<table className="w-full text-sm">
						<thead>
							<tr className="bg-bg-subtle">
								{columns.map((col) => (
									<th
										key={col.key}
										className="px-4 py-3 text-left font-medium uppercase text-[11.5px] tracking-[0.04em] text-text-3"
									>
										{col.header}
									</th>
								))}
							</tr>
						</thead>
						<tbody className="divide-y divide-border">
							{data.map((row) => {
								const clickable = onRowClick && (!isRowClickable || isRowClickable(row));
								return (
									<tr
										key={row.id}
										onClick={clickable ? () => onRowClick(row) : undefined}
										className={`transition-colors duration-100 hover:bg-bg-hover ${clickable ? "cursor-pointer" : ""}`}
									>
										{columns.map((col) => (
											<td
												key={col.key}
												className={`px-4 py-3 whitespace-nowrap ${col.className ?? "text-text-1"}`}
											>
												{col.render ? col.render(row[col.key as keyof T], row) : String(row[col.key as keyof T])}
											</td>
										))}
									</tr>
								);
							})}
							{data.length === 0 && !loading && (
								<tr>
									<td colSpan={columns.length} className="px-4 py-10 text-center text-text-3">
										No results found.
									</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			</div>

			{floatingScrollbar.visible && (
				<div
					ref={floatingScrollRef}
					onScroll={handleFloatingScroll}
					style={{
						position: "fixed",
						bottom: 0,
						left: floatingScrollbar.left,
						width: floatingScrollbar.width,
						height: 16,
						overflowX: "auto",
						overflowY: "hidden",
						zIndex: 30,
					}}
					className="border-t border-border bg-background/80 backdrop-blur-sm"
				>
					<div style={{ width: floatingScrollbar.contentWidth, height: 1 }} />
				</div>
			)}

			{/* Pagination */}
			<div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
				<span className="text-text-3">
					{totalCount === 0
						? "0 results"
						: `${rangeStart}–${rangeEnd} of ${totalCount}`}
				</span>

				<div className="flex items-center gap-1">
					<button
						onClick={() => setCurrentPage(1)}
						disabled={safePage <= 1}
						className="px-2 py-1.5 rounded-md border border-border text-text-3 hover:bg-bg-hover hover:text-text-1 disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-xs"
					>
						««
					</button>
					<button
						onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
						disabled={safePage <= 1}
						className="px-2.5 py-1.5 rounded-md border border-border text-text-3 hover:bg-bg-hover hover:text-text-1 disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-xs"
					>
						‹ Prev
					</button>

					{getPageNumbers().map((page, idx) =>
						page === "..." ? (
							<span key={`dots-${idx}`} className="px-1.5 text-text-3">…</span>
						) : (
							<button
								key={page}
								onClick={() => setCurrentPage(page)}
								className={`min-w-[32px] py-1.5 rounded-md text-center text-xs transition-colors ${safePage === page
									? "bg-primary text-primary-foreground font-semibold"
									: "border border-border text-text-3 hover:bg-bg-hover hover:text-text-1"
									}`}
							>
								{page}
							</button>
						)
					)}

					<button
						onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
						disabled={safePage >= totalPages}
						className="px-2.5 py-1.5 rounded-md border border-border text-text-3 hover:bg-bg-hover hover:text-text-1 disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-xs"
					>
						Next ›
					</button>
					<button
						onClick={() => setCurrentPage(totalPages)}
						disabled={safePage >= totalPages}
						className="px-2 py-1.5 rounded-md border border-border text-text-3 hover:bg-bg-hover hover:text-text-1 disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-xs"
					>
						»»
					</button>
				</div>
			</div>
		</div>
	);
};

export default PaginatedTable;
