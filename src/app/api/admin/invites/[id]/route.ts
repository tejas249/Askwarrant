import { NextResponse } from "next/server";
import { apiAdmin, isUuid } from "@/lib/api";
import { revokeInvite } from "@/lib/team";

/** DELETE /api/admin/invites/:id — revokes a pending invite (its link stops working). */
export async function DELETE(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  if (!isUuid(id) || !(await revokeInvite(a.db, a.user.orgId, id))) return NextResponse.json({ error: "Invite not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
