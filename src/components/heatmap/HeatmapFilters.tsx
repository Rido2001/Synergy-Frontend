// Subsidiary → department → resource filters for the resource heatmaps (Resource Heatmap page and the
// Department Leader dashboard). Filtering is client-side over the resources the heatmap already loaded;
// each list only offers the choices that fit the filters above it.
import { useState } from "react";
import { FilterSelect, type FilterSelectOption } from "@/components/FilterSelect";
import type { HeatmapResource } from "@/lib/data-api";

/** Distinct, name-sorted options from the loaded resources. */
function optionsOf(
  list: HeatmapResource[],
  pick: (r: HeatmapResource) => { id: string; name: string } | undefined,
): FilterSelectOption[] {
  const byId = new Map<string, string>();
  list.forEach((r) => {
    const o = pick(r);
    if (o?.id && !byId.has(o.id)) byId.set(o.id, o.name || o.id);
  });
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export type HeatmapFilterState = ReturnType<typeof useHeatmapFilters>;

export function useHeatmapFilters(all: HeatmapResource[]) {
  const [subsidiary, setSubsidiaryRaw] = useState("");
  const [department, setDepartmentRaw] = useState("");
  const [resource, setResource] = useState("");

  const inSubsidiary = all.filter((r) => !subsidiary || r.subsidiary?.id === subsidiary);
  const inDepartment = inSubsidiary.filter((r) => !department || r.department?.id === department);
  const filtered = inDepartment.filter((r) => !resource || r.id === resource);

  // A narrower parent choice drops a child choice that no longer fits it
  const setSubsidiary = (id: string) => {
    setSubsidiaryRaw(id);
    setDepartmentRaw("");
    setResource("");
  };
  const setDepartment = (id: string) => {
    setDepartmentRaw(id);
    setResource("");
  };

  return {
    subsidiary,
    department,
    resource,
    setSubsidiary,
    setDepartment,
    setResource,
    clear: () => setSubsidiary(""),
    active: !!(subsidiary || department || resource),
    filtered,
    options: {
      subsidiary: optionsOf(all, (r) => r.subsidiary),
      department: optionsOf(inSubsidiary, (r) => r.department),
      resource: optionsOf(inDepartment, (r) => ({ id: r.id, name: r.name })),
    },
  };
}

export function HeatmapFilters({ state }: { state: HeatmapFilterState }) {
  return (
    <>
      <FilterSelect
        label="Subsidiary"
        clearLabel="All subsidiaries"
        options={state.options.subsidiary}
        value={state.subsidiary}
        onChange={state.setSubsidiary}
      />
      <FilterSelect
        label="Department"
        clearLabel="All departments"
        options={state.options.department}
        value={state.department}
        onChange={state.setDepartment}
      />
      <FilterSelect
        label="Resource"
        clearLabel="All resources"
        options={state.options.resource}
        value={state.resource}
        onChange={state.setResource}
      />
    </>
  );
}
