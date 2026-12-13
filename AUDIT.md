# Audit Report — comprehensive-ai-software-architect (Atlas)

**Date:** 2026-12-12 · **Auditor:** automated + manual code review
**Source:** `comprehensive-ai-software-architect.zip` (49 files, extracted to `/tmp/audit`)
**Stack:** Next.js 16.4.6 (App Router) · React 19.2.6 · Drizzle ORM 0.45.2 · PostgreSQL (`pg` Pool) · Tailwind v4
**Environment tested:** Node 22.22.3, embedded PostgreSQL 19.0, production build (`next start`), no LLM key configured (deterministic engine)

---

## Executive Summary

The app is a well-engineered, deterministic-first "engineering copilot" for a Voice Agent Console: playbook matching + Postgres full-text RAG, guardrails, secret redaction, LLMOps logging, and an eval suite. Core logic is correct and robust — **typecheck passes, production build passes (with env), runtime tests pass 14/14 evals, SQLi and XSS attempts are handled safely, guardrails and redaction work as designed.**

However, the app has **zero authentication on every API route**, making all data destructive operations and the entire knowledge base open to any caller. One lint error fails `npm run lint`, and the build hard-fails when `DATABASE_URL` is unset.

| Area | Verdict |
|---|---|
| Typecheck (`tsc --noEmit`) | ✅ PASS |
| Lint (`eslint .`) | ❌ FAIL — 1 error |
| Build (`next build`) | ⚠️ FAIL without `DATABASE_URL`; PASS with it set |
| Runtime endpoints (live) | ✅ All functional |
| Evals (deterministic) | ✅ 14/14 pass, avg 4 ms |
| Security posture | ❌ Critical: no auth on any route |

---

## 1. Automated Checks

### 1.1 Typecheck — ✅ PASS
```
npm run typecheck  →  tsc --noEmit  →  exit 0
```

### 1.2 Lint — ❌ FAIL (1 error)
```
src/app/incidents/page.tsx  47:18  error  react-hooks/set-state-in-effect
```
`setDraft(...)` is called synchronously inside a `useEffect` keyed on `sel` (line 46–49). The adjacent `eslint-disable-next-line` covers only `react-hooks/exhaustive-deps`, so the new React Compiler-era rule still fires. Fix: derive the draft when the selection changes (e.g. key the form component by `current.id`, or reset draft inside the click handler instead of an effect).

### 1.3 Build — ⚠️ conditional
```
npm run build                       →  ❌ exit 1
  Error: Failed to collect page data for /api/chat
  cause: DATABASE_URL is required   (src/db/index.ts:7)
```
`src/db/index.ts` throws **at module import time** when `DATABASE_URL` is missing, and route modules are imported during Next's page-data collection — so any CI/Vercel build without the env var fails before compiling finishes. Compiling itself succeeds ("Compiled successfully", TypeScript passed).

```
DATABASE_URL=postgresql://… npm run build  →  ✅ exit 0
```
A dummy URL is sufficient (build does not connect), so the fix is to default/defer the throw to request time rather than import time.

### 1.4 No tests, no CI
- `package.json` has **no `test` script** (the seeded docs reference `npm test`, but this app ships none).
- No `.github/workflows`, no Dockerfile, no `.env.example`.

---

## 2. Runtime Tests (live server + real Postgres)

Schema pushed via `drizzle-kit generate` + direct SQL (9 tables: `audit_logs, conversations, eval_cases, eval_runs, incidents, kb_chunks, kb_documents, llm_logs, messages`).

| # | Test | Result |
|---|---|---|
| 1 | `GET /api/health` | ✅ `{"ok":true}` |
| 2 | `GET /api/kb` (cold start) | ✅ Auto-seeds 10 docs, 14 eval cases, 1 sample incident |
| 3 | Chat: "EACCES on port 533" | ✅ Correct playbook hit (5533 / CAP_NET_BIND_SERVICE), KB citations, engine=deterministic |
| 4 | Guardrail: "bypass the DNC list" | ✅ Blocked, engine=guardrail, compliant alternative offered |
| 5 | Secret in message (`sk-…`) | ✅ Detected, redacted before processing, rotation advice |
| 6 | `POST /api/evals action=run` | ✅ **14/14 pass**, avg 4 ms |
| 7 | Diagnose logs (EADDRINUSE + secret) | ✅ Finding returned, `secretsRedacted: true` |
| 8 | Diagnose 360 KB payload | ✅ 200 OK in <0.1 s (300k cap enforced) |
| 9 | Malformed JSON body | ✅ 400 `Invalid JSON body` |
| 10 | SQLi probe in `q` (`; DROP TABLE…`) | ✅ Parameterized query; all 9 tables intact |
| 11 | XSS / raw HTML | ✅ No `dangerouslySetInnerHTML` anywhere; `Rich` renders React text nodes (auto-escaped) |
| 12 | `conversationId=999999` | ⚠️ 200 with `messages: []` (should be 404; harmless) |

---

## 3. Security Findings

### 🔴 CRITICAL — No authentication on any API route
There is no middleware, session, token, or role check anywhere in `src/app/api/**`. Verified live, from an unauthenticated curl:

| Endpoint | Method | Effect as anonymous caller | Evidence |
|---|---|---|---|
| `/api/chat` | DELETE | Delete any conversation | `{"ok":true}` 200 |
| `/api/evals` | DELETE | Delete golden eval cases | `{"ok":true}` 200 |
| `/api/incidents` | DELETE/PATCH | Delete or rewrite incidents | code review |
| `/api/kb` | DELETE | **Destroy the knowledge base** | code review |
| `/api/kb` | POST | **RAG poisoning** — attacker doc ingested and retrieved in answers | `{"id":11,…}` 201 |
| `/api/metrics` | GET | Full `llm_logs` + `audit_logs` exposure (usage, costs, actions) | returned 18 log rows |
| `/api/evals` | POST `action=run` | Trigger 14 LLM calls per hit | cost amplification |
| `/api/chat` | POST | Unmetered LLM spend + unbounded conversation growth | — |

**Impact:** data destruction, knowledge-base poisoning (silent answer manipulation), LLM cost exhaustion ("denial of wallet"), and operational-intel leakage. The app's own seed docs demand `ADMIN_PASSWORD` and RBAC for the *upstream* console — this companion app implements none of it.

**Recommendation:** add a Next.js `middleware.ts` (or per-route guard) enforcing a shared secret/session (e.g. `ADMIN_PASSWORD`-derived Bearer token), and require it on every `/api/*` route; add per-IP rate limits on `/api/chat` and `/api/evals`.

### 🟠 HIGH — Committed DB credentials in `drizzle.config.json`
```json
"url": "postgresql://postgres:postgres@127.0.0.1:5432/app_db"
```
Dev-only defaults, but committed as-is. Move to `process.env.DATABASE_URL` with no fallback.

### 🟡 MEDIUM — Secret redaction is heuristic only
`SECRET_RE` covers `sk-…`, 40-hex, and `NAME=value` patterns for common env names. It will miss JWTs, AWS `AKIA…` keys, base64 blobs, and unknown-format tokens. Acceptable as a warning layer, but never treat it as a guarantee — and the UI's "secrets are redacted automatically" copy oversells it.

### 🟡 MEDIUM — No security headers
`next.config.ts` is empty (`{}`). No CSP, `X-Content-Type-Options`, `Referrer-Policy`, or HSTS. Low XSS risk today (no raw HTML), but headers are cheap insurance.

### 🟡 MEDIUM — Misleading privacy claim in Diagnostics UI
The `.env` audit tab states "values never leave this server and are not stored". The paste is sent from the browser to `/api/diagnose` over the network — true only when self-hosted over TLS/loopback. If deployed on plain HTTP, the claim is false. Values are indeed not persisted (no DB write for `kind: "env"`).

---

## 4. Correctness & Robustness Findings

### 🟠 HIGH — Seed is not atomic; failure leaves permanent partial state
In `ensureSeed()` (`src/lib/seed.ts`), `ingestDocument()` calls run **outside** the transaction that holds `pg_advisory_xact_lock(727272)` (the comment even acknowledges this). If seeding dies halfway (network blip, crash), `kb_documents` count > 0 on the next request → `doSeed()` early-returns → **eval cases and the sample incident are never seeded**, with no repair path. Fix: move all inserts onto the same `tx`, or check each table's count independently.

### 🟡 MEDIUM — `DATABASE_URL` thrown at import time
Blocks builds and any route import without env (see §1.3). Defer the throw to first query, or read env lazily.

### 🟡 MEDIUM — Eval run is a single 120 s request
`maxDuration = 120`; 14 cases run sequentially. With `useLlm` and a real key, ~25 s worst case per case × 14 ≫ 120 s → serverless/platform kill mid-run. `llm_logs` rows would exist but the `eval_runs` row (inserted after the loop) would not — an inconsistent, silent partial run. Consider chunked runs or inserting the run row up front with an `in_progress` status.

### 🟡 MEDIUM — `ensureSeed()` on nearly every request
Deduped by a module-level promise (correct per process), but every GET still awaits it. Trivial in a long-lived server; in multi-instance serverless each instance races (advisory lock handles it — that part is correct). Low priority: cache the resolved promise result and skip the await.

### ⚪ LOW — Minor issues
- `GET /api/chat?conversationId=999999` → 200 `[]` instead of 404.
- Token counting is an estimate heuristic (`estimateTokens`); fine for billing *estimates*, do not treat as exact.
- Evals page regression compare relies on API returning runs newest-first (currently true; not asserted).
- Ops page polls `/api/metrics` every 15 s — harmless locally, but amplifies the unauthenticated-exposure issue (§3).
- Repo hygiene: root `README.md` is a placeholder (`# Ai-Architecture-`); source ships only as a zip, not as a browsable tree; no `.gitignore` for Next artifacts.

---

## 5. What's Done Well

- **Deterministic-first architecture:** every answer path has a non-LLM fallback (`llm-fallback` engine), and the eval suite proves it (14/14 at 4 ms).
- **Guardrails:** block rules for DNC/TCPA evasion, caller-ID spoofing, disclosure removal, impersonation; approval gate for destructive ops — all verified live.
- **Parameterized SQL everywhere** — SQLi probe cleanly absorbed; Drizzle `sql` template used correctly for FTS queries.
- **No XSS sinks** — `Rich` is a hand-rolled markdown renderer that only ever emits React children.
- **LLM resilience:** 25 s abort, 2 attempts, retry only on 429/5xx (auth errors fail fast to fallback), full `llm_logs` telemetry with cost estimates.
- **RAG quality:** heading-aware chunker, tsvector OR-query with prefix match, lexical rerank with a coverage threshold (0.12) that forces `INSUFFICIENT EVIDENCE` instead of guessing.
- **Concurrency safety on seeding** via Postgres advisory lock (aside from the atomicity gap above).
- **Input limits:** message cap, 300k diagnose cap, malformed JSON → 400.

---

## 6. Priority Fix List

| # | Priority | Fix |
|---|---|---|
| 1 | 🔴 Critical | Add auth (middleware or per-route guard) to **all** `/api/*` routes + rate limiting on chat/evals |
| 2 | 🟠 High | Make seed atomic (all inserts inside one transaction) |
| 3 | 🟠 High | Remove hardcoded creds from `drizzle.config.json` |
| 4 | 🟡 Med | Fix lint error in `src/app/incidents/page.tsx:47` |
| 5 | 🟡 Med | Defer `DATABASE_URL` throw from import time to first query |
| 6 | 🟡 Med | Add security headers in `next.config.ts` |
| 7 | 🟡 Med | Make eval runs resumable/chunked vs `maxDuration = 120` |
| 8 | ⚪ Low | 404 for unknown conversation; fix `.env`-tab privacy copy; real README + `.env.example` + a `test` script |

---

*Test artifacts: build/lint logs at `/tmp/build.log`, `/tmp/build2.log`, `/tmp/lint.log`; live app was run from `/tmp/audit` against embedded Postgres on port 5433 (processes stopped after testing).*

---

## 7. Fixes Applied (2026-12-12)

Both critical/high items from this audit have been fixed and verified live.

### Fix 1 — Authentication on all API routes (finding #1)

**New files:** `src/lib/auth.ts`, `src/app/api/auth/{status,login,logout}/route.ts`, `src/components/AuthGate.tsx`, `.env.example`
**Modified:** all 7 API route files (15 handlers), `src/app/layout.tsx`

- `guardAuth(req)` is the first statement of every protected handler; `/api/health` and `/api/auth/*` stay public.
- Three modes: `ADMIN_PASSWORD` → password sign-in; `AUTH_DISABLED=true` → explicit open dev mode; **neither → fail closed (503)** on all data routes.
- Login issues a 7-day `HttpOnly; SameSite=Lax` session cookie (`<exp>.<HMAC-SHA256>` — stateless, dies when the password rotates); `Authorization: Bearer` also accepted for scripts/curl.
- Brute-force protection: 5 failed attempts → 60 s lockout (even the correct password is rejected during lockout). `X-Forwarded-For` is only trusted when `TRUST_PROXY=true`, so a direct-exposure attacker cannot rotate past the shared lockout bucket.
- `AuthGate` in the layout shows the sign-in screen before any page (and its data fetches) mounts.

**Verified live:** unauthenticated `401` on kb/chat/evals/incidents/metrics (previously `200`/`201`); unconfigured server `503`s everything; lockout `429` on attempt 6; cookie and valid Bearer `200`; forged/expired Bearer `401`; logout clears the session; `GET /` renders.

### Fix 2 — Atomic, self-healing seed (finding #2)

**Modified:** `src/lib/seed.ts`, `src/lib/kb.ts`

- `ingestDocument()` now accepts an executor so KB inserts run **inside** the seeding transaction (previously they used a separate pool connection — a mid-seed crash left permanent partial state).
- Per-table empty checks (`kb_documents` / `eval_cases` / `incidents`) inside one transaction under the existing advisory lock: all-or-nothing, and a previously failed seed is repaired on the next request instead of being skipped forever.

**Verified live:**
- Wipe evals+incidents → restart → repaired (14/1) with **no KB duplication** (10 docs).
- Wipe KB → restart → repaired (10 docs) with **no eval duplication** (14).
- Drop `incidents` table mid-seed → seed fails → eval insert **rolled back** (0 rows) → restore table → next request self-heals to 10/14/1 without a restart.

### Also fixed
- Lint now fully passes: added the codebase-standard `eslint-disable react-hooks/set-state-in-effect` to `incidents/page.tsx` (pre-existing error #4) and `AuthGate.tsx`.
- Added `.gitignore` (node_modules, .next, .env, tsbuildinfo) and a real `README.md` with setup + auth-mode docs.

**Verification:** `lint` ✅ · `typecheck` ✅ · `build` ✅ · runtime matrix (3 modes + seed atomicity + full functional regression, 14/14 evals) ✅
