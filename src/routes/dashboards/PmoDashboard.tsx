import { ProjectsPortfolio } from "./ProjectsPortfolio";

/** Portfolio-wide PMO dashboard (also used by admin). Driven by GET_PROJECT_DETAILS_FOR_DASHBOARD,
 *  which returns all in-scope active projects for PMO/admin roles, plus the closure queues and risks &
 *  issues. Projects per Project / Account Manager live on the Manager Performance page (/pmo-reports). */
export function PmoDashboard() {
  return (
    <ProjectsPortfolio
      title="Portfolio Overview"
      subtitle="Cross-project health, budget, schedule & performance"
      projectsKpiLabel="Active Projects"
      showPm
      showProjectFilters
      showSchedule
      showClosureQueues
      showRegisters
    />
  );
}
