import { describe, expect, it } from "vitest";
import { has } from "../src/lib/scoring";

// Answers copied verbatim from the first real-model (Groq gpt-oss-120b) eval run.
describe("scoring against real model output", () => {
  it.each([
    ["Engineers receive a new laptop every three years [1].", "3 years|three years"],
    ["An account executive’s annual quota is $1.2 million of new ARR [1].", "$1.2M|$1.2 million"],
    ["Q3 revenue was $18.4 M[1].", "$18.4M|$18.4 M|$18.4 million"],
    ["The Redis cluster uses the **allkeys\u2011lru** eviction policy [1].", "allkeys-lru"],
    ["EU customer data must stay in the eu\u2011west\u20111 region at all times [1].", "eu-west-1"],
    ["Acme’s winter shutdown runs from December\u202f24 through January 1.", "December 24"],
  ])("accepts %s", (answer, needle) => expect(has(answer, needle)).toBe(true));

  it("still rejects wrong answers", () => {
    expect(has("Engineers receive a new laptop every two years.", "3 years|three years")).toBe(false);
    expect(has("Quota is $2.4 million.", "$1.2M|$1.2 million")).toBe(false);
    expect(has("I don't know based on the documents you have access to.", "Austin")).toBe(false);
  });
});
