import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { asc, desc, eq } from "drizzle-orm";
import { answer, logCall } from "@/lib/agent";
import { ensureSeed } from "@/lib/seed";
import { ROLES } from "@/lib/roles";
import { audit, bad, readJson, str } from "@/lib/util";
import { guardAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  await ensureSeed();
  const id = Number(new URL(req.url).searchParams.get("conversationId"));
  if (id) {
    // Newest 500 first, then reversed to ascending — bounds growth of long sessions.
    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(desc(messages.id))
      .limit(500);
    return Response.json({ messages: rows.reverse() });
  }
  const rows = await db.select().from(conversations).orderBy(desc(conversations.id)).limit(40);
  return Response.json({ conversations: rows });
}

export async function POST(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  await ensureSeed();
  const body = await readJson(req);
  if (!body) return bad("Invalid JSON body");
  const message = str(body.message, 6000).trim();
  if (!message) return bad("message is required");
  const roleId = ROLES.some((r) => r.id === body.role) ? String(body.role) : "architect";

  let convId = Number(body.conversationId) || 0;
  if (convId) {
    const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
    if (!c) convId = 0;
  }

  // Recent 100 messages (ascending) — the LLM prompt uses only the last 6 anyway.
  const history = convId
    ? (
        await db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, convId))
          .orderBy(desc(messages.id))
          .limit(100)
      ).reverse()
    : [];

  const result = await answer({
    roleId,
    message,
    history: history.map((h) => ({ author: h.author as "user" | "bot", content: h.content })),
  });

  if (!convId) {
    const [c] = await db
      .insert(conversations)
      .values({ title: result.redactedMessage.slice(0, 60), role: roleId })
      .returning();
    convId = c.id;
  }

  await db.insert(messages).values({ conversationId: convId, author: "user", content: result.redactedMessage });
  const [bot] = await db
    .insert(messages)
    .values({
      conversationId: convId,
      author: "bot",
      content: result.text,
      meta: {
        engine: result.engine,
        role: roleId,
        citations: result.citations,
        findings: result.findings,
        latencyMs: result.latencyMs,
        confidence: result.confidence,
        error: result.error ?? null,
      },
    })
    .returning();

  await logCall("chat", roleId, result);
  if (result.engine === "guardrail") await audit("guardrail.blocked", `role=${roleId}`);

  return Response.json({ conversationId: convId, message: bot });
}

export async function DELETE(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return bad("id required");
  await db.delete(conversations).where(eq(conversations.id, id));
  await audit("conversation.delete", `id=${id}`);
  return Response.json({ ok: true });
}
