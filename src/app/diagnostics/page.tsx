"use client";

import { useEffect, useState } from "react";

type Finding = {
  id: string;
  title: string;
  component: string;
  severity: string;
  cause: string;
  fix: string[];
  verify: string[];
  evidence: string;
};
type Issue = { level: "error" | "warn" | "ok"; key: string; message: string };

const sevColor: Record<string, string> = {
  critical: "bg-rose-500/20 text-rose-300",
  high: "bg-orange-500/20 text-orange-300",
  medium: "bg-amber-500/20 text-amber-300",
  low: "bg-sky-500/20 text-sky-300",
};

const CHECKLIST = [
  "Node 22.5+ installed (node -v)",
  "npm run sync:static done and docs/ mirrors public/",
  "npm run build and npm test are green",
  "Pre-flight validator (18 rules) passes for every agent",
  "ADMIN_PASSWORD set (15+ chars) or owner account created",
  "DEEPGRAM_API_KEY verified from the API Keys screen",
  "BRIDGE_BIND_HOST and BRIDGE_ALLOWED_IPS restrict the PBX only",
  "TRUST_PROXY scoped to the reverse proxy (if any)",
  "UDP 5062, RTP range and TCP 9092 open only between PBX and bridge",
  "AMI_SECRET matches manager.conf; permit line includes console host",
  "VICI_API_PASS valid; API user level and allowed IP set",
  "Dialplan exten, Remote Agent and closer In-Group match the slot",
  "Isolated bridge loopback test passed (no live calls running)",
  "Scripts, disclosures and consent reviewed for your jurisdiction",
  "Backup of SQLite (db, -wal, -shm) and data/ taken",
  "Rollback target and procedure identified",
  "Disk space alert and log rotation configured",
];

export default function Diagnostics() {
  const [tab, setTab] = useState<"logs" | "env" | "check">("logs");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [findings, setFindings] = useState<Finding[] | null>(null);
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [redacted, setRedacted] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Record<number, boolean>>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("atlas-checklist");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setDone(JSON.parse(raw));
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) localStorage.setItem("atlas-checklist", JSON.stringify(done));
  }, [done, loaded]);

  async function run() {
    setBusy(true);
    setErr("");
    setFindings(null);
    setIssues(null);
    try {
      const res = await fetch("/api/diagnose", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: tab, text }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed");
      if (tab === "logs") {
        setFindings(d.findings);
        setRedacted(d.secretsRedacted);
      } else setIssues(d.issues);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function toIncident(f: Finding) {
    await fetch("/api/incidents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: f.title,
        severity: f.severity,
        component: f.component,
        symptoms: f.evidence,
        rootCause: f.cause,
        fix: f.fix.join("\n"),
      }),
    });
    alert("Incident created. See the Incidents page.");
  }

  const doneCount = CHECKLIST.filter((_, i) => done[i]).length;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Diagnostics</h1>
        <p className="text-sm text-slate-400">
          Deterministic tools - no LLM needed. Fixed rules beat guessing: pattern-match logs, audit .env, and walk the go-live checklist.
        </p>
      </div>
      <div className="flex gap-2">
        {(
          [
            ["logs", "🔍 Log analyzer"],
            ["env", "🔐 .env audit"],
            ["check", "☑️ Go-live checklist"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-md px-3 py-1.5 text-sm ${tab === k ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40" : "bg-slate-900 text-slate-300 hover:bg-slate-800"}`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab !== "check" && (
        <div className="space-y-3">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={9}
            placeholder={
              tab === "logs"
                ? "Paste console / systemd / Asterisk logs or an error message…\n\nExample: Error: listen EADDRINUSE: address already in use 0.0.0.0:9092"
                : "Paste your .env (values never leave this server and are not stored)…\n\nADMIN_PASSWORD=short\nDEEPGRAM_API_KEY=\nBRIDGE_BIND_HOST=0.0.0.0"
            }
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs outline-none focus:border-cyan-400"
          />
          <div className="flex items-center gap-3">
            <button
              onClick={run}
              disabled={busy || !text.trim()}
              className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40"
            >
              {busy ? "Analysing…" : tab === "logs" ? "Analyze logs" : "Audit .env"}
            </button>
            {err && <span className="text-sm text-rose-400">{err}</span>}
          </div>
        </div>
      )}

      {tab === "logs" && findings && (
        <div className="space-y-3">
          {redacted && <div className="rounded bg-amber-500/10 px-3 py-2 text-sm text-amber-300">Secrets were detected and redacted. Rotate them.</div>}
          {findings.length === 0 && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-sm text-slate-300">
              <b>INSUFFICIENT EVIDENCE</b> - no known pattern matched. Add timestamps, the component name and the lines just before the failure, or ask the Copilot.
            </div>
          )}
          {findings.map((f) => (
            <article key={f.id} className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{f.title}</h3>
                <span className={`rounded px-1.5 py-0.5 text-[11px] ${sevColor[f.severity]}`}>{f.severity}</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-300">{f.component}</span>
                <button onClick={() => toIncident(f)} className="ml-auto rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700">
                  + Track as incident
                </button>
              </div>
              {f.evidence && <pre className="mt-2 overflow-x-auto rounded bg-slate-950 p-2 font-mono text-xs text-amber-200">{f.evidence}</pre>}
              <p className="mt-2 text-sm text-slate-300">
                <b className="text-white">Likely cause:</b> {f.cause}
              </p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-300">
                {f.fix.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
              <p className="mt-2 text-sm text-emerald-300">✔ Verify: {f.verify.join(" ")}</p>
            </article>
          ))}
        </div>
      )}

      {tab === "env" && issues && (
        <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-900/50">
          {issues.map((i, n) => (
            <div key={n} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              <span className={i.level === "error" ? "text-rose-400" : i.level === "warn" ? "text-amber-400" : "text-emerald-400"}>
                {i.level === "error" ? "✖" : i.level === "warn" ? "▲" : "✔"}
              </span>
              <code className="w-44 shrink-0 text-cyan-200">{i.key}</code>
              <span className="text-slate-300">{i.message}</span>
            </div>
          ))}
        </div>
      )}

      {tab === "check" && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
          <div className="mb-3 flex items-center justify-between text-sm">
            <span className="text-slate-300">
              {doneCount}/{CHECKLIST.length} complete
            </span>
            <button onClick={() => setDone({})} className="text-xs text-slate-400 hover:text-white">
              Reset
            </button>
          </div>
          <div className="mb-3 h-1.5 rounded bg-slate-800">
            <div className="h-1.5 rounded bg-emerald-400 transition-all" style={{ width: `${(doneCount / CHECKLIST.length) * 100}%` }} />
          </div>
          <ul className="space-y-1">
            {CHECKLIST.map((c, i) => (
              <li key={i}>
                <label className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 text-sm hover:bg-slate-800/60">
                  <input type="checkbox" checked={!!done[i]} onChange={(e) => setDone({ ...done, [i]: e.target.checked })} className="h-4 w-4 accent-cyan-400" />
                  <span className={done[i] ? "text-slate-500 line-through" : ""}>{c}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">Progress is stored in this browser only. A green checklist is a configuration estimate, not a certification.</p>
        </div>
      )}
    </div>
  );
}
