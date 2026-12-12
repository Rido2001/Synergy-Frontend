import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  login as apiLogin,
  logout as apiLogout,
  verifyOtp as apiVerifyOtp,
  resendOtp as apiResendOtp,
  changeInitialPassword as apiChangeInitialPassword,
  verifySession,
  refreshSession,
  switchRole as apiSwitchRole,
  AuthError,
  type AuthUser,
  type LoginResult,
  type VerifyOtpResult,
} from "@/lib/auth-api";
import { Modal } from "@/components/overlays/Modal";
import { Button } from "@/components/ui/button";

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  /** Why the last forced sign-out happened, if any - read by Login.tsx. Not router
   * state, since that races with RequireAuth's own redirect and gets clobbered. */
  logoutReason?: "inactivity" | "session_replaced";
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyOtp: (code: string) => Promise<VerifyOtpResult>;
  resendOtp: () => Promise<{ maskedEmail: string }>;
  /** First-login forced password change; sets the user (signs them in) on success. */
  changePassword: (newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Makes another of the user's roles active; cached data is dropped since it's role-scoped. */
  switchRole: (roleId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Silently rotate the access/refresh token pair while a session is active, so a
// user working continuously never hits the 30-minute access token's expiry.
const REFRESH_INTERVAL_MS = 20 * 60 * 1000;
// No mouse/keyboard/scroll activity for this long -> sign out.
const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;
// How long the "you're about to be signed out" warning is shown before it happens.
const INACTIVITY_WARNING_MS = 10 * 1000;
const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "scroll", "touchstart"] as const;

// Set when we sign out; cleared only once the server confirms the (HttpOnly) cookies are gone.
// A failed logout call (e.g. offline right after the laptop wakes) must not let a reload restore the session.
const PENDING_LOGOUT_KEY = "ppm_pending_logout";
function setPendingLogout(on: boolean) {
  try {
    if (on) localStorage.setItem(PENDING_LOGOUT_KEY, "1");
    else localStorage.removeItem(PENDING_LOGOUT_KEY);
  } catch {
    /* ignore */
  }
}
function hasPendingLogout(): boolean {
  try {
    return localStorage.getItem(PENDING_LOGOUT_KEY) === "1";
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showInactivityWarning, setShowInactivityWarning] = useState(false);
  const [secondsUntilLogout, setSecondsUntilLogout] = useState(0);
  const [logoutReason, setLogoutReason] = useState<"inactivity" | "session_replaced" | undefined>(undefined);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const warningTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logoutTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastActivityResetRef = useRef(0);

  const clearInactivityTimers = useCallback(() => {
    if (warningTimeoutRef.current) clearTimeout(warningTimeoutRef.current);
    if (logoutTimeoutRef.current) clearTimeout(logoutTimeoutRef.current);
    if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    warningTimeoutRef.current = null;
    logoutTimeoutRef.current = null;
    countdownIntervalRef.current = null;
    setShowInactivityWarning(false);
  }, []);

  const forceLogout = useCallback(
    async (reason?: "inactivity" | "session_replaced") => {
      clearInactivityTimers();
      if (refreshTimerRef.current) {
        clearInterval(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      setPendingLogout(true);
      try {
        await apiLogout(reason);
        setPendingLogout(false);
      } catch {
        // Best-effort - the cookies may already be invalid, which is fine.
      } finally {
        setLogoutReason(reason);
        setUser(null);
        navigate("/login");
      }
    },
    [clearInactivityTimers, navigate],
  );

  const scheduleInactivityTimers = useCallback(() => {
    clearInactivityTimers();

    warningTimeoutRef.current = setTimeout(() => {
      setSecondsUntilLogout(Math.round(INACTIVITY_WARNING_MS / 1000));
      setShowInactivityWarning(true);

      countdownIntervalRef.current = setInterval(() => {
        setSecondsUntilLogout((s) => Math.max(0, s - 1));
      }, 1000);

      logoutTimeoutRef.current = setTimeout(() => {
        forceLogout("inactivity");
      }, INACTIVITY_WARNING_MS);
    }, INACTIVITY_LIMIT_MS - INACTIVITY_WARNING_MS);
  }, [clearInactivityTimers, forceLogout]);

  const handleActivity = useCallback(() => {
    const now = Date.now();
    if (now - lastActivityResetRef.current < 1000) return;
    lastActivityResetRef.current = now;
    scheduleInactivityTimers();
  }, [scheduleInactivityTimers]);

  const staySignedIn = useCallback(() => {
    lastActivityResetRef.current = Date.now();
    scheduleInactivityTimers();
  }, [scheduleInactivityTimers]);

  useEffect(() => {
    let cancelled = false;
    // A previous sign-out never reached the server: finish it instead of restoring the session
    if (hasPendingLogout()) {
      apiLogout()
        .then(() => setPendingLogout(false))
        .catch(() => {
          /* still offline - stay signed out and retry on the next load */
        })
        .finally(() => {
          if (cancelled) return;
          setUser(null);
          setIsLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }
    verifySession()
      .then(async (restored) => {
        if (restored) return restored;
        // Access token may have expired even though a valid refreshToken cookie
        // remains (e.g. the tab was closed/reopened) - try rotating before giving up.
        try {
          return await refreshSession();
        } catch {
          return null;
        }
      })
      .then((restored) => {
        if (cancelled) return;
        setUser(restored);
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isLoggedIn = !!user;

  useEffect(() => {
    if (!isLoggedIn) {
      clearInactivityTimers();
      return;
    }

    scheduleInactivityTimers();

    const rotateTokens = () => {
      refreshSession().catch((err) => {
        // Either the refresh token itself has expired/is invalid, or this
        // account was signed in on another device (which supersedes this session).
        const sessionReplaced = err instanceof AuthError && err.sessionReplaced;
        forceLogout(sessionReplaced ? "session_replaced" : undefined);
      });
    };

    // Rotate right away, not just on the first interval tick. On a page reload,
    // verifySession() above may restore the user from an access token that's
    // already partway through its 30-minute life; without this, the interval
    // counts from the reload instead of from issuance, and the token can expire
    // before the first scheduled rotation ever fires.
    rotateTokens();
    refreshTimerRef.current = setInterval(rotateTokens, REFRESH_INTERVAL_MS);

    ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, handleActivity));

    return () => {
      ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, handleActivity));
      if (refreshTimerRef.current) {
        clearInterval(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      clearInactivityTimers();
    };
    // isLoggedIn (not `user`) is intentional - `user` gets a new reference on every
    // refresh, which would otherwise tear down and restart this effect (and reset the
    // inactivity clock) on every silent token rotation instead of on actual activity.
  }, [isLoggedIn, handleActivity, scheduleInactivityTimers, clearInactivityTimers, forceLogout]);

  const login = useCallback(async (email: string, password: string) => {
    const result = await apiLogin(email, password);
    // Only the fully-authenticated variant carries a user; the OTP and
    // password-change variants leave `user` null until their own step completes.
    if ("user" in result) {
      setPendingLogout(false); // a fresh sign-in replaces the old session's cookies
      setUser(result.user);
    }
    return result;
  }, []);

  const verifyOtp = useCallback(async (code: string) => {
    const result = await apiVerifyOtp(code);
    if ("user" in result) {
      setPendingLogout(false);
      setUser(result.user);
    }
    return result;
  }, []);

  const resendOtp = useCallback(() => apiResendOtp(), []);

  const changePassword = useCallback(async (newPassword: string) => {
    const next = await apiChangeInitialPassword(newPassword);
    setPendingLogout(false);
    setUser(next);
  }, []);

  const logout = useCallback(async () => {
    clearInactivityTimers();
    if (refreshTimerRef.current) {
      clearInterval(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
    setPendingLogout(true);
    try {
      await apiLogout();
      setPendingLogout(false);
    } finally {
      setLogoutReason(undefined);
      setUser(null);
    }
  }, [clearInactivityTimers]);

  const switchRole = useCallback(
    async (roleId: string) => {
      const next = await apiSwitchRole(roleId);
      queryClient.clear();
      setUser(next);
      // The current page may not be allowed for the new role
      navigate("/");
    },
    [queryClient, navigate],
  );

  return (
    <AuthContext.Provider value={{ user, isLoading, logoutReason, login, verifyOtp, resendOtp, changePassword, logout, switchRole }}>
      {children}
      <Modal
        open={showInactivityWarning}
        onOpenChange={(open) => {
          if (!open) staySignedIn();
        }}
        title="You'll be signed out soon"
        description={`Due to inactivity, you'll be automatically signed out in ${secondsUntilLogout}s.`}
        footer={
          <Button onClick={staySignedIn} className="w-full">
            Stay signed in
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">
          Move your mouse or click below to stay signed in.
        </p>
      </Modal>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
