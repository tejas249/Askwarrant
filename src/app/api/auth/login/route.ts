import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { login, signSession } from "@/lib/auth";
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
  const user = await login(await getDb(), parsed.data.email, parsed.data.password);
  if (!user) { hit(key, LIMITS.loginFailures); return NextResponse.json({ error: "Invalid email or password" }, { status: 401 }); }
  clear(key);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, signSession(user.id), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
