import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { readJson } from "./util";

/**
 * Shared-secret authentication for the Atlas API.
 *
 * Modes (checked in order):
 *  - AUTH_DISABLED=true        -> open mode (explicit local-dev opt-in, no auth)
 *  - ADMIN_PASSWORD set        -> password mode: login sets an HMAC-signed
 *                                 HttpOnly session cookie (or Bearer token)
 *  - neither                   -> unconfigured: protected routes FAIL CLOSED
 *                                 with 503 until an operator sets a password.
 *
 * Every protected route handler must call `guardAuth(req)` first:
 *   const denied = await guardAuth(req);
 *   if (denied) return denied;
 * `/api/health`, `/api/auth/status` and `/api/auth/login` stay public.
 */

const COOKIE_NAME = "atlas_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_LOGIN_FAILS = 5;
const LOCKOUT_MS = 60_000;

export type AuthMode = "open" | "password" | "unconfigured";

let warnedShortPassword = false;

export function authMode(): AuthMode {
  if (process.env.AUTH_DISABLED === "true") return "open";
  const pw = process.env.ADMIN_PASSWORD;
  if (pw && pw.length > 0) {
    if (pw.length < 15 && !warnedShortPassword) {
      warnedShortPassword = true;
      console.warn("[auth] ADMIN_PASSWORD is shorter than 15 characters (project convention).");
    }
    return "password";
  }
  return "unconfigured";
}

function secret(): string {
  return process.env.ADMIN_PASSWORD ?? "";
}

function hmac(expPart: string): string {
  return createHmac("sha256", secret()).update(`atlas:${expPart}`).digest("hex");
}

/** `<expMs>.<hex>` — stateless, verifiable without server memory, dies with the password. */
export function signSession(now = Date.now()): string {
  const exp = String(now + SESSION_TTL_MS);
  return `${exp}.${hmac(exp)}`;
}

export function verifySession(token: string | null | undefined): boolean {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const expPart = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const exp = Number(expPart);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const expected = hmac(expPart);
  if (expected.length !== sig.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(sig, "hex"));
  } catch {
    return false;
  }
}

function hashPassword(pw: string): Buffer {
  return createHash("sha256").update(pw).digest();
}

export function verifyPassword(candidate: string): boolean {
  const a = hashPassword(candidate);
  const b = hashPassword(secret());
  return a.length === b.length && timingSafeEqual(a, b);
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

export function sessionTokenFrom(req: Request): string | null {
  const cookie = readCookie(req, COOKIE_NAME);
  if (cookie) return cookie;
  const auth = req.headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return null;
}

export async function isAuthenticated(req: Request): Promise<boolean> {
  if (authMode() !== "password") return authMode() === "open";
  return verifySession(sessionTokenFrom(req));
}

/** Returns a Response to send instead of the real one, or null when access is allowed. */
export async function guardAuth(req: Request): Promise<Response | null> {
  const mode = authMode();
  if (mode === "open") return null;
  if (mode === "unconfigured") {
    return Response.json(
      {
        error:
          "Server authentication is not configured. Set ADMIN_PASSWORD in the environment (or AUTH_DISABLED=true for local development) and restart.",
      },
      { status: 503 },
    );
  }
  if (await isAuthenticated(req)) return null;
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}

export function sessionCookie(token: string, req: Request): string {
  const secure = req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:";
  return [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function clearSessionCookie(req: Request): string {
  const secure = req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:";
  return [`${COOKIE_NAME}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0", ...(secure ? ["Secure"] : [])].join("; ");
}

/* --- login brute-force limiter (in-memory; per process) --- */



const attempts = new Map<string, { fails: number; lockUntil: number }>();

export function clientIp(req: Request): string {
  // Only trust forwarded headers when explicitly behind a proxy that
  // overwrites them (TRUST_PROXY, same convention as the parent console);
  // otherwise every caller shares one lockout bucket and cannot rotate past it.
  if (process.env.TRUST_PROXY === "true") {
    const fwd = req.headers.get("x-forwarded-for");
    if (fwd) return fwd.split(",")[0].trim() || "unknown";
    return req.headers.get("x-real-ip")?.trim() || "unknown";
  }
  return "unknown";
}

/** Returns ms remaining in lockout, or 0 when not locked. */
export function loginLockRemainingMs(ip: string): number {
  const a = attempts.get(ip);
  if (!a) return 0;
  if (a.lockUntil === 0) return 0; // still counting failures, not locked yet
  const left = a.lockUntil - Date.now();
  if (left <= 0) {
    attempts.delete(ip); // lock expired -> start over
    return 0;
  }
  return left;
}

export function recordLoginFailure(ip: string): void {
  if (attempts.size > 5000) attempts.clear();
  const a = attempts.get(ip) ?? { fails: 0, lockUntil: 0 };
  a.fails += 1;
  if (a.fails >= MAX_LOGIN_FAILS) {
    a.fails = 0;
    a.lockUntil = Date.now() + LOCKOUT_MS;
  }
  attempts.set(ip, a);
}

export function clearLoginFailures(ip: string): void {
  attempts.delete(ip);
}

/** Shared body reader for the login route. */
export async function readPassword(req: Request): Promise<string | null> {
  const b = await readJson(req);
  if (!b || typeof b.password !== "string" || b.password.length === 0) return null;
  return b.password;
}
