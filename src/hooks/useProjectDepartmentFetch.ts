import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { DropdownItem } from "@/components/SearchDropdown";
import { getMyDepartment, getProjectDepartmentOptions, type NamedRef } from "@/lib/data-api";
import { staticFetch } from "@/lib/utils";

/** SearchDropdown `fetchFn` over a project's allocation departments: the list is fetched once per
 *  project (cached) and filtered by the typed text, so typing doesn't call the API again. */
export function useProjectDepartmentFetch(projectId?: string) {
	const qc = useQueryClient();
	return useCallback(
		(q: string): Promise<DropdownItem[]> =>
			projectId
				? qc
						.fetchQuery({
							queryKey: ["project-departments", projectId],
							queryFn: () => getProjectDepartmentOptions(projectId),
							staleTime: 1000 * 60 * 5,
						})
						.then((list) => staticFetch(list)(q))
				: Promise.resolve([]),
		[qc, projectId],
	);
}

/** Looks up an internal resource's department (their employee record), cached per resource: the default
 *  department of an allocation line once its resource is picked. Resolves null when none or on error. */
export function useResourceDepartment() {
	const qc = useQueryClient();
	return useCallback(
		(resourceId: string): Promise<NamedRef | null> =>
			qc
				.fetchQuery({
					queryKey: ["employee-department", resourceId],
					queryFn: () => getMyDepartment(resourceId),
					staleTime: 1000 * 60 * 10,
				})
				.catch(() => null),
		[qc],
	);
}
