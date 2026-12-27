import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, handle, isUuid } from "@/lib/api";
import { setSharing } from "@/lib/sharing";

const Ids = z.array(z.string().uuid()).max(1000);
const Body = z.object({ groupIds: Ids, userIds: Ids });

/** PUT /api/documents/:id/sharing { groupIds, userIds } — replaces who can read it. Owner only. */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!isUuid(id) || !b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => setSharing(a.db, a.user, id, b.data));
}
