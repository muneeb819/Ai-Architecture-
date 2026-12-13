"use client";

import { useCallback, useEffect, useState } from "react";

type Doc = { id: number; title: string; source: string; tags: string; chunks: number; tokens: number };
type Hit = { id: number; title: string; heading: string; content: string; score: number; coverage: number };

export default function KnowledgePage() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [form, setForm] = useState({ title: "", tags: "", content: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/kb");
    if (res.ok) setDocs((await res.json()).documents);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return setHits(null);
    const res = await fetch(`/api/kb?q=${encodeURIComponent(q)}`);
    if (res.ok) setHits((await res.json()).hits);
  }

  async function ingest(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    const res = await fetch("/api/kb", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) return setMsg(d.error);
    setMsg(`Ingested ${d.chunks} chunks.`);
    setForm({ title: "", tags: "", content: "" });
    load();
  }

  async function del(id: number) {
    if (!confirm("Delete this document and its chunks?")) return;
    await fetch(`/api/kb?id=${id}`, { method: "DELETE" });
    load();
  }

  const totalChunks = docs.reduce((a, d) => a + d.chunks, 0);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Knowledge Base (RAG)</h1>
        <p className="text-sm text-slate-400">
          Your README, runbooks and policies are chunked by heading and indexed with Postgres full-text search, then reranked by term coverage. The
          Copilot grounds every answer in these chunks and cites them. {docs.length} documents · {totalChunks} chunks.
        </p>
      </div>

      <form onSubmit={search} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Test retrieval: e.g. RTP port range firewall" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-400" />
        <button className="rounded-lg bg-cyan-500 px-4 text-sm font-semibold text-slate-950">Search</button>
      </form>

      {hits && (
        <div className="space-y-2">
          {hits.length === 0 && <p className="text-sm text-slate-400">No chunks matched - the Copilot would answer INSUFFICIENT EVIDENCE.</p>}
          {hits.map((h) => (
            <div key={h.id} className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="font-medium text-cyan-200">{h.title}</span>›<span>{h.heading || "intro"}</span>
                <span className="ml-auto">score {h.score.toFixed(2)} · coverage {(h.coverage * 100).toFixed(0)}%</span>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-300">{h.content.slice(0, 500)}{h.content.length > 500 ? " …" : ""}</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-900/50">
          <div className="border-b border-slate-800 px-4 py-2 text-sm font-semibold">Documents</div>
          <ul className="divide-y divide-slate-800">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate">{d.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {d.source} · {d.chunks} chunks · ~{d.tokens} tokens {d.tags && `· ${d.tags}`}
                  </div>
                </div>
                <button onClick={() => del(d.id)} className="text-xs text-slate-500 hover:text-rose-400">
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </div>

        <form onSubmit={ingest} className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/50 p-4">
          <div className="text-sm font-semibold">Add a document</div>
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
          <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Tags (comma separated)" className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
          <textarea required value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} rows={9} placeholder="Paste markdown or text (use # headings to control chunk boundaries). Do not paste secrets." className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs" />
          <div className="flex items-center gap-3">
            <button disabled={busy} className="rounded bg-cyan-500 px-4 py-1.5 text-sm font-semibold text-slate-950 disabled:opacity-40">
              {busy ? "Indexing…" : "Chunk & index"}
            </button>
            {msg && <span className="text-xs text-slate-300">{msg}</span>}
          </div>
        </form>
      </div>
    </div>
  );
}
