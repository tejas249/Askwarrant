import { describe, expect, it } from "vitest";
import { detectType, parseToMarkdown } from "../src/lib/parse";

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
});
