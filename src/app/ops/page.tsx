"use client";

import { useEffect, useState } from "react";

type Metrics = {
  llm: { configured: boolean; model: string; baseUrl: string };
  totals: { calls: number; input_tokens: number; output_tokens: number; cost_usd: number; avg_latency: number; p95_latency: number; failures: number };
  byEngine: { engine: string; n: number }[];
  byKind: { kind: string; n: number }[];
  recent: { id: number; kind: string; role: string; engine: string; latency_ms: number; input_tokens: number; output_tokens: number; retrieved: number; ok: boolean; error: string; created_at: string }[];
  audits: { id: number; action: string; detail: string; createdAt: string }[];
  counts: { open_incidents: number; documents: number; chunks: number; eval_cases: number; last_pass_rate: number | null };
};

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className="text-2xl font-semibold">{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

export default function OpsPage() {
  const [m, setM] = useState<Metrics | null>(null);
  const [health, setHealth] = useState<boolean | null>(null);

  async function load() {
    const [a, b] = await Promise.all([fetch("/api/metrics"), fetch("/api/health")]);
    if (a.ok) setM(await a.json());
    setHealth(b.ok);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  if (!m) return <p className="text-sm text-slate-400">Loading…</p>;
  const pass = m.counts.last_pass_rate;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-xl font-semibold">Ops & LLMOps</h1>
          <p className="text-sm text-slate-400">Latency, token and cost monitoring, engine fallbacks and the audit trail. Refreshes every 15 s.</p>
        </div>
        <span className={`ml-auto rounded-full px-3 py-1 text-xs ${health ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
          {health === null ? "…" : health ? "● API + DB healthy" : "● unhealthy"}
        </span>
      </div>

      <div className={`rounded-lg border p-3 text-sm ${m.llm.configured ? "border-violet-500/40 bg-violet-500/10 text-violet-200" : "border-slate-800 bg-slate-900/50 text-slate-300"}`}>
        {m.llm.configured ? (
          <>LLM engine <b>enabled</b>: model <code>{m.llm.model}</code> via <code>{m.llm.baseUrl}</code>. Failures fall back to the deterministic engine automatically.</>
        ) : (
          <>
            Running in <b>deterministic mode</b> (playbooks + RAG). To add an LLM, set <code>LLM_API_KEY</code> (optionally <code>LLM_MODEL</code>, <code>LLM_BASE_URL</code> for any OpenAI-compatible
            endpoint, <code>LLM_PRICE_IN_PER_M</code>/<code>LLM_PRICE_OUT_PER_M</code> for cost tracking) and restart.
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Calls logged" value={m.totals.calls} sub={`${m.totals.failures} LLM failures`} />
        <Stat label="Avg / p95 latency" value={`${m.totals.avg_latency} / ${m.totals.p95_latency} ms`} />
        <Stat label="Tokens in / out" value={`${m.totals.input_tokens} / ${m.totals.output_tokens}`} sub="estimated when no provider usage" />
        <Stat label="LLM cost" value={`$${m.totals.cost_usd.toFixed(4)}`} />
        <Stat label="Open incidents" value={m.counts.open_incidents} />
        <Stat label="KB docs / chunks" value={`${m.counts.documents} / ${m.counts.chunks}`} />
        <Stat label="Eval cases" value={m.counts.eval_cases} />
        <Stat label="Last eval pass rate" value={pass === null ? "—" : `${Math.round(pass * 100)}%`} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
          <div className="mb-2 text-sm font-semibold">By engine</div>
          {m.byEngine.length === 0 && <p className="text-xs text-slate-500">No calls yet.</p>}
          {m.byEngine.map((e) => (
            <div key={e.engine} className="mb-1 flex items-center gap-2 text-xs">
              <span className="w-28 text-slate-300">{e.engine}</span>
              <div className="h-2 flex-1 rounded bg-slate-800">
                <div className="h-2 rounded bg-cyan-400" style={{ width: `${(e.n / m.totals.calls) * 100}%` }} />
              </div>
              <span className="w-8 text-right text-slate-400">{e.n}</span>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
          <div className="mb-2 text-sm font-semibold">Audit log</div>
          <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
            {m.audits.length === 0 && <li className="text-slate-500">Nothing yet.</li>}
            {m.audits.map((a) => (
              <li key={a.id} className="flex gap-2">
                <span className="text-slate-500">{new Date(a.createdAt).toLocaleTimeString()}</span>
                <span className="text-cyan-200">{a.action}</span>
                <span className="truncate text-slate-400">{a.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900 text-slate-400">
            <tr>
              {["Time", "Kind", "Role", "Engine", "Latency", "Tokens in/out", "Chunks", "Status"].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {m.recent.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-1.5 text-slate-400">{new Date(r.created_at).toLocaleTimeString()}</td>
                <td className="px-3 py-1.5">{r.kind}</td>
                <td className="px-3 py-1.5">{r.role}</td>
                <td className="px-3 py-1.5">{r.engine}</td>
                <td className="px-3 py-1.5">{r.latency_ms} ms</td>
                <td className="px-3 py-1.5">
                  {r.input_tokens}/{r.output_tokens}
                </td>
                <td className="px-3 py-1.5">{r.retrieved}</td>
                <td className="px-3 py-1.5">{r.ok ? <span className="text-emerald-400">ok</span> : <span className="text-amber-400" title={r.error}>fallback</span>}</td>
              </tr>
            ))}
            {m.recent.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-4 text-slate-500">
                  No calls logged yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
