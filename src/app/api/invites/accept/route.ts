import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { setSession } from "@/lib/session";
import { acceptInviteWithPassword, TeamError } from "@/lib/team";
import { clientIp, hit, LIMITS, tooMany } from "@/lib/ratelimit";

const Body = z.object({ token: z.string().min(10).max(100), name: z.string().max(100), password: z.string().max(200) });

/** POST /api/invites/accept { token, name, password } — joins via invite link with a password, then signs in. */
export async function POST(req: Request) {
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const rl = await hit(await getDb(), `invite:${clientIp(req)}`, LIMITS.loginFailures);
  if (!rl.ok) return tooMany(rl, "attempts");
  try {
    const user = await acceptInviteWithPassword(await getDb(), b.data.token, b.data.name, b.data.password);
    const res = NextResponse.json({ ok: true });
    setSession(res, user.id, "password");
    return res;
  } catch (e) {
    if (e instanceof TeamError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
