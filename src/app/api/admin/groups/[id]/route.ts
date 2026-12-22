import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAdmin, handle, isUuid } from "@/lib/api";
import { deleteGroup, renameGroup } from "@/lib/team";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/admin/groups/:id { name } */
export async function PATCH(req: Request, ctx: Ctx) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const b = z.object({ name: z.string() }).safeParse(await req.json().catch(() => null));
  if (!isUuid(id) || !b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => renameGroup(a.db, a.user.orgId, id, b.data.name));
}

/** DELETE /api/admin/groups/:id */
export async function DELETE(_: Request, ctx: Ctx) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => deleteGroup(a.db, a.user.orgId, id));
}
