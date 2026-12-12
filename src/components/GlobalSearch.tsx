// Top-bar global search — projects only. Reuses the topbar `.top-search` styling and
// renders a results dropdown backed by GET_PROJECTS (role/subsidiary-scoped server-side).
// Mounted in AppShell for every role except "project resource" (project_resource).
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { getProjects, type ProjectRow } from "@/lib/data-api";

export function GlobalSearch() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  const debounced = useDebounce(query.trim(), 300);
  const active = open && debounced.length >= 1;

  const { data, isFetching } = useQuery({
    queryKey: ["global-project-search", debounced],
    queryFn: () => getProjects({ page: 1, pageSize: 8, search: debounced }),
    enabled: active,
    staleTime: 60_000,
  });
  const results: ProjectRow[] = data?.data ?? [];

  // Reset the keyboard highlight whenever the result set changes.
  useEffect(() => setHighlight(-1), [results]);

  // Close on outside click.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const go = (p: ProjectRow) => {
    navigate(`/projects/${p.id}`);
    setQuery("");
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((i) => (i < results.length - 1 ? i + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((i) => (i > 0 ? i - 1 : results.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = results[highlight] ?? results[0];
      if (pick) go(pick);
    }
  };

  return (
    <div ref={containerRef} className="top-search" style={{ position: "relative" }}>
      <Search size={15} className="top-search-icon" />
      <input
        className="top-search-input"
        type="text"
        placeholder="Search projects…"
        aria-label="Search projects"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {isFetching && <Loader2 size={14} className="animate-spin" style={{ color: "var(--text-3)", flex: "none" }} />}

      {active && (
        <div
          role="listbox"
          aria-label="Project search results"
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            right: 0,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            boxShadow: "var(--shadow-lg)",
            zIndex: 50,
            overflow: "hidden",
          }}
        >
          {results.length === 0 ? (
            <div style={{ padding: "14px", fontSize: 13, color: "var(--text-3)" }}>
              {isFetching ? "Searching…" : `No projects found for “${debounced}”`}
            </div>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 4, maxHeight: 360, overflowY: "auto" }}>
              {results.map((p, i) => (
                <li
                  key={p.id}
                  role="option"
                  aria-selected={highlight === i}
                  onMouseEnter={() => setHighlight(i)}
                  // mousedown (not click) so selection fires before the input blurs.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    go(p);
                  }}
                  style={{
                    padding: "8px 10px",
                    borderRadius: 6,
                    cursor: "pointer",
                    background: highlight === i ? "var(--bg-hover)" : "transparent",
                  }}
                >
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 500,
                      color: "var(--text-1)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {p.name}
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "var(--text-3)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {[p.ref, p.customer?.name].filter(Boolean).join(" · ") || "—"}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
