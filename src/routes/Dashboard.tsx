import { ShieldAlert } from "lucide-react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { EmptyState } from "@/components/chrome/EmptyState";
import { userRoleKey } from "@/lib/roles";
import { PmoDashboard } from "@/routes/dashboards/PmoDashboard";
import { ProjectManagerDashboard } from "@/routes/dashboards/ProjectManagerDashboard";
import { ProjectResourceDashboard } from "@/routes/dashboards/ProjectResourceDashboard";
import { DepartmentLeaderDashboard } from "@/routes/dashboards/DepartmentLeaderDashboard";
import { PortfolioManagerDashboard } from "@/routes/dashboards/PortfolioManagerDashboard";
import { SalesDirectorDashboard } from "@/routes/dashboards/SalesDirectorDashboard";
import { AccountManagerDashboard } from "@/routes/dashboards/AccountManagerDashboard";

export function Dashboard() {
  const { user } = useAuth();
  const roleKey = userRoleKey(user);

  switch (roleKey) {
    case "admin":
      return <PmoDashboard />;
    case "pmo":
      return <PmoDashboard />;
    case "project_manager":
      return <ProjectManagerDashboard />;
    case "project_resource":
      return <ProjectResourceDashboard />;
    case "account_manager":
      return <AccountManagerDashboard />;
    case "department_leader":
      return <DepartmentLeaderDashboard />;
    case "portfolio_manager":
      return <PortfolioManagerDashboard />;
    case "sales_director":
      return <SalesDirectorDashboard />;
    case "executive_director":
      return <Navigate to="/exec" replace />;
    case "finance_team":
      return <Navigate to="/exec/project-finance" replace />;
    default:
      return (
        <div className="px-7 py-10">
          <EmptyState
            icon={ShieldAlert}
            title="No access to this section"
            description={`Your role (${user?.role ?? "Unknown"}) doesn't include this capability. Contact your administrator to request access.`}
          />
        </div>
      );
  }
}
