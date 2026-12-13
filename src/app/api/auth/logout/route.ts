import { clearSessionCookie } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Public: clears the session cookie (safe to call even when auth is open/unconfigured). */
export async function POST(req: Request) {
  const res = Response.json({ ok: true });
  res.headers.append("Set-Cookie", clearSessionCookie(req));
  return res;
}
