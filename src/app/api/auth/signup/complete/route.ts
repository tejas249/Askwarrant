import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { setSession } from "@/lib/session";
import { completeSignup } from "@/lib/signup";
import { TeamError } from "@/lib/team";
import { clientIp, hit, LIMITS, tooMany } from "@/lib/ratelimit";

const Body = z.object({
  token: z.string().min(10).max(100), name: z.string().max(100), password: z.string().max(200),
  workspace: z.string().max(200).optional(), inviteId: z.string().uuid().optional(),
});

/** POST /api/auth/signup/complete — creates the account an emailed link was for, and signs in. */
export async function POST(req: Request) {
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Please check the form and try again." }, { status: 400 });
  const rl = await hit(await getDb(), `link:${clientIp(req)}`, LIMITS.linkPerIp);
  if (!rl.ok) return tooMany(rl, "attempts");
  try {
    const user = await completeSignup(await getDb(), b.data.token, b.data);
    return setSession(NextResponse.json({ ok: true }), user.id, "password");
  } catch (e) {
    if (e instanceof TeamError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
