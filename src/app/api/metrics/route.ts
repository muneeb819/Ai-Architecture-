import { db } from "@/db";
import { auditLogs } from "@/db/schema";
import { desc, sql } from "drizzle-orm";
import { llmInfo } from "@/lib/agent";
import { ensureSeed } from "@/lib/seed";
import { guardAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Opt-in retention: LOG_RETENTION_ROWS=5000 keeps only the newest N rows per log table. */
async function pruneLogs() {
  const keep = Number(process.env.LOG_RETENTION_ROWS || 0);
  if (!Number.isFinite(keep) || keep <= 0) return;
  try {
    // Keep the newest `keep` rows: delete everything strictly older than
    // the Nth-newest id. Tables with <= keep rows are untouched (min = oldest).
    await db.execute(
      sql`delete from llm_logs where id < (select min(id) from (select id from llm_logs order by id desc limit ${keep}) t)`,
    );
    await db.execute(
      sql`delete from audit_logs where id < (select min(id) from (select id from audit_logs order by id desc limit ${keep}) t)`,
    );
  } catch {
    /* retention must never break the metrics view */
  }
}

export async function GET(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  await ensureSeed();
  await pruneLogs();
  const totals = await db.execute(sql`
    select count(*)::int as calls,
      coalesce(sum(input_tokens),0)::int as input_tokens,
      coalesce(sum(output_tokens),0)::int as output_tokens,
      coalesce(sum(cost_usd),0)::float as cost_usd,
      coalesce(avg(latency_ms),0)::int as avg_latency,
      coalesce(percentile_cont(0.95) within group (order by latency_ms),0)::int as p95_latency,
      count(*) filter (where ok = false)::int as failures
    from llm_logs`);
  const byEngine = await db.execute(sql`select engine, count(*)::int as n from llm_logs group by engine order by n desc`);
  const byKind = await db.execute(sql`select kind, count(*)::int as n from llm_logs group by kind order by n desc`);
  const recent = await db.execute(sql`
    select id, kind, role, engine, latency_ms, input_tokens, output_tokens, retrieved, ok, error, created_at
    from llm_logs order by id desc limit 25`);
  const audits = await db.select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(25);
  const counts = await db.execute(sql`
    select (select count(*) from incidents where status <> 'resolved')::int as open_incidents,
      (select count(*) from kb_documents)::int as documents,
      (select count(*) from kb_chunks)::int as chunks,
      (select count(*) from eval_cases)::int as eval_cases,
      (select passed::float / nullif(total,0) from eval_runs order by id desc limit 1) as last_pass_rate`);
  return Response.json({
    llm: llmInfo(),
    totals: totals.rows[0],
    byEngine: byEngine.rows,
    byKind: byKind.rows,
    recent: recent.rows,
    audits,
    counts: counts.rows[0],
  });
}
