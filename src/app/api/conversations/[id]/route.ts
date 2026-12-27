import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, handle, isUuid } from "@/lib/api";
import { deleteConversation, renameConversation } from "@/lib/conversations";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ title: z.string().max(500) });

/** PATCH /api/conversations/:id { title } */
export async function PATCH(req: Request, ctx: Ctx) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!isUuid(id) || !b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => renameConversation(a.db, a.user, id, b.data.title));
}

/** DELETE /api/conversations/:id — the chat with its questions, answers and ratings. */
export async function DELETE(_: Request, ctx: Ctx) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => deleteConversation(a.db, a.user, id));
}
