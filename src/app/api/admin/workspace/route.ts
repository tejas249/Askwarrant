import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteWorkspace, renameWorkspace } from "@/lib/account";
import { apiAdmin, handle } from "@/lib/api";
import { hit, LIMITS, tooMany } from "@/lib/ratelimit";
import { endSession } from "@/lib/session";

const Rename = z.object({ name: z.string().max(500) });
const Delete = Rename.extend({ password: z.string().max(200).optional(), email: z.string().max(300).optional() });

/** PATCH /api/admin/workspace { name } */
export async function PATCH(req: Request) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const b = Rename.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Please name your workspace." }, { status: 400 });
  return handle(() => renameWorkspace(a.db, a.user, b.data.name));
}

/** DELETE /api/admin/workspace { name, password | email } — permanent, for everyone in it. */
export async function DELETE(req: Request) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const b = Delete.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const v = await hit(a.db, `confirm:${a.user.id}`, LIMITS.loginFailures);
  if (!v.ok) return tooMany(v, "attempts");
  const res = await handle(() => deleteWorkspace(a.db, a.user, b.data.name, b.data));
  return res.ok ? endSession(res) : res;
}
