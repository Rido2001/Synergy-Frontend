// Current user + permission checks. Identity comes from the authenticated
// session (AuthContext); the role comes from Settings (which itself derives it
// from the backend user). Fixture Person fields back the demo data the pages read.
import { createContext, useContext, useMemo } from "react";
import type { ReactNode } from "react";
import { PPMData, type Person } from "@/lib/ppm-data";
import { PERMS } from "@/lib/permissions";
import type { Role, RoleKey } from "@/lib/roles";
import { useSettings } from "@/context/SettingsContext";
import { useAuth } from "@/context/AuthContext";

export interface CurrentUser extends Person {
  roleId: RoleKey;
  roleName: string;
  email?: string;
}

interface UserValue {
  user: CurrentUser;
  loading: boolean;
  role: Role;
  can: (perm: string) => boolean;
}

const UserContext = createContext<UserValue | null>(null);

// Fixture person that backs the demo data fields the design pages read.
const BASE_PERSON = PPMData.people.find((p) => p.id === "P01")!;

export function UserProvider({ children }: { children: ReactNode }) {
  const { role } = useSettings();
  const { user: authUser } = useAuth();

  const value = useMemo<UserValue>(() => {
    const roleId = role.id as RoleKey;
    const perms = PERMS[roleId] ?? [];
    const can = (perm: string) => perms.includes("*") || perms.includes(perm);
    // Overlay the real signed-in identity onto the fixture person.
    const user: CurrentUser = {
      ...BASE_PERSON,
      ...(authUser ? { name: authUser.name, email: authUser.email } : {}),
      roleId,
      roleName: role.name,
    };
    return { user, loading: false, role, can };
  }, [role, authUser]);

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

export function useUser(): UserValue {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error("useUser must be used within UserProvider");
  return ctx;
}

export function usePermission(perm: string): boolean {
  return useUser().can(perm);
}
