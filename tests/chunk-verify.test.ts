import { describe, expect, it } from "vitest";
import { chunkMarkdown } from "../src/lib/chunk";
import { verifyCitations, buildUserPrompt, supportScore, type Source } from "../src/lib/ask";
import { IDK_TEXT } from "../src/lib/llm";

describe("chunking", () => {
  const md = "# Handbook\n\nIntro text.\n\n## Security\n\nUse a password manager.\n\n### Phishing\n\nReport phishing within one hour.\n\n## Offices\n\nAustin HQ.";
  it("tracks the heading breadcrumb", () => {
    const heads = chunkMarkdown(md).map((c) => c.heading);
    expect(heads).toEqual(["Handbook", "Handbook > Security", "Handbook > Security > Phishing", "Handbook > Offices"]);
  });
  it("respects the max size and overlaps adjacent chunks", () => {
    const para = (n: number) => `Paragraph ${n} ` + "word ".repeat(40).trim() + ".";
    const chunks = chunkMarkdown("# T\n\n" + Array.from({ length: 12 }, (_, i) => para(i)).join("\n\n"), { maxChars: 500, overlapChars: 60 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(500 + 60 + 4);
    expect(chunks.map((c) => c.ord)).toEqual(chunks.map((_, i) => i));
  });
  it("does not treat # inside code fences as a heading", () => {
    const c = chunkMarkdown("# A\n\n```\n# not a heading\n```\n\ntext");
    expect(c.every((x) => x.heading === "A")).toBe(true);
  });
  it("hard-splits a single sentence longer than the budget", () => {
    const c = chunkMarkdown("# A\n\n" + "x".repeat(2500), { maxChars: 1000, overlapChars: 0 });
    expect(c.length).toBe(3);
  });
});

const src = (n: number, content: string): Source => ({ n, chunkId: `c${n}`, docId: "d", docTitle: "t", heading: null, content });

describe("citation verification", () => {
  const sources = [src(1, "Production deploys are frozen on Fridays after 14:00 UTC."), src(2, "The canary stage runs for 20 minutes.")];
  it("accepts a correctly cited answer, with the marker before or after the period", () => {
    expect(verifyCitations("Deploys are frozen on Fridays after 14:00 UTC [1].", sources).ok).toBe(true);
    expect(verifyCitations("Deploys are frozen on Fridays after 14:00 UTC. [1]", sources).ok).toBe(true);
  });
  it("flags a citation to a source that was never provided", () => {
    const v = verifyCitations("Deploys are frozen on Fridays [7].", sources);
    expect(v.ok).toBe(false);
    expect(v.invalid).toEqual([7]);
  });
  it("flags a claim that the cited source does not support", () => {
    const v = verifyCitations("Employees receive a generous parental leave allowance every year [1].", sources);
    expect(v.ok).toBe(false);
    expect(v.unsupported.length).toBe(1);
  });
  it("flags uncited factual sentences", () => {
    const v = verifyCitations("Deploys are frozen on Fridays after 14:00 UTC.", sources);
    expect(v.ok).toBe(false);
    expect(v.uncited.length).toBe(1);
  });
  it("treats the refusal text as valid", () => {
    expect(verifyCitations(IDK_TEXT, sources).ok).toBe(true);
  });
});

describe("prompt + support gate", () => {
  it("wraps sources in tags and escapes attribute injection in titles", () => {
    const p = buildUserPrompt("q?", [{ ...src(1, "body"), docTitle: 'evil" onload="x' }]);
    expect(p).toContain('<source id="1" title="evil\' onload=\'x">');
    expect(p).toContain("<question>q?</question>");
  });
  it("detects a question about an entity the sources never mention", () => {
    const hits: any[] = [{ heading: "Offices", content: "Our headquarters is in Austin. We also have an office in Lisbon." }];
    expect(supportScore("How many employees work in the Tokyo office?", hits).missingEntities).toContain("Tokyo");
    expect(supportScore("Where is the Lisbon office?", hits).missingEntities).toEqual([]);
  });
});
