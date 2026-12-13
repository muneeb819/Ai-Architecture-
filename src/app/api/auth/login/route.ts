import {
  authMode,
  clearLoginFailures,
  clientIp,
  loginLockRemainingMs,
  recordLoginFailure,
  readPassword,
  sessionCookie,
  signSession,
  verifyPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Public: exchanges ADMIN_PASSWORD for a 7-day HttpOnly session cookie (rate-limited). */
export async function POST(req: Request) {
  const mode = authMode();
  if (mode === "open") return Response.json({ ok: true, required: false });
  if (mode === "unconfigured") return Response.json({ error: "Authentication is not configured on this server." }, { status: 503 });

  const ip = clientIp(req);
  const lockedFor = loginLockRemainingMs(ip);
  if (lockedFor > 0) {
    return Response.json({ error: `Too many attempts. Try again in ${Math.ceil(lockedFor / 1000)}s.` }, { status: 429 });
  }

  const password = await readPassword(req);
  if (password === null) return Response.json({ error: "password is required" }, { status: 400 });
  if (!verifyPassword(password)) {
    recordLoginFailure(ip);
    return Response.json({ error: "Incorrect password" }, { status: 401 });
  }

  clearLoginFailures(ip);
  const res = Response.json({ ok: true });
  res.headers.append("Set-Cookie", sessionCookie(signSession(), req));
  return res;
}
