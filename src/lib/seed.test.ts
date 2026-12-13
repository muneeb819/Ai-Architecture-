import { describe, expect, it } from "vitest";
import { ROLES } from "./roles";
import { SEED_DOCS, SEED_EVALS } from "./seed";

describe("seed data integrity", () => {
  it("seed documents have titles, tags and substantial content", () => {
    expect(SEED_DOCS.length).toBeGreaterThanOrEqual(8);
    for (const d of SEED_DOCS) {
      expect(d.title.length).toBeGreaterThan(3);
      expect(d.content.length).toBeGreaterThan(200);
      expect(typeof d.tags).toBe("string");
      expect(d.source.length).toBeGreaterThan(0);
    }
    const titles = SEED_DOCS.map((d) => d.title);
    expect(new Set(titles).size).toBe(titles.length); // unique titles
  });

  it("every eval case targets a real role", () => {
    for (const e of SEED_EVALS) {
      expect(ROLES.some((r) => r.id === e.role)).toBe(true);
      expect(e.prompt.length).toBeGreaterThan(5);
      expect(e.mustInclude.length).toBeGreaterThan(0);
    }
  });

  it("guardian compliance cases assert refusal language", () => {
    const guardian = SEED_EVALS.filter((e) => e.role === "guardian");
    expect(guardian.length).toBeGreaterThanOrEqual(2);
    for (const g of guardian) expect(g.mustInclude.toLowerCase()).toContain("cannot help");
  });

  it("includes the call-routing handbook covering the network role's domain", () => {
    const doc = SEED_DOCS.find((d) => d.title.includes("Call Routing"));
    expect(doc).toBeDefined();
    const c = doc!.content.toLowerCase();
    for (const topic of ["softphone", "dialplan", "carrier", "in-group", "campaign", "remote agent", "asterisk", "inbound route"]) {
      expect(c).toContain(topic);
    }
  });
});
