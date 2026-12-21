import { config } from "./config";

export interface Chunk { ord: number; heading: string | null; content: string }
export interface ChunkOpts { maxChars?: number; overlapChars?: number }

interface Section { heading: string | null; body: string }

/** Split markdown into sections by heading, keeping a breadcrumb like "Handbook > Security". */
function sections(md: string): Section[] {
  const out: Section[] = [];
  const stack: { level: number; text: string }[] = [];
  let cur: Section = { heading: null, body: "" };
  let inFence = false;
  for (const line of md.replace(/\r\n/g, "\n").split("\n")) {
    if (/^```/.test(line)) inFence = !inFence;
    const m = !inFence && /^(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (m) {
      if (cur.body.trim()) out.push(cur);
      const level = m[1].length;
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, text: m[2] });
      cur = { heading: stack.map((s) => s.text).join(" > "), body: "" };
    } else {
      cur.body += line + "\n";
    }
  }
  if (cur.body.trim()) out.push(cur);
  return out;
}

/** Pack paragraphs into <= maxChars chunks. Oversized paragraphs are split on sentences. */
function pack(body: string, maxChars: number, overlap: number): string[] {
  const paras = body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const units: string[] = [];
  for (const p of paras) {
    if (p.length <= maxChars) { units.push(p); continue; }
    let buf = "";
    for (const s of p.split(/(?<=[.!?])\s+/)) {
      if (buf && buf.length + s.length + 1 > maxChars) { units.push(buf); buf = ""; }
      // A single sentence longer than the budget is hard-split as a last resort.
      if (s.length > maxChars) { for (let i = 0; i < s.length; i += maxChars) units.push(s.slice(i, i + maxChars)); continue; }
      buf += (buf ? " " : "") + s;
    }
    if (buf) units.push(buf);
  }
  const chunks: string[] = [];
  let cur = "";
  for (const u of units) {
    if (cur && cur.length + u.length + 2 > maxChars) {
      chunks.push(cur);
      const tail = overlap > 0 ? cur.slice(-overlap).replace(/^\S*\s/, "") : "";
      cur = tail ? tail + "\n\n" + u : u;
    } else {
      cur += (cur ? "\n\n" : "") + u;
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

export function chunkMarkdown(md: string, opts: ChunkOpts = {}): Chunk[] {
  const maxChars = opts.maxChars ?? config.chunkMaxChars;
  const overlap = opts.overlapChars ?? config.chunkOverlapChars;
  const out: Chunk[] = [];
  for (const s of sections(md)) {
    for (const content of pack(s.body, maxChars, overlap)) {
      out.push({ ord: out.length, heading: s.heading, content });
    }
  }
  return out;
}

/** The text that gets embedded: heading breadcrumb + content, so "Overview" chunks stay findable. */
export const embeddingText = (c: Chunk) => (c.heading ? `${c.heading}\n${c.content}` : c.content);
