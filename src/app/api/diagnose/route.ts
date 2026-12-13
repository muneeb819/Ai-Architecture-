import { db } from "@/db";
import { llmLogs } from "@/db/schema";
import { analyzeText, auditEnv, redactSecrets } from "@/lib/playbooks";
import { bad, readJson, str } from "@/lib/util";
import { guardAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  const b = await readJson(req);
  if (!b) return bad("Invalid JSON body");
  const kind = b.kind === "env" ? "env" : "logs";
  const text = str(b.text, 300_000);
  if (!text.trim()) return bad("text is required");
  const t0 = Date.now();

  let payload: Record<string, unknown>;
  if (kind === "env") {
    const issues = auditEnv(text);
    payload = {
      kind,
      issues,
      summary: {
        errors: issues.filter((i) => i.level === "error").length,
        warnings: issues.filter((i) => i.level === "warn").length,
        ok: issues.filter((i) => i.level === "ok").length,
      },
    };
  } else {
    const red = redactSecrets(text);
    const findings = analyzeText(red.text, 8);
    payload = {
      kind,
      findings,
      lines: text.split(/\r?\n/).length,
      secretsRedacted: red.found,
    };
  }
  try {
    await db.insert(llmLogs).values({ kind: "diagnose", role: kind, engine: "deterministic", latencyMs: Date.now() - t0 });
  } catch {
    /* ignore */
  }
  return Response.json(payload);
}
