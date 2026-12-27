import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { mustUseSso } from "@/lib/auth";
import { setSession } from "@/lib/session";
import { completeReset } from "@/lib/signup";
import { TeamError } from "@/lib/team";
import { clientIp, hit, LIMITS, tooMany } from "@/lib/ratelimit";

const Body = z.object({ token: z.string().min(10).max(100), password: z.string().max(200) });

/** POST /api/auth/reset/complete — sets a new password from an emailed link, and signs in. */
export async function POST(req: Request) {
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Please check the form and try again." }, { status: 400 });
  const rl = await hit(await getDb(), `link:${clientIp(req)}`, LIMITS.linkPerIp);
  if (!rl.ok) return tooMany(rl, "attempts");
  try {
    const db = await getDb();
    const user = await completeReset(db, b.data.token, b.data.password);
    if (await mustUseSso(db, user)) return NextResponse.json({ ok: true, next: "/login?error=sso_required" });
    return setSession(NextResponse.json({ ok: true }), user.id, "password");
  } catch (e) {
    if (e instanceof TeamError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
