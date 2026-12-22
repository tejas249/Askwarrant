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
 * produce deterministic numbers. Production should set EMBED_PROVIDER=openai.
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

async function openaiEmbed(texts: string[]): Promise<number[][]> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("EMBED_PROVIDER=openai requires OPENAI_API_KEY");
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 96) {
    const res = await fetch(`${config.embedBaseUrl}/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: config.embedModel, input: texts.slice(i, i + 96), dimensions: EMBED_DIM }),
    });
    if (!res.ok) throw new Error(`embeddings ${res.status}: ${await res.text()}`);
    const json = (await res.json()) as { data: { embedding: number[]; index: number }[] };
    json.data.sort((a, b) => a.index - b.index).forEach((d) => out.push(d.embedding));
  }
  return out;
}

const OPENAI_URL = "https://api.openai.com/v1";
/** Who receives text to index it for search. */
export const embedService = (): AiService =>
  config.embedProvider === "openai" ? describeService("openai", config.embedBaseUrl, OPENAI_URL) : BUILT_IN;
export const embedAllowed = (policy: AiPolicy) => allows(policy, embedService());

export async function embed(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  return config.embedProvider === "openai" ? openaiEmbed(texts) : texts.map(localEmbed);
}
export const embedOne = async (t: string) => (await embed([t]))[0];
