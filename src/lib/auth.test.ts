import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Fresh module instance per test (auth keeps module-level state: the lockout Map). */
async function freshAuth() {
  vi.resetModules();
  return await import("./auth");
}

const PASS = "unit-test-passphrase-123";

beforeEach(() => {
  process.env.ADMIN_PASSWORD = PASS;
  delete process.env.AUTH_DISABLED;
  delete process.env.TRUST_PROXY;
});

afterEach(() => {
  delete process.env.ADMIN_PASSWORD;
});

describe("authMode", () => {
  it("is 'password' when ADMIN_PASSWORD is set", async () => {
    const a = await freshAuth();
    expect(a.authMode()).toBe("password");
  });

  it("is 'open' only with explicit AUTH_DISABLED=true", async () => {
    process.env.AUTH_DISABLED = "true";
    const a = await freshAuth();
    expect(a.authMode()).toBe("open");
  });

  it("is 'unconfigured' (fail closed) by default", async () => {
    delete process.env.ADMIN_PASSWORD;
    const a = await freshAuth();
    expect(a.authMode()).toBe("unconfigured");
  });
});

describe("session tokens", () => {
  it("round-trips a signed session", async () => {
    const a = await freshAuth();
    const token = a.signSession();
    expect(a.verifySession(token)).toBe(true);
  });

  it("rejects expired sessions", async () => {
    const a = await freshAuth();
    const old = a.signSession(Date.now() - 8 * 24 * 60 * 60 * 1000); // born 8d ago, TTL 7d
    expect(a.verifySession(old)).toBe(false);
  });

  it("rejects tampered signatures", async () => {
    const a = await freshAuth();
    const token = a.signSession();
    const [exp, sig] = token.split(".");
    const flipped = sig[0] === "a" ? "b" : "a";
    expect(a.verifySession(`${exp}.${flipped}${sig.slice(1)}`)).toBe(false);
    expect(a.verifySession("garbage")).toBe(false);
    expect(a.verifySession(null)).toBe(false);
    expect(a.verifySession("")).toBe(false);
  });

  it("invalidates all sessions when the password rotates", async () => {
    const a = await freshAuth();
    const token = a.signSession();
    expect(a.verifySession(token)).toBe(true);
    process.env.ADMIN_PASSWORD = "rotated-password-9999";
    expect(a.verifySession(token)).toBe(false);
  });

  it("reads the session from cookie or Bearer header", async () => {
    const a = await freshAuth();
    const token = a.signSession();
    const withCookie = new Request("http://x/api", { headers: { cookie: `atlas_session=${token}` } });
    const withBearer = new Request("http://x/api", { headers: { authorization: `Bearer ${token}` } });
    const none = new Request("http://x/api");
    expect(await a.isAuthenticated(withCookie)).toBe(true);
    expect(await a.isAuthenticated(withBearer)).toBe(true);
    expect(await a.isAuthenticated(none)).toBe(false);
  });
});

describe("verifyPassword", () => {
  it("accepts the configured password and rejects others", async () => {
    const a = await freshAuth();
    expect(a.verifyPassword(PASS)).toBe(true);
    expect(a.verifyPassword("wrong")).toBe(false);
    expect(a.verifyPassword("")).toBe(false);
  });
});

describe("login lockout", () => {
  it("accumulates failures across interleaved checks (regression: checks must not wipe the counter)", async () => {
    const a = await freshAuth();
    for (let i = 0; i < 4; i++) {
      a.recordLoginFailure("1.2.3.4");
      expect(a.loginLockRemainingMs("1.2.3.4")).toBe(0); // not locked yet, but must NOT delete state
    }
    a.recordLoginFailure("1.2.3.4"); // 5th failure locks
    expect(a.loginLockRemainingMs("1.2.3.4")).toBeGreaterThan(0);
  });

  it("locks per-IP independently", async () => {
    const a = await freshAuth();
    for (let i = 0; i < 5; i++) a.recordLoginFailure("ip-a");
    expect(a.loginLockRemainingMs("ip-a")).toBeGreaterThan(0);
    expect(a.loginLockRemainingMs("ip-b")).toBe(0);
  });

  it("clears failures after a successful login", async () => {
    const a = await freshAuth();
    for (let i = 0; i < 4; i++) a.recordLoginFailure("ip-c");
    a.clearLoginFailures("ip-c");
    a.recordLoginFailure("ip-c");
    expect(a.loginLockRemainingMs("ip-c")).toBe(0);
  });
});

describe("clientIp", () => {
  it("ignores X-Forwarded-For unless TRUST_PROXY=true (anti-rotation)", async () => {
    const a = await freshAuth();
    const req = new Request("http://x/api", { headers: { "x-forwarded-for": "9.9.9.9" } });
    expect(a.clientIp(req)).toBe("unknown");
    process.env.TRUST_PROXY = "true";
    expect(a.clientIp(req)).toBe("9.9.9.9");
  });
});

describe("cookie helpers", () => {
  it("sets hardened attributes", async () => {
    const a = await freshAuth();
    const req = new Request("http://x/api");
    const cookie = a.sessionCookie(a.signSession(), req);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Max-Age=604800");
    expect(a.clearSessionCookie(req)).toContain("Max-Age=0");
  });

  it("adds Secure behind HTTPS", async () => {
    const a = await freshAuth();
    const req = new Request("https://x/api");
    expect(a.sessionCookie(a.signSession(), req)).toContain("Secure");
  });
});
