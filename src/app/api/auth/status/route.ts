import { authMode, isAuthenticated } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Public: tells the UI whether sign-in is required, configured, and already satisfied. */
export async function GET(req: Request) {
  const mode = authMode();
  if (mode === "open") return Response.json({ required: false, configured: true, authenticated: true });
  if (mode === "unconfigured")
    return Response.json({
      required: true,
      configured: false,
      authenticated: false,
      hint: "Set ADMIN_PASSWORD in the environment and restart, or set AUTH_DISABLED=true for an open local dev server.",
    });
  return Response.json({ required: true, configured: true, authenticated: await isAuthenticated(req) });
}
