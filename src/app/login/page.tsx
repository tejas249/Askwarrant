import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "@/components/LoginForm";
import { Logo } from "@/components/Logo";
import { AccessDemo } from "@/components/landing/Motion";
import { GoogleLogo, MicrosoftLogo } from "@/components/BrandLogos";
import { enabledProviders, safeNext } from "@/lib/oauth";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in link expired. Please try again.",
  email_in_use: "An account with this email already exists. Sign in the way you did before.",
  deactivated: "Your account has been deactivated. Ask an admin in your workspace to restore it.",
  not_configured: "That sign-in option isn't set up yet.",
  sso_required: "Admins in your workspace sign in with Google or Microsoft. Use one of the buttons below.",
  sso_failed: "We couldn't sign you in. Please try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const error = typeof q.error === "string" ? ERRORS[q.error] ?? ERRORS.sso_failed : "";
  const next = safeNext(typeof q.next === "string" ? q.next : null);
  const providers = enabledProviders();
  const demo = process.env.SHOW_DEMO_ACCOUNTS === "1";
  const href = (p: string) => `/api/auth/oauth/${p}${next !== "/ask" ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <div className="auth">
      <aside className="auth-side">
        <Link href="/"><Logo /></Link>
        <div style={{ display: "grid", placeItems: "center" }}><AccessDemo /></div>
        <div>
          <h2>Same question, different people, different answers.</h2>
          <p>Every answer is limited to the documents the person asking is allowed to read.</p>
        </div>
      </aside>
      <main className="auth-main">
        <div className="auth-box">
          <Link href="/" className="auth-logo auth-logo-mobile"><Logo /></Link>
          <h1>Sign in</h1>
          <p className="sub" style={{ margin: 0 }}>
            {providers.length ? "Use your work account. Your team's workspace is set up the first time anyone from your company signs in." : "Sign in with your email and password."}
          </p>
          {error && <p className="err" role="alert" style={{ margin: "16px 0 0", fontSize: 13.5 }}>{error}</p>}
          {providers.length > 0 && (
            <div className="sso">
              {providers.includes("google") && <a className="btn sso-btn" href={href("google")}><GoogleLogo /> Continue with Google</a>}
              {providers.includes("microsoft") && <a className="btn sso-btn" href={href("microsoft")}><MicrosoftLogo /> Continue with Microsoft</a>}
              <div className="sso-or"><span>or sign in with email</span></div>
            </div>
          )}
          <LoginForm demo={demo} next={next} compact={providers.length > 0} />
        </div>
      </main>
    </div>
  );
}
