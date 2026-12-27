import { NextResponse } from "next/server";
import { apiUser, handle, isUuid } from "@/lib/api";
import { removeConnection } from "@/lib/connections";

/** DELETE /api/connections/:id?documents=keep|delete */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const documents = new URL(req.url).searchParams.get("documents");
  if (!isUuid(id) || (documents !== "keep" && documents !== "delete")) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => removeConnection(a.db, a.user, id, documents));
}
