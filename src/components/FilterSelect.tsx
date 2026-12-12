// Single-choice, searchable filter dropdown: the design used by PaginatedTable's filters, usable on its own.
// Options are either a fixed list (`options`) or fetched as the user types (`fetchFn`).
import { useEffect, useState } from "react";
import { ChevronDown, Check } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import type { DropdownItem } from "@/components/SearchDropdown";
import { useDebounce } from "@/hooks/useDebounce";
import { cn } from "@/lib/utils";

export interface FilterSelectOption {
	id: string | number;
	name: string;
}

export interface FilterSelectProps {
	/** Shown on the trigger while nothing is selected; also used in the search placeholder. */
	label: string;
	/** Fixed options, filtered client-side by the search box. */
	options?: FilterSelectOption[];
	/** Options fetched from the API as the user types (same pattern as SearchDropdown) - used instead of `options`. */
	fetchFn?: (query: string) => Promise<DropdownItem[]>;
	/** Query-cache key for `fetchFn` results; defaults to `label`. */
	cacheKey?: string;
	/** Selected option id ("" = none). */
	value: string;
	onChange: (value: string) => void;
	/** Label of the "no selection" entry at the top of the list. */
	clearLabel?: string;
	/** Hide the "no selection" entry (e.g. a required form field). */
	hideClear?: boolean;
	/** Search box placeholder; defaults to "Search {label}...". */
	searchPlaceholder?: string;
	className?: string;
}

export function FilterSelect({
	label,
	options = [],
	fetchFn,
	cacheKey,
	value,
	onChange,
	clearLabel = "All",
	hideClear = false,
	searchPlaceholder,
	className,
}: FilterSelectProps) {
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	// API results may not include the selected item later, so remember its name
	const [picked, setPicked] = useState<DropdownItem | null>(null);
	// Wait for typing to pause before each API request
	const debouncedSearch = useDebounce(search, 700);

	const { data: remoteOptions = [], isFetching } = useQuery({
		queryKey: ["table-filter", cacheKey ?? label, debouncedSearch],
		queryFn: () => fetchFn!(debouncedSearch),
		enabled: open && !!fetchFn,
		staleTime: 1000 * 60 * 5,
		refetchOnWindowFocus: false,
	});

	useEffect(() => {
		if (value === "") setPicked(null);
	}, [value]);

	const selectedOption = options.find((opt) => String(opt.id) === value);
	const filtered = fetchFn
		? remoteOptions
		: search
			? options.filter((opt) => opt.name.toLowerCase().includes(search.toLowerCase()))
			: options;

	const handleOpenChange = (next: boolean) => {
		setOpen(next);
		if (!next) setSearch("");
	};

	const select = (item: FilterSelectOption | null) => {
		setPicked(item ? { id: item.id, name: item.name } : null);
		onChange(item ? String(item.id) : "");
		setOpen(false);
		setSearch("");
	};

	return (
		<Popover open={open} onOpenChange={handleOpenChange}>
			<PopoverTrigger asChild>
				<button
					type="button"
					className={cn(
						"inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-sm cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring/30 transition-colors",
						value
							? "border-primary bg-primary/5 text-text-1"
							: "border-border bg-background text-text-3",
						className,
					)}
				>
					<span>{selectedOption?.name ?? picked?.name ?? label}</span>
					<ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform duration-150", open && "rotate-180")} />
				</button>
			</PopoverTrigger>
			{/* z-[60]: also usable inside the design's .modal dialogs (z-index 51) */}
			<PopoverContent className="w-52 p-0 z-[60]" align="start">
				<div className="flex flex-col">
					<div className="border-b border-border px-3 py-2">
						<input
							autoFocus
							type="text"
							value={search}
							onChange={(e) => setSearch(e.target.value)}
							placeholder={searchPlaceholder ?? `Search ${label.toLowerCase()}...`}
							className="w-full text-sm bg-transparent outline-none placeholder:text-text-3"
						/>
					</div>
					<ul className="max-h-52 overflow-y-auto py-1">
						{!hideClear && (
							<li
								onClick={() => select(null)}
								className={cn(
									"flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-bg-hover transition-colors",
									value === "" && "text-primary font-medium"
								)}
							>
								<Check className={cn("h-3.5 w-3.5 shrink-0", value === "" ? "opacity-100" : "opacity-0")} />
								{clearLabel}
							</li>
						)}
						{filtered.map((opt) => (
							<li
								key={opt.id}
								onClick={() => select(opt)}
								className={cn(
									"flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-bg-hover transition-colors",
									String(opt.id) === value && "text-primary font-medium"
								)}
							>
								<Check className={cn("h-3.5 w-3.5 shrink-0", String(opt.id) === value ? "opacity-100" : "opacity-0")} />
								{opt.name}
							</li>
						))}
						{filtered.length === 0 && (
							<li className="px-3 py-2 text-sm text-text-3 text-center">
								{isFetching ? "Loading..." : "No results found."}
							</li>
						)}
					</ul>
				</div>
			</PopoverContent>
		</Popover>
	);
}

export default FilterSelect;
