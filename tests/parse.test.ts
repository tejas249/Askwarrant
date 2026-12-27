import { describe, expect, it } from "vitest";
import { crc32 } from "node:zlib";
import { createCanvas } from "@napi-rs/canvas";
import { detectType, parseToMarkdown, unzippedSize } from "../src/lib/parse";

/** Builds a minimal one-page PDF in memory so the test needs no binary fixture. */
function tinyPdf(text: string): Uint8Array {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n"; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return new TextEncoder().encode(out);
}

/** An uncompressed zip, enough for a .docx. */
function zip(files: Record<string, string>): Uint8Array {
  const out: Buffer[] = [], dir: Buffer[] = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc32(d), 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc32(d), 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    out.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22), k = Object.keys(files).length;
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(k, 8); e.writeUInt16LE(k, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...out, cd, e]));
}
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const docx = (body: string) => zip({
  "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  "word/document.xml": `<w:document ${W}><w:body>${body}</w:body></w:document>`,
});

/** A PDF whose only content is a picture of some text, as a scanner makes. */
function scannedPdf(lines: string[]): Uint8Array {
  const w = 1000, h = 400, c = createCanvas(w, h), x = c.getContext("2d");
  x.fillStyle = "white"; x.fillRect(0, 0, w, h); x.fillStyle = "black"; x.font = "40px Arial, Helvetica, sans-serif";
  lines.forEach((l, i) => x.fillText(l, 40, 90 + i * 70));
  const jpg = c.toBuffer("image/jpeg", 95), parts: Buffer[] = [Buffer.from("%PDF-1.4\n")], offs: number[] = [];
  const add = (n: number, head: string, stream?: Buffer) => {
    offs.push(Buffer.concat(parts).length);
    parts.push(Buffer.from(`${n} 0 obj\n${head}\n`), ...(stream ? [Buffer.from("stream\n"), stream, Buffer.from("\nendstream\n")] : []), Buffer.from("endobj\n"));
  };
  const draw = Buffer.from("q 500 0 0 200 0 0 cm /I Do Q");
  add(1, "<< /Type /Catalog /Pages 2 0 R >>"); add(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  add(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 200] /Contents 4 0 R /Resources << /XObject << /I 5 0 R >> >> >>");
  add(4, `<< /Length ${draw.length} >>`, draw);
  add(5, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
  const at = Buffer.concat(parts).length;
  parts.push(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${at}\n%%EOF`));
  return new Uint8Array(Buffer.concat(parts));
}

describe("parsing", () => {
  it("extracts PDF text, one section per page", async () => {
    const md = await parseToMarkdown(tinyPdf("The Quokka rollout budget is 12 thousand dollars."), "pdf");
    expect(md).toBe("## Page 1\n\nThe Quokka rollout budget is 12 thousand dollars.");
  });
  it("detects types by extension and mime", () => {
    expect(detectType("a.PDF")).toBe("pdf");
    expect(detectType("notes.md")).toBe("markdown");
    expect(detectType("x.txt")).toBe("text");
    expect(detectType("blob", "application/pdf")).toBe("pdf");
  });
  it("reads Word files, tables included", async () => {
    const row = (...c: string[]) => `<w:tr>${c.map((t) => `<w:tc>${p(t)}</w:tc>`).join("")}</w:tr>`;
    const file = docx(`${p("The numbat budget is 9 thousand dollars.")}<w:tbl>${row("Role", "Days")}${row("Engineer", "25")}</w:tbl>`);
    const md = await parseToMarkdown(file, detectType("a.docx"));
    expect(md).toContain("The numbat budget is 9 thousand dollars.");
    expect(md).toMatch(/\| Role \| Days \|\n\| --- \| --- \|\n\| Engineer \| 25 \|/);
    expect(unzippedSize(file)).toBeGreaterThan(300);
  });
  it("reads web pages without their scripts", async () => {
    const html = "<title>x</title><h2>Leave</h2><script>steal()</script><p>Take <b>25</b> days.</p>";
    expect(await parseToMarkdown(new TextEncoder().encode(html), detectType("a.html"))).toBe("## Leave\n\nTake **25** days.");
  });
  it("reads a scanned PDF", async () => {
    const md = await parseToMarkdown(scannedPdf(["The wombat allowance is 250 dollars", "and is paid every March."]), "pdf");
    expect(md).toContain("wombat allowance is 250 dollars");
  }, 30_000);
  it("explains files it can't read", async () => {
    await expect(parseToMarkdown(new Uint8Array([0xd0, 0xcf, 0, 0]), "text")).rejects.toThrow(/can't be read/);
    await expect(parseToMarkdown(new Uint8Array([1, 2, 3]), "docx")).rejects.toThrow(/Word file/);
    await expect(parseToMarkdown(new Uint8Array([1, 2, 3]), "pdf")).rejects.toThrow(/PDF/);
  });
});
