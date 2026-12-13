import { describe, expect, it } from "vitest";
import { chunkMarkdown, estimateTokens, tokenize } from "./kb";

describe("estimateTokens", () => {
  it("estimates ~4 chars per token, rounded up", () => {
    expect(estimateTokens("1234")).toBe(1);
    expect(estimateTokens("12345")).toBe(2);
    expect(estimateTokens("")).toBe(0);
  });
});

describe("tokenize", () => {
  it("lowercases, drops stopwords and short tokens", () => {
    expect(tokenize("The RTP and the bridge")).toEqual(["rtp", "bridge"]);
  });

  it("splits underscores and keeps alphanumeric words", () => {
    expect(tokenize("hello_world")).toEqual(["hello", "world"]);
    expect(tokenize("port 9092 dialplan")).toContain("9092");
  });

  it("deduplicates and caps at 24 terms", () => {
    const words = Array.from({ length: 60 }, (_, i) => `word${i}x`);
    const out = tokenize(words.join(" ") + " " + words.join(" "));
    expect(out.length).toBeLessThanOrEqual(24);
    expect(new Set(out).size).toBe(out.length);
  });

  it("returns [] for empty/stopword-only input", () => {
    expect(tokenize("")).toEqual([]);
    expect(tokenize("the and of to")).toEqual([]);
  });
});

describe("chunkMarkdown", () => {
  it("returns no chunks for empty content", () => {
    expect(chunkMarkdown("")).toEqual([]);
    expect(chunkMarkdown("   \n  ")).toEqual([]);
  });

  it("splits on headings and captures the heading", () => {
    const chunks = chunkMarkdown("# Intro\n\nFirst paragraph.\n\n## Detail\n\nSecond paragraph.");
    expect(chunks.length).toBe(2);
    expect(chunks[0].heading).toBe("Intro");
    expect(chunks[0].content).toContain("First paragraph.");
    expect(chunks[1].heading).toBe("Detail");
    expect(chunks[1].content).toContain("Second paragraph.");
  });

  it("assigns pre-heading text to the intro (empty heading)", () => {
    const chunks = chunkMarkdown("Preamble text.\n\n# Later\n\nBody.");
    expect(chunks[0].heading).toBe("");
    expect(chunks[0].content).toContain("Preamble text.");
  });

  it("hard-splits very long paragraphs on sentence boundaries", () => {
    const sentence = "This is a fairly long sentence used to force the hard split path in the chunker. ";
    const long = sentence.repeat(40); // ~3.4k chars > 900 * 1.5
    const chunks = chunkMarkdown(long);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(2000);
    // no content lost
    expect(chunks.map((c) => c.content).join(" ").replace(/\s+/g, " ").length).toBeGreaterThan(3000);
  });

  it("keeps chunks near the max size for normal prose", () => {
    const para = "SIP INVITE arrives on UDP 5062 and the bridge answers. ".repeat(30);
    const chunks = chunkMarkdown(`# T\n\n${para}`);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(chunks[0].content.length).toBeLessThanOrEqual(900 * 2);
  });
});
