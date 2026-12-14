# Ai-Architecture-

**Atlas — Engineering Copilot for the Voice Agent Console / VICIdial bridge.**

Deterministic-first troubleshooting assistant: playbook matching + Postgres full-text RAG,
compliance guardrails, incident tracking, evals, and LLMOps telemetry. LLM optional —
a deterministic engine answers without any API key.

Originally shipped as `comprehensive-ai-software-architect.zip`; the source tree in this
repository is the audited and patched version (see `AUDIT.md`).

## Deployment

One command on any Linux host (app + PostgreSQL, published on **port 533**):

```bash
docker compose up -d --build
```

Full runbook — including the target `http://54.79.152.235:533`, firewall/security-group
steps, backups and troubleshooting — see **[DEPLOY.md](DEPLOY.md)**.

## Quick start

```bash
npm install
cp .env.example .env         # set DATABASE_URL and ADMIN_PASSWORD
npx drizzle-kit generate     # creates drizzle/0000_init.sql (already included)
# apply drizzle/0000_init.sql to your database (or use drizzle-kit push)
npm run build
npm start
```

## Authentication (added after security audit)

Pick one mode in `.env`:

| Mode | Env | Behavior |
|---|---|---|
| **Password** (recommended) | `ADMIN_PASSWORD=<15+ chars>` | Login form / `POST /api/auth/login`; 7-day HttpOnly session cookie or `Authorization: Bearer` token; 5 failed attempts → 60 s lockout |
| **Open** (local dev only) | `AUTH_DISABLED=true` | No authentication — never on a shared host |
| **Unconfigured** (default) | neither | All data routes **fail closed** with 503 until you set one of the above |

Public routes: `/api/health`, `/api/auth/status`, `/api/auth/login`, `/api/auth/logout`.
Everything else under `/api/*` requires a session. Set `TRUST_PROXY=true` only when a
trusted reverse proxy overwrites `X-Forwarded-For` (enables per-client login rate limits).

## Scripts

```bash
npm run dev        # development server
npm run build      # production build (works with or without DATABASE_URL)
npm run start      # production server
npm run lint       # eslint
npm run typecheck  # tsc --noEmit
npm test           # vitest unit tests (51 tests)
```

CI runs lint + typecheck + test + build on every push/PR (`.github/workflows/ci.yml`).

## Known limitations (documented, by design)

- **Single shared password** — no per-user accounts or RBAC; `audit_logs` records actions but not *who*. Add real identity before team use.
- **Login lockout is one shared bucket** unless `TRUST_PROXY=true` (per-client), and it is in-memory (per process). Behind a proxy, set `TRUST_PROXY=true` only when the proxy *overwrites* `X-Forwarded-For`.
- **Session cookie gets `Secure` automatically on HTTPS** (`x-forwarded-proto: https`); plain-HTTP LAN deployments run without it by design.
- **Secret redaction is heuristic** (`sk-…`, AWS `AKIA…`, JWTs, 40-hex, `NAME=value`) — a warning layer, not a guarantee. Rotate anything that ever looked like a secret.
- **Log retention is opt-in** via `LOG_RETENTION_ROWS` (rows kept in `llm_logs`/`audit_logs`); unset = keep forever.
- **Seeding re-populates a table you have emptied** (by design: per-table empty checks make crashed seeds self-healing).
