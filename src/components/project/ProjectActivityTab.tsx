// Project activity log — who changed what on the project, its tasks, allocations, risks,
// issues, change requests and files (GET_PROJECT_ACTIVITY). Newest first, grouped by day,
// filterable by record type, paged with "Load more".
import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Card, Empty, Tag } from "@/components/ui-kit";
import { getProjectActivity, type ActivityEntry, type ActivityRecordType } from "@/lib/data-api";

const PAGE_SIZE = 25;

const FILTERS: { id: ActivityRecordType | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "project", label: "Project" },
  { id: "task", label: "Tasks" },
  { id: "allocation", label: "Allocations" },
  { id: "risk", label: "Risks" },
  { id: "issue", label: "Issues" },
  { id: "cr", label: "Change requests" },
  { id: "file", label: "Files" },
  { id: "closure", label: "Closure" },
];

const TYPE_LABEL: Record<ActivityRecordType, string> = {
  project: "project",
  task: "task",
  allocation: "allocation",
  risk: "risk",
  issue: "issue",
  cr: "change request",
  file: "file",
  closure: "closure request",
};

const TYPE_COLOR: Record<ActivityRecordType, string> = {
  project: "indigo",
  task: "blue",
  allocation: "cyan",
  risk: "amber",
  issue: "red",
  cr: "violet",
  file: "slate",
  closure: "green",
};

/** Verb per action; files are add/remove only. */
function verb(e: ActivityEntry): string {
  if (e.recordType === "file") return e.action === "delete" ? "removed" : e.action === "create" ? "uploaded" : "updated";
  return e.action === "create" ? "created" : e.action === "delete" ? "deleted" : "updated";
}

function parseAt(at: string): Date | null {
  if (!at) return null;
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? null : d;
}

function dayLabel(d: Date | null): string {
  if (!d) return "Unknown date";
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function ActorAvatar({ name }: { name: string }) {
  const i = initials(name || "?");
  const hue = ((i.charCodeAt(0) || 0) * 31 + (i.charCodeAt(1) || 0)) % 360;
  return (
    <span
      className="avatar sm"
      title={name}
      style={{ background: `oklch(0.94 0.04 ${hue})`, color: `oklch(0.42 0.13 ${hue})`, borderColor: "transparent", flex: "none" }}
    >
      {i}
    </span>
  );
}

function Spinner() {
  return (
    <div style={{ display: "grid", placeItems: "center", padding: 40 }}>
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  );
}

function EntryRow({ e }: { e: ActivityEntry }) {
  const when = parseAt(e.at);
  const actor = e.actor?.name || (e.source === "script" ? "Automation" : "Someone");
  return (
    <li style={{ display: "flex", gap: 10, padding: "10px 16px", borderTop: "1px solid var(--border)" }}>
      <ActorAvatar name={actor} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, fontSize: 13 }}>
          <span className="strong">{actor}</span>
          <span className="muted">
            {verb(e)} {TYPE_LABEL[e.recordType] ?? e.recordType}
          </span>
          {e.recordName && <span style={{ fontWeight: 500, wordBreak: "break-word" }}>{e.recordName}</span>}
          <Tag color={TYPE_COLOR[e.recordType] ?? "slate"}>{FILTERS.find((f) => f.id === e.recordType)?.label ?? e.recordType}</Tag>
          {e.source === "netsuite" && <Tag outline>NetSuite</Tag>}
          {e.source === "script" && <Tag outline>Automated</Tag>}
          <span className="muted text-xs" style={{ marginLeft: "auto", whiteSpace: "nowrap" }}>
            {when ? when.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : ""}
          </span>
        </div>
        {e.changes?.length > 0 && (
          <ul style={{ margin: "6px 0 0", padding: 0, listStyle: "none", display: "grid", gap: 3 }}>
            {e.changes.map((c) => (
              <li key={c.field} className="text-xs" style={{ color: "var(--text-2)", wordBreak: "break-word" }}>
                <span style={{ color: "var(--text-3)" }}>{c.label}: </span>
                {e.action === "update" ? (
                  <>
                    <span style={{ textDecoration: c.from ? "line-through" : undefined, color: "var(--text-3)" }}>{c.from || "—"}</span>
                    {" → "}
                    <span style={{ color: "var(--text-1)" }}>{c.to || "—"}</span>
                  </>
                ) : (
                  <span style={{ color: "var(--text-1)" }}>{c.to || c.from || "—"}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

export function ProjectActivityTab({ projectId }: { projectId: string }) {
  const [filter, setFilter] = useState<ActivityRecordType | "all">("all");
  const recordType = filter === "all" ? undefined : filter;

  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ["project-activity", projectId, filter],
    queryFn: ({ pageParam }) => getProjectActivity({ projectId, page: pageParam, pageSize: PAGE_SIZE, recordType }),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (pages.length * PAGE_SIZE < last.totalCount ? pages.length + 1 : undefined),
    enabled: !!projectId,
  });

  const entries = data?.pages.flatMap((p) => p.data) ?? [];
  const total = data?.pages[0]?.totalCount ?? 0;

  // Group consecutive entries by calendar day (entries arrive newest first).
  const groups: { label: string; items: ActivityEntry[] }[] = [];
  for (const e of entries) {
    const label = dayLabel(parseAt(e.at));
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(e);
    else groups.push({ label, items: [e] });
  }

  return (
    <Card
      title="Activity"
      subtitle={total ? `${total} change${total === 1 ? "" : "s"}` : "Changes to this project and everything on it"}
      pad={false}
      actions={
        <div className="seg" role="tablist" aria-label="Filter activity" style={{ flexWrap: "wrap" }}>
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className={`seg-btn ${filter === f.id ? "active" : ""}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      }
    >
      {isLoading ? (
        <Spinner />
      ) : isError ? (
        <Empty icon="inbox" title="Couldn't load activity" sub="Please try again." />
      ) : entries.length === 0 ? (
        <Empty icon="history" title="No activity yet" sub={filter === "all" ? "Changes will appear here as people work on the project." : "No changes of this type yet."} />
      ) : (
        <div>
          {groups.map((g) => (
            <section key={g.label}>
              <div
                className="text-xs"
                style={{ padding: "8px 16px", background: "var(--bg-subtle)", color: "var(--text-3)", fontWeight: 600, letterSpacing: ".03em", textTransform: "uppercase", borderTop: "1px solid var(--border)" }}
              >
                {g.label}
              </div>
              <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
                {g.items.map((e) => (
                  <EntryRow key={e.id} e={e} />
                ))}
              </ul>
            </section>
          ))}
          {hasNextPage && (
            <div style={{ padding: 12, textAlign: "center", borderTop: "1px solid var(--border)" }}>
              <button type="button" className="btn sm" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
                {isFetchingNextPage ? "Loading…" : `Load more (${total - entries.length} left)`}
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
