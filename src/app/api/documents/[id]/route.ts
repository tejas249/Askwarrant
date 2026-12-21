import { NextResponse } from "next/server";
import { apiUser } from "@/lib/api";
import { deleteDocument } from "@/lib/ingest";

export async function DELETE(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const ok = await deleteDocument(a.db, a.user.orgId, a.user, id);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "not found or not allowed" }, { status: 404 });
}
