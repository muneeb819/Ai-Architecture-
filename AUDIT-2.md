# AUDIT-2 — Critical/Warning End-to-End Audit + Reverse-Engineering Quality Analysis

**Date:** 2026-12-13 · **Scope:** complete project at `61f9bad` (= `main` after PR #1)
**Method:** full read of every source file (3,538 LOC TS/TSX + configs) · static smell greps · `npm audit` (prod + dev) · `npm outdated` · Postgres `EXPLAIN` on all hot queries · index catalog · live runtime battery across **3 auth modes + LLM-failure mode**, concurrency, cascades, validation, redaction-at-rest
**Prior art:** `AUDIT.md` (audit-1) — its two top findings were fixed; this audit re-verifies them and goes deeper.

---

## 0. Verdict Scorecard

| Dimension | Score | Notes |
|---|---|---|
| Security posture | **A−** | Auth fix holds end-to-end; residual: missing headers, shared-password (no RBAC/actor), heuristic redaction |
| Correctness | **A−** | Validation consistent, cascades + atomic seed verified; 2 API-contract bugs found |
| Performance (current scale) | **A** | 20/20 parallel chats in 225 ms; evals 14/14 @ 4 ms |
| Performance (at scale) | **C** | **Zero secondary indexes**; inline `tsvector`; unbounded history/log growth |
| Maintainability | **B+** | Small, typed, consistent, zero TODOs; some duplication, mixed-concern module |
| Automated testing | **F** | **Zero tests, no CI** — the single biggest quality gap |
| Observability | **A−** | llm_logs + audit_logs + p95/cost; semantic drift + no retention |
| Ops readiness | **C** | No Dockerfile/CI; build coupled to `DATABASE_URL`; no security headers |

**Bottom line:** no **new critical** findings. The audit-1 critical (unauthenticated API) is genuinely fixed and verified under adversarial testing. The project's dominant risk has shifted from *security* to *engineering process* (no tests/CI) and *scale hardening* (indexes, retention).

---

## 1. Regression Status of Audit-1 Fixes — all ✅ PASS

| Fix | Re-verification this session |
|---|---|
| Auth on all routes | No-cookie → **401** (kb/chat/evals/incidents/metrics) · unconfigured mode → **503 fail-closed** · `AUTH_DISABLED=true` → open regression **14/14 evals** · lockout → **429 on attempt 6**, correct password also blocked · cookie + Bearer → **200** · forged/expired Bearer → **401** · logout clears cookie → **401** |
| Atomic seed | Wipe evals/incidents → repaired, no KB dupes · wipe KB → repaired, no eval dupes · drop table mid-seed → **eval insert rolled back** → self-heal without restart |
| Lint/typecheck/build | `lint` 0 errors · `tsc` clean · `next build` exit 0 |

---

## 2. CRITICAL Findings

**None new.** The only critical from audit-1 (unauthenticated API surface) is fixed. Re-tested adversarially this session: anonymous `DELETE`, KB poisoning, metrics exfiltration, eval-triggered spend — all denied.

---

## 3. HIGH Findings (new)

### H1 — Zero automated tests, zero CI
- `package.json` has **no `test` script**; no `*.test.*` files; no `.github/workflows`.
- This codebase is unusually *testable* (pure functions: `chunkMarkdown`, `tokenize`, `redactSecrets`, `guardMessage`, `analyzeText`, `auditEnv`, `composeDeterministic`) yet none are covered. The 14-case eval suite tests the *product*, not the *code* — it cannot catch a refactor regression in the chunker or guardrail regexes.
- **Impact:** every future change (including the auth/seed fixes) is only protected by manual testing. **Recommendation:** vitest unit suite over the pure functions + 1 API smoke test; wire `npm test` into a GitHub Actions workflow with lint+typecheck+build.

### H2 — Build hard-fails without `DATABASE_URL` *(carried over, unfixed)*
- `src/db/index.ts:7` throws at **module import**; `next build` page-data collection imports route modules → build dies before compiling finishes (verified audit-1: `Failed to collect page data for /api/chat`).
- CI/Vercel builds require the env var to exist even though the build never connects. **Fix:** lazy throw on first query (5-line change).

---

## 4. WARN Findings

### Carried over from audit-1 (not in scope of the two fixes)

| # | WARN | Evidence |
|---|---|---|
| W1 | **No security headers** — `next.config.ts` is `{}`; live response shows only `X-Powered-By: Next.js` (also an info-leak). No CSP/X-Content-Type-Options/X-Frame-Options/Referrer-Policy/HSTS | `curl -D -` this session |
| W2 | **Hardcoded DB credentials** in `drizzle.config.json` (`postgres:postgres@127.0.0.1:5432`) | file unchanged |
| W3 | **`.env` privacy copy is misleading** — UI claims "values never leave this server"; the paste is transmitted to `/api/diagnose` over the network | `diagnostics/page.tsx:144` |
| W4 | **Eval `maxDuration=120` vs sequential LLM cases** — live-LLM worst case (14 × up to 50 s of retries) ≫ 120 s → platform kill leaves `llm_logs` rows but no `eval_runs` row (silent partial run) | code + this session's 17 s dead-endpoint run |
| W5 | Redaction is heuristic only (`sk-…`, 40-hex, `NAME=value`) — misses JWTs/AWS keys/unknown formats | `playbooks.ts:415` |

### New — correctness / API contract

| # | WARN | Evidence |
|---|---|---|
| W6 | **Unknown eval `action` silently runs the full suite** — `POST /api/evals {"action":"totally-unknown"}` → **200 + suite executed** (only `"add"` is branched; everything else falls through to run) | live this session |
| W7 | **Eval run mislabels engine** — with `useLlm:true` against a dead endpoint, all 14 cases fell back (`llm-fallback`) yet the run row records `engine: "deterministic"` (`engineSeen` only upgrades on `"llm"`) | live this session |
| W8 | **`cost_usd` is always $0 by default** — `cost()` reads `LLM_PRICE_IN/OUT_PER_M` which default to 0, so Ops "cost" metrics are decorative until configured | `agent.ts:139` |
| W9 | Unbounded conversation history — every chat `POST` loads **all** messages of the conversation (no LIMIT); only the LLM prompt slices (`-6`). A long-lived session degrades linearly | `chat/route.ts:36` |
| W10 | Unbounded log growth — `llm_logs` + `audit_logs` have **no retention/pruning**; every diagnose/chat/eval appends forever; `metrics` does full-table aggregates each call | schema + metrics route |

### New — security hardening (lower severity post-fix)

| # | WARN | Evidence |
|---|---|---|
| W11 | **Login lockout is a shared bucket** (default `TRUST_PROXY` off → all callers = `"unknown"`): any caller can keep the login locked out for 60 s windows (login-DoS), and the limiter is **in-memory** → bypassed across multiple instances/workers | `auth.ts` design + live lockout tests |
| W12 | **Indirect prompt injection surface** — KB chunk content is interpolated verbatim into the LLM *system* prompt (`CONTEXT:`). A poisoned doc could steer answers. Mitigated today by auth-gated KB writes; not by anything structural | `agent.ts:106` |
| W13 | **No actor identity in `audit_logs`** — single shared password means the audit trail records *what* but never *who*; rotation of `ADMIN_PASSWORD` invalidates sessions (good) but there is no per-user attribution ever | schema |
| W14 | Session cookie lacks `Secure` on plain-HTTP deployments (deliberate for LAN dev; must be behind TLS in production) | `auth.ts sessionCookie` |

### New — performance / scale

| # | WARN | Evidence |
|---|---|---|
| W15 | **Zero secondary indexes.** Catalog shows only 9 PKs. `EXPLAIN`: `messages(conversation_id)` → **Seq Scan**; `kb_chunks(document_id)` → **Seq Scan** (also slows FK cascades); `llm_logs/audit_logs` sorts rely on PK only | `pg_indexes` + `EXPLAIN` this session |
| W16 | **KB search cannot use an index** — `to_tsvector(...)` is computed inline per row (no generated column, no GIN index) → full scan of `kb_chunks` on every retrieval; fine at 46 chunks, O(n) forever | `EXPLAIN` this session |
| W17 | Connection pool is `pg` default (**max 10**) with no tuning; 20 parallel chats passed in 225 ms, but an eval run + concurrent traffic can queue (no pool metrics exposed) | `db/index.ts` |

### New — dependencies / supply chain

| # | WARN | Evidence |
|---|---|---|
| W18 | **4 moderate vulns in dev-only `drizzle-kit`** (via `@esbuild-kit/esm-loader`); production deps: **0 vulnerabilities** | `npm audit` |
| W19 | Key deps one release behind: `next 16.4.6 → 16.5.1`, `drizzle-orm 0.45.2 → 0.45.4`, `eslint-config-next → 16.5.1` | `npm outdated` |

### Info (quality hygiene)

- **I1** Dead export: `kbCount()` in `seed.ts` — referenced nowhere.
- **I2** Duplication: `sevColor` map duplicated in `diagnostics` + `incidents` pages; the `fetch → res.ok → setState` loader pattern repeated 7× with no shared hook (`useApi`).
- **I3** `playbooks.ts` (435 lines) mixes five concerns: playbook data, log analyzer, env auditor, guardrails, redaction — the natural seam for a split if this grows.
- **I4** Two `as unknown as` casts on raw `db.execute` rows (`kb.ts`, `seed.ts`) — the only type-safety escapes; raw-SQL result shapes are unchecked.
- **I5** `kind: "diagnose"` rows are written into `llm_logs` even though no LLM is involved — the table doubles as an activity log, skewing "LLM usage" semantics (byKind does surface it, but the name lies).
- **I6** 8 `catch {}` swallows — all currently intentional (audit/logCall must never break requests); worth a lint rule if more accumulate.
- **I7** No Dockerfile despite the upstream runbook referencing Docker; no `.env.example`-driven deploy path in CI.
- **I8** Seeding re-populates a table the operator has *deliberately emptied* (by design of the per-table empty check) — acceptable tradeoff, documented behavior.

---

## 5. Reverse-Engineering: Reconstructed Architecture

```
┌────────────────────────── Browser (client components) ──────────────────────────┐
│ Nav · AuthGate(status→login) · Chat · Diagnostics · Incidents · Knowledge ·     │
│ Evals · Ops(15s poll)          Rich = tiny safe markdown renderer (no HTML)     │
└──────────────────────────────────┬──────────────────────────────────────────────┘
                    cookie/Bearer ▼  (guardAuth = first line of every handler)
┌──────────────────────── API layer — 19 handlers, all force-dynamic ─────────────┐
│ public: health · auth/status · auth/login (rate-limited) · auth/logout          │
│ protected (15): chat GET/POST/DELETE · diagnose POST · evals GET/POST/DELETE ·  │
│                 incidents GET/POST/PATCH/DELETE · kb GET/POST/DELETE · metrics  │
└──────────────────────────────────┬──────────────────────────────────────────────┘
                                   ▼
┌──────────────────────── Domain (src/lib) ───────────────────────────────────────┐
│ agent.answer(): redact → guard(block/approve) → analyzeText + searchKb          │
│        → composeDeterministic ──┬── (no LLM) ──────► deterministic answer        │
│                                 └── (LLM configured) callLlm: 25s abort,        │
│                                     2 attempts, retry 429/5xx only,             │
│                                     else ► llm-fallback (deterministic text)     │
│ playbooks: 18 playbooks + env audit + BLOCK/APPROVAL rules + SECRET_RE          │
│ kb: heading chunker(900) · FTS OR-query + prefix · lexical rerank (≥0.12)       │
│ roles: 8 specialists (system prompt + checklist + starters)                     │
│ seed: advisory-lock, per-table, ONE transaction (atomic + self-healing)         │
│ auth: ADMIN_PASSWORD → HMAC session (7d) · lockout 5/60s · fail-closed default  │
└──────────────────────────────────┬──────────────────────────────────────────────┘
                                   ▼
        drizzle-orm → pg Pool → PostgreSQL 9 tables (PKs only)
        kb_documents1:N kb_chunks(cascade) · conversations1:N messages(cascade)
        incidents · eval_cases · eval_runs · llm_logs · audit_logs
        Postgres FTS = retrieval engine (no vector store, no Redis, no queue)
```

**Design character (reverse-engineered intent):** a *deterministic-first* copilot — the LLM is an optional explanation layer over a rule engine, never the source of truth; guardrails run **before** any engine; every answer carries engine/confidence/citations/latency; everything is logged. The seed docs, roles, and playbooks all encode the upstream console's failure boundaries (browser → console API → Deepgram → bridge → PBX).

---

## 6. Quality Analysis — strengths vs weaknesses

### Strengths (verified, not assumed)
1. **Defense in depth on content:** secret redaction → guardrails (block/approve) → grounding threshold → approval messaging → audit logging. Verified at every layer this session, *including at rest* (`[REDACTED]` in the DB, raw key never stored).
2. **Consistent API validation:** every body passes `readJson` + `str(…, cap)` + allowlists (`SEV`, `STATUS`, `ROLES`); invalid enum input silently defaults instead of crashing (live-verified: `status:"hacked"` ignored).
3. **Reliable failure semantics:** LLM death → deterministic fallback in 1.5 s with `llm-fallback` + `ok:false` logged; DB log failures never break requests (8 deliberate swallows); malformed JSON → 400; unknown conversation → new session, no crash.
4. **Data integrity:** FK cascades on both relationships (live-verified: conversation→messages, doc→chunks leave zero orphans); seed is transactional with cross-instance advisory lock.
5. **Compact & readable:** 3,538 LOC, zero `any`, zero `@ts-ignore`, zero TODO/FIXME, no leftover `console.log`, strict TS passing.
6. **Honest AI ergonomics:** "INSUFFICIENT EVIDENCE" path, confidence labels, citations, cost/token telemetry, p95 latency — rare for a project this size.

### Weaknesses (ranked)
1. **No tests / no CI (H1)** — everything above was verified *by this audit manually*; nothing protects it tomorrow.
2. **Scale blind spots (W15–W17)** — zero secondary indexes, inline tsvector, unbounded history and log growth: correct today, O(n) forever.
3. **API contract bugs (W6, W7)** — unknown eval action runs the suite; fallback runs mislabeled — both undermine trust in the very eval/metrics systems that sell the product's reliability.
4. **Identity is binary (W13)** — one shared password: no RBAC, no actor in audit logs. Fine for a solo internal tool; disqualifying for a team console.
5. **Duplication & mixed concerns (I2, I3)** — repeated loader boilerplate and a five-concern `playbooks.ts`; harmless now, the classic seed of drift.
6. **Ops gaps (W1, H2, I7)** — no headers, build-env coupling, no container/CI story.

---

## 7. Test Evidence Appendix (this session, live)

| # | Test | Result |
|---|---|---|
| 1 | Anonymous kb/chat/evals/incidents/metrics | **401** everywhere · health **200** |
| 2 | Unconfigured mode (no password) | **503 fail-closed** + status hint |
| 3 | Lockout: 5 wrong → 6th + correct during lock | **429 / 429** |
| 4 | Login → cookie; kb/chat with cookie | **200**; forged/expired Bearer **401** |
| 5 | Logout → jar cleared → kb | **401** |
| 6 | Secret in chat → DB row content | `my api key is [REDACTED]` — raw key **absent** |
| 7 | `conversationId=999999` | new conversation created, no crash |
| 8 | Approval path (`rm -rf …`) | deterministic + *"Human approval required"* |
| 9 | Conversation cascade delete | 0 orphaned messages |
| 10 | KB doc cascade delete | 0 orphaned chunks |
| 11 | PATCH `status:"hacked"`, `severity:"weird"` | both ignored; note appended to timeline |
| 12 | 20 parallel chat POSTs | **20/20 → 200 in 225 ms** |
| 13 | LLM chat vs dead endpoint | `llm-fallback` in **1.5 s**, `ok:false` logged, answer intact |
| 14 | Evals `useLlm:true` vs dead endpoint | 14/14 pass in 17 s; run mislabeled `deterministic` (W7) |
| 15 | `POST /api/evals {"action":"unknown"}` | **200 — suite ran** (W6) |
| 16 | `npm audit --omit=dev` | **0 vulnerabilities** (4 moderate dev-only) |
| 17 | `EXPLAIN` × 3 hot queries | all **Seq Scan** (W15/W16) |
| 18 | Seed regression (both wipe modes + mid-seed failure) | rollback + self-heal, no dupes |

---

## 8. Recommended Priority

| P | Item | Effort |
|---|---|---|
| 1 | **H1** Unit tests for pure functions + CI workflow (lint/typecheck/build/test) | M |
| 2 | **W15/W16** Indexes: `messages(conversation_id)`, `kb_chunks(document_id)` + GIN via generated `tsvector` column | S |
| 3 | **W6/W7** Eval action allowlist + record `llm-fallback` in run engine | S |
| 4 | **W1/H1** Security headers in `next.config.ts` (and drop `X-Powered-By`) | S |
| 5 | **H2/W2** Lazy `DATABASE_URL` throw; env-driven `drizzle.config.json` | S |
| 6 | **W10** Retention job for `llm_logs`/`audit_logs`; **W9** `limit` history loads | S |
| 7 | **W8/W4** Default price table for cost metrics; chunked eval runs | M |
| 8 | **W11–W14** Document lockout/proxy/TLS expectations; per-user identity when the tool grows | M |

*Reproduce: `npm run lint && npm run typecheck && npm run build`, then the §7 battery against `next start` with embedded PostgreSQL.*

---

## 9. Remediation Log (same day — this pass)

| Finding | Status | Verification |
|---|---|---|
| **H1** zero tests / no CI | ✅ **FIXED** | 51 vitest unit tests (auth/playbooks/kb/roles/seed) + `.github/workflows/ci.yml` (lint→typecheck→test→build, deliberately without `DATABASE_URL`) |
| **H2** build needs `DATABASE_URL` | ✅ **FIXED** | `db/index.ts` lazy Proxy — validated on first *use*, not import; `npm run build` passes **with and without** the env var |
| **W1** no security headers | ✅ **FIXED** | `poweredByHeader:false` + nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, HSTS, production CSP — verified in live response headers |
| **W2** hardcoded drizzle creds | ✅ **FIXED** | `drizzle.config.ts` reads `DATABASE_URL` (password-less local fallback only) |
| **W3** misleading `.env` copy | ✅ **FIXED** | placeholder now says "analysed on the server, never persisted" |
| **W5** redaction gaps | ✅ **FIXED** | JWT + AWS `AKIA…` patterns added; covered by unit tests |
| **W6** unknown eval action runs suite | ✅ **FIXED** | allowlist (`run`/`add`); live: `{"action":"unknown"}` → **400** |
| **W7** fallback runs mislabeled | ✅ **FIXED** | run engine now records `llm-fallback`; live: 14/14 with dead endpoint → `engine=llm-fallback` |
| **W8** cost always $0 | ✅ **FIXED** | built-in price table (gpt-4o-mini/4o/4.1) with env overrides |
| **W9** unbounded history | ✅ **FIXED** | conversation GET capped at newest 500 (ascending), POST context at newest 100 |
| **W10** unbounded logs | ✅ **FIXED (opt-in)** | `LOG_RETENTION_ROWS`; live: metrics pruned both logs to exactly 5, newest ids kept |
| **W12** prompt-injection surface | ✅ **HARDENED** | system prompt now states CONTEXT/DIAGNOSTICS are untrusted *data*, never instructions |
| **W15/W16** no indexes | ✅ **FIXED** | migration `drizzle/0001_indexes.sql`: FK btree ×2 + GIN expression index; **EXPLAIN confirms FTS uses the GIN index** (FK indexes available — planner prefers seq at 46/52 rows, expected) |
| **I1** dead `kbCount` | ✅ removed | |
| **I2** `sevColor` duplication | ✅ fixed | shared `src/lib/severity.ts` |
| **I3–I8** (mixed concerns, casts, `llm_logs` semantics, swallows, Dockerfile, seed-empty tradeoff) | ⏸ documented | README "Known limitations"; I3/I4 are refactor-scale, deferred deliberately |
| **W4** eval `maxDuration` vs live LLM | ⏸ documented | chunked eval runs = feature work; failure mode is now visible (engine label correct) |
| **W11/W13/W14** lockout DoS / no actor / Secure-cookie | ⏸ documented | README "Known limitations" — architectural tradeoffs, not bugs |
| **W17/W18/W19** pool tuning / dev vulns / version drift | ⏸ noted | prod `npm audit` = 0; `drizzle-kit` dev-vulns are dev-only; dep bumps deferred (0 CVEs) |

**Post-remediation gate:** `lint` 0 · `typecheck` 0 · `test` 51/51 · `build` 0 (with *and* without `DATABASE_URL`) · live battery A1–A9 + B1–B2 all pass.
