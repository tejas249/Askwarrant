import { NextResponse } from "next/server";
import { apiUser, handle, isUuid } from "@/lib/api";
import { revokeKey } from "@/lib/api-keys";

/** DELETE /api/me/keys/:id */
export async function DELETE(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Key not found" }, { status: 404 });
  return handle(() => revokeKey(a.db, a.user, id));
}
