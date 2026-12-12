import { useEffect, useState } from "react";
import { Outlet, useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { PageHeader } from "@/components/chrome/PageHeader";
import { PageTabs } from "@/components/chrome/PageTabs";
import { Segmented } from "@/components/chrome/Segmented";
import { MonthPicker, QuarterPicker } from "@/components/chrome/PeriodPicker";
import SearchDropdown, { type DropdownItem } from "@/components/SearchDropdown";
import { Select } from "@/components/ui/select";
import { getCustomers, getDepartments, getEmployees, getSubsidiaries } from "@/lib/data-api";
import { execPageForPath, rememberExecFilters } from "@/lib/exec-pages";
import { useUser } from "@/context/UserContext";
import { cn } from "@/lib/utils";
import {
  PERIOD_PRESETS,
  monthLabel,
  presetRange,
  searchProjects,
  type PeriodPreset,
  hiddenFilterKeys,
  useExecFilters,
  type ExecOutletContext,
  type FilterKey,
} from "./_exec-lib";

/** Shell for the Executive Director pages (each its own sidebar item): the page's header with
 *  Refresh, and the shared URL filter bar. Pages read the filters via useExecFilters and fetch via
 *  useExecQuery; the filters are remembered so they follow the user between exec pages. */
export function ExecLayout() {
  const { filters, activeCount } = useExecFilters();
  const { pathname, search } = useLocation();
  const [refreshToken, setRefreshToken] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const page = execPageForPath(pathname);

  useEffect(() => rememberExecFilters(search, pathname), [search, pathname]);

  const period = `${monthLabel(filters.from ?? "")} – ${monthLabel(filters.to ?? "")}`;

  return (
    <div>
      <PageHeader
        title={page?.label ?? "Executive Dashboard"}
        subtitle={page ? (page.hidePeriod ? page.subtitle : `${page.subtitle} · ${period}`) : period}
        actions={
          <>
            {/* .btn sets display, so the mobile-only toggle is hidden via a wrapper */}
            <span className="md:hidden">
              <button type="button" className="btn" onClick={() => setFiltersOpen((o) => !o)} aria-expanded={filtersOpen}>
                <SlidersHorizontal size={13} />
                Filters{activeCount ? ` (${activeCount})` : ""}
              </button>
            </span>
            <button type="button" className="btn" onClick={() => setRefreshToken(Date.now())} title="Reload from NetSuite: recalculates this page and its budget, department, rate and calendar lookups">
              <RefreshCw size={13} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </>
        }
      />
      {page?.tabs && (
        <PageTabs className="overflow-x-auto px-4 md:px-7" tabs={page.tabs.map((t, i) => ({ label: t.label, to: `${t.path}${search}`, end: i === 0 }))} />
      )}
      <ExecFilterBar open={filtersOpen} hidePeriod={page?.hidePeriod} peoplePage={page?.section === "People"} />
      <div key={pathname} className="exec-reveal space-y-5 px-4 py-5 md:px-7 md:py-6">
        <Outlet context={{ refreshToken } satisfies ExecOutletContext} />
      </div>
    </div>
  );
}

/** Period presets, quarter + month range, subsidiary, department, employee / PM, account manager, customer
 *  and project. Values
 *  live in the URL (ids for the API, `<key>Name` for display). Collapses behind a toggle on mobile.
 *  Forward-looking pages (`hidePeriod`) drop the period controls. The `employee` key filters project
 *  pages by project manager (PMs only in the list) and People pages by employee (everyone). */
function ExecFilterBar({ open, hidePeriod, peoplePage }: { open: boolean; hidePeriod?: boolean; peoplePage?: boolean }) {
  const { filters, update } = useExecFilters();
  const [params] = useSearchParams();
  const { user } = useUser();
  const { pathname } = useLocation();
  // The page's hidden filters plus those the role is scoped by server-side (useExecFilters already
  // leaves them out of the API params)
  const hidden: string[] = hiddenFilterKeys(pathname, user.roleId);

  // Drop hidden filters still in the URL (e.g. remembered from another page) so they can't narrow
  // the figures without being visible.
  const stale = hidden.filter((k) => params.get(k));
  useEffect(() => {
    if (stale.length) update(Object.fromEntries(stale.map((k) => [k, undefined])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale.join(",")]);
  const subsQ = useQuery({ queryKey: ["subsidiaries"], queryFn: () => getSubsidiaries(), staleTime: 30 * 60_000 });

  // Presets can share a range (in a quarter's first month QTD = MTD), so the one clicked last wins
  // while it still matches the period; otherwise the first preset whose range matches.
  const matches = (id: PeriodPreset) => {
    const r = presetRange(id);
    return r.from === filters.from && r.to === filters.to;
  };
  const chosen = params.get("preset") as PeriodPreset | null;
  const activePreset = chosen && PERIOD_PRESETS.some((p) => p.id === chosen) && matches(chosen) ? chosen : PERIOD_PRESETS.find((p) => matches(p.id))?.id;

  const pick = (key: FilterKey) => (item: DropdownItem | null) =>
    update({ [key]: item ? String(item.id) : undefined, [`${key}Name`]: item?.name });

  const clearAll = () => update({ subsidiary: undefined, department: undefined, employee: undefined, accountManager: undefined, customer: undefined, project: undefined });

  const hasDimension = ["subsidiary", "department", "employee", "accountManager", "customer", "project"].some((k) => params.get(k));

  return (
    <div className={cn("border-b border-border bg-bg-subtle px-4 py-2.5 md:block md:px-7", open ? "block" : "hidden")}>
      <div className="flex flex-wrap items-center gap-2">
        {!hidePeriod && (
          <>
            <Segmented
              ariaLabel="Period"
              value={activePreset}
              options={PERIOD_PRESETS.map((p) => ({ id: p.id, label: p.label, title: `${monthLabel(presetRange(p.id).from)} – ${monthLabel(presetRange(p.id).to)}` }))}
              onChange={(id) => update({ ...presetRange(id), preset: id })}
            />
            <QuarterPicker from={filters.from} to={filters.to} onChange={(r) => update({ ...r, preset: undefined })} />
            {/* No min / max between the two: a From after To (or To before From) moves the other month along */}
            <MonthPicker
              ariaLabel="From month"
              value={filters.from ?? ""}
              onChange={(from) => update({ from, ...(filters.to && from > filters.to ? { to: from } : {}), preset: undefined })}
            />
            <span className="text-xs text-text-3">to</span>
            <MonthPicker
              ariaLabel="To month"
              value={filters.to ?? ""}
              onChange={(to) => update({ to, ...(filters.from && to < filters.from ? { from: to } : {}), preset: undefined })}
            />

            <span className="mx-1 hidden h-5 w-px bg-border md:inline-block" />
          </>
        )}

        {!hidden.includes("subsidiary") && <div className="w-full sm:w-44">
          <Select
            ariaLabel="Subsidiary"
            className="h-8 text-sm"
            contentClassName="w-64"
            value={filters.subsidiary ?? ""}
            options={[{ value: "", label: "All subsidiaries" }, ...(subsQ.data ?? []).map((s) => ({ value: String(s.id), label: s.name }))]}
            onChange={(v) => update({ subsidiary: v || undefined })}
          />
        </div>}
        <div className="w-full sm:w-44">
          <SearchDropdown
            queryKey="exec-filter-department"
            size="sm"
            placeholder="Department"
            value={params.get("departmentName") ?? ""}
            fetchFn={(q) => getDepartments({ q })}
            onSelect={pick("department")}
          />
        </div>
        {!hidden.includes("employee") && <div className="w-full sm:w-44">
          <SearchDropdown
            queryKey={peoplePage ? "exec-filter-employee" : "exec-filter-pm"}
            size="sm"
            placeholder={peoplePage ? "Employee" : "Project manager"}
            value={params.get("employeeName") ?? ""}
            fetchFn={(q) => getEmployees({ q, type: peoplePage ? undefined : "pm", includeLeavers: peoplePage })}
            onSelect={pick("employee")}
          />
        </div>}
        {!hidden.includes("accountManager") && <div className="w-full sm:w-44">
          <SearchDropdown
            queryKey="exec-filter-account-manager"
            size="sm"
            placeholder="Account manager"
            value={params.get("accountManagerName") ?? ""}
            fetchFn={(q) => getEmployees({ q, type: "am" })}
            onSelect={pick("accountManager")}
          />
        </div>}
        {!hidden.includes("customer") && <div className="w-full sm:w-44">
          <SearchDropdown
            queryKey="exec-filter-customer"
            size="sm"
            placeholder="Customer"
            value={params.get("customerName") ?? ""}
            fetchFn={(q) => getCustomers({ q })}
            onSelect={pick("customer")}
          />
        </div>}
        {!hidden.includes("project") && <div className="w-full sm:w-52">
          <SearchDropdown
            queryKey="exec-filter-project"
            size="sm"
            placeholder="Project"
            value={params.get("projectName") ?? ""}
            fetchFn={searchProjects}
            onSelect={pick("project")}
          />
        </div>}
        {hasDimension && (
          <button type="button" className="btn ghost sm" onClick={clearAll}>
            <X size={12} />
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
