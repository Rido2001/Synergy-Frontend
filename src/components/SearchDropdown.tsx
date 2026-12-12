import { useState, useRef, useEffect, CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useDebounce } from "@/hooks/useDebounce";
import { Search, Loader2, ChevronDown, X } from "lucide-react";

export interface DropdownItem {
  id: string | number;
  name: string;
  description?: string;
}

export type InputSize = "sm" | "md" | "lg";

const sizeClasses: Record<InputSize, string> = {
  sm: "pl-9 pr-11 py-2 text-xs",
  md: "pl-10 pr-14 py-3 text-sm",
  lg: "pl-12 pr-16 py-4 text-base",
};
const iconSizeClasses: Record<InputSize, string> = {
  sm: "h-3.5 w-3.5",
  md: "h-4 w-4",
  lg: "h-5 w-5",
};
const iconLeftClasses: Record<InputSize, string> = {
  sm: "left-3",
  md: "left-3.5",
  lg: "left-4",
};
const iconRightClasses: Record<InputSize, string> = {
  sm: "right-3",
  md: "right-3.5",
  lg: "right-4",
};

interface SearchDropdownProps {
  fetchFn: (query: string) => Promise<DropdownItem[]>;
  queryKey: string;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  showNoResults?: boolean;
  debounceMs?: number;
  label?: string;
  size?: InputSize;
  onSelect?: (item: DropdownItem | null) => void;
  onChange?: (query: string) => void;
  autoSelectSingle?: boolean;
  initialFetch?: boolean; // whether to fire a silent fetch on mount to auto-resolve value
  refetchAllOnOpen?: boolean; // clicking to open the dropdown always clears the query and re-lists everything fresh from the API
  error?: boolean; // show the same destructive-border treatment as the no-results state
  disabled?: boolean; // greyed out and never opens
}

export default function SearchDropdown({
  fetchFn,
  queryKey,
  placeholder = "Search...",
  debounceMs = 300,
  onSelect,
  onChange,
  value,
  defaultValue,
  label,
  size = "md",
  autoSelectSingle = false,
  showNoResults = true,
  initialFetch = false, // default false — only opt in when auto-resolution is needed
  refetchAllOnOpen = false,
  error = false,
  disabled = false,
}: SearchDropdownProps) {
  const [query, setQuery] = useState(defaultValue ?? "");
  const [isOpen, setIsOpen] = useState(false);
  const [selected, setSelected] = useState<DropdownItem | null>(null);
  const [highlightIndex, setHighlightIndex] = useState(-1);
  const [shouldFetch, setShouldFetch] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const autoSelectedRef = useRef<string | null>(null);
  const hasInitialized = useRef(false);
  const pendingListAllRef = useRef(false);
  const [dropdownStyle, setDropdownStyle] = useState<CSSProperties>({});

  const debouncedQuery = useDebounce(query, debounceMs);

  // Sync value prop into input display only — no fetch trigger
  useEffect(() => {
    if (value !== undefined && value !== query) {
      setQuery(value);
      setSelected(null);
      // ✅ No setIsOpen(true) — avoids re-triggering fetch on every value sync
    }
  }, [value]);

  // Fire one silent background fetch on mount if initialFetch is enabled
  useEffect(() => {
    if (initialFetch && !hasInitialized.current && (value || defaultValue)) {
      hasInitialized.current = true;
      setShouldFetch(true);
    }
  }, []); // mount only

  const { data: results = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: [queryKey, debouncedQuery],
    queryFn: () => fetchFn(debouncedQuery),
    enabled: isOpen || shouldFetch, // open = user interaction, shouldFetch = silent auto-resolve
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });

  useEffect(() => setHighlightIndex(-1), [results]);

  // Once the cleared query has debounced down to "", force a fresh (uncached) fetch of the full list
  useEffect(() => {
    if (pendingListAllRef.current && debouncedQuery === "") {
      pendingListAllRef.current = false;
      refetch();
    }
  }, [debouncedQuery]);

  // Auto-select if only one result comes back and autoSelectSingle is enabled
  useEffect(() => {
    if (
      autoSelectSingle &&
      results.length === 1 &&
      !selected &&
      autoSelectedRef.current !== String(results[0].id) // prevent re-selecting same item
    ) {
      autoSelectedRef.current = String(results[0].id);
      setShouldFetch(false); // stop silent fetch after auto-select
      handleSelect(results[0]);
    }
  }, [results, autoSelectSingle]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current && !containerRef.current.contains(e.target as Node) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Recalculate fixed position whenever dropdown opens or window scrolls/resizes
  useEffect(() => {
    if (!isOpen || !containerRef.current) return;
    const updatePosition = () => {
      const rect = containerRef.current!.getBoundingClientRect();
      setDropdownStyle({
        position: "fixed",
        top: rect.bottom + 8,
        left: rect.left,
        width: rect.width,
        zIndex: 9999,
        pointerEvents: "auto",
      });
    };
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [isOpen]);

  const handleSelect = (item: DropdownItem) => {
    setSelected(item);
    setQuery(item.name);
    setIsOpen(false);
    setShouldFetch(false); // always stop background fetch on any selection
    onSelect?.(item);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIndex((i) => (i < results.length - 1 ? i + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIndex((i) => (i > 0 ? i - 1 : results.length - 1));
    } else if (e.key === "Enter" && highlightIndex >= 0) {
      e.preventDefault();
      handleSelect(results[highlightIndex]);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  const showDropdown = isOpen;
  const loading = isLoading || isFetching;

  return (
    <div ref={containerRef} data-search-dropdown className="relative w-full max-w-md">
      {label && (
        <label className="block text-sm font-medium text-foreground mb-1.5 text-left">
          {label}
        </label>
      )}
      <div className="relative group">
        <Search
          className={`pointer-events-none absolute ${iconLeftClasses[size]} top-1/2 -translate-y-1/2 ${iconSizeClasses[size]} text-muted-foreground transition-colors group-focus-within:text-primary`}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          disabled={disabled}
          onChange={(e) => {
            const val = e.target.value;
            pendingListAllRef.current = false; // user is typing — cancel any pending "list all" refetch
            setQuery(val);
            setSelected(null);
            setIsOpen(true);
            setShouldFetch(false); // user is typing — stop any background fetch
            onChange?.(val);
          }}
          onFocus={() => {
            if (!query.trim()) setIsOpen(true);
          }}
          onClick={() => {
            if (isOpen) return;
            if (refetchAllOnOpen) {
              // Opening — clear the query and list everything fresh from the API
              pendingListAllRef.current = true;
              setSelected(null);
              setQuery("");
              setIsOpen(true);
            } else {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`w-full rounded border bg-card disabled:cursor-not-allowed disabled:opacity-60 ${sizeClasses[size]} text-foreground placeholder:text-muted-foreground shadow-sm transition-all duration-200 focus:outline-none focus:ring-2 ${
            error || (showDropdown && results.length === 0 && !loading)
              ? "border-destructive focus:ring-destructive/30 focus:border-destructive"
              : "border-input focus:ring-ring/30 focus:border-primary/50"
          }`}
        />
        {/* Icons overlay the input: clicks fall through to it (so the arrow opens the list); only × is clickable */}
        <div className={`pointer-events-none absolute ${iconRightClasses[size]} top-1/2 -translate-y-1/2 flex items-center gap-1`}>
          {query.length > 0 && !disabled && (
            <button
              type="button"
              aria-label="Clear"
              onClick={(e) => {
                e.stopPropagation();
                setQuery("");
                setSelected(null);
                setShouldFetch(false);
                pendingListAllRef.current = false;
                onChange?.("");
                onSelect?.(null);
                setIsOpen(false);
                inputRef.current?.focus();
              }}
              className="pointer-events-auto text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className={iconSizeClasses[size]} />
            </button>
          )}
          {loading ? (
            <Loader2 className={`${iconSizeClasses[size]} text-muted-foreground animate-spin`} />
          ) : (
            <ChevronDown
              className={`${iconSizeClasses[size]} text-muted-foreground transition-transform duration-200 ${
                showDropdown ? "rotate-180" : ""
              }`}
            />
          )}
        </div>
      </div>

      {showDropdown && createPortal(
        <div ref={dropdownRef} data-search-dropdown style={dropdownStyle} className="rounded border border-border bg-popover shadow-lg overflow-hidden animate-in fade-in-0 slide-in-from-top-2 duration-200">
          {results.length === 0 && !loading && showNoResults ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              No results found for "
              <span className="font-medium text-foreground">{query}</span>"
            </div>
          ) : (
            <ul className="max-h-64 overflow-y-auto py-1">
              {results.map((item, index) => (
                <li
                  key={item.id}
                  onClick={() => handleSelect(item)}
                  onMouseEnter={() => setHighlightIndex(index)}
                  className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors duration-100 ${
                    highlightIndex === index
                      ? "bg-[hsl(var(--dropdown-highlight))]"
                      : ""
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground wrap-break-word">
                      {item.name}
                    </p>
                    {item.description && (
                      <p className="text-xs text-muted-foreground truncate">
                        {item.description}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}