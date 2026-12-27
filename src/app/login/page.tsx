import type { Metadata } from "next";
import Link from "next/link";
import { PRIVATE } from "@/lib/site";
import { LoginForm } from "@/components/LoginForm";
import { AuthShell } from "@/components/AuthShell";
import { SsoButtons } from "@/components/SsoButtons";
import { canResetByEmail, canSignUpByEmail } from "@/lib/signup";
import { enabledProviders, safeNext } from "@/lib/oauth";

export const metadata: Metadata = { title: "Sign in", ...PRIVATE };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in link expired. Please try again.",
  email_in_use: "An account with this email already exists. Sign in the way you did before.",
  workspace_full: "Your company's workspace has no room for more people on its current plan. Ask an admin there.",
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
  return (
    <AuthShell showcase>
      <h1>Sign in</h1>
      <p className="sub" style={{ margin: 0 }}>
        {providers.length ? "Use your work account. Your team's workspace is set up the first time anyone from your company signs in." : "Sign in with your email and password."}
      </p>
      {error && <p className="err" role="alert" style={{ margin: "16px 0 0", fontSize: 13.5 }}>{error}</p>}
      <SsoButtons providers={providers} next={next} divider="or sign in with email" />
      <LoginForm demo={demo} next={next} compact={providers.length > 0} canReset={canResetByEmail()} />
      {(canSignUpByEmail() || providers.length > 0) && <p className="auth-alt">New here? <Link className="link" href="/signup">Create an account</Link></p>}
      <p className="auth-alt">Just looking? <Link className="link" href="/try">Try it without an account</Link></p>
    </AuthShell>
  );
}
