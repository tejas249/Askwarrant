import { NextResponse } from "next/server";
import { z } from "zod";
import { changePassword } from "@/lib/account";
import { apiUser, handle } from "@/lib/api";
import { clear, hit, LIMITS, tooMany } from "@/lib/ratelimit";
import { setSession } from "@/lib/session";

const Body = z.object({ current: z.string().max(200), next: z.string().max(200) });

/** POST /api/me/password { current, next } — other devices are signed out. */
export async function POST(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Please check the form and try again." }, { status: 400 });
  const key = `confirm:${a.user.id}`, v = await hit(a.db, key, LIMITS.loginFailures);
  if (!v.ok) return tooMany(v, "attempts");
  const res = await handle(() => changePassword(a.db, a.user, b.data.current, b.data.next));
  if (!res.ok) return res;
  await clear(a.db, key);
  return setSession(res, a.user.id, a.via);
}
