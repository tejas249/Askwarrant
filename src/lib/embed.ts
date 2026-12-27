import { config, EMBED_DIM } from "./config";
import { contentTerms } from "./text";
import { allows, BUILT_IN, describeService, type AiPolicy, type AiService } from "./ai-policy";

// FNV-1a 32-bit
function fnv(s: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

/**
 * Offline embedder: signed feature hashing of stemmed unigrams + bigrams, sublinear tf, L2-normalised.
 * It captures lexical overlap, not semantics. It exists so dev, tests and CI need no API key and
 * produce deterministic numbers. Set EMBED_PROVIDER=gemini or openai to search by meaning.
 */
export function localEmbed(text: string): number[] {
  const terms = contentTerms(text);
  const counts = new Map<string, number>();
  for (let i = 0; i < terms.length; i++) {
    counts.set(terms[i], (counts.get(terms[i]) ?? 0) + 1);
    if (i + 1 < terms.length) { const bg = terms[i] + "_" + terms[i + 1]; counts.set(bg, (counts.get(bg) ?? 0) + 0.5); }
  }
  const v = new Array<number>(EMBED_DIM).fill(0);
  for (const [t, c] of counts) {
    const h = fnv(t);
    const sign = fnv(t, 0x9e3779b1) & 1 ? 1 : -1;
    v[h % EMBED_DIM] += sign * (1 + Math.log(c));
  }
  const norm = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1;
  return v.map((x) => Number((x / norm).toFixed(6)));
}

const PRESETS = {
  openai: { url: "https://api.openai.com/v1", model: "text-embedding-3-small", keyEnv: "OPENAI_API_KEY" },
  // Same key as Gemini answers. On the free tier Google may use the text, so stricter workspaces don't get it.
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-embedding-2", keyEnv: "GEMINI_API_KEY" },
} as const;
type Remote = keyof typeof PRESETS;
const remote = (): Remote | null => (config.embedProvider === "local" ? null : config.embedProvider);
const urlOf = (p: Remote) => (process.env.EMBED_BASE_URL || PRESETS[p].url).replace(/\/$/, "");
const modelOf = (p: Remote) => process.env.EMBED_MODEL || PRESETS[p].model;

async function remoteEmbed(p: Remote, texts: string[]): Promise<number[][]> {
  const key = process.env[PRESETS[p].keyEnv];
  if (!key) throw new Error(`EMBED_PROVIDER=${p} requires ${PRESETS[p].keyEnv}`);
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 96) {
    const batch = texts.slice(i, i + 96);
    let res!: Response;
    // Free tiers limit requests per minute, so a short wait usually clears it.
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch(`${urlOf(p)}/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: modelOf(p), input: batch, dimensions: EMBED_DIM }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.status !== 429 && res.status < 500) break;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
    if (!res.ok) throw new Error(`embeddings ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as { data: { embedding: number[]; index?: number }[] };
    if (json.data?.length !== batch.length) throw new Error("embeddings: unexpected number of results");
    json.data.map((d, n) => ({ e: d.embedding, n: d.index ?? n })).sort((a, b) => a.n - b.n).forEach((d) => out.push(d.e));
  }
  return out;
}

/** Who receives text to index it for search, when a workspace allows it. */
export const embedService = (): AiService => {
  const p = remote();
  return p ? describeService(p, urlOf(p), PRESETS[p].url) : BUILT_IN;
};
export const embedAllowed = (policy: AiPolicy) => allows(policy, embedService());

export interface Embedder {
  /** Stored with each vector: "local", or "provider:model". */
  id: string;
  embed(texts: string[]): Promise<number[][]>;
}
const LOCAL: Embedder = { id: "local", embed: async (texts) => texts.map(localEmbed) };
/** The embedder for a workspace: the configured service if its AI setting allows that, or else the built-in one. */
export function embedderFor(policy: AiPolicy): Embedder {
  const p = remote();
  if (!p || !embedAllowed(policy)) return LOCAL;
  return { id: `${p}:${modelOf(p)}`, embed: async (texts) => (texts.length ? remoteEmbed(p, texts) : []) };
}
export const embed = (texts: string[], policy: AiPolicy = "any") => embedderFor(policy).embed(texts);
export const embedOne = async (t: string, policy: AiPolicy = "any") => (await embed([t], policy))[0];
