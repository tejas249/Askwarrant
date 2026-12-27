import path from "node:path";

export type FileType = "markdown" | "pdf" | "text" | "docx" | "html";
/** Also what a document imported from another app is. */
export type SourceType = FileType | "notion" | "slack" | "drive";

export const MAX_TEXT = 5_000_000;
/** Scanned pages take seconds each to read, and hosts limit how long a request may run. */
export const OCR_MAX_PAGES = 30;
const OCR_BUDGET_MS = 40_000;
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function detectType(filename: string, mime?: string): FileType {
  const f = filename.toLowerCase();
  if (f.endsWith(".pdf") || mime === "application/pdf") return "pdf";
  if (f.endsWith(".docx") || mime === DOCX_MIME) return "docx";
  if (f.endsWith(".html") || f.endsWith(".htm") || mime === "text/html") return "html";
  if (f.endsWith(".md") || f.endsWith(".markdown") || mime === "text/markdown") return "markdown";
  return "text";
}

/** Returns markdown-ish text. PDFs become one "## Page N" section per page. Throws with a message for the person uploading. */
export async function parseToMarkdown(bytes: Uint8Array, type: FileType): Promise<string> {
  const text = type === "pdf" ? await parsePdf(bytes) : type === "docx" ? await parseDocx(bytes)
    : type === "html" ? await htmlToMarkdown(new TextDecoder().decode(bytes)) : decodeText(bytes);
  if (text.length > MAX_TEXT) throw new Error("This document has too much text. Split it into smaller files.");
  return text;
}

function decodeText(bytes: Uint8Array): string {
  // A NUL early on means it isn't text: an old .doc, an image, a spreadsheet…
  if (bytes.subarray(0, 4096).includes(0)) throw new Error("This kind of file can't be read. Use PDF, Word (.docx), Markdown, HTML or plain text.");
  return new TextDecoder("utf-8").decode(bytes);
}

export async function htmlToMarkdown(html: string): Promise<string> {
  const { default: Turndown } = await import("turndown");
  // @ts-expect-error no types published
  const { gfm } = await import("turndown-plugin-gfm");
  const td = new Turndown({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
  td.use(gfm);
  td.remove(["script", "style", "noscript", "iframe", "head", "title"] as any);
  td.addRule("no-images", { filter: "img", replacement: (_: string, n: any) => n.getAttribute?.("alt") ?? "" });
  return td.turndown(html).trim();
}

/** Total size a zip says it unpacks to, from its central directory. */
export function unzippedSize(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let total = 0;
  for (let i = 0; i + 46 <= b.length; i++) if (v.getUint32(i, true) === 0x02014b50) { total += v.getUint32(i + 24, true); i += 45; }
  return total;
}

async function parseDocx(bytes: Uint8Array): Promise<string> {
  if (unzippedSize(bytes) > 200 * 1024 * 1024) throw new Error("This Word file is too large once unpacked.");
  const { default: mammoth } = await import("mammoth");
  let html: string;
  try {
    html = (await mammoth.convertToHtml({ buffer: Buffer.from(bytes) }, { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) })).value;
  } catch { throw new Error("This Word file couldn't be opened. Check it isn't damaged or password-protected."); }
  // Word tables have no header row, which Markdown tables need: treat the first row as one.
  html = html.replace(/<table>\s*(?:<tbody>)?\s*<tr>([\s\S]*?)<\/tr>/g, (_, row: string) => `<table><tr>${row.replace(/<(\/?)td\b/g, "<$1th")}</tr>`)
    .replace(/<(t[hd])([^>]*)>([\s\S]*?)<\/\1>/g, (_, tag, attrs, body: string) => `<${tag}${attrs}>${body.replace(/<\/p>\s*<p>/g, " ").replace(/<\/?p>/g, "")}</${tag}>`);
  return htmlToMarkdown(html);
}

async function parsePdf(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  let pages: string[];
  try {
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: false });
    pages = Array.isArray(text) ? text : [text];
  } catch (e) {
    throw new Error(/password/i.test(String(e)) ? "This PDF is password-protected. Upload a copy without a password." : "This PDF couldn't be opened. Check it isn't damaged.");
  }
  // A page with next to no text is a picture of one.
  const scanned = pages.flatMap((t, i) => (t.trim().length < 20 ? [i] : []));
  // A blank page or two in a normal PDF isn't worth the wait; mostly blank means it was scanned.
  if (scanned.length && scanned.length >= pages.length / 2) {
    const read = await readScans(bytes, scanned.slice(0, OCR_MAX_PAGES));
    read.forEach((t, i) => { pages[i] = t; });
    if (read.size < scanned.length) pages[pages.length - 1] += `\n\n(Only ${read.size} of ${scanned.length} scanned pages could be read.)`;
  }
  return pages
    .map((t, i) => `## Page ${i + 1}\n\n${t.replace(/[ \t]+\n/g, "\n").trim()}`)
    .filter((p) => p.replace(/^## Page \d+\s*/, "").length > 0)
    .join("\n\n");
}

/** Reads pictures of pages (OCR) on this machine: nothing is sent out or downloaded. English only. */
async function readScans(bytes: Uint8Array, pages: number[]): Promise<Map<number, string>> {
  const { renderPageAsImage } = await import("unpdf");
  const { createWorker, OEM } = await import("tesseract.js");
  const until = Date.now() + OCR_BUDGET_MS, out = new Map<number, string>();
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    langPath: path.join(/* turbopackIgnore: true */ process.cwd(), "node_modules/@tesseract.js-data/eng/4.0.0_best_int"), cacheMethod: "none",
  });
  try {
    for (const i of pages) {
      if (Date.now() > until) break;
      const png = await renderPageAsImage(new Uint8Array(bytes), i + 1, { canvasImport: () => import("@napi-rs/canvas"), scale: 2 });
      out.set(i, (await worker.recognize(Buffer.from(png))).data.text.trim());
    }
  } finally { await worker.terminate(); }
  return out;
}
