export type SourceType = "markdown" | "pdf" | "text";

export function detectType(filename: string, mime?: string): SourceType {
  const f = filename.toLowerCase();
  if (f.endsWith(".pdf") || mime === "application/pdf") return "pdf";
  if (f.endsWith(".md") || f.endsWith(".markdown") || mime === "text/markdown") return "markdown";
  return "text";
}

/** Returns markdown-ish text. PDFs become one "## Page N" section per page. */
export async function parseToMarkdown(bytes: Uint8Array, type: SourceType): Promise<string> {
  if (type !== "pdf") return new TextDecoder("utf-8").decode(bytes);
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(text) ? text : [text];
  return pages
    .map((t, i) => `## Page ${i + 1}\n\n${t.replace(/[ \t]+\n/g, "\n").trim()}`)
    .filter((p) => p.replace(/^## Page \d+\s*/, "").length > 0)
    .join("\n\n");
}
