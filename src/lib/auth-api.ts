// Client for the itbs_sl_ppm_auth_handler Suitelet (backend/Auth). Every response is
// { statusCode, ... } regardless of HTTP status, so success/failure is read from that
// field, not from fetch's res.ok. See frontend instructions.md §7 / the Suitelet portal
// architecture skill for the injected-URL + credentials:'include' pattern this follows.
import { getAuthAPIurl } from "@/lib/utils";

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  username: string;
  role: string;
  permissions: unknown;
  /** Every portal role the user holds; `role` is the active one. */
  roles: { id: string; name: string; code: string }[];
  activeRoleId: string;
  /** What the active role is scoped to (sales director: the account managers who report to him;
   *  department leader: departments). Empty names = none set. Null for other roles. */
  managedScope?: { type: "team" | "department"; names: string[] } | null;
}

interface AuthEnvelope {
  statusCode: number;
  success?: boolean;
  error?: string;
  message?: string;
  user?: AuthUser;
  requiresOtp?: boolean;
  requiresPasswordChange?: boolean;
  maskedEmail?: string;
  reasons?: string[];
  sessionReplaced?: boolean;
}

/** Thrown by callAuth - carries structured flags (like sessionReplaced) that a plain Error would lose. */
export class AuthError extends Error {
  sessionReplaced?: boolean;

  constructor(message: string, opts?: { sessionReplaced?: boolean }) {
    super(message);
    this.name = "AuthError";
    this.sessionReplaced = opts?.sessionReplaced;
  }
}

type AuthAction =
  | "login"
  | "refresh"
  | "verify"
  | "logout"
  | "switchRole"
  | "verifyOtp"
  | "resendOtp"
  | "requestPasswordReset"
  | "resetPassword"
  | "changePassword";

export type LoginResult =
  | { requiresOtp: true; maskedEmail: string }
  | { requiresPasswordChange: true }
  | { requiresOtp: false; user: AuthUser };

/** verifyOtp either completes the session or hands off to the forced password-change step. */
export type VerifyOtpResult =
  | { requiresPasswordChange: true }
  | { user: AuthUser };

function resolveAuthUrl(): string {
  const injected = getAuthAPIurl();
  if (injected) return injected;
  const devUrl = import.meta.env.VITE_AUTH_API_URL;
  if (devUrl) return devUrl;
  throw new Error("Auth API URL is unavailable (no injected span and no VITE_AUTH_API_URL for local dev)");
}

async function callAuth(action: AuthAction, body?: Record<string, unknown>): Promise<AuthEnvelope> {
  const res = await fetch(resolveAuthUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ action, ...body }),
  });
  const json: AuthEnvelope = await res.json();
  if (json.statusCode !== 200) {
    throw new AuthError(json.error || json.message || "Request failed", {
      sessionReplaced: json.sessionReplaced,
    });
  }
  return json;
}

export async function login(email: string, password: string): Promise<LoginResult> {
  const res = await callAuth("login", { email, password });
  if (res.requiresPasswordChange) return { requiresPasswordChange: true };
  if (res.requiresOtp) {
    if (!res.maskedEmail) throw new Error("Login response missing maskedEmail");
    return { requiresOtp: true, maskedEmail: res.maskedEmail };
  }
  if (!res.user) throw new Error("Login response missing user");
  return { requiresOtp: false, user: res.user };
}

export async function verifyOtp(code: string): Promise<VerifyOtpResult> {
  const res = await callAuth("verifyOtp", { code });
  if (res.requiresPasswordChange) return { requiresPasswordChange: true };
  if (!res.user) throw new Error("Verify response missing user");
  return { user: res.user };
}

/** Completes a first-login forced password change (authorized by the pwd_change_pending cookie). */
export async function changeInitialPassword(newPassword: string): Promise<AuthUser> {
  const res = await callAuth("changePassword", { newPassword });
  if (!res.user) throw new Error("Change password response missing user");
  return res.user;
}

export async function resendOtp(): Promise<{ maskedEmail: string }> {
  const res = await callAuth("resendOtp");
  if (!res.maskedEmail) throw new Error("Resend response missing maskedEmail");
  return { maskedEmail: res.maskedEmail };
}

export async function logout(reason?: "inactivity" | "session_replaced"): Promise<void> {
  await callAuth("logout", reason ? { reason } : undefined);
}

/** Always resolves with a generic message - never reveals whether the email has an account. */
export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const res = await callAuth("requestPasswordReset", { email });
  return { message: res.message ?? "If an account exists for that email, a password reset link has been sent." };
}

export async function resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
  const res = await callAuth("resetPassword", { token, newPassword });
  return { message: res.message ?? "Password updated." };
}

/** Restores a session from the accessToken/refreshToken cookies, if any. Never throws. */
export async function verifySession(): Promise<AuthUser | null> {
  try {
    const res = await callAuth("verify");
    return res.user ?? null;
  } catch {
    return null;
  }
}

/** Rotates accessToken/refreshToken from a still-valid refreshToken cookie. Throws if it's expired/invalid. */
export async function refreshSession(): Promise<AuthUser> {
  const res = await callAuth("refresh");
  if (!res.user) throw new Error("Refresh response missing user");
  return res.user;
}

/** Re-issues the session with another of the user's roles active (remembered for next login). */
export async function switchRole(roleId: string): Promise<AuthUser> {
  const res = await callAuth("switchRole", { roleId });
  if (!res.user) throw new Error("Switch role response missing user");
  return res.user;
}
