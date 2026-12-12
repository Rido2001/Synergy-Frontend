// App settings ("tweaks") — role, theme, density, accent, subsidiary, sidebar.
// Ported from the design's app.jsx tweaks state; persisted to localStorage
// (the Claude-host postMessage protocol is dropped).
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { PPMData, type Subsidiary } from "@/lib/ppm-data";
import { ROLE_BY_ID, userRoleKey, type Role, type RoleKey } from "@/lib/roles";
import { useAuth } from "@/context/AuthContext";

export interface Tweaks {
  density: "comfortable" | "compact";
  theme: "light" | "dark";
  accent: string;
  subsidiary: string;
  sidebar: "shown" | "hidden";
}

const DEFAULT_TWEAKS: Tweaks = {
  density: "comfortable",
  theme: "light",
  accent: "#2a6dff",
  subsidiary: "all",
  sidebar: "shown",
};

const STORAGE_KEY = "ppm-tweaks";

function loadTweaks(): Tweaks {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_TWEAKS, ...(JSON.parse(raw) as Partial<Tweaks>) };
  } catch {
    /* ignore */
  }
  return DEFAULT_TWEAKS;
}

const ALL_SUBS: Subsidiary = { id: "all", name: "All Subsidiaries", code: "ALL", currency: "USD" };

interface SettingsValue {
  tweaks: Tweaks;
  setTweak: (k: keyof Tweaks | Partial<Tweaks>, v?: Tweaks[keyof Tweaks]) => void;
  role: Role;
  subsidiary: Subsidiary;
}

const SettingsContext = createContext<SettingsValue | null>(null);

// Shown when the authenticated user's backend role doesn't map to a known role.
// Its id matches no NAV entry, so only "*" items are visible — fail closed.
const UNKNOWN_ROLE: Role = { id: "__unknown__" as RoleKey, name: "Unknown role", short: "—" };

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [tweaks, setTweaks] = useState<Tweaks>(loadTweaks);

  function setTweak(k: keyof Tweaks | Partial<Tweaks>, v?: Tweaks[keyof Tweaks]) {
    setTweaks((prev) => {
      const next = typeof k === "object" ? { ...prev, ...k } : { ...prev, [k]: v };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  // Apply theme/density/accent to the document root.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = tweaks.theme;
    root.dataset.density = tweaks.density;
    // Note: data-sidebar is owned by AppShell (mobile drawer open state).
    root.style.setProperty("--accent", tweaks.accent);
    root.style.setProperty("--accent-soft", tweaks.accent + "14");
    root.style.setProperty("--accent-hover", tweaks.accent);
  }, [tweaks]);

  // Active role is derived from the authenticated user, not a client-side toggle.
  const roleKey = userRoleKey(user);
  const subCode = (user?.permissions as { subCode?: string } | undefined)?.subCode || undefined;
  const base = (roleKey && ROLE_BY_ID[roleKey]) || UNKNOWN_ROLE;
  // A sub-coded role keeps its code's access but shows its own name (e.g. "Project Assistant")
  const role = useMemo<Role>(
    () => (subCode && user?.role ? { ...base, name: user.role, subCode } : base),
    [base, subCode, user?.role],
  );
  const subsidiary =
    tweaks.subsidiary === "all"
      ? ALL_SUBS
      : PPMData.subsidiaries.find((s) => s.id === tweaks.subsidiary) || PPMData.subsidiaries[0];

  const value = useMemo<SettingsValue>(
    () => ({ tweaks, setTweak, role, subsidiary }),
    [tweaks, role, subsidiary],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
}
