import { NextResponse } from "next/server";
import { apiUser, isUuid } from "@/lib/api";
import { documentFile } from "@/lib/documents";

/** GET /api/documents/:id/file?v=2 — the uploaded file. Always a download: an uploaded page must never run on this site. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const v = new URL(req.url).searchParams.get("v");
  const f = isUuid(id) && (v === null || /^\d{1,9}$/.test(v)) ? await documentFile(a.db, a.user, id, v === null ? undefined : Number(v)) : null;
  if (!f) return NextResponse.json({ error: "not found" }, { status: 404 });
  return new Response(new Uint8Array(f.bytes), { headers: {
    "content-type": "application/octet-stream", "cache-control": "private, no-store",
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`,
  } });
}
