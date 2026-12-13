import { db } from "@/db";
import { kbDocuments } from "@/db/schema";
import { sql } from "drizzle-orm";
import { ingestDocument, searchKb } from "@/lib/kb";
import { ensureSeed } from "@/lib/seed";
import { audit, bad, readJson, str } from "@/lib/util";
import { guardAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  await ensureSeed();
  const q = new URL(req.url).searchParams.get("q");
  if (q) {
    const hits = await searchKb(q.slice(0, 300), 6);
    return Response.json({ hits });
  }
  const rows = await db.execute(sql`
    select d.id, d.title, d.source, d.tags, d.created_at, count(c.id)::int as chunks, coalesce(sum(c.tokens),0)::int as tokens
    from kb_documents d left join kb_chunks c on c.document_id = d.id
    group by d.id order by d.id`);
  return Response.json({ documents: rows.rows });
}

export async function POST(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  await ensureSeed();
  const body = await readJson(req);
  if (!body) return bad("Invalid JSON body");
  const title = str(body.title, 160).trim();
  const content = str(body.content, 200_000).trim();
  if (!title || content.length < 20) return bad("title and content (20+ chars) are required");
  const r = await ingestDocument({ title, content, source: str(body.source, 60) || "manual", tags: str(body.tags, 200) });
  await audit("kb.ingest", `${title} (${r.chunks} chunks)`);
  return Response.json(r, { status: 201 });
}

export async function DELETE(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return bad("id required");
  await db.delete(kbDocuments).where(sql`${kbDocuments.id} = ${id}`);
  await audit("kb.delete", `id=${id}`);
  return Response.json({ ok: true });
}
