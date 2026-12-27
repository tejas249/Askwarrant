import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteAccount } from "@/lib/account";
import { apiUser, handle } from "@/lib/api";
import { hit, LIMITS, tooMany } from "@/lib/ratelimit";
import { endSession } from "@/lib/session";

const Body = z.object({ password: z.string().max(200).optional(), email: z.string().max(300).optional(), transferTo: z.string().uuid().optional() });

/** DELETE /api/me/account { password | email, transferTo? } — permanent. */
export async function DELETE(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const v = await hit(a.db, `confirm:${a.user.id}`, LIMITS.loginFailures);
  if (!v.ok) return tooMany(v, "attempts");
  const res = await handle(() => deleteAccount(a.db, a.user, b.data, b.data.transferTo));
  return res.ok ? endSession(res) : res;
}
