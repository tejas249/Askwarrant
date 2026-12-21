// Shared tokenisation used by the local embedder, the lexical query builder and the
// citation verifier, so all three agree on what a "term" is.
export const STOPWORDS = new Set(
  `a an the and or but if then else of to in on at by for with from into over under about as is are was were be been being
  do does did done doing have has had having it its this that these those there here i you he she we they me my your our their
  what which who whom whose when where why how can could should would may might will shall must not no nor so than too very
  just also any all each some such only own same other more most much many long often get got us them him her`.split(/\s+/).filter(Boolean),
);

/** Very light stemmer: enough to match plural/-ing/-ed variants without a dependency. */
export function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9.,%$'-]*[a-z0-9%]|[a-z0-9]/g) ?? [])
    .map((t) => t.replace(/[.,'-]+$/g, "").replace(/'s$/, ""))
    .filter(Boolean);
}

export function contentTerms(text: string): string[] {
  return tokenize(text).filter((t) => !STOPWORDS.has(t)).map(stem);
}

export const estimateTokens = (s: string) => Math.ceil(s.length / 4);
