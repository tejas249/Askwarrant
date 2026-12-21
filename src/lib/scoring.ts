// Answer matching for evals. Models emit typographic quotes, non-breaking/narrow spaces and Unicode
// hyphens ("eu‑west‑1"), so compare on a normalised form. A needle may list accepted alternatives with
// "|" ("3 years|three years").
export const norm = (t: string) =>
  t.toLowerCase()
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\*\*|__/g, "")                  // markdown emphasis
    .replace(/\s+/g, " ");

export const has = (hay: string, needle: string) => {
  const h = norm(hay);
  return needle.split("|").some((alt) => h.includes(norm(alt)));
};
