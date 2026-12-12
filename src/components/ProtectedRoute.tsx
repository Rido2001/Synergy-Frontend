// Route-level permission gate — resolves visibility from the current role
// (Settings tweaks), not a server. Renders NoAccess when the role can't see it.
import type { ReactNode } from "react";
import { allowedRouteIds } from "@/lib/permissions";
import type { RoleKey } from "@/lib/roles";
import { NoAccess } from "@/components/ui-kit";
import { useSettings } from "@/context/SettingsContext";

export function ProtectedRoute({ routeId, children }: { routeId: string; children: ReactNode }) {
  const { role } = useSettings();
  const allowed = allowedRouteIds(role.id as RoleKey, role.subCode);
  if (!allowed.has(routeId)) return <NoAccess role={role} />;
  return <>{children}</>;
}
