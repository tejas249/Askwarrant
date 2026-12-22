import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { login, mustUseSso, signSession } from "@/lib/auth";
import { SSO_REQUIRED } from "@/lib/api";
import { SESSION_COOKIE } from "@/lib/session";
import { blocked, clear, clientIp, hit, LIMITS, tooMany } from "@/lib/ratelimit";

const Body = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid body" }, { status: 400 });
  // Only failures count, keyed by email+ip, so one attacker can't lock a user out from everywhere.
  const key = `login:${parsed.data.email.toLowerCase()}:${clientIp(req)}`;
  const b = blocked(key, LIMITS.loginFailures);
  if (!b.ok) return tooMany(b, "failed sign-in attempts");
  const db = await getDb();
  const user = await login(db, parsed.data.email, parsed.data.password);
  if (!user) { hit(key, LIMITS.loginFailures); return NextResponse.json({ error: "Invalid email or password" }, { status: 401 }); }
  clear(key);
  if (await mustUseSso(db, user)) return NextResponse.json({ error: SSO_REQUIRED }, { status: 403 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, signSession(user.id, "password"), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
