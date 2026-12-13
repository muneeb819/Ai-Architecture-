"use client";

import { useCallback, useEffect, useState } from "react";

type Incident = {
  id: number;
  title: string;
  severity: string;
  status: string;
  component: string;
  symptoms: string;
  rootCause: string;
  fix: string;
  rollbackPlan: string;
  timeline: { at: string; note: string }[];
  updatedAt: string;
};

const STATUSES = ["open", "investigating", "mitigated", "resolved"];
const sevColor: Record<string, string> = {
  critical: "bg-rose-500/20 text-rose-300",
  high: "bg-orange-500/20 text-orange-300",
  medium: "bg-amber-500/20 text-amber-300",
  low: "bg-sky-500/20 text-sky-300",
};

export default function IncidentsPage() {
  const [list, setList] = useState<Incident[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [filter, setFilter] = useState("active");
  const [form, setForm] = useState({ title: "", severity: "medium", component: "", symptoms: "" });
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<{ rootCause: string; fix: string; rollbackPlan: string }>({ rootCause: "", fix: "", rollbackPlan: "" });
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/incidents");
    if (res.ok) setList((await res.json()).incidents);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const current = list.find((i) => i.id === sel) ?? null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (current) setDraft({ rootCause: current.rootCause, fix: current.fix, rollbackPlan: current.rollbackPlan });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const res = await fetch("/api/incidents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
    const d = await res.json();
    if (!res.ok) return setErr(d.error);
    setForm({ title: "", severity: "medium", component: "", symptoms: "" });
    await load();
    setSel(d.incident.id);
  }

  async function patch(body: Record<string, unknown>) {
    if (!current) return;
    await fetch("/api/incidents", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: current.id, ...body }) });
    await load();
  }

  async function remove() {
    if (!current || !confirm(`Delete incident #${current.id}? This cannot be undone.`)) return;
    await fetch(`/api/incidents?id=${current.id}`, { method: "DELETE" });
    setSel(null);
    load();
  }

  const shown = list.filter((i) => (filter === "all" ? true : filter === "active" ? i.status !== "resolved" : i.status === "resolved"));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Incident & Problem Tracker</h1>
        <p className="text-sm text-slate-400">Track symptoms → root cause → fix → rollback plan with an auditable timeline.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <div className="space-y-4">
          <form onSubmit={create} className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/50 p-3">
            <div className="text-sm font-semibold">Open an incident</div>
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
            <div className="flex gap-2">
              <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })} className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm">
                {["low", "medium", "high", "critical"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <input value={form.component} onChange={(e) => setForm({ ...form, component: e.target.value })} placeholder="Component (bridge, auth…)" className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
            </div>
            <textarea value={form.symptoms} onChange={(e) => setForm({ ...form, symptoms: e.target.value })} rows={3} placeholder="Symptoms / exact error text" className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
            {err && <div className="text-xs text-rose-400">{err}</div>}
            <button className="w-full rounded bg-cyan-500 py-1.5 text-sm font-semibold text-slate-950">Create</button>
          </form>

          <div>
            <div className="mb-2 flex gap-1 text-xs">
              {["active", "resolved", "all"].map((f) => (
                <button key={f} onClick={() => setFilter(f)} className={`rounded px-2 py-1 capitalize ${filter === f ? "bg-slate-700" : "bg-slate-900 hover:bg-slate-800"}`}>
                  {f}
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              {shown.length === 0 && <p className="text-xs text-slate-500">Nothing here.</p>}
              {shown.map((i) => (
                <button key={i.id} onClick={() => setSel(i.id)} className={`w-full rounded-lg border p-2.5 text-left ${sel === i.id ? "border-cyan-400/60 bg-cyan-500/10" : "border-slate-800 bg-slate-900/50 hover:border-slate-700"}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">#{i.id}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] ${sevColor[i.severity]}`}>{i.severity}</span>
                    <span className="ml-auto text-[10px] uppercase text-slate-400">{i.status}</span>
                  </div>
                  <div className="mt-1 text-sm">{i.title}</div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          {!current ? (
            <div className="grid h-48 place-items-center rounded-lg border border-dashed border-slate-800 text-sm text-slate-500">Select an incident to view details.</div>
          ) : (
            <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/50 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">
                  #{current.id} {current.title}
                </h2>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300">{current.component}</span>
                <button onClick={remove} className="ml-auto text-xs text-rose-400 hover:text-rose-300">
                  Delete
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {STATUSES.map((s) => (
                  <button key={s} onClick={() => patch({ status: s })} className={`rounded px-2.5 py-1 text-xs capitalize ${current.status === s ? "bg-cyan-500 text-slate-950" : "bg-slate-800 hover:bg-slate-700"}`}>
                    {s}
                  </button>
                ))}
                <select value={current.severity} onChange={(e) => patch({ severity: e.target.value })} className="ml-auto rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">
                  {["low", "medium", "high", "critical"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
              {current.symptoms && (
                <div>
                  <div className="text-xs font-semibold uppercase text-slate-400">Symptoms</div>
                  <p className="whitespace-pre-wrap text-sm text-slate-200">{current.symptoms}</p>
                </div>
              )}
              {(["rootCause", "fix", "rollbackPlan"] as const).map((k) => (
                <div key={k}>
                  <div className="text-xs font-semibold uppercase text-slate-400">{k === "rootCause" ? "Root cause" : k === "fix" ? "Fix" : "Rollback plan"}</div>
                  <textarea value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} rows={3} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
                </div>
              ))}
              <button onClick={() => patch(draft)} className="rounded bg-slate-700 px-3 py-1.5 text-sm hover:bg-slate-600">
                Save analysis
              </button>
              <div>
                <div className="mb-1 text-xs font-semibold uppercase text-slate-400">Timeline</div>
                <ol className="space-y-1 border-l border-slate-700 pl-3">
                  {current.timeline.map((t, i) => (
                    <li key={i} className="text-sm">
                      <span className="text-xs text-slate-500">{new Date(t.at).toLocaleString()}</span> — {t.note}
                    </li>
                  ))}
                </ol>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!note.trim()) return;
                    await patch({ note });
                    setNote("");
                  }}
                  className="mt-2 flex gap-2"
                >
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a timeline note (test run, finding, decision)…" className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
                  <button className="rounded bg-cyan-500 px-3 text-sm font-semibold text-slate-950">Add</button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
