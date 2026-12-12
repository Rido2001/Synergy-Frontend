// Inline permission gate for buttons/menu items. Hides children when the
// current role lacks the permission (see UserContext.can).
import type { ReactNode } from "react";
import { usePermission } from "@/context/UserContext";

export function PermissionGate({
  perm,
  children,
  fallback = null,
}: {
  perm: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return usePermission(perm) ? <>{children}</> : <>{fallback}</>;
}
