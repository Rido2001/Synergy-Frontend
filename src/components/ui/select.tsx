import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type SelectOption = { value: string; label: string };

/**
 * Trigger button + themed popover listbox, standing in for a native
 * <select> so the open dropdown renders as app UI instead of OS chrome.
 */
export function Select({
	ariaLabel,
	value,
	options,
	onChange,
	placeholder,
	disabled,
	invalid,
	className,
	contentClassName,
}: {
	ariaLabel: string;
	value: string;
	options: SelectOption[];
	onChange: (value: string) => void;
	/** Shown, muted, while no option matches `value`. */
	placeholder?: string;
	disabled?: boolean;
	/** Red border for a failed form validation. */
	invalid?: boolean;
	className?: string;
	/** Extra classes for the open list, e.g. a wider `w-*` for long option labels. */
	contentClassName?: string;
}) {
	const [open, setOpen] = useState(false);
	const selected = options.find((o) => o.value === value);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={ariaLabel}
					aria-invalid={invalid || undefined}
					disabled={disabled}
					className={cn(
						"inline-flex h-9 w-full items-center justify-between gap-2 rounded-md border border-border bg-background px-3 text-sm outline-none transition-colors cursor-pointer hover:border-primary/40 hover:bg-secondary/40 focus:border-primary/50 focus:ring-2 focus:ring-ring/70",
						"disabled:cursor-not-allowed disabled:bg-[var(--bg-muted)] disabled:text-muted-foreground disabled:hover:border-border",
						invalid && "border-red hover:border-red focus:border-red focus:ring-[var(--red-soft)]",
						className,
					)}
				>
					<span className={cn("truncate", !selected && "text-muted-foreground")}>{selected?.label ?? placeholder ?? ""}</span>
					<ChevronDown
						className={cn(
							"size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
							open && "rotate-180 text-primary",
						)}
					/>
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" className={cn("w-56 rounded-xl border-border/70 p-1.5 shadow-lg", contentClassName)}>
				<ul className="relative max-h-64 space-y-0.5 overflow-y-auto">
					{options.map((opt) => (
						<li
							key={opt.value}
							// Open with the selected option as the first visible row
							ref={opt.value === value ? (el) => { if (el?.parentElement) el.parentElement.scrollTop = el.offsetTop; } : undefined}
						>
							<button
								type="button"
								onClick={() => {
									onChange(opt.value);
									setOpen(false);
								}}
								className={cn(
									"flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-secondary",
									opt.value === value ? "font-medium text-primary" : "text-foreground",
								)}
							>
								<Check
									className={cn("size-3.5 shrink-0", opt.value === value ? "opacity-100" : "opacity-0")}
								/>
								<span className="truncate">{opt.label}</span>
							</button>
						</li>
					))}
				</ul>
			</PopoverContent>
		</Popover>
	);
}
