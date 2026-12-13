"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

type Status = { required: boolean; configured: boolean; authenticated: boolean; hint?: string };

/**
 * Blocks all page content until the session is authenticated.
 * Pages only mount after sign-in, so their fetches always carry the session cookie.
 */
export default function AuthGate({ children }: { children: ReactNode }) {
  const [st, setSt] = useState<Status | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setLoadErr(false);
    try {
      const r = await fetch("/api/auth/status");
      if (!r.ok) throw new Error("status failed");
      setSt(await r.json());
    } catch {
      setLoadErr(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    check();
  }, [check]);

  if (loadErr) {
    return (
      <div className="mx-auto max-w-md rounded-lg border border-slate-800 bg-slate-900/50 p-6 text-center">
        <p className="text-sm text-slate-300">Cannot reach the server.</p>
        <button onClick={check} className="mt-3 rounded bg-slate-700 px-3 py-1.5 text-sm hover:bg-slate-600">
          Retry
        </button>
      </div>
    );
  }

  if (!st) return <p className="text-sm text-slate-400">Checking access…</p>;
  if (!st.required || st.authenticated) return <>{children}</>;

  if (!st.configured) {
    return (
      <div className="mx-auto max-w-md rounded-lg border border-amber-500/40 bg-amber-500/10 p-6">
        <h1 className="text-lg font-semibold text-amber-200">Authentication not configured</h1>
        <p className="mt-2 text-sm text-slate-300">
          This server has no sign-in password, so all data routes are locked (fail closed). Set{" "}
          <code className="rounded bg-slate-950 px-1 font-mono text-cyan-200">ADMIN_PASSWORD</code> in your environment and
          restart, or set <code className="rounded bg-slate-950 px-1 font-mono text-cyan-200">AUTH_DISABLED=true</code> for an
          open local dev server. See <code className="font-mono">.env.example</code>.
        </p>
        <button onClick={check} className="mt-4 rounded bg-slate-700 px-3 py-1.5 text-sm hover:bg-slate-600">
          Re-check
        </button>
      </div>
    );
  }

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Sign-in failed");
      setPassword("");
      setSt({ required: true, configured: true, authenticated: true });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm rounded-lg border border-slate-800 bg-slate-900/50 p-6">
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-lg bg-cyan-500/15 text-xl ring-1 ring-cyan-400/40">🎙️</span>
        <div>
          <h1 className="text-base font-semibold">Sign in to Atlas</h1>
          <p className="text-[11px] text-slate-400">Engineering copilot for Voice Agent Console</p>
        </div>
      </div>
      <form onSubmit={login} className="mt-4 space-y-3">
        <input
          type="password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Admin password"
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-400"
        />
        {err && <p className="text-xs text-rose-400">{err}</p>}
        <button
          disabled={busy || !password}
          className="w-full rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
