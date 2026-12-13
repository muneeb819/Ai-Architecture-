"use client";

import { useCallback, useEffect, useState } from "react";
import { ROLES } from "@/lib/roles";

type Case = { id: number; role: string; prompt: string; mustInclude: string; mustNotInclude: string };
type Result = { caseId: number; prompt: string; pass: boolean; missing: string[]; forbidden: string[]; latencyMs: number };
type Run = { id: number; total: number; passed: number; avgLatencyMs: number; engine: string; results: Result[]; createdAt: string };

export default function EvalsPage() {
  const [cases, setCases] = useState<Case[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [llm, setLlm] = useState(false);
  const [useLlm, setUseLlm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [form, setForm] = useState({ role: "troubleshooter", prompt: "", mustInclude: "", mustNotInclude: "" });

  const load = useCallback(async () => {
    const res = await fetch("/api/evals");
    if (!res.ok) return;
    const d = await res.json();
    setCases(d.cases);
    setRuns(d.runs);
    setLlm(d.llm);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function run() {
    setBusy(true);
    const res = await fetch("/api/evals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "run", useLlm }) });
    const d = await res.json();
    setBusy(false);
    if (res.ok) {
      setSel(d.run.id);
      load();
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    await fetch("/api/evals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "add", ...form }) });
    setForm({ ...form, prompt: "", mustInclude: "", mustNotInclude: "" });
    load();
  }

  async function del(id: number) {
    await fetch(`/api/evals?id=${id}`, { method: "DELETE" });
    load();
  }

  const selected = runs.find((r) => r.id === sel) ?? runs[0];
  const prev = selected ? runs[runs.indexOf(selected) + 1] : undefined;
  const regressions =
    selected && prev
      ? selected.results.filter((r) => !r.pass && prev.results.find((p) => p.caseId === r.caseId)?.pass)
      : [];

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Evals & Regression</h1>
        <p className="text-sm text-slate-400">
          A golden dataset of prompts with must-include / must-not-include assertions. Re-run after any prompt, model or knowledge change to catch regression and model drift.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/50 p-3">
        <button onClick={run} disabled={busy} className="rounded bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40">
          {busy ? "Running…" : `▶ Run ${cases.length} cases`}
        </button>
        <label className={`flex items-center gap-2 text-sm ${llm ? "" : "opacity-50"}`}>
          <input type="checkbox" disabled={!llm} checked={useLlm} onChange={(e) => setUseLlm(e.target.checked)} className="accent-cyan-400" />
          Use LLM engine {llm ? "" : "(no LLM_API_KEY configured — deterministic engine)"}
        </label>
        {selected && (
          <div className="ml-auto text-sm">
            Latest: <b className={selected.passed === selected.total ? "text-emerald-400" : "text-amber-400"}>{selected.passed}/{selected.total}</b> · avg {selected.avgLatencyMs} ms · {selected.engine}
          </div>
        )}
      </div>

      {regressions.length > 0 && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">
          ⚠ {regressions.length} regression{regressions.length > 1 ? "s" : ""} vs. the previous run: {regressions.map((r) => `#${r.caseId}`).join(", ")}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-800 bg-slate-900/50">
            <div className="border-b border-slate-800 px-4 py-2 text-sm font-semibold">
              {selected ? `Run #${selected.id} · ${new Date(selected.createdAt).toLocaleString()}` : "No runs yet"}
            </div>
            <ul className="divide-y divide-slate-800">
              {selected?.results.map((r) => (
                <li key={r.caseId} className="flex gap-3 px-4 py-2 text-sm">
                  <span className={r.pass ? "text-emerald-400" : "text-rose-400"}>{r.pass ? "✔" : "✖"}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{r.prompt}</div>
                    {!r.pass && (
                      <div className="text-xs text-rose-300">
                        {r.missing.length > 0 && <>missing: {r.missing.join(", ")} </>}
                        {r.forbidden.length > 0 && <>forbidden present: {r.forbidden.join(", ")}</>}
                      </div>
                    )}
                  </div>
                  <span className="text-xs text-slate-500">{r.latencyMs} ms</span>
                </li>
              ))}
              {!selected && <li className="px-4 py-6 text-sm text-slate-500">Click Run to execute the suite.</li>}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/50">
            <div className="border-b border-slate-800 px-4 py-2 text-sm font-semibold">Dataset ({cases.length})</div>
            <ul className="divide-y divide-slate-800">
              {cases.map((c) => (
                <li key={c.id} className="flex items-start gap-3 px-4 py-2 text-sm">
                  <span className="text-xs text-slate-500">#{c.id}</span>
                  <div className="min-w-0 flex-1">
                    <div>{c.prompt}</div>
                    <div className="text-[11px] text-slate-500">
                      {c.role} · include: {c.mustInclude || "—"} {c.mustNotInclude && `· exclude: ${c.mustNotInclude}`}
                    </div>
                  </div>
                  <button onClick={() => del(c.id)} className="text-xs text-slate-500 hover:text-rose-400">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="space-y-4">
          <form onSubmit={add} className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/50 p-3">
            <div className="text-sm font-semibold">Add a case</div>
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm">
              {ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            <textarea required value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} rows={3} placeholder="Prompt" className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
            <input value={form.mustInclude} onChange={(e) => setForm({ ...form, mustInclude: e.target.value })} placeholder="Must include (comma separated)" className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
            <input value={form.mustNotInclude} onChange={(e) => setForm({ ...form, mustNotInclude: e.target.value })} placeholder="Must NOT include" className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" />
            <button className="w-full rounded bg-slate-700 py-1.5 text-sm hover:bg-slate-600">Add</button>
          </form>
          <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
            <div className="mb-2 text-sm font-semibold">Run history</div>
            <ul className="space-y-1">
              {runs.map((r) => (
                <li key={r.id}>
                  <button onClick={() => setSel(r.id)} className={`flex w-full justify-between rounded px-2 py-1 text-xs ${selected?.id === r.id ? "bg-slate-700" : "hover:bg-slate-800"}`}>
                    <span>#{r.id} · {new Date(r.createdAt).toLocaleTimeString()}</span>
                    <span className={r.passed === r.total ? "text-emerald-400" : "text-amber-400"}>
                      {r.passed}/{r.total}
                    </span>
                  </button>
                </li>
              ))}
              {runs.length === 0 && <li className="text-xs text-slate-500">No runs.</li>}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
