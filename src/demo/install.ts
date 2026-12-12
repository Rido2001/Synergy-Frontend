// Demo mode for the user manual's screenshots: answers the app's Suitelet calls from the fictional
// world in ./world, so the real UI runs with no NetSuite behind it. Loaded by frontend/demo.html only.
//
//   demo.html?role=project_manager#/projects     signed in as that role's persona
//   demo.html?role=pmo&as=1022#/...              a specific employee in that role
//   demo.html?auth=out#/login                    signed out (sign-in pages)
//   &otp=1 / &pwchange=1                         sign-in asks for a code / a new password
//   &latency=300                                 slower responses (default 60 ms)
import type { RoleKey } from "@/lib/roles";
import { canAccess } from "./access";
import { installDemoClock } from "./clock";
import { HANDLERS } from "./handlers";
import type { Envelope } from "./handlers/types";
import { PERSONA, ROLE_RECORD_ID, W, authUser, type Session } from "./world";

installDemoClock();

const url = new URLSearchParams(location.search);
const SESSION_KEY = "demo-session";
const PENDING_KEY = "demo-pending";
const LATENCY = Number(url.get("latency") ?? 60);

interface DemoState {
  inflight: number;
  calls: { action: string; status: number }[];
  unhandled: string[];
  errors: string[];
  opened: string[];
}
const state: DemoState = { inflight: 0, calls: [], unhandled: [], errors: [], opened: [] };
(window as unknown as { __demo: DemoState }).__demo = state;

// ---- Session ----

const role = url.get("role") as RoleKey | null;
if (url.get("auth") === "out") sessionStorage.removeItem(SESSION_KEY);
else if (role && PERSONA[role]) sessionStorage.setItem(SESSION_KEY, JSON.stringify({ employeeId: url.get("as") ?? PERSONA[role], role }));

const read = (key: string): Session | null => {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
};
const write = (key: string, s: Session | null) => (s ? sessionStorage.setItem(key, JSON.stringify(s)) : sessionStorage.removeItem(key));

const mask = (email: string) => {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 2)}****@${domain}`;
};

// ---- Auth Suitelet ----

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function auth(body: any): Envelope {
  const session = read(SESSION_KEY);
  const pending = read(PENDING_KEY);
  switch (body.action) {
    case "verify":
    case "refresh":
      return session ? { statusCode: 200, user: authUser(session) } : { statusCode: 401, error: "Not signed in" };
    case "login": {
      const e = W.employees.find((x) => x.email.toLowerCase() === String(body.email ?? "").trim().toLowerCase());
      if (!e || !e.roles.length) return { statusCode: 401, error: "Invalid credentials. Repeated failed attempts temporarily lock the account." };
      const s: Session = { employeeId: e.id, role: e.roles[0] };
      if (url.get("otp") === "1") {
        write(PENDING_KEY, s);
        return { statusCode: 200, requiresOtp: true, maskedEmail: mask(e.email) };
      }
      if (url.get("pwchange") === "1") {
        write(PENDING_KEY, s);
        return { statusCode: 200, requiresPasswordChange: true };
      }
      write(SESSION_KEY, s);
      return { statusCode: 200, user: authUser(s) };
    }
    case "verifyOtp":
      if (!pending) return { statusCode: 401, error: "Session expired, please log in again" };
      if (url.get("pwchange") === "1") return { statusCode: 200, requiresPasswordChange: true };
      write(SESSION_KEY, pending);
      write(PENDING_KEY, null);
      return { statusCode: 200, user: authUser(pending) };
    case "resendOtp":
      return pending ? { statusCode: 200, maskedEmail: mask(W.employees.find((e) => e.id === pending.employeeId)?.email ?? "") } : { statusCode: 401, error: "Session expired, please log in again" };
    case "changePassword": {
      const s = pending ?? session;
      if (!s) return { statusCode: 401, error: "Session expired, please log in again" };
      write(SESSION_KEY, s);
      write(PENDING_KEY, null);
      return { statusCode: 200, user: authUser(s) };
    }
    case "requestPasswordReset":
      return { statusCode: 200, message: "If an account exists for that email, a password reset link has been sent." };
    case "resetPassword":
      return { statusCode: 200, message: "Password updated. You can now sign in." };
    case "logout":
      write(SESSION_KEY, null);
      return { statusCode: 200 };
    case "switchRole": {
      if (!session) return { statusCode: 401, error: "Not signed in" };
      const next = (Object.keys(ROLE_RECORD_ID) as RoleKey[]).find((r) => ROLE_RECORD_ID[r] === String(body.roleId));
      if (!next) return { statusCode: 400, error: "Unknown role" };
      const s = { ...session, role: next };
      write(SESSION_KEY, s);
      return { statusCode: 200, user: authUser(s) };
    }
    default:
      return { statusCode: 400, error: `Unknown auth action ${body.action}` };
  }
}

// ---- Data Suitelet ----

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function data(action: string, params: Record<string, string>, body: any): Envelope {
  const session = read(SESSION_KEY);
  if (!session) return { statusCode: 401, message: "Session expired, please log in again" };
  if (!canAccess(session.role, action)) return { statusCode: 403, message: "Forbidden" };
  const handler = HANDLERS[action];
  if (!handler) {
    if (!state.unhandled.includes(action)) state.unhandled.push(action);
    console.warn(`[demo] unhandled ${action}`, params);
    return { statusCode: 200, data: null };
  }
  try {
    return handler({ action, params, body: body ?? {}, session });
  } catch (err) {
    const message = `${action}: ${err instanceof Error ? err.message : String(err)}`;
    state.errors.push(message);
    console.error(`[demo] ${message}`, err);
    return { statusCode: 500, message: "Something went wrong in the demo data." };
  }
}

const realFetch = window.fetch.bind(window);

window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!href.startsWith("http://demo.local/")) return realFetch(input, init);
  state.inflight += 1;
  try {
    await new Promise((r) => setTimeout(r, LATENCY));
    const u = new URL(href);
    const isPost = (init?.method ?? "GET").toUpperCase() === "POST";
    const body = isPost && typeof init?.body === "string" ? JSON.parse(init.body) : {};
    let env: Envelope;
    let action: string;
    if (u.pathname.startsWith("/auth")) {
      action = `auth:${body.action}`;
      env = auth(body);
    } else {
      action = (isPost ? body.action : null) ?? u.searchParams.get("action") ?? "";
      env = data(action, Object.fromEntries(u.searchParams), body);
    }
    state.calls.push({ action, status: env.statusCode });
    return new Response(JSON.stringify(env), { status: 200, headers: { "Content-Type": "application/json" } });
  } finally {
    state.inflight -= 1;
  }
};

// Exports and PDF downloads open the Suitelet in a new tab; in the demo they only get recorded.
const realOpen = window.open.bind(window);
window.open = (target?: string | URL, ...rest: unknown[]) => {
  const href = String(target ?? "");
  if (href.startsWith("http://demo.local/")) {
    state.opened.push(href);
    console.info("[demo] download", href);
    return null;
  }
  return realOpen(target, ...(rest as [string?, string?]));
};
