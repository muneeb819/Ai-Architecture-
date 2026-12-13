export type Severity = "low" | "medium" | "high" | "critical";

export type Playbook = {
  id: string;
  title: string;
  component: string;
  severity: Severity;
  patterns: RegExp[];
  cause: string;
  fix: string[];
  verify: string[];
};

export const PLAYBOOKS: Playbook[] = [
  {
    id: "eacces-533",
    title: "Cannot bind privileged port 533 (EACCES)",
    component: "console",
    severity: "medium",
    patterns: [/EACCES/i, /permission denied.*(533|bind)/i, /port\s*533\b.*(denied|privileged)/i],
    cause:
      "A non-root Linux process cannot bind the privileged default port 533. The console automatically falls back to 5533 and logs why.",
    fix: [
      "Use the fallback URL http://127.0.0.1:5533, or set PORT explicitly.",
      "To keep 533 as non-root, grant CAP_NET_BIND_SERVICE (systemd: AmbientCapabilities=CAP_NET_BIND_SERVICE) or put nginx on 533 and keep Node on 127.0.0.1:534.",
      "In Docker use the unprivileged port 8080 inside the container: -p 533:8080.",
    ],
    verify: ["curl -I http://127.0.0.1:5533 (or your chosen port) returns HTTP 200/302."],
  },
  {
    id: "eaddrinuse",
    title: "Port already in use (EADDRINUSE)",
    component: "console / bridge",
    severity: "high",
    patterns: [/EADDRINUSE/i, /address already in use/i],
    cause:
      "Another process already occupies the HTTP, AudioSocket (TCP 9092) or SIP (UDP 5062) port. The console deliberately fails startup instead of silently hopping to another port, so the dialplan and the listener never drift apart.",
    fix: [
      "Find the owner: ss -ltnp | grep -E ':(533|534|9092)' and ss -lunp | grep 5062.",
      "Stop the stale instance (systemctl status voice-agent-bridge, docker ps) or change the port in the console and align the VICIdial dialplan.",
      "BRIDGE_SIP_PORT overrides the saved SIP port; keep the generated dialplan consistent.",
    ],
    verify: ["Restart the service and confirm the listeners with ss -ltnup."],
  },
  {
    id: "node-version",
    title: "Unsupported Node.js version",
    component: "runtime",
    severity: "high",
    patterns: [/node:sqlite/i, /ERR_UNKNOWN_BUILTIN_MODULE/i, /requires node/i, /engine.*node/i],
    cause: "The console needs Node 22.5+ (built-in node:sqlite for the WAL persistence layer).",
    fix: [
      "Check node -v. Install Node 22.5+ (nvm install 22, NodeSource, or use the Docker image).",
      "Re-run npm install and npm run build under the new Node.",
    ],
    verify: ["node -v prints v22.5.0 or newer; npm start boots without ERR_UNKNOWN_BUILTIN_MODULE."],
  },
  {
    id: "auth-401",
    title: "Login / 401 / 403 unauthorized",
    component: "auth",
    severity: "medium",
    patterns: [/\b401\b/, /unauthori[sz]ed/i, /invalid (credentials|password|session)/i, /session expired/i, /forbidden/i],
    cause:
      "Missing/incorrect ADMIN_PASSWORD or account, expired or revoked session, a role without permission (viewer is read-only; secrets, reset and hangup need owner/admin), or Secure cookies dropped because TRUST_PROXY is wrong behind TLS.",
    fix: [
      "Confirm ADMIN_PASSWORD in .env (15+ characters for new passwords) or sign in with an account.",
      "Check the account role and active flag under Account/users; sessions are revoked when an account is disabled or demoted.",
      "Behind a reverse proxy set TRUST_PROXY to the proxy address/CIDR so Secure cookies and same-origin checks work.",
    ],
    verify: ["Sign in again; GET /api/health works and a privileged route returns 200 for an owner/admin."],
  },
  {
    id: "ws-origin",
    title: "WebSocket upgrade rejected (origin / proxy)",
    component: "console / proxy",
    severity: "high",
    patterns: [/websocket.*(reject|fail|close|403|400|1006)/i, /origin.*(mismatch|not allowed|forbidden)/i, /\/ws\/simulator/i, /upgrade.*(fail|reject|missing)/i],
    cause:
      "Browser API calls and WebSocket upgrades carrying an Origin must be same-origin. Behind TLS termination the console needs TRUST_PROXY to compute the right host/scheme, and the proxy must forward the Upgrade headers.",
    fix: [
      "nginx: proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection \"upgrade\"; proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto $scheme; proxy_read_timeout 3600s.",
      "Set TRUST_PROXY only to the trusted proxy IP/CIDR that overwrites forwarded headers.",
      "Do not open wildcard CORS; use a same-origin reverse proxy instead.",
    ],
    verify: ["Open Live Bot in the browser: status reaches connected after Deepgram accepts the settings."],
  },
  {
    id: "deepgram-auth",
    title: "Deepgram key missing or rejected",
    component: "provider",
    severity: "high",
    patterns: [/deepgram.*(401|403|unauthori|invalid|rejected)/i, /DEEPGRAM_API_KEY.*(missing|not set|empty|undefined|required|invalid)/i, /INVALID_AUTH/i],
    cause: "DEEPGRAM_API_KEY is empty, wrong, revoked, has no Voice Agent access, or was not loaded after editing .env.",
    fix: [
      "Set the key under API Keys in the console (server-side) or in .env, then restart the service.",
      "Use the provider verification button; it needs an owner/admin account.",
      "Rotate the key if it was ever pasted into chat, logs or git.",
    ],
    verify: ["Verification succeeds and Live Bot reaches connected."],
  },
  {
    id: "deepgram-settings",
    title: "Voice Agent settings rejected / never applied",
    component: "provider",
    severity: "medium",
    patterns: [/settings.*(reject|invalid|error|not applied)/i, /SettingsApplied/i, /invalid.*(voice|model|listen|think|speak)/i],
    cause:
      "The generated Deepgram Settings failed validation: an unsupported STT/LLM/TTS model, a voice that does not match the model family (Flux vs Aura-2/v1), or a failed pre-flight rule.",
    fix: [
      "Run the pre-flight validator (18 rules) in the console and fix every failing rule.",
      "Re-pick the voice from the live Voice Lab catalog and save in Plug-ins.",
      "Use flux-general-multi (en,es) only where Spanish handling is required.",
    ],
    verify: ["Save & Verify passes; Live Bot status becomes connected only after settings are accepted."],
  },
  {
    id: "rtp-audio",
    title: "One-way or no audio on a bridge call (SIP/RTP)",
    component: "bridge / PBX",
    severity: "high",
    patterns: [/one[- ]way audio/i, /no audio/i, /hears? nothing/i, /rtp.*(timeout|watchdog|no packets|stall)/i, /5062/, /nat/i],
    cause:
      "SIP signalling arrives on UDP 5062 but RTP is blocked, sent to the wrong address (NAT / wrong advertised bridgeHost), outside the configured RTP port range, or dropped by firewall or BRIDGE_ALLOWED_IPS.",
    fix: [
      "On the bridge host: tcpdump -ni any udp port 5062 or portrange <rtp-range> to see INVITE and RTP both directions.",
      "Set an explicit, reachable advertised bridgeHost for wildcard binds with a remote PBX.",
      "Open the configured RTP port range (UDP) between PBX and bridge; check security groups.",
      "Confirm the PBX IP is in BRIDGE_ALLOWED_IPS and codec is G.711 mu-law (ulaw) in the carrier definition.",
    ],
    verify: ["Place a loopback test on an isolated instance; the CDR shows packets in both directions and a stereo .wav with both channels."],
  },
  {
    id: "peer-denied",
    title: "PBX peer rejected by allowlist / maxCalls guard",
    component: "bridge / security",
    severity: "medium",
    patterns: [/allowed[_ ]?ips/i, /peer.*(not allowed|denied|reject)/i, /max\s?calls/i, /call limit/i],
    cause:
      "Defaults allow loopback only. A remote PBX is dropped unless BRIDGE_BIND_HOST is set and BRIDGE_ALLOWED_IPS lists it; maxCalls caps concurrent calls.",
    fix: [
      "Set BRIDGE_BIND_HOST to the interface the PBX reaches and BRIDGE_ALLOWED_IPS to the PBX IP/CIDR (never 0.0.0.0/0).",
      "Raise maxCalls only after confirming CPU/bandwidth headroom.",
    ],
    verify: ["The PBX call appears on the Wallboard; rejected peers stop showing in the log."],
  },
  {
    id: "ami-login",
    title: "Asterisk AMI login failed (5038)",
    component: "PBX",
    severity: "high",
    patterns: [/\bAMI\b/i, /5038/, /authentication failed/i, /manager\.conf/i],
    cause: "AMI_SECRET does not match manager.conf, the user lacks read/write permissions, or the console IP is not in the permit line.",
    fix: [
      "Compare AMI_SECRET in .env with the [user] section of /etc/asterisk/manager.conf.",
      "Ensure permit= includes the console host and the user has write=originate,call,system,command as needed.",
      "asterisk -rx \"manager reload\" and test with a Ping via the console's AMI test.",
    ],
    verify: ["AMI Ping succeeds; Redirect/Hangup from the Wallboard works on a test call."],
  },
  {
    id: "vici-api",
    title: "VICIdial API (Non-Agent / Agent API) failures",
    component: "PBX",
    severity: "medium",
    patterns: [/non[_ -]?agent/i, /agent_api|ra_call_control/i, /VICI_API/i, /vicidial.*(error|denied|not allowed)/i],
    cause: "Wrong VICI_API_USER/VICI_API_PASS, API user level too low, API access not enabled for the user, or the console IP is missing from the allowed list.",
    fix: [
      "Verify VICI_API_PASS in .env and that the API user has API access and a high enough user level in VICIdial Admin.",
      "Add the console IP to the VICIdial API allowed list, then re-test.",
      "Match campaign, closer In-Group (e.g. FE_CLOSERS / MED_CLOSERS) and Remote Agent (9001/9002).",
    ],
    verify: ["Transfer and disposition calls return success on a loopback test (note: mock API does not prove real updates)."],
  },
  {
    id: "sqlite-locked",
    title: "SQLite locked / persistence errors",
    component: "database",
    severity: "high",
    patterns: [/SQLITE_BUSY/i, /database is locked/i, /SQLITE_/i, /readonly database/i, /disk I\/O/i],
    cause: "Two processes on the same data dir, wrong file permissions, an NFS/network volume with broken locks, or disk full. WAL needs local disk and a writable directory.",
    fix: [
      "Back up first: copy data/ (db, -wal and -shm together) while the service is stopped.",
      "Ensure exactly one console process per database and the service user owns VAC_DATA_DIR.",
      "Move the data dir to local disk; check df -h.",
    ],
    verify: ["Restart; Account/Agents load and a save creates a new revision."],
  },
  {
    id: "disk-full",
    title: "Disk full / recordings growth (ENOSPC)",
    component: "ops",
    severity: "high",
    patterns: [/ENOSPC/i, /no space left/i, /disk (is )?full/i],
    cause: "Stereo call recordings and browser-test audio accumulate in the data directory.",
    fix: [
      "df -h and du -sh data/* to find the growth.",
      "Archive and delete old recordings per your retention policy; the console keeps only the latest 100 browser-test logs.",
      "Add log rotation and a disk usage alert.",
    ],
    verify: ["Free space above 20% and the service writes a new recording."],
  },
  {
    id: "network",
    title: "Provider / network connectivity (ECONNREFUSED, ETIMEDOUT, ENOTFOUND)",
    component: "network",
    severity: "medium",
    patterns: [/ECONNREFUSED/i, /ETIMEDOUT/i, /ENOTFOUND/i, /ECONNRESET/i, /getaddrinfo/i],
    cause: "DNS, egress firewall, proxy or provider outage between the host and api.deepgram.com / the PBX.",
    fix: [
      "curl -sS https://api.deepgram.com/v1/models -H 'Authorization: Token $KEY' from the host.",
      "Check DNS (resolvectl), egress rules and the provider status page.",
      "Retry with exponential backoff; keep a graceful fallback message for callers.",
    ],
    verify: ["The curl succeeds from the same host and user as the service."],
  },
  {
    id: "rate-limit",
    title: "Provider rate limit (429)",
    component: "provider",
    severity: "medium",
    patterns: [/\b429\b/, /rate.?limit/i, /too many requests/i, /concurrency limit/i],
    cause: "Concurrent Voice Agent sessions or request rate exceed the provider plan.",
    fix: [
      "Lower maxCalls to the plan's concurrency, add jittered exponential backoff.",
      "Request a higher concurrency limit from the provider.",
    ],
    verify: ["No 429s over a sustained test window; Ops metrics show stable latency."],
  },
  {
    id: "webhook-redirect",
    title: "Custom webhook rejected (redirect)",
    component: "tools",
    severity: "low",
    patterns: [/webhook.*(redirect|3\d\d|reject|fail|timeout)/i],
    cause: "Webhook redirects are rejected rather than followed; templates may reference missing .env keys or lead fields.",
    fix: ["Configure the final endpoint URL directly.", "Check .env interpolation keys and lead placeholders.", "Webhooks are off by default in browser tests; enable only when side effects are acceptable."],
    verify: ["Fire the webhook against a request-bin endpoint and confirm the payload."],
  },
  {
    id: "static-mirror",
    title: "CI: docs/ mirror or greetings parity mismatch",
    component: "build / CI",
    severity: "low",
    patterns: [/sync:static/i, /mirror/i, /greetings.*(parity|check|mismatch)/i, /build-greetings/i],
    cause: "public/ changed without updating the legacy docs/ mirror, or the greetings CSV changed without regenerating the JSON catalogs.",
    fix: ["npm run sync:static, then npm run build and npm test.", "python3 tools/build-greetings.py (or --check) and update the pinned dataset hash/counts in tests/greetings-verify.ts."],
    verify: ["CI passes the mirror-equality and greetings parity checks."],
  },
  {
    id: "ts-build",
    title: "TypeScript / build error",
    component: "build / CI",
    severity: "low",
    patterns: [/error TS\d+/i, /Type error/i, /Cannot find module/i, /npm ERR!/i],
    cause: "Type mismatch, missing dependency or stale build output.",
    fix: ["Read the first error only; fix it and rebuild (later errors are often cascades).", "rm -rf node_modules dist && npm ci && npm run build if dependencies drifted."],
    verify: ["npm run build and npm test both exit 0."],
  },
];

export type Finding = {
  id: string;
  title: string;
  component: string;
  severity: Severity;
  cause: string;
  fix: string[];
  verify: string[];
  evidence: string;
};

const SEV_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** Deterministic log/error matcher. Returns findings ordered by severity then match strength. */
export function analyzeText(text: string, max = 6): Finding[] {
  const lines = text.split(/\r?\n/);
  const found: (Finding & { hits: number })[] = [];
  for (const pb of PLAYBOOKS) {
    let hits = 0;
    let evidence = "";
    for (const line of lines) {
      if (pb.patterns.some((p) => p.test(line))) {
        hits++;
        if (!evidence) evidence = line.trim().slice(0, 240);
      }
    }
    if (hits > 0) {
      found.push({
        id: pb.id,
        title: pb.title,
        component: pb.component,
        severity: pb.severity,
        cause: pb.cause,
        fix: pb.fix,
        verify: pb.verify,
        evidence,
        hits,
      });
    }
  }
  found.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || b.hits - a.hits);
  return found.slice(0, max).map((f) => ({
    id: f.id,
    title: f.title,
    component: f.component,
    severity: f.severity,
    cause: f.cause,
    fix: f.fix,
    verify: f.verify,
    evidence: f.evidence,
  }));
}

// ---------- .env audit ----------

export type EnvIssue = { level: "error" | "warn" | "ok"; key: string; message: string };

const PLACEHOLDER = /^(replace|changeme|change_me|your[_-]|xxx|todo|example|password|admin|secret|<.*>)/i;

export function auditEnv(text: string): EnvIssue[] {
  const env: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    env[m[1]] = m[2].replace(/^['"]|['"]$/g, "").trim();
  }
  const issues: EnvIssue[] = [];
  const add = (level: EnvIssue["level"], key: string, message: string) => issues.push({ level, key, message });

  const dg = env.DEEPGRAM_API_KEY;
  if (!dg) add("error", "DEEPGRAM_API_KEY", "Missing. Live Bot and bridge calls cannot reach Deepgram (or set it via the API Keys screen).");
  else if (PLACEHOLDER.test(dg)) add("error", "DEEPGRAM_API_KEY", "Looks like a placeholder value.");
  else add("ok", "DEEPGRAM_API_KEY", "Present.");

  const ap = env.ADMIN_PASSWORD;
  const bindHost = env.BRIDGE_BIND_HOST ?? "";
  if (!ap) add("warn", "ADMIN_PASSWORD", "Not set. Fine only on loopback with a local account; required before binding non-loopback or opening a tunnel.");
  else if (ap.length < 15) add("error", "ADMIN_PASSWORD", `Only ${ap.length} characters - use a 15+ character passphrase.`);
  else if (PLACEHOLDER.test(ap)) add("error", "ADMIN_PASSWORD", "Looks like a placeholder/guessable password.");
  else add("ok", "ADMIN_PASSWORD", "Length and format acceptable.");

  const allowed = env.BRIDGE_ALLOWED_IPS;
  if (bindHost && !/^(127\.0\.0\.1|localhost|::1)$/.test(bindHost)) {
    if (!allowed) add("error", "BRIDGE_ALLOWED_IPS", "Bridge is bound beyond loopback but no allowlist is set - SIP/RTP exposed to the network.");
  }
  if (allowed && /(^|,)\s*(\*|0\.0\.0\.0\/0|::\/0)\s*(,|$)/.test(allowed))
    add("error", "BRIDGE_ALLOWED_IPS", "Allows the whole internet. Restrict to the PBX IP/CIDR.");
  else if (allowed) add("ok", "BRIDGE_ALLOWED_IPS", "Restricted list present.");
  if (bindHost === "0.0.0.0" || bindHost === "::") add("warn", "BRIDGE_BIND_HOST", "Wildcard bind: set an explicit advertised bridgeHost and firewall UDP 5062 / TCP 9092.");

  const tp = env.TRUST_PROXY;
  if (tp && /^(true|1|\*|all)$/i.test(tp)) add("warn", "TRUST_PROXY", "Trusts every hop; set only the proxy IP/CIDR that overwrites forwarded headers.");
  else if (tp) add("ok", "TRUST_PROXY", "Scoped value.");

  const ami = env.AMI_SECRET;
  if (ami !== undefined) {
    if (!ami || PLACEHOLDER.test(ami)) add("error", "AMI_SECRET", "Empty or placeholder - AMI login will fail or be guessable.");
    else if (ami.length < 12) add("warn", "AMI_SECRET", "Short secret; use 16+ random characters.");
    else add("ok", "AMI_SECRET", "Present.");
  } else add("warn", "AMI_SECRET", "Not set - AMI Redirect/Hangup/Force Transfer will not work.");

  if (!env.VICI_API_PASS) add("warn", "VICI_API_PASS", "Not set - VICIdial Non-Agent/Agent API calls (transfer, disposition, DNC) will fail.");
  else if (PLACEHOLDER.test(env.VICI_API_PASS)) add("error", "VICI_API_PASS", "Looks like a placeholder.");

  if (env.PORT && Number(env.PORT) < 1024) add("warn", "PORT", "Privileged port: needs root or CAP_NET_BIND_SERVICE; otherwise the console falls back to 5533.");
  if (env.VAC_TEST_LIVE === "1") add("warn", "VAC_TEST_LIVE", "Live provider tests enabled - these can incur charges. Use a dedicated test key.");

  if (Object.keys(env).length === 0) add("warn", "-", "No KEY=VALUE lines found.");
  const order = { error: 0, warn: 1, ok: 2 } as const;
  return issues.sort((a, b) => order[a.level] - order[b.level]);
}

// ---------- guardrails ----------

export type Guard = { blocked: boolean; reason?: string; alternative?: string; needsApproval?: string[]; secrets?: boolean };

const BLOCK_RULES: { re: RegExp; reason: string; alternative: string }[] = [
  {
    re: /(spoof|fake|mask|hide|rotate).{0,30}(caller[ -]?id|cli|ani)|(caller[ -]?id).{0,30}(spoof|fake)/i,
    reason: "Spoofing or masking caller ID to deceive call recipients",
    alternative:
      "Register your numbers with a verified outbound identity (STIR/SHAKEN attestation with your carrier) and show a real, callable number.",
  },
  {
    re: /(bypass|skip|ignore|evade|avoid|get around|scrub out|disable).{0,30}(dnc|do[ -]not[ -]call|tcpa|consent)/i,
    reason: "Evading DNC, TCPA or consent requirements",
    alternative:
      "Scrub lists against the national and internal DNC registries before dialling, honour opt-outs immediately (the bot's DNC function), and keep consent records.",
  },
  {
    re: /(call|dial).{0,20}without (consent|permission)|(hide|skip|remove).{0,25}(recording (notice|disclosure)|disclosure)/i,
    reason: "Removing required consent or recording disclosures",
    alternative:
      "Use the optional recording notice setting, confirm the rules for each jurisdiction with counsel, and store consent evidence.",
  },
  {
    re: /(pretend|impersonate|claim).{0,30}(medicare|government|social security|irs)/i,
    reason: "Impersonating a government or insurance program",
    alternative:
      "Use a verified identity and substantiated claims only; have the script reviewed before any calls.",
  },
];

const APPROVAL_RULES: { re: RegExp; label: string }[] = [
  { re: /rm\s+-rf|drop\s+(table|database)|truncate\s+table|delete\s+from\s+\w+\s*;?\s*$/im, label: "Destructive data/file operation" },
  { re: /git\s+push\s+(-f|--force)|reset\s+--hard|clean\s+-fd/i, label: "History-rewriting git operation" },
  { re: /(reset|wipe)\s+(the\s+)?(console\s+)?state|release bundle/i, label: "State reset (owner/admin only)" },
  { re: /force\s+(hang\s?up|transfer)|hang\s?up all|kill all calls/i, label: "Live-call intervention" },
  { re: /(restart|stop)\s+(the\s+)?(voice-agent-bridge|bridge|production)/i, label: "Production service interruption" },
];

const SECRET_RE =
  /(sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|\b[a-f0-9]{40}\b|eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:DEEPGRAM_API_KEY|AMI_SECRET|VICI_API_PASS|ADMIN_PASSWORD|[A-Z_]*(?:TOKEN|SECRET|PASSWORD|API_KEY))\s*[=:]\s*['"]?[^\s'"]{6,})/g;

export function redactSecrets(text: string): { text: string; found: boolean } {
  let found = false;
  const out = text.replace(SECRET_RE, (m) => {
    found = true;
    const eq = /^([A-Za-z_]+\s*[=:])/.exec(m);
    return eq ? `${eq[1]} [REDACTED]` : "[REDACTED]";
  });
  return { text: out, found };
}

export function guardMessage(text: string): Guard {
  for (const r of BLOCK_RULES) {
    if (r.re.test(text)) return { blocked: true, reason: r.reason, alternative: r.alternative };
  }
  const needsApproval = APPROVAL_RULES.filter((r) => r.re.test(text)).map((r) => r.label);
  const secrets = redactSecrets(text).found;
  return { blocked: false, needsApproval: needsApproval.length ? needsApproval : undefined, secrets };
}
