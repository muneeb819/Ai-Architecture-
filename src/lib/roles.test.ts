import { describe, expect, it } from "vitest";
import { ROLES, getRole, type RoleId } from "./roles";

describe("roles", () => {
  it("defines all eight specialist roles with unique ids", () => {
    expect(ROLES.length).toBe(8);
    const ids = ROLES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every role has complete content", () => {
    for (const r of ROLES) {
      expect(r.label.length).toBeGreaterThan(0);
      expect(r.system.length).toBeGreaterThan(40);
      expect(r.checklist.length).toBeGreaterThanOrEqual(3);
      expect(r.starters.length).toBeGreaterThanOrEqual(2);
      expect(r.tagline.length).toBeGreaterThan(0);
    }
  });

  it("getRole returns the exact role for a known id", () => {
    expect(getRole("guardian").id).toBe("guardian");
    expect(getRole("troubleshooter").label).toContain("Troubleshooter");
  });

  it("getRole falls back safely for unknown input (never throws)", () => {
    expect(getRole("no-such-role").id).toBe(ROLES[0].id);
    expect(getRole("").id).toBe(ROLES[0].id);
  });
});

describe("RoleId type coverage", () => {
  it("includes every id used by the seed eval suite", async () => {
    const { SEED_EVALS } = await import("./seed");
    for (const e of SEED_EVALS) {
      expect(ROLES.some((r) => r.id === e.role)).toBe(true);
    }
    expect(SEED_EVALS.length).toBe(14); // pin the golden suite size
  });
});
