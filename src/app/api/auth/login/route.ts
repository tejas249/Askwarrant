import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { login, mustUseSso } from "@/lib/auth";
import { SSO_REQUIRED } from "@/lib/api";
import { setSession } from "@/lib/session";
import { clear, clientIp, hit, LIMITS, tooMany } from "@/lib/ratelimit";

const Body = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid body" }, { status: 400 });
  // Keyed by email+ip, so one attacker can't lock a user out from everywhere. Counted before checking, so
  // guesses sent in parallel all count; a correct password wipes the count.
  const key = `login:${parsed.data.email.toLowerCase()}:${clientIp(req)}`;
  const db = await getDb();
  const b = await hit(db, key, LIMITS.loginFailures);
  if (!b.ok) return tooMany(b, "failed sign-in attempts");
  const user = await login(db, parsed.data.email, parsed.data.password);
  if (!user) return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  await clear(db, key);
  if (await mustUseSso(db, user)) return NextResponse.json({ error: SSO_REQUIRED }, { status: 403 });
  const res = NextResponse.json({ ok: true });
  setSession(res, user.id, "password");
  return res;
}
