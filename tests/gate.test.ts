import { afterEach, describe, expect, it } from "vitest";
import { gateMode, isSupported } from "../src/lib/gate";
import { buildChain, resetCooldowns, LlmUnavailable, ChainLlm, type Llm, type LlmEvent } from "../src/lib/llm";
import { askOnce } from "../src/lib/ask";
import { seededDb } from "./helpers";

const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; resetCooldowns(); });
const clean = () => { for (const k of ["LLM_PROVIDER", "LLM_CHAIN", "ANSWER_GATE", "GROQ_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "CEREBRAS_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[k]; };

const austin = [{ heading: "Offices", content: "Our headquarters is in Austin, Texas." }];

describe("gate mode defaults", () => {
  it("is strict offline and lenient with a real provider; env overrides both", () => {
    clean(); expect(gateMode()).toBe("strict");
    process.env.GROQ_API_KEY = "k"; expect(gateMode()).toBe("lenient");
    process.env.LLM_PROVIDER = "groq"; expect(gateMode()).toBe("lenient");
    process.env.ANSWER_GATE = "strict"; expect(gateMode()).toBe("strict");
    clean(); process.env.ANSWER_GATE = "lenient"; expect(gateMode()).toBe("lenient");
  });
});

describe("gate behaviour", () => {
  it("lenient lets a paraphrase through that strict refuses", () => {
    const q = "Which city hosts our main office?";
    expect(isSupported(q, austin, "strict")).toBe(false);
    expect(isSupported(q, austin, "lenient")).toBe(true);
  });
  it("both refuse when nothing was retrieved or a named entity is absent", () => {
    for (const g of ["strict", "lenient"] as const) {
      expect(isSupported("Where is HQ?", [], g)).toBe(false);
      expect(isSupported("How many employees work in the Tokyo office?", austin, g)).toBe(false);
    }
  });
});

describe("lenient app gate + offline mock as the last fallback", () => {
  it("the mock still refuses unanswerable questions (it applies the strict check itself)", async () => {
    clean(); process.env.ANSWER_GATE = "lenient";
    const { db, seed } = await seededDb();
    try {
      for (const q of ["What is the guest wifi password?", "What is the policy on pet insurance?", "How do I reset my VPN token?"]) {
        const r = await askOnce(db, seed.users.alice, q);
        expect(r.refused, q).toBe(true);
      }
      const ok = await askOnce(db, seed.users.bob, "How long is an on-call rotation?");
      expect(ok.answer).toContain("one week");
    } finally { await db.close(); }
  });

  it("a chain whose real providers all fail ends in the mock, which also refuses", async () => {
    clean();
    process.env.GROQ_API_KEY = "k"; process.env.LLM_CHAIN = "groq"; process.env.ANSWER_GATE = "lenient";
    const chain = buildChain();
    const dead: Llm = { name: "groq:x", stream: async function* (): AsyncGenerator<LlmEvent> { throw new LlmUnavailable("groq", "HTTP 429"); } };
    const withDead = new ChainLlm([dead, (chain as any).providers.at(-1)]);
    const req = { system: "s", maxTokens: 50, user: '<source id="1" title="t" section="Redis">\nOur shared Redis cluster uses the allkeys-lru eviction policy.\n</source>\n\n<question>What is the policy on pet insurance?</question>' };
    let out = ""; for await (const e of withDead.stream(req)) if (e.type === "text") out += e.text;
    expect(out).toContain("I don't know");
    expect(withDead.name).toBe("mock-extractive");
  });
});
