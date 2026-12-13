import { db } from "@/db";
import { kbChunks, kbDocuments } from "@/db/schema";
import { sql } from "drizzle-orm";

export type Chunk = { heading: string; content: string };

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Heading-aware chunker: splits on markdown headings, then packs paragraphs up to maxChars. */
export function chunkMarkdown(text: string, maxChars = 900): Chunk[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: Chunk[] = [];
  let heading = "";
  let buf: string[] = [];
  let len = 0;

  const flush = () => {
    const content = buf.join("\n").trim();
    if (content.length > 0) out.push({ heading, content });
    buf = [];
    len = 0;
  };

  let para: string[] = [];
  const pushPara = () => {
    if (para.length === 0) return;
    const p = para.join("\n");
    para = [];
    if (len + p.length > maxChars && len > 0) flush();
    if (p.length > maxChars * 1.5) {
      // hard split very long paragraphs on sentence boundaries
      const sentences = p.split(/(?<=[.!?])\s+/);
      for (const s of sentences) {
        if (len + s.length > maxChars && len > 0) flush();
        buf.push(s);
        len += s.length;
      }
    } else {
      buf.push(p);
      len += p.length;
    }
  };

  for (const line of lines) {
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    if (h) {
      pushPara();
      flush();
      heading = h[1].trim();
    } else if (line.trim() === "") {
      pushPara();
    } else {
      para.push(line);
    }
  }
  pushPara();
  flush();
  return out;
}

type Db = typeof db;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Inserts a document + its chunks. Pass `exec` to join an existing
 * transaction (seeding must be atomic); omit it to run in its own transaction.
 */
export async function ingestDocument(
  input: {
    title: string;
    source?: string;
    tags?: string;
    content: string;
  },
  exec?: Db | Tx,
) {
  const chunks = chunkMarkdown(input.content);
  const run = async (tx: Db | Tx) => {
    const [doc] = await tx
      .insert(kbDocuments)
      .values({
        title: input.title,
        source: input.source ?? "manual",
        tags: input.tags ?? "",
      })
      .returning();
    if (chunks.length > 0) {
      await tx.insert(kbChunks).values(
        chunks.map((c, i) => ({
          documentId: doc.id,
          ordinal: i,
          heading: c.heading,
          content: c.content,
          tokens: estimateTokens(c.content),
        })),
      );
    }
    return { id: doc.id, chunks: chunks.length };
  };
  if (exec) return run(exec);
  return db.transaction(run);
}

const STOP = new Set(
  "the a an and or of to in on for is are be it this that with as at by from how do does can i my we you what why when which should would could not no yes if then than so any all about into over out up".split(
    " ",
  ),
);

export function tokenize(q: string): string[] {
  const words = q.toLowerCase().replace(/_/g, " ").match(/[a-z0-9]+/g) ?? [];
  const uniq: string[] = [];
  for (const w of words) {
    if (w.length < 2 || STOP.has(w)) continue;
    if (!uniq.includes(w)) uniq.push(w);
  }
  return uniq.slice(0, 24);
}

export type Hit = {
  id: number;
  docId: number;
  title: string;
  heading: string;
  content: string;
  score: number;
  coverage: number;
};

type Row = {
  id: number;
  doc_id: number;
  title: string;
  heading: string;
  content: string;
  rank: number;
};

/** Postgres full-text retrieval (OR query, prefix match) + lightweight lexical rerank. */
export async function searchKb(query: string, limit = 4): Promise<Hit[]> {
  const terms = tokenize(query);
  if (terms.length === 0) return [];
  const tsq = terms.map((t) => `${t}:*`).join(" | ");
  const res = await db.execute(sql`
    select c.id, c.heading, c.content, d.title, d.id as doc_id,
      ts_rank_cd(
        setweight(to_tsvector('english', c.heading), 'A') || setweight(to_tsvector('english', c.content), 'B'),
        to_tsquery('english', ${tsq})
      ) as rank
    from kb_chunks c
    join kb_documents d on d.id = c.document_id
    where (to_tsvector('english', c.heading) || to_tsvector('english', c.content)) @@ to_tsquery('english', ${tsq})
    order by rank desc
    limit 16
  `);
  const rows = res.rows as unknown as Row[];
  const hits = rows.map((r) => {
    const text = `${r.heading} ${r.content}`.toLowerCase();
    const heading = r.heading.toLowerCase();
    const present = terms.filter((t) => text.includes(t)).length;
    const hHit = terms.filter((t) => heading.includes(t)).length;
    const coverage = present / terms.length;
    return {
      id: r.id,
      docId: r.doc_id,
      title: r.title,
      heading: r.heading,
      content: r.content,
      coverage,
      score: Number(r.rank) + coverage * 0.6 + Math.min(hHit, 3) * 0.1,
    };
  });
  hits.sort((a, b) => b.score - a.score);
  return hits.filter((h) => h.coverage >= 0.12).slice(0, limit);
}
