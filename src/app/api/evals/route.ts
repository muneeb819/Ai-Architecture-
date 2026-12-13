import { db } from "@/db";
import { evalCases, evalRuns } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { answer, llmConfigured, logCall } from "@/lib/agent";
import { ensureSeed } from "@/lib/seed";
import { ROLES } from "@/lib/roles";
import { audit, bad, readJson, str } from "@/lib/util";
import { guardAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const split = (s: string) => s.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

export async function GET(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  await ensureSeed();
  const cases = await db.select().from(evalCases).orderBy(evalCases.id);
  const runs = await db.select().from(evalRuns).orderBy(desc(evalRuns.id)).limit(20);
  return Response.json({ cases, runs, llm: llmConfigured() });
}

export async function POST(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  await ensureSeed();
  const b = await readJson(req);
  if (!b) return bad("Invalid JSON body");

  if (b.action === "add") {
    const prompt = str(b.prompt, 1000).trim();
    if (!prompt) return bad("prompt is required");
    const [row] = await db
      .insert(evalCases)
      .values({
        prompt,
        role: ROLES.some((r) => r.id === b.role) ? String(b.role) : "troubleshooter",
        mustInclude: str(b.mustInclude, 500),
        mustNotInclude: str(b.mustNotInclude, 500),
      })
      .returning();
    await audit("eval.case.add", `#${row.id}`);
    return Response.json({ case: row }, { status: 201 });
  }
  if (b.action !== "run") return bad("action must be 'run' or 'add'");

  // run the full suite
  const useLlm = b.useLlm === true && llmConfigured();
  const cases = (await db.select().from(evalCases)).filter((c) => c.active);
  const results: {
    caseId: number;
    prompt: string;
    pass: boolean;
    missing: string[];
    forbidden: string[];
    latencyMs: number;
  }[] = [];
  let engineSeen = "deterministic";
  for (const c of cases) {
    const r = await answer({ roleId: c.role, message: c.prompt, forceDeterministic: !useLlm });
    await logCall("eval", c.role, r);
    if (r.engine === "llm") engineSeen = "llm";
    else if (r.engine === "llm-fallback" && engineSeen === "deterministic") engineSeen = "llm-fallback";
    const hay = r.text.toLowerCase();
    const missing = split(c.mustInclude).filter((s) => !hay.includes(s));
    const forbidden = split(c.mustNotInclude).filter((s) => hay.includes(s));
    results.push({
      caseId: c.id,
      prompt: c.prompt,
      pass: missing.length === 0 && forbidden.length === 0,
      missing,
      forbidden,
      latencyMs: r.latencyMs,
    });
  }
  const passed = results.filter((r) => r.pass).length;
  const avg = results.length ? Math.round(results.reduce((a, r) => a + r.latencyMs, 0) / results.length) : 0;
  const [run] = await db
    .insert(evalRuns)
    .values({ total: results.length, passed, avgLatencyMs: avg, engine: engineSeen, results })
    .returning();
  await audit("eval.run", `${passed}/${results.length}`);
  return Response.json({ run });
}

export async function DELETE(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return bad("id required");
  await db.delete(evalCases).where(eq(evalCases.id, id));
  await audit("eval.case.delete", `#${id}`);
  return Response.json({ ok: true });
}
