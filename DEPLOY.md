# Deploying Atlas → `http://54.79.152.235:533`

Two paths. **Path A (Docker, recommended)** is self-contained: app + PostgreSQL in one `docker compose` stack.
**Path B (bare metal + systemd)** runs directly on the host and binds port 533 via `CAP_NET_BIND_SERVICE`.

The chat page already opens in **Troubleshooter** mode by default — the deployed instance works as a trouble shooter out of the box.

---

## Path A — Docker Compose (recommended)

### 0. One-time server prep (the server, not your laptop)

```bash
# Ubuntu/Debian — install Docker if missing
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker

# Make sure port 533 is free (the upstream Voice Agent Console also wants 533!)
ss -ltnp | grep :533 || echo "533 is free"
```

**Firewall / cloud security group:** allow inbound **TCP 533** from your IP
(AWS: instance → Security Group → Inbound rules → Type "Custom TCP", Port `533`).
PostgreSQL is **never** exposed — it stays on the internal Docker network.

### 1. Get the code and configure

```bash
git clone https://github.com/muneeb819/Ai-Architecture-.git
cd Ai-Architecture-

cat > .env <<EOF
ADMIN_PASSWORD=$(openssl rand -base64 24)
POSTGRES_PASSWORD=$(openssl rand -hex 16)
EOF
chmod 600 .env
```

> Use **hex** for `POSTGRES_PASSWORD` — it is embedded in a connection URL, and hex
> avoids `@`/`:` characters that would break it.

### 2. Build and start

```bash
docker compose up -d --build
```

First boot: PostgreSQL applies `drizzle/0000_init.sql` + `0001_indexes.sql` automatically,
and the app seeds 11 knowledge docs / 17 evals / 1 incident on its first request.

### 3. Verify

```bash
docker compose ps                      # both services healthy
curl -s http://localhost:533/api/health        # {"ok":true}
curl -s http://localhost:533/api/auth/status   # {"required":true,"configured":true,...}
```

Open **http://54.79.152.235:533** → sign in with the `ADMIN_PASSWORD` from your `.env`.

### 4. Day-2 operations

```bash
docker compose logs -f app             # tail logs
docker compose up -d --build           # deploy updates after git pull
docker compose down                    # stop (data persists in the pgdata volume)

# Backup the database
docker compose exec db pg_dump -U atlas atlas | gzip > atlas-$(date +%F).sql.gz

# Restore
gunzip -c atlas-2026-01-01.sql.gz | docker compose exec -T db psql -U atlas atlas
```

### Optional env (add to `.env`, then `docker compose up -d`)

| Var | Purpose |
|---|---|
| `LLM_API_KEY` | enables the LLM engine (deterministic engine works without it) |
| `LOG_RETENTION_ROWS=50000` | prune old llm/audit logs |
| `TRUST_PROXY=true` | per-client login rate limits (only behind a proxy that overwrites X-Forwarded-For) |
| `AUTH_DISABLED=true` | **never on a public server** — opens the API with no login |

---

## Path B — Bare metal + systemd (no Docker)

```bash
git clone https://github.com/muneeb819/Ai-Architecture-.git /opt/atlas
cd /opt/atlas && npm ci && npm run build

# .env exactly as in Path A step 1, then:
sudo useradd -r -s /usr/sbin/nologin atlas || true
sudo cp deploy/atlas.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now atlas

# PostgreSQL must exist locally:
#   createdb atlas && psql atlas < drizzle/0000_init.sql && psql atlas < drizzle/0001_indexes.sql
```

The unit runs as unprivileged user `atlas` with `AmbientCapabilities=CAP_NET_BIND_SERVICE`,
which is how a non-root process binds privileged port **533**.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| All API routes return **503** "authentication is not configured" | `ADMIN_PASSWORD` missing in `.env` → set it, `docker compose up -d` |
| Login page shows "Authentication not configured" | same as above |
| `Bind for 0.0.0.0:533 failed: port is already allocated` | something else owns 533 (`ss -ltnp \| grep :533`) — either stop it or change the left side of `"533:3000"` in `docker-compose.yml` |
| `curl` from your laptop times out | security group / firewall not allowing TCP 533 |
| Tables missing on first run | init SQL only runs on an **empty** volume: `docker compose down -v` (⚠ deletes data) or apply `drizzle/*.sql` manually |
| Seeded data partially missing after a crash | self-healing: just restart — the seed repairs per-table on the next request |
| Behind nginx/ALB and want per-client lockout | set `TRUST_PROXY=true` **only** if the proxy overwrites `X-Forwarded-For` |

## Security checklist for this address

- [ ] `ADMIN_PASSWORD` ≥ 15 chars, stored only in `.env` (chmod 600), never in git
- [ ] TCP 533 open only to your IP/office range in the security group
- [ ] PostgreSQL port not exposed anywhere
- [ ] HTTPS terminated in front (nginx/ALB) before real users — cookie gains `Secure` automatically when `x-forwarded-proto: https`
- [ ] `docker compose exec db pg_dump` backups on a schedule
