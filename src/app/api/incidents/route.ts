import { db } from "@/db";
import { incidents } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { ensureSeed } from "@/lib/seed";
import { audit, bad, readJson, str } from "@/lib/util";
import { guardAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

const SEV = ["low", "medium", "high", "critical"];
const STATUS = ["open", "investigating", "mitigated", "resolved"];

export async function GET(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  await ensureSeed();
  const rows = await db.select().from(incidents).orderBy(desc(incidents.updatedAt));
  return Response.json({ incidents: rows });
}

export async function POST(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  await ensureSeed();
  const b = await readJson(req);
  if (!b) return bad("Invalid JSON body");
  const title = str(b.title, 200).trim();
  if (!title) return bad("title is required");
  const [row] = await db
    .insert(incidents)
    .values({
      title,
      severity: SEV.includes(String(b.severity)) ? String(b.severity) : "medium",
      status: "open",
      component: str(b.component, 80) || "general",
      symptoms: str(b.symptoms, 4000),
      rootCause: str(b.rootCause, 4000),
      fix: str(b.fix, 4000),
      rollbackPlan: str(b.rollbackPlan, 2000),
      timeline: [{ at: new Date().toISOString(), note: "Incident opened." }],
    })
    .returning();
  await audit("incident.create", `#${row.id} ${title}`);
  return Response.json({ incident: row }, { status: 201 });
}

export async function PATCH(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  const b = await readJson(req);
  if (!b) return bad("Invalid JSON body");
  const id = Number(b.id);
  if (!id) return bad("id required");
  const [cur] = await db.select().from(incidents).where(eq(incidents.id, id));
  if (!cur) return bad("not found", 404);

  const timeline = [...cur.timeline];
  const patch: Partial<typeof incidents.$inferInsert> = { updatedAt: new Date() };
  if (typeof b.status === "string" && STATUS.includes(b.status) && b.status !== cur.status) {
    patch.status = b.status;
    timeline.push({ at: new Date().toISOString(), note: `Status: ${cur.status} -> ${b.status}` });
  }
  if (typeof b.severity === "string" && SEV.includes(b.severity) && b.severity !== cur.severity) {
    patch.severity = b.severity;
    timeline.push({ at: new Date().toISOString(), note: `Severity: ${cur.severity} -> ${b.severity}` });
  }
  if (typeof b.rootCause === "string") patch.rootCause = b.rootCause.slice(0, 4000);
  if (typeof b.fix === "string") patch.fix = b.fix.slice(0, 4000);
  if (typeof b.rollbackPlan === "string") patch.rollbackPlan = b.rollbackPlan.slice(0, 2000);
  const note = str(b.note, 1000).trim();
  if (note) timeline.push({ at: new Date().toISOString(), note });
  patch.timeline = timeline;

  const [row] = await db.update(incidents).set(patch).where(eq(incidents.id, id)).returning();
  await audit("incident.update", `#${id}`);
  return Response.json({ incident: row });
}

export async function DELETE(req: Request) {
  const denied = await guardAuth(req);
  if (denied) return denied;
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return bad("id required");
  await db.delete(incidents).where(eq(incidents.id, id));
  await audit("incident.delete", `#${id}`);
  return Response.json({ ok: true });
}
