/**
 * Which outside AI services may see a workspace's text, and what each one says it does with it.
 *
 * The facts below come from each provider's own terms (linked, checked December 2026). Anything not
 * stated there, or sent to a non-default address, counts as "unknown", which the stricter policies
 * treat the same as "may train".
 */
export type AiPolicy = "any" | "no_training" | "local";
export const AI_POLICIES: AiPolicy[] = ["any", "no_training", "local"];

export interface AiService {
  id: string;
  /** Who receives the text, e.g. "Groq". */
  name: string;
  /** true when the text stays on machines the operator runs. */
  local: boolean;
  training: "no" | "may" | "unknown";
  /** What happens to the text there, in plain words. */
  note: string;
  terms?: string;
}

type Facts = Pick<AiService, "name" | "training" | "note" | "terms">;
const FACTS: Record<string, Facts> = {
  groq: { name: "Groq", training: "no", terms: "https://console.groq.com/docs/your-data",
    note: "Doesn't train on it. Not kept by default, but can be logged for up to 30 days to fix faults or investigate abuse." },
  gemini: { name: "Google Gemini", training: "may", terms: "https://ai.google.dev/gemini-api/terms",
    note: "On the free tier, Google may use it to improve its products, and people at Google may read it." },
  openrouter: { name: "OpenRouter", training: "may", terms: "https://openrouter.ai/docs/features/privacy-and-logging",
    note: "Passes it to another company's model. Some of the free models may train on it." },
  cerebras: { name: "Cerebras", training: "unknown", terms: "https://www.cerebras.ai/privacy-policy",
    note: "Says it doesn't keep it. Its privacy policy doesn't say whether it's used for training." },
  anthropic: { name: "Anthropic", training: "no", terms: "https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training",
    note: "Doesn't train on it by default." },
  openai: { name: "OpenAI", training: "no", terms: "https://platform.openai.com/docs/guides/your-data",
    note: "Doesn't train on it. Kept for up to 30 days to check for abuse." },
};

const list = (v: string | undefined) => (v ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
const family = (id: string) => id.replace(/_(fast|lite)$/, "");

/** This machine, or a host the operator lists in LOCAL_AI_HOSTS (e.g. an Ollama container). */
export function isLocalUrl(url: string): boolean {
  let h: string;
  try { h = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, ""); } catch { return false; }
  return h === "localhost" || h.endsWith(".localhost") || h === "::1" || /^127\.\d+\.\d+\.\d+$/.test(h)
    || h === "host.docker.internal" || list(process.env.LOCAL_AI_HOSTS).includes(h);
}

export const BUILT_IN: AiService = {
  id: "mock", name: "the built-in answerer", local: true, training: "no",
  note: "Runs inside Askwarrant and quotes your documents directly. Nothing is sent anywhere.",
};

/** Describes the service behind a provider id at the address it is actually configured to use. */
export function describeService(id: string, url: string, defaultUrl: string, model = ""): AiService {
  if (id === "mock") return BUILT_IN;
  // Ollama's "-cloud" models are forwarded to its hosted service even through a local address.
  const forwarded = /[-:]cloud$/.test(model);
  if (isLocalUrl(url) && !forwarded) {
    return { id, name: "a model on our own server", local: true, training: "no", note: "Stays on servers we run." };
  }
  const known = url.replace(/\/$/, "") === defaultUrl.replace(/\/$/, "") ? FACTS[family(id)] : undefined;
  const base: Facts = known ?? {
    name: forwarded ? "Ollama Cloud" : hostOf(url), training: "unknown", note: "We don't have a statement of what this service does with it.",
  };
  // The operator vouches for a plan or contract the app can't see, e.g. a paid Gemini key.
  if (base.training !== "no" && list(process.env.NO_TRAINING_PROVIDERS).includes(family(id))) {
    return { id, local: false, ...base, training: "no", note: "Used on a plan that doesn't allow training on it. It may be logged for a limited time to check for abuse." };
  }
  return { id, local: false, ...base };
}
const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return "an unrecognised service"; } };

export const allows = (policy: AiPolicy, s: AiService): boolean =>
  policy === "any" || s.local || (policy === "no_training" && s.training === "no");

const join = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** One entry per company, in the order they're tried. */
export function uniqueServices(services: AiService[]): AiService[] {
  return services.filter((s, i) => services.findIndex((o) => o.name === s.name) === i);
}

/** "Answers are written by Groq and Google Gemini. Google Gemini may use …" */
export function summarize(services: AiService[]): string {
  const all = uniqueServices(services);
  const outside = all.filter((s) => !s.local);
  if (!outside.length) return `Answers in this workspace are written by ${join(all.map((s) => s.name))}. Nothing you upload or ask is sent to an outside AI company.`;
  const risky = outside.filter((s) => s.training !== "no");
  const who = `Answers in this workspace are written by ${join(outside.map((s) => s.name))}.`;
  if (!risky.length) return `${who} ${outside.length === 1 ? "It doesn't" : "They don't"} train on your data.`;
  const may = risky.filter((s) => s.training === "may"), unknown = risky.filter((s) => s.training === "unknown");
  return [who,
    may.length ? `${join(may.map((s) => s.name))} may use the text it receives to improve its products.` : "",
    unknown.length ? `We can't confirm whether ${join(unknown.map((s) => s.name))} trains on it.` : ""].filter(Boolean).join(" ");
}
