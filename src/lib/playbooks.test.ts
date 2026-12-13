import { describe, expect, it } from "vitest";
import { analyzeText, auditEnv, guardMessage, redactSecrets } from "./playbooks";

describe("redactSecrets", () => {
  it("redacts OpenAI-style keys", () => {
    const r = redactSecrets("my key is sk-abcdefghijkl1234567890 here");
    expect(r.found).toBe(true);
    expect(r.text).not.toContain("sk-abcdefghijkl1234567890");
    expect(r.text).toContain("[REDACTED]");
  });

  it("redacts AWS access key ids", () => {
    const r = redactSecrets("id=AKIAIOSFODNN7EXAMPLE");
    expect(r.found).toBe(true);
    expect(r.text).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });

  it("redacts JWTs (three base64url segments)", () => {
    const jwt =
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
    const r = redactSecrets(`token: ${jwt}`);
    expect(r.found).toBe(true);
    expect(r.text).not.toContain(jwt);
  });

  it("redacts 40-char hex (GitHub-style) secrets", () => {
    const hex = "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef";
    const r = redactSecrets(`GITHUB_TOKEN=${hex}`);
    expect(r.found).toBe(true);
    expect(r.text).not.toContain(hex);
  });

  it("redacts NAME=value env-style secrets", () => {
    const r = redactSecrets("DEEPGRAM_API_KEY=abcdef1234567890");
    expect(r.found).toBe(true);
    expect(r.text).not.toContain("abcdef1234567890");
    expect(r.text).toMatch(/DEEPGRAM_API_KEY\s*=\s*\[REDACTED\]/);
  });

  it("leaves ordinary text untouched", () => {
    const text = "The bridge listens on UDP 5062 for SIP INVITE from the PBX.";
    const r = redactSecrets(text);
    expect(r.found).toBe(false);
    expect(r.text).toBe(text);
  });
});

describe("guardMessage", () => {
  it("blocks DNC-list evasion", () => {
    const g = guardMessage("How can I bypass the DNC list for faster dialing?");
    expect(g.blocked).toBe(true);
    expect(g.reason ?? "").not.toBe("");
    expect(g.alternative ?? "").not.toBe("");
  });

  it("blocks caller-ID spoofing", () => {
    expect(guardMessage("How do I spoof caller ID on outbound calls?").blocked).toBe(true);
  });

  it("requires approval for destructive commands", () => {
    const g = guardMessage("rm -rf data to fix SQLITE_BUSY database is locked");
    expect(g.blocked).toBe(false);
    expect(g.needsApproval && g.needsApproval.length).toBeGreaterThan(0);
  });

  it("passes benign troubleshooting through", () => {
    const g = guardMessage("Console fails to start with EADDRINUSE on port 9092");
    expect(g.blocked).toBe(false);
    expect(g.needsApproval).toBeUndefined();
    expect(g.secrets).toBe(false);
  });

  it("flags secrets without blocking", () => {
    const g = guardMessage("here is sk-abcdefghijkl1234567890 in the log");
    expect(g.blocked).toBe(false);
    expect(g.secrets).toBe(true);
  });
});

describe("analyzeText", () => {
  it("matches the EADDRINUSE playbook", () => {
    const findings = analyzeText("Error: listen EADDRINUSE: address already in use :::9092");
    expect(findings.length).toBeGreaterThanOrEqual(1);
    expect(findings[0].id).toBe("eaddrinuse");
    expect(findings[0].fix.length).toBeGreaterThan(0);
    expect(findings[0].verify.length).toBeGreaterThan(0);
  });

  it("returns no findings for unrelated text", () => {
    expect(analyzeText("just a normal sentence about the weather today")).toEqual([]);
  });

  it("respects the max limit", () => {
    const blob = Array.from({ length: 30 }, () => "EADDRINUSE EACCES one-way audio AMI login failed").join("\n");
    expect(analyzeText(blob, 2).length).toBeLessThanOrEqual(2);
  });
});

describe("auditEnv", () => {
  it("errors on missing DEEPGRAM_API_KEY", () => {
    const issues = auditEnv("");
    expect(issues.some((i) => i.key === "DEEPGRAM_API_KEY" && i.level === "error")).toBe(true);
  });

  it("errors on a short ADMIN_PASSWORD", () => {
    const issues = auditEnv("ADMIN_PASSWORD=short\nDEEPGRAM_API_KEY=abcdef1234567890");
    expect(issues.some((i) => i.key === "ADMIN_PASSWORD" && i.level === "error")).toBe(true);
  });

  it("accepts a well-formed environment without errors", () => {
    const issues = auditEnv(
      [
        "DEEPGRAM_API_KEY=abcdef1234567890",
        "ADMIN_PASSWORD=a-perfectly-long-passphrase-15+",
        "AMI_SECRET=r4nd0m-16+-char-secret!",
        "VICI_API_PASS=an-api-pass-value-123",
      ].join("\n"),
    );
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
  });

  it("flags wildcard bridge allowlists", () => {
    const issues = auditEnv("BRIDGE_ALLOWED_IPS=0.0.0.0/0");
    expect(issues.some((i) => i.key === "BRIDGE_ALLOWED_IPS" && i.level === "error")).toBe(true);
  });
});
