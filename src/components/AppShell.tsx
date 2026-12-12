// App chrome: Topbar + Sidebar + scrollable main. Layout/styling follow the
// design reference (Synergy branding); wired to the real app — React Router,
// role-filtered NAV, the authenticated user, and persisted theme.
import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";  
import { NAV, SECTION_COLOR, navVisible } from "@/lib/permissions";
import type { Role, RoleKey } from "@/lib/roles";
import { pathForNav, routeIdForPath } from "@/lib/routes";
import { EXEC_PAGES } from "@/lib/exec-pages";
import { Icon } from "@/components/ui-kit";
import { useSettings } from "@/context/SettingsContext";
import { useAuth } from "@/context/AuthContext";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { GlobalSearch } from "@/components/GlobalSearch";
import { ManagedScope } from "@/components/chrome/ManagedScope";
import { ArrowLeftRight, Bell, Menu, Moon, PanelLeft, Shield, Sun } from "lucide-react";

// The Synergy logo — same asset the login page uses.
const SYNERGY_LOGO =
  "https://6340214.app.netsuite.com/core/media/media.nl?id=495677&c=6340214&h=Xi7fuCb1JlwZVIUk_mLLfU6XxDmmukgsZNmvW2_ZAXEdR3Uh";

const CRUMB_LABEL: Record<string, string> = {
  home: "Dashboard",
  ...Object.fromEntries(EXEC_PAGES.map((p) => [p.id, p.label])),
  projects: "Projects",
  "project-create": "New Project",
  "project-schedule": "Project Schedule",
  tasks: "Tasks",
  kanban: "Kanban Board",
  milestones: "Milestones",
  heatmap: "Resource Heatmap",
  "department-overview": "Department Overview",
  allocation: "Resource Allocation",
  resources: "Resource Profiles",
  timesheets: "Resource Timesheets",
  "my-timesheets": "Own Timesheet",
  "timesheet-entry": "Timesheet Entry",
  "timesheet-periods": "Timesheet Periods",
  "my-tasks": "My Tasks",
  "expense-approvals": "Expense Approvals",
  approvals: "Approvals",
  "project-detail": "Project",
  "expense-reports": "Expense Requests",
  "expense-report-create": "New Expense Request",
  "change-requests": "Change Requests",
  "change-request-create": "New Change Request",
  "change-request-approvals": "Change Approvals",
};

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { role, tweaks, setTweak } = useSettings();
  const { user, logout, switchRole } = useAuth();
  const [navOpen, setNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const current = location.pathname.startsWith("/projects/") && location.pathname !== "/projects/new"
    ? "projects"
    : // Own-month drill-ins share /timesheets/:id with resource timesheets; `from=own` marks them.
      location.pathname.startsWith("/timesheets/") && new URLSearchParams(location.search).get("from") === "own"
      ? "my-timesheets"
      : // Department Leader dashboard drill-in (Time Reporting row) stays under Dashboard
        location.pathname.startsWith("/timesheets/") && new URLSearchParams(location.search).get("from") === "dashboard"
        ? "home"
        : // Department Overview page drill-in (company-wide roles)
          location.pathname.startsWith("/timesheets/") && new URLSearchParams(location.search).get("from") === "department-overview"
          ? "department-overview"
          : // Resource Utilisation drill-in
          location.pathname.startsWith("/timesheets/") && new URLSearchParams(location.search).get("from") === "utilisation"
          ? "exec-resources"
          : routeIdForPath(location.pathname);
  const crumbs = CRUMB_LABEL[current] || "";

  // Mobile drawer open state (slide-in sidebar).
  useEffect(() => {
    document.documentElement.setAttribute("data-sidebar", navOpen ? "open" : "");
  }, [navOpen]);

  // Desktop sidebar-collapse state.
  useEffect(() => {
    document.documentElement.setAttribute(
      "data-sidebar-collapsed",
      sidebarCollapsed ? "true" : "",
    );
  }, [sidebarCollapsed]);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  return (
    <div className="app">
      <Topbar
        theme={tweaks.theme}
        crumbs={crumbs}
        showSearch={role.id !== "project_resource"}
        userName={user?.name ?? ""}
        userEmail={user?.email ?? ""}
        navOpen={navOpen}
        sidebarCollapsed={sidebarCollapsed}
        onToggleNav={() => setNavOpen((v) => !v)}
        onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
        onLogout={() => void logout()}
        onTheme={() => setTweak("theme", tweaks.theme === "dark" ? "light" : "dark")}
      />

      {navOpen && (
        <div className="nav-scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />
      )}

      <Sidebar
        current={current}
        role={role}
        roles={user?.roles ?? []}
        activeRoleId={user?.activeRoleId ?? ""}
        onSwitchRole={(id) => void switchRole(id)}
        onNav={(id) => navigate(pathForNav(id))}
      />

      <main className="main">
        <div className="main-scroll">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

/** Initials from the signed-in user's display name (real user isn't a fixture Person). */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function Topbar({
  theme,
  crumbs,
  showSearch,
  userName,
  userEmail,
  navOpen,
  sidebarCollapsed,
  onToggleNav,
  onToggleSidebar,
  onLogout,
  onTheme
}: {
  theme: string;
  crumbs: string;
  showSearch: boolean;
  userName: string;
  userEmail: string;
  navOpen: boolean;
  sidebarCollapsed: boolean;
  onToggleNav: () => void;
  onToggleSidebar: () => void;
  onLogout: () => void;
  onTheme: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="topbar">
      <button
        className="icon-btn mobile-nav-btn"
        aria-label="Toggle navigation"
        aria-expanded={navOpen}
        onClick={onToggleNav}
      >
        <Menu size={16} />
      </button>

      <button
        className={`icon-btn top-only sidebar-toggle ${sidebarCollapsed ? "active" : ""}`}
        aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        aria-expanded={!sidebarCollapsed}
        onClick={onToggleSidebar}
      >
        <PanelLeft size={16} />
      </button>

      <div className="brand">
        <img src={SYNERGY_LOGO} alt="Synergy" style={{ height: 26, width: "auto" }} />
      </div>

      <div className="v-divider top-only" />
      <div className="crumbs top-only">
        <span className="current">{crumbs}</span>
      </div>

      {showSearch ? <GlobalSearch /> : <div className="top-search-spacer" style={{ flex: 1 }} />}

      <div className="top-actions">
        <button className="icon-btn" aria-label="Toggle theme" onClick={onTheme}>
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <div className="v-divider top-only" />
        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger asChild>
            <button className="avatar avatar-user" title={userName || "Profile"} aria-label="Account menu">
              {initialsOf(userName)}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" sideOffset={8} className="w-60 overflow-hidden p-0">
            <div className="border-b border-border px-3.5 py-3">
              <div className="truncate text-sm font-medium text-text-1">{userName || "Signed in"}</div>
              {userEmail && <div className="truncate text-xs text-text-3">{userEmail}</div>}
            </div>
            <div className="p-1.5">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-text-1 hover:bg-bg-hover"
              >
                <Icon name="arrowR" size={13} className="text-text-3" />
                Log out
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </header>
  );
}

function Sidebar({
  current,
  onNav,
  role,
  roles,
  activeRoleId,
  onSwitchRole,
}: {
  current: string;
  onNav: (id: string) => void;
  role: Role;
  roles: { id: string; name: string }[];
  activeRoleId: string;
  onSwitchRole: (id: string) => void;
  badges?: Record<string, number>;
}) {
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);

  const rolePill = (
    <div className="role-pill">
      <span className="avatar md avatar-user">
        <Shield size={13} />
      </span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="role-label">Signed in as</div>
        <div className="role-name" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {role.name}
        </div>
      </div>
      {roles.length > 1 && (
        <span title="Switch role" className="grid size-7 shrink-0 place-items-center rounded-md text-text-3 hover:bg-bg-hover hover:text-text-1">
          <ArrowLeftRight size={14} />
        </span>
      )}
    </div>
  );

  return (
    <nav className="sidebar">
      {/* Users holding several roles act as one at a time - the pill becomes the switcher */}
      {roles.length > 1 ? (
        <Popover open={roleMenuOpen} onOpenChange={setRoleMenuOpen}>
          <PopoverTrigger asChild>
            <button type="button" aria-label="Switch role" className="w-full text-left">
              {rolePill}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" sideOffset={8} className="w-60 overflow-hidden p-0">
            <div className="border-b border-border px-3.5 py-2 text-xs text-text-3">Switch role</div>
            <div className="p-1.5">
              {roles.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  disabled={r.id === activeRoleId}
                  onClick={() => {
                    setRoleMenuOpen(false);
                    onSwitchRole(r.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-text-1 hover:bg-bg-hover disabled:font-medium disabled:hover:bg-transparent"
                >
                  <Shield size={13} className="text-text-3" />
                  {r.name}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      ) : (
        rolePill
      )}

      {NAV.map((section) => {
        const items = section.items.filter((i) => navVisible(i, role.id as RoleKey, role.subCode) === "visible");
        if (items.length === 0) return null;
        const color = SECTION_COLOR[section.sec] || "slate";
        return (
          <div key={section.sec}>
            <div className="nav-section">
              <span className="nav-dot" style={{ background: `var(--c-${color})` }} />
              {section.sec}
            </div>
            {items.map((it) => {
              const active = current === it.id;
              return (
                <button
                  key={it.id}
                  type="button"
                  className={`nav-item ${active ? "active" : ""}`}
                  onClick={() => onNav(it.id)}
                >
                  <Icon
                    name={it.icon}
                    size={15}
                    className="nav-icon"
                    style={active ? { color: `var(--c-${color})` } : undefined}
                  />
                  <span>{it.label}</span>
                </button>
              );
            })}
          </div>
        );
      })}

      <div style={{ height: 24 }} />
    </nav>
  );
}
