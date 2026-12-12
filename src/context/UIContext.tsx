// Owns global overlay state (command palette, notifications) and renders them once. Replaces the design's window.* globals.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { pathForNav } from "@/lib/routes";
import { useSettings } from "@/context/SettingsContext";
import { CommandPalette } from "@/components/overlays/CommandPalette";
import { NotificationPopover } from "@/components/overlays/NotificationPopover";
import { ToastHost } from "@/components/overlays/ToastHost";

interface UIValue {
  openNewProject: () => void;
  openCommand: () => void;
  openNotifications: () => void;
  notifCount: number;
}

const UIContext = createContext<UIValue | null>(null);

export function UIProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { tweaks, setTweak } = useSettings();

  const [showCmd, setShowCmd] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [notifCount, setNotifCount] = useState(3);

  const openNewProject = useCallback(() => navigate("/projects/new"), [navigate]);
  const openCommand = useCallback(() => setShowCmd(true), []);
  const openNotifications = useCallback(() => {
    setShowNotif(true);
    setNotifCount(0);
  }, []);

  // ⌘K / Ctrl+K command palette
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCmd(true);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const value = useMemo<UIValue>(
    () => ({ openNewProject, openCommand, openNotifications, notifCount }),
    [openNewProject, openCommand, openNotifications, notifCount],
  );

  return (
    <UIContext.Provider value={value}>
      {children}

      {showCmd && (
        <CommandPalette
          onNav={(target, payload) => {
            navigate(pathForNav(target, payload));
            setShowCmd(false);
          }}
          onClose={() => setShowCmd(false)}
          onAction={(a) => {
            if (a === "newProject") {
              setShowCmd(false);
              openNewProject();
            }
            if (a === "toggleTheme") {
              setTweak("theme", tweaks.theme === "dark" ? "light" : "dark");
              setShowCmd(false);
            }
          }}
        />
      )}

      <NotificationPopover open={showNotif} onClose={() => setShowNotif(false)} />

      <ToastHost />
    </UIContext.Provider>
  );
}

export function useUI(): UIValue {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error("useUI must be used within UIProvider");
  return ctx;
}
