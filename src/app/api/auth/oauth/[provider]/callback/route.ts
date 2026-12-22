import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { signSession } from "@/lib/auth";
import { SESSION_COOKIE } from "@/lib/session";
import { finishAuth, isProvider, readState, STATE_COOKIE } from "@/lib/oauth";
import { callbackUrl } from "@/lib/oauth-routes";
import { signInWithProfile, SsoError } from "@/lib/sso";

/** GET /api/auth/oauth/google|microsoft/callback — the provider sends the browser back here. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const origin = req.nextUrl.origin;
  const fail = (code: string) => {
    const res = NextResponse.redirect(new URL(`/login?error=${code}`, origin));
    res.cookies.set(STATE_COOKIE, "", { path: "/api/auth/oauth", maxAge: 0 });
    return res;
  };
  if (!isProvider(provider)) return fail("sso_failed");

  const q = req.nextUrl.searchParams;
  if (q.get("error")) return fail(q.get("error") === "access_denied" ? "cancelled" : "sso_failed");
  const st = readState(req.cookies.get(STATE_COOKIE)?.value);
  const code = q.get("code");
  if (!st || st.p !== provider || !code || q.get("state") !== st.state) return fail("expired");

  try {
    const profile = await finishAuth(provider, code, callbackUrl(req, provider), st);
    const { user } = await signInWithProfile(await getDb(), profile);
    const res = NextResponse.redirect(new URL(st.next, origin));
    res.cookies.set(STATE_COOKIE, "", { path: "/api/auth/oauth", maxAge: 0 });
    res.cookies.set(SESSION_COOKIE, signSession(user.id, "sso"), {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (e) {
    if (e instanceof SsoError) return fail(e.code);
    console.error(`[sso] ${provider} sign-in failed:`, e instanceof Error ? e.message : e);
    return fail("sso_failed");
  }
}
