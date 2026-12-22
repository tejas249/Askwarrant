import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAdmin, handle, isUuid } from "@/lib/api";
import { deleteMember, updateMember } from "@/lib/team";

const Body = z.object({
  role: z.enum(["admin", "member"]).optional(),
  groupIds: z.array(z.string().uuid()).optional(),
  active: z.boolean().optional(),
});

const DeleteBody = z.discriminatedUnion("documents", [
  z.object({ documents: z.literal("delete") }),
  z.object({ documents: z.literal("transfer"), transferTo: z.string().uuid(), includePrivate: z.boolean().default(false) }),
]);

/** PATCH /api/admin/members/:id { role?, groupIds?, active? } */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!isUuid(id) || !b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => updateMember(a.db, a.user, id, b.data));
}

/**
 * DELETE /api/admin/members/:id — permanently deletes a deactivated member.
 * Body: { documents: "delete" } or { documents: "transfer", transferTo, includePrivate? }; required if they own any.
 */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Member not found" }, { status: 404 });
  const raw = await req.text();
  if (!raw) return handle(() => deleteMember(a.db, a.user, id));
  let json: unknown = null;
  try { json = JSON.parse(raw); } catch { /* rejected below */ }
  const b = DeleteBody.safeParse(json);
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => deleteMember(a.db, a.user, id, b.data));
}
