import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChainLlm, OpenAICompatLlm, LlmUnavailable, resetCooldowns, costUsd, buildChain, type Llm, type LlmEvent } from "../src/lib/llm";

const req = { system: "s", user: "u", maxTokens: 50 };
const drain = async (l: Llm) => { const ev: LlmEvent[] = []; for await (const e of l.stream(req)) ev.push(e); return ev; };
const text = (ev: LlmEvent[]) => ev.filter((e) => e.type === "text").map((e: any) => e.text).join("");

const sse = (chunks: string[], usage?: object) => new Response(
  new ReadableStream({ start(c) {
    const enc = new TextEncoder();
    for (const t of chunks) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`));
    if (usage) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [], usage })}\n\n`));
    c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
  } }), { status: 200 });

class Fake implements Llm {
  calls = 0;
  constructor(public name: string, private behaviour: () => AsyncGenerator<LlmEvent>) {}
  stream() { this.calls++; return this.behaviour(); }
}
const ok = (t: string) => async function* (): AsyncGenerator<LlmEvent> { yield { type: "text", text: t }; yield { type: "usage", inputTokens: 1, outputTokens: 1 }; };
const failing = (name: string) => async function* (): AsyncGenerator<LlmEvent> { throw new LlmUnavailable(name, "HTTP 429"); };

beforeEach(() => resetCooldowns());
afterEach(() => vi.unstubAllGlobals());

describe("OpenAI-compatible client", () => {
  it("streams deltas and reads usage", async () => {
    const f = vi.fn(async () => sse(["Hel", "lo [1]"], { prompt_tokens: 12, completion_tokens: 3 }));
    vi.stubGlobal("fetch", f);
    const ev = await drain(new OpenAICompatLlm("groq", "https://x/v1", "k", "m"));
    expect(text(ev)).toBe("Hello [1]");
    expect(ev.at(-1)).toEqual({ type: "usage", inputTokens: 12, outputTokens: 3 });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://x/v1/chat/completions");
    expect((init.headers as any).authorization).toBe("Bearer k");
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "m", stream: true, temperature: 0 });
  });
  it("normalises full-width citation brackets to ASCII", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sse(["Frozen on Fridays 【1", "】."])));
    expect(text(await drain(new OpenAICompatLlm("groq", "https://x", "k", "m")))).toBe("Frozen on Fridays [1].");
  });
  it("rewrites gpt-oss line-range citations split across chunks", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sse(["Built with Prisma【2", "†L1-", "L4】 and Go [3", "]. Arrays [x] stay."])));
    expect(text(await drain(new OpenAICompatLlm("groq", "https://x", "k", "m")))).toBe("Built with Prisma[2] and Go [3]. Arrays [x] stay.");
  });
  it("maps HTTP errors and empty bodies to LlmUnavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rate limited", { status: 429 })));
    await expect(drain(new OpenAICompatLlm("groq", "https://x", "k", "m"))).rejects.toBeInstanceOf(LlmUnavailable);
    vi.stubGlobal("fetch", vi.fn(async () => sse([])));
    await expect(drain(new OpenAICompatLlm("groq", "https://x", "k", "m"))).rejects.toThrow(/empty/);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNREFUSED"); }));
    await expect(drain(new OpenAICompatLlm("ollama", "http://localhost", null, "m"))).rejects.toThrow(/network/);
  });
});

describe("fallback chain", () => {
  it("falls through to the next provider and reports who answered", async () => {
    const a = new Fake("a:m", failing("a")), b = new Fake("b:m", ok("from b"));
    const chain = new ChainLlm([a, b]);
    expect(text(await drain(chain))).toBe("from b");
    expect(chain.name).toBe("b:m");
    expect(chain.failures[0]).toContain("429");
  });
  it("cools a failed provider down so later requests skip it", async () => {
    const a = new Fake("a:m", failing("a")), b = new Fake("b:m", ok("x"));
    const chain = new ChainLlm([a, b]);
    await drain(chain); await drain(chain); await drain(chain);
    expect(a.calls).toBe(1);
    expect(b.calls).toBe(3);
  });
  it("does not restart on another model after text was already streamed", async () => {
    const half = new Fake("a:m", async function* () { yield { type: "text", text: "partial " } as LlmEvent; throw new LlmUnavailable("a", "dropped"); });
    const b = new Fake("b:m", ok("other"));
    await expect(drain(new ChainLlm([half, b]))).rejects.toThrow(/dropped/);
    expect(b.calls).toBe(0);
  });
  it("throws when every provider fails", async () => {
    await expect(drain(new ChainLlm([new Fake("a:m", failing("a")), new Fake("b:m", failing("b"))]))).rejects.toThrow(/429/);
  });
  it("does not swallow non-availability errors (bugs)", async () => {
    const buggy = new Fake("a:m", async function* (): AsyncGenerator<LlmEvent> { throw new TypeError("boom"); });
    const b = new Fake("b:m", ok("x"));
    await expect(drain(new ChainLlm([buggy, b]))).rejects.toThrow("boom");
    expect(b.calls).toBe(0);
  });
});

describe("configuration", () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });
  it("builds the chain from configured keys, in order, ending with the offline mock", () => {
    for (const k of ["GROQ_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "CEREBRAS_API_KEY", "ANTHROPIC_API_KEY", "LLM_CHAIN", "OLLAMA_MODEL"]) delete process.env[k];
    process.env.GEMINI_API_KEY = "g"; process.env.GROQ_API_KEY = "q";
    process.env.LLM_CHAIN = "gemini,groq,cerebras";           // cerebras has no key: skipped
    const names = (buildChain() as any).providers.map((p: Llm) => p.name);
    expect(names).toEqual(["gemini:gemini-flash-latest", "groq:openai/gpt-oss-120b", "mock-extractive"]);
    // Default order: a Groq key brings both Groq models, then Gemini, then the mock.
    delete process.env.LLM_CHAIN;
    expect((buildChain() as any).providers.map((p: Llm) => p.name)).toEqual(
      ["groq:openai/gpt-oss-120b", "groq_fast:openai/gpt-oss-20b", "gemini:gemini-flash-latest", "gemini_lite:gemini-flash-lite-latest", "mock-extractive"]);
    process.env.LLM_MOCK_FALLBACK = "0";
    expect((buildChain() as any).providers.length).toBe(4);   // the four real providers, no mock
    delete process.env.LLM_MOCK_FALLBACK;
  });
  it("prices only Anthropic models", () => {
    expect(costUsd(1000, 1000, "groq:openai/gpt-oss-120b")).toBe(0);
    expect(costUsd(1000, 1000, "claude-sonnet-5-5")).toBeGreaterThan(0);
  });
});
