import { config } from "./config";
import { contentTerms } from "./text";

/** Anything with the text of a retrieved chunk; lets the gate run on Hits or on parsed prompt sources. */
export interface Passage { heading: string | null; content: string }

/**
 * Cheap "do the retrieved sources even mention what was asked?" check: the fraction of the question's
 * content terms found in the best single passage, plus every proper noun / acronym / number in the
 * question must appear somewhere in the sources.
 */
export function supportScore(question: string, hits: Passage[]): { coverage: number; missingEntities: string[] } {
  const qTerms = [...new Set(contentTerms(question))];
  if (!qTerms.length || !hits.length) return { coverage: 0, missingEntities: [] };
  const hitTerms = hits.map((h) => new Set(contentTerms((h.heading ?? "") + " " + h.content)));
  const all = new Set(hitTerms.flatMap((s) => [...s]));
  const coverage = Math.max(...hitTerms.map((s) => qTerms.filter((t) => s.has(t)).length / qTerms.length));
  // Entities: capitalised words (not sentence-initial), acronyms, and anything with a digit.
  const words = question.match(/[A-Za-z0-9$%.,'-]+/g) ?? [];
  const entities = words.filter((w, i) => (i > 0 && /^[A-Z]/.test(w)) || /^[A-Z]{2,}/.test(w) || /\d/.test(w));
  const missingEntities = entities.filter((e) => { const t = contentTerms(e)[0]; return !!t && !all.has(t); });
  return { coverage, missingEntities };
}

export const MIN_COVERAGE = 0.5;

/**
 * strict:  question words must appear in a retrieved passage. Cheap, but refuses paraphrases
 *          ("which city hosts our main office?" shares no words with "headquarters is in Austin").
 * lenient: refuse only when nothing was retrieved or the question names an entity/number absent from
 *          every source; the model, told to say "I don't know", decides the rest.
 *
 * Default: lenient with a real model, strict with the offline mock. Measured on Groq gpt-oss-120b,
 * lenient took paraphrase correctness from 0.33 to 0.80 with "I don't know" accuracy unchanged at 1.00
 * (8 + 15 cases, one run). The offline mock cannot judge relevance, so it stays strict.
 * ANSWER_GATE=strict|lenient overrides.
 */
export type Gate = "strict" | "lenient";
export function gateMode(): Gate {
  const v = process.env.ANSWER_GATE;
  if (v === "strict" || v === "lenient") return v;
  return config.llmProvider === "mock" ? "strict" : "lenient";
}

export function isSupported(question: string, hits: Passage[], gate: Gate = gateMode()): boolean {
  if (!hits.length) return false;
  const s = supportScore(question, hits);
  if (s.missingEntities.length) return false;
  return gate === "lenient" || s.coverage >= MIN_COVERAGE;
}
