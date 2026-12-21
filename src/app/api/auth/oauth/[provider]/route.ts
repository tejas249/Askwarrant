import { NextResponse, type NextRequest } from "next/server";
import { isProvider, startAuth, STATE_COOKIE } from "@/lib/oauth";
import { callbackUrl } from "@/lib/oauth-routes";

/** GET /api/auth/oauth/google|microsoft?next=/path — sends the browser to the provider's sign-in. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (!isProvider(provider)) return NextResponse.json({ error: "unknown provider" }, { status: 404 });
  // The state cookie must live on the host the provider sends the browser back to.
  const app = process.env.APP_URL ? new URL(process.env.APP_URL) : null;
  if (app && app.host !== req.nextUrl.host) {
    return NextResponse.redirect(new URL(req.nextUrl.pathname + req.nextUrl.search, app.origin));
  }
  let started;
  try {
    started = startAuth(provider, callbackUrl(req, provider), req.nextUrl.searchParams.get("next"));
  } catch {
    return NextResponse.redirect(new URL("/login?error=not_configured", req.nextUrl.origin));
  }
  const res = NextResponse.redirect(started.url);
  // Lax so it's sent on the provider's top-level redirect back to us.
  res.cookies.set(STATE_COOKIE, started.cookie, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/auth/oauth", maxAge: 600,
  });
  return res;
}
