import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { HashRouter, Navigate, Route, Routes, useParams } from "react-router-dom";

import { AuthProvider, useAuth } from "@/context/AuthContext";
import { SettingsProvider } from "@/context/SettingsContext";
import { UserProvider } from "@/context/UserContext";
import { UIProvider } from "@/context/UIContext";
import { AppShell } from "@/components/AppShell";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { Toaster } from "@/components/ui/sonner";
import { getWorkCalendar } from "@/lib/data-api";
import { setWorkCalendar } from "@/lib/workweek";
import { DASHBOARD_QUERY_KEYS } from "@/routes/dashboards/_dashboard-lib";

// Public auth pages (real cookie-session auth) — kept from the current app.
import { Login } from "@/routes/Login";
import { ForgotPassword } from "@/routes/ForgotPassword";
import { ResetPassword } from "@/routes/ResetPassword";

// The design layer (mock fixtures).
import { Dashboard } from "@/routes/Dashboard";
import { ExecLayout } from "@/routes/dashboards/exec/ExecLayout";
import { ExecOverview } from "@/routes/dashboards/exec/ExecOverview";
import { ExecFinancials } from "@/routes/dashboards/exec/ExecFinancials";
import { ExecBudgetAccounts, ExecBudgetDepartments, ExecBudgetSummary } from "@/routes/dashboards/exec/ExecBudget";
import { ExecClients } from "@/routes/dashboards/exec/ExecClients";
import { ExecClientDetail } from "@/routes/dashboards/exec/ExecClientDetail";
import { DeliveryCompleted, DeliveryDelays, DeliveryMilestones, DeliveryStale, DeliveryStatus } from "@/routes/dashboards/exec/ExecDelivery";
import { ExecEscalations } from "@/routes/dashboards/exec/ExecEscalations";
import { ReceivablesCollections, ReceivablesOverdue } from "@/routes/dashboards/exec/ExecReceivables";
import { ExecProjectWip } from "@/routes/dashboards/exec/ExecProjectWip";
import { ExecExceptions } from "@/routes/dashboards/exec/ExecExceptions";
import { ExecDataQuality } from "@/routes/dashboards/exec/ExecDataQuality";
import { ExecBacklog } from "@/routes/dashboards/exec/ExecBacklog";
import { ExecDepartments } from "@/routes/dashboards/exec/ExecDepartments";
import { ExecDepartmentDetail } from "@/routes/dashboards/exec/ExecDepartmentDetail";
import { ExecResources } from "@/routes/dashboards/exec/ExecResources";
import { ExecTimesheets } from "@/routes/dashboards/exec/ExecTimesheets";
import { ProjectScorecard } from "@/routes/project-scorecard";
import { ExecDomains } from "@/routes/dashboards/exec/ExecDomains";
import { ExecProjectFinance } from "@/routes/dashboards/exec/ExecProjectFinance";
import { ExecBilling } from "@/routes/dashboards/exec/ExecBilling";
import { ExecClosureForecast } from "@/routes/dashboards/exec/ExecClosureForecast";
import { PmoReportsLayout } from "@/routes/dashboards/pmo/PmoReportsLayout";
import { PmoActivePortfolio } from "@/routes/dashboards/pmo/PmoActivePortfolio";
import { PmoPerformanceReview } from "@/routes/dashboards/pmo/PmoPerformanceReview";
import Projects from "@/routes/projects";
import ProjectDetail from "@/routes/projects.$id";
import CreateProject from "@/routes/projects.new";
import SchedulePage from "@/routes/ProjectSchedules";
import MilestonesList from "@/routes/milestones";
import Tasks from "@/routes/Tasks";
import KanbanBoard from "@/routes/kanban";
import ResourceHeatmap from "@/routes/heatmap";
import ResourceAllocation from "@/routes/allocation";
import ResourceProfiles from "@/routes/resources";
import TimesheetList from "@/routes/timesheet-list";
import TimesheetEntry from "@/routes/timesheet-entry";
import TimesheetPendingApproval from "@/routes/timesheet-approvals";
import TimesheetDetail from "@/routes/timesheet-detail";
import TimesheetPeriods from "@/routes/timesheet-periods";
import ExpenseReports from "@/routes/expense-reports";
import ExpenseReportDetail from "@/routes/expense-reports.$id";
import CreateExpenseReport from "@/routes/expense-reports.new";
import ExpensePendingApproval from "@/routes/expense-approvals";
import { ProjectResourceDashboard } from "@/routes/dashboards/ProjectResourceDashboard";
import { DepartmentLeaderDashboard } from "@/routes/dashboards/DepartmentLeaderDashboard";
import Risks from "@/routes/risks";
import CreateRisk from "@/routes/risks.new";
import Issues from "@/routes/issues";
import CreateIssue from "@/routes/issues.new";
import ChangeRequests from "@/routes/change-requests";
import CreateChangeRequest from "@/routes/change-requests.new";
import ChangeRequestApprovals from "@/routes/change-request-approvals";
import LessonsLearned from "@/routes/lessons-learned";

// Every query is a full Suitelet execution against NetSuite governance, so don't refetch on window
// focus and retry a failure once, not three times.
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});
// Role dashboards: reuse data for 2 minutes across navigation; the dashboards' Refresh button
// invalidates these keys for an immediate reload.
for (const key of DASHBOARD_QUERY_KEYS) queryClient.setQueryDefaults([key], { staleTime: 2 * 60_000 });

/** Real-auth gate: redirect to /login when there's no session. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();

  if (isLoading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

/** Loads the NetSuite work calendar before any authed screen renders — the workweek.ts helpers
 *  are synchronous. On failure the app still renders with the Fri/Sat fallback. */
function WorkCalendarGate({ children }: { children: ReactNode }) {
  const { isPending } = useQuery({
    queryKey: ["work-calendar"],
    queryFn: async () => {
      const cal = await getWorkCalendar();
      setWorkCalendar(cal);
      return cal;
    },
    staleTime: Infinity,
    retry: 1,
  });

  if (isPending) return null;
  return <>{children}</>;
}

/** Authed layout: real-auth gate → work calendar → design providers → design AppShell (renders <Outlet/>). */
function ProtectedLayout() {
  return (
    <RequireAuth>
      <WorkCalendarGate>
        <SettingsProvider>
          <UserProvider>
            <UIProvider>
              <AppShell />
            </UIProvider>
          </UserProvider>
        </SettingsProvider>
      </WorkCalendarGate>
    </RequireAuth>
  );
}

function ScorecardRedirect() {
  const { id } = useParams();
  return <Navigate to={id ? `/scorecard/${id}` : "/scorecard"} replace />;
}

/** Wrap a design screen in the design's role-visibility gate (→ NoAccess). */
function gate(routeId: string, element: ReactNode) {
  return <ProtectedRoute routeId={routeId}>{element}</ProtectedRoute>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Toaster />
      <HashRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />

            <Route element={<ProtectedLayout />}>
              <Route index element={gate("home", <Dashboard />)} />
              <Route path="my-tasks" element={gate("my-tasks", <ProjectResourceDashboard />)} />
              <Route path="exec" element={gate("exec-layout", <ExecLayout />)}>
                <Route index element={gate("exec", <ExecOverview />)} />
                <Route path="exceptions" element={gate("exec-exceptions", <ExecExceptions />)} />
                <Route path="data-quality" element={gate("exec-data-quality", <ExecDataQuality />)} />
                <Route path="budget" element={gate("exec-budget", <ExecBudgetSummary />)} />
                <Route path="budget/departments" element={gate("exec-budget", <ExecBudgetDepartments />)} />
                <Route path="budget/accounts" element={gate("exec-budget", <ExecBudgetAccounts />)} />
                <Route path="financials" element={gate("exec-financials", <ExecFinancials />)} />
                <Route path="clients" element={gate("exec-clients", <ExecClients />)} />
                <Route path="clients/:id/:tab?" element={gate("exec-clients", <ExecClientDetail />)} />
                <Route path="backlog" element={gate("exec-backlog", <ExecBacklog />)} />
                <Route path="domains" element={gate("exec-domains", <ExecDomains />)} />
                <Route path="project-finance" element={gate("exec-project-finance", <ExecProjectFinance />)} />
                <Route path="project-finance/wip" element={gate("exec-project-finance", <ExecProjectWip />)} />
                <Route path="billing" element={gate("exec-billing", <ExecBilling />)} />
                <Route path="receivables" element={gate("exec-receivables", <ReceivablesOverdue />)} />
                <Route path="receivables/collections" element={gate("exec-receivables", <ReceivablesCollections />)} />
                <Route path="closure-forecast" element={gate("exec-closure-forecast", <ExecClosureForecast />)} />
                <Route path="delivery" element={gate("exec-delivery", <DeliveryStatus />)} />
                <Route path="delivery/delays" element={gate("exec-delivery", <DeliveryDelays />)} />
                <Route path="delivery/milestones" element={gate("exec-delivery", <DeliveryMilestones />)} />
                <Route path="delivery/stale" element={gate("exec-delivery", <DeliveryStale />)} />
                <Route path="delivery/completed" element={gate("exec-delivery", <DeliveryCompleted />)} />
                <Route path="escalations" element={gate("exec-escalations", <ExecEscalations />)} />
                <Route path="departments" element={gate("exec-departments", <ExecDepartments />)} />
                <Route path="departments/:id" element={gate("exec-departments", <ExecDepartmentDetail />)} />
                <Route path="resources" element={gate("exec-resources", <ExecResources />)} />
                <Route path="timesheets" element={gate("exec-timesheets", <ExecTimesheets />)} />
                {/* Old exec scorecard links → the shared project scorecard */}
                <Route path="scorecard/:id?" element={<ScorecardRedirect />} />
              </Route>
              <Route path="pmo-reports" element={gate("pmo-reports", <PmoReportsLayout />)}>
                <Route index element={<PmoActivePortfolio />} />
                <Route path="performance" element={<PmoPerformanceReview />} />
              </Route>
              <Route path="scorecard" element={gate("project-scorecard", <ProjectScorecard />)} />
              <Route path="scorecard/:id" element={gate("project-scorecard", <ProjectScorecard />)} />
              <Route path="projects" element={gate("projects", <Projects />)} />
              <Route path="projects/new" element={gate("project-create", <CreateProject />)} />
              <Route path="projects/:id/edit" element={gate("project-edit", <CreateProject />)} />
              <Route path="projects/:id" element={gate("project-detail", <ProjectDetail />)} />
              <Route path="project-schedule" element={gate("project-schedule", <SchedulePage />)} />
              <Route path="milestones" element={gate("milestones", <MilestonesList />)} />
              <Route path="tasks" element={gate("tasks", <Tasks />)} />
              <Route path="risks" element={gate("risks", <Risks />)} />
              <Route path="risks/new" element={gate("risk-create", <CreateRisk />)} />
              <Route path="issues" element={gate("issues", <Issues />)} />
              <Route path="issues/new" element={gate("issue-create", <CreateIssue />)} />
              <Route path="change-requests" element={gate("change-requests", <ChangeRequests />)} />
              <Route path="change-requests/new" element={gate("change-request-create", <CreateChangeRequest />)} />
              <Route path="change-request-approvals" element={gate("change-request-approvals", <ChangeRequestApprovals />)} />
              <Route path="lessons-learned" element={gate("lessons-learned", <LessonsLearned />)} />
              <Route path="kanban" element={gate("kanban", <KanbanBoard />)} />
              <Route path="heatmap" element={gate("heatmap", <ResourceHeatmap />)} />
              {/* The Department Leader's dashboard, as its own page for the company-wide roles */}
              <Route path="department-overview" element={gate("department-overview", <DepartmentLeaderDashboard />)} />
              <Route path="allocation" element={gate("allocation", <ResourceAllocation />)} />
              <Route path="resources" element={gate("resources", <ResourceProfiles />)} />
              <Route path="timesheets" element={gate("timesheets", <TimesheetList scope="resources" />)} />
              <Route path="my-timesheets" element={gate("my-timesheets", <TimesheetList scope="own" />)} />
              <Route
                path="timesheets/:resource"
                element={gate("timesheet-detail", <TimesheetDetail viewOnly />)}
              />
              <Route path="timesheet-entry" element={gate("timesheet-entry", <TimesheetEntry />)} />
              <Route path="timesheet-periods" element={gate("timesheet-periods", <TimesheetPeriods />)} />
              <Route path="approvals" element={gate("approvals", <TimesheetPendingApproval />)} />
              <Route
                path="approvals/:resource"
                element={gate("timesheet-detail", <TimesheetDetail />)}
              />
              <Route path="expense-reports" element={gate("expense-reports", <ExpenseReports />)} />
              <Route
                path="expense-approvals"
                element={gate("expense-approvals", <ExpensePendingApproval />)}
              />
              <Route
                path="expense-reports/new"
                element={gate("expense-report-create", <CreateExpenseReport />)}
              />
              <Route
                path="expense-reports/:id/edit"
                element={gate("expense-report-create", <CreateExpenseReport />)}
              />
              <Route
                path="expense-reports/:id"
                element={gate("expense-report-detail", <ExpenseReportDetail />)}
              />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </HashRouter>
    </QueryClientProvider>
  );
}
