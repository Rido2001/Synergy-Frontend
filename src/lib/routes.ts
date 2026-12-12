// Maps the design's internal route ids to React Router paths.
// The design navigated via nav(id, payload); here we translate to URL paths.
import { EXEC_PAGES, execPageForPath, withRememberedFilters } from "@/lib/exec-pages";

export const ROUTE_PATH: Record<string, string> = {
  home: "/",
  "my-tasks": "/my-tasks",
  projects: "/projects",
  "project-create": "/projects/new",
  "project-scorecard": "/scorecard",
  "pmo-reports": "/pmo-reports",
  "project-schedule": "/project-schedule",
  milestones: "/milestones",
  tasks: "/tasks",
  risks: "/risks",
  issues: "/issues",
  "risk-create": "/risks/new",
  "issue-create": "/issues/new",
  "change-requests": "/change-requests",
  "change-request-create": "/change-requests/new",
  "change-request-approvals": "/change-request-approvals",
  "lessons-learned": "/lessons-learned",
  kanban: "/kanban",
  heatmap: "/heatmap",
  "department-overview": "/department-overview",
  allocation: "/allocation",
  resources: "/resources",
  timesheets: "/timesheets",
  "my-timesheets": "/my-timesheets",
  "timesheet-entry": "/timesheet-entry",
  "timesheet-periods": "/timesheet-periods",
  approvals: "/approvals",
  "expense-reports": "/expense-reports",
  "expense-approvals": "/expense-approvals",
  "expense-report-create": "/expense-reports/new"
};

/** Resolve a nav target (id + optional payload) to a URL path. */
export function pathForNav(target: string, payload?: string | null): string {
  if (target === "projects" && payload) return `/projects/${payload}`;
  const exec = EXEC_PAGES.find((p) => p.id === target);
  if (exec) return withRememberedFilters(exec.path);
  return ROUTE_PATH[target] ?? "/";
}

/** Reverse-map a location pathname to a design route id (for sidebar active state). */
export function routeIdForPath(pathname: string): string {
  if (pathname === "/" || pathname === "") return "home";
  const exec = execPageForPath(pathname);
  if (exec) return exec.id;
  if (pathname === "/projects/new") return "project-create";
  if (pathname.startsWith("/projects/")) return "projects";
  if (pathname.startsWith("/scorecard")) return "project-scorecard";
  if (pathname.startsWith("/pmo-reports")) return "pmo-reports";
  if (pathname === "/expense-reports/new") return "expense-report-create";
  if (pathname.startsWith("/expense-reports/")) return "expense-reports"; // detail highlights the list item
  if (pathname === "/change-requests/new") return "change-request-create";
  if (pathname.startsWith("/change-requests/")) return "change-requests"; // detail highlights the list item
  const seg = pathname.split("/").filter(Boolean)[0] ?? "home";
  return seg;
}
