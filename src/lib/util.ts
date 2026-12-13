import { db } from "@/db";
import { auditLogs } from "@/db/schema";

export async function audit(action: string, detail = "") {
  try {
    await db.insert(auditLogs).values({ action, detail: detail.slice(0, 500) });
  } catch {
    /* never break requests on audit failure */
  }
}

export function bad(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

export function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
