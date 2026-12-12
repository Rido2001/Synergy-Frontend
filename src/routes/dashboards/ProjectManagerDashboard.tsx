import { ProjectsPortfolio } from "./ProjectsPortfolio";

/** Project Manager dashboard. GET_PROJECT_DETAILS_FOR_DASHBOARD scopes rows to the signed-in PM's
 *  own projects server-side, so no client-side persona/filter is needed. The closure queues show the
 *  PM's projects pending PMO approval, pending conditional closure approval, conditionally closed and
 *  PMO rejected (with the PMO's remarks, so the request can be corrected and resubmitted). */
export function ProjectManagerDashboard() {
  return (
    <ProjectsPortfolio
      title="My Projects"
      subtitle="Projects you manage"
      projectsKpiLabel="My Projects"
      showPm={false}
      showRegisters
      showClosureQueues
      showRejected
      showProjectFilters
    />
  );
}
