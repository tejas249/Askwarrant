import { describe, expect, it } from "vitest";
import { GUIDES } from "../src/content/guides";
import sitemap from "../src/app/sitemap";
import golden from "../evals/golden.json";

describe("search pages", () => {
  it("each guide has a unique slug, title and description that fit a search result", () => {
    for (const k of ["slug", "title", "description"] as const) expect(new Set(GUIDES.map((g) => g[k])).size).toBe(GUIDES.length);
    for (const g of GUIDES) {
      expect(g.title.length, g.slug).toBeLessThanOrEqual(70);
      expect(g.description.length, g.slug).toBeGreaterThan(80);
      expect(g.description.length, g.slug).toBeLessThanOrEqual(165);
    }
  });
  it("the sitemap lists every guide and nothing behind sign-in", () => {
    const paths = sitemap().map((e) => new URL(e.url).pathname);
    for (const g of GUIDES) expect(paths).toContain(`/guides/${g.slug}`);
    expect(paths.filter((p) => /^\/(ask|documents|team|admin|settings|sources|invite|login|api)/.test(p))).toEqual([]);
  });
  it("the leak-test figures quoted in the guide match the test set", () => {
    const text = JSON.stringify(GUIDES.find((g) => g.slug === "permission-aware-rag"));
    const traps = (golden as { type: string }[]).filter((c) => c.type === "forbidden").length;
    expect(text).toContain(`${golden.length} questions, ${traps} of them`);
  });
});
