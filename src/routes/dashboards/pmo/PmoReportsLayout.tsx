import { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/chrome/PageHeader";
import { PageTabs } from "@/components/chrome/PageTabs";
import { Segmented } from "@/components/chrome/Segmented";
import { Select } from "@/components/ui/select";
import { getPmoManagerReport, getSubsidiaries } from "@/lib/data-api";
import { cn } from "@/lib/utils";
import { ExecPageMeta } from "../exec/_exec-lib";
import { LENS_LABEL, groupOptions, usePmoFilters, type Lens, type PmoOutletContext } from "./_pmo-lib";

const field =
  "h-8 rounded-md border border-[var(--grid-strong)] bg-background px-2 text-sm outline-none focus:border-[var(--accent)]";

/** PMO Manager Performance: projects per Project Manager / Account Manager. Two tabs (Active
 *  Portfolio, Performance Review) share one cached GET_PMO_MANAGER_REPORT dataset and the URL
 *  filters (lens, group-by, subsidiary, period). */
export function PmoReportsLayout() {
  const { filters, rawFrom, rawTo, update } = usePmoFilters();
  const { pathname, search } = useLocation();
  const [refreshToken, setRefreshToken] = useState(0);
  const onPerformance = pathname.startsWith("/pmo-reports/performance");

  const subsQ = useQuery({ queryKey: ["subsidiaries"], queryFn: () => getSubsidiaries(), staleTime: 30 * 60_000 });
  const query = useQuery({
    queryKey: ["pmo-manager-report", filters.year, filters.from ?? "", filters.to ?? "", filters.subsidiary ?? "", refreshToken],
    queryFn: () =>
      getPmoManagerReport({
        year: filters.year,
        from: filters.from,
        to: filters.to,
        subsidiary: filters.subsidiary,
        refresh: Date.now() - refreshToken < 10_000 ? "T" : undefined,
      }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 5 }, (_, i) => currentYear - i);
  const periodLabel = filters.from ? `${filters.from} → ${filters.to}` : String(filters.year);

  return (
    <div>
      <PageHeader
        title="Manager Performance"
        subtitle={
          onPerformance
            ? `Projects handled per ${LENS_LABEL[filters.lens].toLowerCase()} · active today, closures in ${periodLabel}`
            : `Active projects per ${LENS_LABEL[filters.lens].toLowerCase()} · as of today`
        }
        actions={
          <button type="button" className="btn" onClick={() => setRefreshToken(Date.now())} title="Reload from NetSuite (bypasses the 15-minute cache)">
            <RefreshCw size={13} className={cn(query.isFetching && "animate-spin motion-reduce:animate-none")} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        }
      />
      <PageTabs
        className="px-4 md:px-7"
        tabs={[
          { label: "Active Portfolio", to: `/pmo-reports${search}`, end: true },
          { label: "Performance Review", to: `/pmo-reports/performance${search}` },
        ]}
      />

      <div className="border-b border-border bg-bg-subtle px-4 py-2.5 md:px-7">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            ariaLabel="Manager"
            value={filters.lens}
            options={(["pm", "am"] as Lens[]).map((l) => ({ id: l, label: LENS_LABEL[l] }))}
            // The "other manager" group-by keeps its meaning when the lens flips
            onChange={(v) => update({ lens: v === "pm" ? undefined : v })}
          />
          <span className="text-xs text-text-3">by</span>
          <Segmented
            ariaLabel="Group by"
            value={filters.groupBy}
            options={groupOptions(filters.lens)}
            onChange={(v) => update({ group: v === "classification" ? undefined : v })}
          />

          <span className="mx-1 hidden h-5 w-px bg-border md:inline-block" />

          <div className="w-full sm:w-44">
            <Select
              ariaLabel="Subsidiary"
              className="h-8 text-sm"
              contentClassName="w-64"
              value={filters.subsidiary ?? ""}
              options={[{ value: "", label: "All subsidiaries" }, ...(subsQ.data ?? []).map((s) => ({ value: String(s.id), label: s.name }))]}
              onChange={(v) => update({ subsidiary: v || undefined })}
            />
          </div>

          {onPerformance && (
            <>
              <div className="w-24">
                <Select
                  ariaLabel="Year"
                  className="h-8 text-sm"
                  contentClassName="w-28"
                  value={String(filters.year)}
                  options={years.map((y) => ({ value: String(y), label: String(y) }))}
                  onChange={(v) => update({ year: v === String(currentYear) ? undefined : v, from: undefined, to: undefined })}
                />
              </div>
              <input className={field} type="date" value={rawFrom} max={rawTo || undefined} onChange={(e) => update({ from: e.target.value || undefined })} aria-label="From date" />
              <span className="text-xs text-text-3">to</span>
              <input className={field} type="date" value={rawTo} min={rawFrom || undefined} onChange={(e) => update({ to: e.target.value || undefined })} aria-label="To date" />
              {(rawFrom || rawTo) && (
                <button type="button" className="btn ghost sm" onClick={() => update({ from: undefined, to: undefined })}>
                  Clear dates
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div key={pathname} className="exec-reveal space-y-5 px-4 py-5 md:px-7 md:py-6">
        {query.data?.truncated && <ExecPageMeta truncated />}
        <Outlet context={{ query, filters } satisfies PmoOutletContext} />
      </div>
    </div>
  );
}
