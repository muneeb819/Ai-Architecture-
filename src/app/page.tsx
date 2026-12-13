"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Rich from "@/components/Rich";
import { ROLES, getRole, type RoleId } from "@/lib/roles";

type Meta = {
  engine?: string;
  confidence?: string;
  latencyMs?: number;
  citations?: { docTitle: string; heading: string; score: number }[];
  findings?: { id: string; title: string; severity: string }[];
  error?: string | null;
};
type Msg = { id: number | string; author: "user" | "bot"; content: string; meta?: Meta | null };
type Conv = { id: number; title: string; role: string };

const engineStyle: Record<string, string> = {
  deterministic: "bg-emerald-500/15 text-emerald-300",
  llm: "bg-violet-500/15 text-violet-300",
  "llm-fallback": "bg-amber-500/15 text-amber-300",
  guardrail: "bg-rose-500/15 text-rose-300",
};

export default function ChatPage() {
  const [role, setRole] = useState<RoleId>("troubleshooter");
  const [convs, setConvs] = useState<Conv[]>([]);
  const [convId, setConvId] = useState<number | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const r = getRole(role);

  const loadConvs = useCallback(async () => {
    const res = await fetch("/api/chat");
    if (res.ok) setConvs((await res.json()).conversations);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadConvs();
  }, [loadConvs]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, busy]);

  async function openConv(c: Conv) {
    setConvId(c.id);
    setRole(c.role as RoleId);
    const res = await fetch(`/api/chat?conversationId=${c.id}`);
    if (res.ok) setMsgs((await res.json()).messages);
  }

  function newChat() {
    setConvId(null);
    setMsgs([]);
    setErr("");
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setErr("");
    setInput("");
    setMsgs((m) => [...m, { id: `u${Date.now()}`, author: "user", content: message }]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, role, conversationId: convId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      setConvId(data.conversationId);
      setMsgs((m) => [...m, data.message]);
      loadConvs();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function delConv(id: number) {
    await fetch(`/api/chat?id=${id}`, { method: "DELETE" });
    if (convId === id) newChat();
    loadConvs();
  }

  return (
    <div className="mx-auto grid max-w-7xl gap-4 lg:grid-cols-[280px_1fr]">
      <section className="space-y-4">
        <div>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Specialist mode</h2>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
            {ROLES.map((x) => (
              <button
                key={x.id}
                onClick={() => setRole(x.id)}
                className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                  role === x.id
                    ? "border-cyan-400/60 bg-cyan-500/10"
                    : "border-slate-800 bg-slate-900/50 hover:border-slate-700"
                }`}
              >
                <div className="font-medium">
                  {x.icon} {x.label}
                </div>
                <div className="hidden text-[11px] text-slate-400 lg:block">{x.tagline}</div>
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Sessions</h2>
            <button onClick={newChat} className="rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700">
              + New
            </button>
          </div>
          <div className="max-h-56 space-y-1 overflow-y-auto">
            {convs.length === 0 && <p className="text-xs text-slate-500">No sessions yet.</p>}
            {convs.map((c) => (
              <div
                key={c.id}
                className={`group flex items-center justify-between rounded px-2 py-1.5 text-xs ${
                  convId === c.id ? "bg-slate-800" : "hover:bg-slate-900"
                }`}
              >
                <button onClick={() => openConv(c)} className="min-w-0 flex-1 truncate text-left">
                  {getRole(c.role).icon} {c.title}
                </button>
                <button onClick={() => delConv(c.id)} aria-label="Delete session" className="ml-2 text-slate-500 hover:text-rose-400">
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="flex min-h-[70vh] flex-col rounded-xl border border-slate-800 bg-slate-900/40">
        <header className="border-b border-slate-800 px-4 py-3">
          <div className="text-sm font-semibold">
            {r.icon} {r.label}
          </div>
          <div className="text-xs text-slate-400">{r.tagline} · answers are grounded in the knowledge base and cited</div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4" style={{ maxHeight: "62vh" }}>
          {msgs.length === 0 && (
            <div className="space-y-3">
              <p className="text-sm text-slate-300">
                Paste an error, log lines, a symptom, or ask an architecture question. Secrets are redacted automatically; destructive or
                live-call actions require human approval.
              </p>
              <div className="flex flex-wrap gap-2">
                {r.starters.map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="rounded-full border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m) => (
            <div key={m.id} className={m.author === "user" ? "flex justify-end" : "flex justify-start"}>
              <div
                className={`max-w-[92%] rounded-xl px-4 py-3 ${
                  m.author === "user" ? "bg-cyan-600/20 ring-1 ring-cyan-500/30" : "bg-slate-800/70 ring-1 ring-slate-700"
                }`}
              >
                {m.author === "user" ? <p className="whitespace-pre-wrap text-sm">{m.content}</p> : <Rich text={m.content} />}
                {m.author === "bot" && m.meta && (
                  <div className="mt-3 space-y-2 border-t border-slate-700 pt-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className={`rounded px-1.5 py-0.5 ${engineStyle[m.meta.engine ?? "deterministic"]}`}>{m.meta.engine}</span>
                      <span className="rounded bg-slate-700/60 px-1.5 py-0.5 text-slate-300">confidence: {m.meta.confidence}</span>
                      <span className="text-slate-500">{m.meta.latencyMs} ms</span>
                      {m.meta.error && <span className="text-amber-400">LLM unavailable → deterministic fallback ({m.meta.error})</span>}
                    </div>
                    {m.meta.citations && m.meta.citations.length > 0 && (
                      <div className="flex flex-wrap gap-1 text-[11px] text-slate-400">
                        Sources:
                        {m.meta.citations.map((c, i) => (
                          <span key={i} className="rounded bg-slate-900 px-1.5 py-0.5 ring-1 ring-slate-700">
                            {c.docTitle.split(" - ")[0]} › {c.heading || "intro"}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && <div className="text-xs text-slate-400">Atlas is analysing…</div>}
          <div ref={endRef} />
        </div>

        {err && <div className="mx-4 mb-2 rounded bg-rose-500/10 px-3 py-2 text-xs text-rose-300">{err}</div>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="flex gap-2 border-t border-slate-800 p-3"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={2}
            placeholder="Describe the problem or paste logs… (Enter to send, Shift+Enter for newline)"
            className="flex-1 resize-none rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-400"
          />
          <button
            disabled={busy || !input.trim()}
            className="rounded-lg bg-cyan-500 px-5 text-sm font-semibold text-slate-950 disabled:opacity-40"
          >
            Send
          </button>
        </form>
      </section>
    </div>
  );
}
