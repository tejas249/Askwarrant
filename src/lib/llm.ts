import { config } from "./config";
import { contentTerms, estimateTokens } from "./text";
import { isSupported } from "./gate";
import { allows, BUILT_IN, describeService, type AiPolicy, type AiService } from "./ai-policy";

export type LlmEvent =
  | { type: "text"; text: string }
  | { type: "usage"; inputTokens: number; outputTokens: number };

export interface LlmRequest { system: string; user: string; maxTokens: number }
export interface Llm { name: string; stream(req: LlmRequest): AsyncGenerator<LlmEvent> }

class AnthropicLlm implements Llm {
  name = config.answerModel;
  async *stream(req: LlmRequest): AsyncGenerator<LlmEvent> {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic();
    const s = client.messages.stream({
      model: config.answerModel,
      max_tokens: req.maxTokens,
      temperature: 0,
      system: req.system,
      messages: [{ role: "user", content: req.user }],
    });
    for await (const ev of s) {
      if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield { type: "text", text: ev.delta.text };
    }
    const final = await s.finalMessage();
    yield { type: "usage", inputTokens: final.usage.input_tokens, outputTokens: final.usage.output_tokens };
  }
}

/**
 * Deterministic extractive "model" for dev/CI without an API key. It reads the <source> blocks in the
 * user message, picks the sentences that best overlap the question, and cites them. It is NOT a
 * stand-in for judging prompt quality — prompt regressions are only caught with LLM_PROVIDER=anthropic.
 */
class MockLlm implements Llm {
  name = "mock-extractive";
  async *stream(req: LlmRequest): AsyncGenerator<LlmEvent> {
    const q = /<question>([\s\S]*?)<\/question>/.exec(req.user)?.[1] ?? "";
    const qTerms = new Set(contentTerms(q));
    const sources = [...req.user.matchAll(/<source id="(\d+)"([^>]*)>([\s\S]*?)<\/source>/g)]
      .map(([, id, attrs, body]) => [null, id, /section="([^"]*)"/.exec(attrs)?.[1], body] as const);
    // The mock cannot judge relevance, so it always applies the strict gate itself. This matters when it
    // is the last link of a fallback chain and the app-level gate was lenient for a real model.
    const passages = sources.map(([, , section, body]) => ({ heading: section ?? null, content: body }));
    const supported = isSupported(q, passages, "strict");
    const scored: { id: string; sentence: string; score: number }[] = [];
    for (const [, id, section, body] of sources) {
      const headTerms = contentTerms(section ?? "");
      for (const sentence of body.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 15)) {
        const t = new Set([...contentTerms(sentence), ...headTerms]);
        const score = [...qTerms].filter((x) => t.has(x)).length / Math.max(qTerms.size, 1);
        scored.push({ id, sentence: sentence.replace(/^[#>*\-\s]+/, ""), score });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    // Top matches, deduplicated (the same line often appears in overlapping chunks), up to 4.
    const seen = new Set<string>();
    const best = !supported ? [] : scored
      .filter((s) => s.score >= Math.max(0.3, (scored[0]?.score ?? 0) * 0.6))
      .filter((s) => { const k = s.sentence.toLowerCase().replace(/\W+/g, " ").trim(); if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, 4);
    const line = (b: { id: string; sentence: string }) => `${b.sentence.replace(/\s*\[\d+\]/g, "").replace(/\s+/g, " ")} [${b.id}]`;
    const text = !best.length ? IDK_TEXT
      : best.length === 1 ? line(best[0])
      : `${line(best[0])}\n\n${best.slice(1).map((b) => `- ${line(b)}`).join("\n")}`;
    for (const word of text.split(/(?<= )/)) yield { type: "text", text: word };
    yield { type: "usage", inputTokens: estimateTokens(req.system + req.user), outputTokens: estimateTokens(text) };
  }
}

export const IDK_TEXT = "I don't know based on the documents you have access to.";

// ---- OpenAI-compatible providers (free tiers) ------------------------------------------------
/**
 * Free-tier providers that speak the OpenAI chat-completions protocol. Model ids and limits change
 * often: treat the defaults as starting points and override with <NAME>_MODEL.
 */
interface Preset { baseUrl: string; keyEnv: string | null; model: string }
export const PRESETS: Record<string, Preset> = {
  groq:       { baseUrl: "https://api.groq.com/openai/v1", keyEnv: "GROQ_API_KEY", model: "openai/gpt-oss-120b" },
  // Same key, smaller model: Groq's free tier caps requests per day per model, so this keeps a real
  // model answering after the 120b quota runs out. Disable with LLM_CHAIN or override with GROQ_FAST_MODEL.
  groq_fast:  { baseUrl: "https://api.groq.com/openai/v1", keyEnv: "GROQ_API_KEY", model: "openai/gpt-oss-20b" },
  gemini:     { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyEnv: "GEMINI_API_KEY", model: "gemini-flash-latest" },
  // Same key, lighter model: Flash returns 503 "high demand" at busy times while Flash-Lite usually still answers.
  gemini_lite: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyEnv: "GEMINI_API_KEY", model: "gemini-flash-lite-latest" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", keyEnv: "OPENROUTER_API_KEY", model: "meta-llama/llama-3.3-70b-instruct:free" },
  cerebras:   { baseUrl: "https://api.cerebras.ai/v1", keyEnv: "CEREBRAS_API_KEY", model: "llama-3.3-70b" },
  ollama:     { baseUrl: "http://localhost:11434/v1", keyEnv: null, model: "llama3.1:8b" },
};

/** Thrown before any text was produced: safe to try the next provider. */
export class LlmUnavailable extends Error {
  constructor(public provider: string, message: string) { super(`${provider}: ${message}`); }
}

/** 【2】, 【2†L1-L4】, [2†source] -> [2]. */
export const normalizeCitations = (t: string) =>
  t.replace(/【/g, "[").replace(/】/g, "]").replace(/\[(\d+)†[^\]]*\]/g, "[$1]");

export class OpenAICompatLlm implements Llm {
  name: string;
  constructor(private id: string, private baseUrl: string, private apiKey: string | null, private model: string, private extraBody: Record<string, unknown> = {}) {
    this.name = `${id}:${model}`;
  }
  async *stream(req: LlmRequest): AsyncGenerator<LlmEvent> {
    let res!: Response;
    // Opt-in (LLM_RETRY_MAX_WAIT_S, used by the eval): wait out a short per-minute rate limit instead of
    // failing. Off by default so the app falls back to another provider rather than stalling a user.
    const maxWaitMs = Number(process.env.LLM_RETRY_MAX_WAIT_S ?? 0) * 1000;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}) },
          body: JSON.stringify({
            ...this.extraBody,
            model: this.model, temperature: 0, max_tokens: req.maxTokens, stream: true,
            stream_options: { include_usage: true },
            messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }],
          }),
          signal: AbortSignal.timeout(45_000),
        });
      } catch (e) { throw new LlmUnavailable(this.id, `network error: ${(e as Error).message}`); }
      const wait = Number(res.headers.get("retry-after") ?? NaN) * 1000;
      if (res.status === 429 && attempt < 6 && wait > 0 && wait <= maxWaitMs) { await new Promise((r) => setTimeout(r, wait + 250)); continue; }
      break;
    }
    if (!res.ok || !res.body) {
      const detail = (await res.text().catch(() => "")).slice(0, 160).replace(/\s+/g, " ");
      throw new LlmUnavailable(this.id, `HTTP ${res.status} ${detail}`);
    }
    const dec = new TextDecoder();
    const reader = res.body.getReader();
    let buf = "", out = "", pending = "", usage: { p?: number; c?: number } = {};
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        let j: any; try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw new LlmUnavailable(this.id, String(j.error.message ?? "stream error"));
        const text: string | undefined = j.choices?.[0]?.delta?.content;
        if (text) {
          // gpt-oss cites in its own style (【2†L1-L4】); hold back an unclosed bracket until it closes so
          // the citation can be rewritten to the [2] the UI and verifier expect.
          pending += text;
          const open = Math.max(pending.lastIndexOf("["), pending.lastIndexOf("【"));
          const cut = open >= 0 && !/[\]】]/.test(pending.slice(open)) && pending.length - open < 40 ? open : pending.length;
          const t = normalizeCitations(pending.slice(0, cut));
          pending = pending.slice(cut);
          if (t) { out += t; yield { type: "text", text: t }; }
        }
        if (j.usage) usage = { p: j.usage.prompt_tokens, c: j.usage.completion_tokens };
      }
    }
    if (pending) { const t = normalizeCitations(pending); out += t; yield { type: "text", text: t }; }
    if (!out) throw new LlmUnavailable(this.id, "empty response");
    yield { type: "usage", inputTokens: usage.p ?? estimateTokens(req.system + req.user), outputTokens: usage.c ?? estimateTokens(out) };
  }
}

// ---- Fallback chain ----------------------------------------------------------------------------
const COOLDOWN_MS = Number(process.env.LLM_COOLDOWN_MS ?? 30_000);
const cooldownUntil = new Map<string, number>();
export const resetCooldowns = () => cooldownUntil.clear();

/**
 * Tries providers in order. A provider that fails BEFORE producing any text is skipped (and cooled
 * down, so a rate-limited provider doesn't add latency to every request). Once text has been
 * streamed to the user, a failure is surfaced: silently restarting on another model would splice
 * two different answers together.
 */
export class ChainLlm implements Llm {
  private used: string;
  readonly failures: string[] = [];
  constructor(private providers: Llm[]) { this.used = providers[0]?.name ?? "none"; }
  get name() { return this.used; }

  async *stream(req: LlmRequest): AsyncGenerator<LlmEvent> {
    const now = Date.now();
    const ready = this.providers.filter((p) => (cooldownUntil.get(p.name) ?? 0) <= now);
    // If everything is cooling down, try them all rather than failing outright.
    const order = ready.length ? ready : this.providers;
    let lastErr: unknown;
    for (const p of order) {
      let started = false;
      try {
        for await (const ev of p.stream(req)) { started = true; this.used = p.name; yield ev; }
        return;
      } catch (e) {
        if (started || !(e instanceof LlmUnavailable)) throw e;
        cooldownUntil.set(p.name, Date.now() + COOLDOWN_MS);
        this.failures.push(e.message);
        console.warn(`[llm] ${e.message} - falling back`);
        lastErr = e;
      }
    }
    throw lastErr ?? new Error("no LLM providers configured");
  }
}

export function configuredProviders(): string[] {
  return Object.entries(PRESETS)
    .filter(([id, p]) => (p.keyEnv ? !!process.env[p.keyEnv] : id === "ollama" && (!!process.env.OLLAMA_MODEL || (process.env.LLM_CHAIN ?? "").includes("ollama"))))
    .map(([id]) => id);
}

function makeProvider(id: string): Llm | null {
  if (id === "anthropic") return process.env.ANTHROPIC_API_KEY ? new AnthropicLlm() : null;
  if (id === "mock") return new MockLlm();
  const p = PRESETS[id];
  if (!p) throw new Error(`unknown LLM provider "${id}" (known: ${[...Object.keys(PRESETS), "anthropic", "mock"].join(", ")})`);
  const key = p.keyEnv ? process.env[p.keyEnv] ?? null : null;
  if (p.keyEnv && !key) return null;
  const up = id.toUpperCase();
  const model = process.env[`${up}_MODEL`] ?? p.model;
  // Reasoning models (gpt-oss, Gemini) spend max_tokens on hidden thinking first; keep it short so the
  // answer isn't truncated. Both accept reasoning_effort on their OpenAI-compatible endpoints.
  const extra: Record<string, unknown> = /gpt-oss|gemini/.test(model) ? { reasoning_effort: "low" } : {};
  return new OpenAICompatLlm(id, process.env[`${up}_BASE_URL`] ?? p.baseUrl, key, model, extra);
}

const chainIds = (): string[] =>
  (process.env.LLM_CHAIN ?? [...configuredProviders(), ...(process.env.ANTHROPIC_API_KEY ? ["anthropic"] : [])].join(","))
    .split(",").map((x) => x.trim()).filter(Boolean);

const ANTHROPIC_URL = "https://api.anthropic.com";
/** Who receives the text when provider `id` is used, given its current address and model. */
export function serviceFor(id: string): AiService {
  if (id === "mock") return BUILT_IN;
  if (id === "anthropic") return describeService(id, process.env.ANTHROPIC_BASE_URL || ANTHROPIC_URL, ANTHROPIC_URL);
  const p = PRESETS[id];
  if (!p) throw new Error(`unknown LLM provider "${id}"`);
  const up = id.toUpperCase();
  return describeService(id, process.env[`${up}_BASE_URL`] ?? p.baseUrl, p.baseUrl, process.env[`${up}_MODEL`] ?? p.model);
}

/**
 * LLM_CHAIN="groq,gemini,openrouter" (anything unconfigured is skipped). Mock is appended unless
 * LLM_MOCK_FALLBACK=0. Providers the workspace's policy rules out are never in the chain; if that
 * leaves none, the offline mock answers, whatever LLM_MOCK_FALLBACK says.
 */
export function buildChain(policy: AiPolicy = "any"): ChainLlm {
  const configured = chainIds().filter((id) => makeProvider(id));
  const allowed = configured.filter((id) => allows(policy, serviceFor(id)));
  const list = allowed.map((id) => makeProvider(id)!);
  if (process.env.LLM_MOCK_FALLBACK !== "0" || (configured.length && !allowed.length)) list.push(new MockLlm());
  return new ChainLlm(list);
}

/** The services that would answer under `policy`, in the order they're tried. */
export function answerServices(policy: AiPolicy = "any"): AiService[] {
  const p = config.llmProvider;
  const ids = p === "chain" ? chainIds().filter((id) => makeProvider(id)) : [p];
  const out = ids.map(serviceFor).filter((s) => allows(policy, s));
  return out.length ? out : [BUILT_IN];
}

export function getLlm(policy: AiPolicy = "any"): Llm {
  const p = config.llmProvider;
  if (p === "mock") return new MockLlm();
  if (p === "chain") return buildChain(policy);
  if (!allows(policy, serviceFor(p))) return new MockLlm();
  if (p === "anthropic") return new AnthropicLlm();
  const single = makeProvider(p);
  if (!single) throw new Error(`LLM_PROVIDER=${p} but its API key is not set`);
  return single;
}

/** Only Anthropic is priced; free-tier and local providers are reported as $0. */
export function costUsd(inTok: number, outTok: number, modelName: string = config.answerModel): number {
  if (!modelName.startsWith("claude")) return 0;
  return (inTok * config.priceIn + outTok * config.priceOut) / 1_000_000;
}
