import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { EmailLinkForm } from "@/components/EmailLinkForm";
import { SsoButtons } from "@/components/SsoButtons";
import { enabledProviders } from "@/lib/oauth";
import { currentUser } from "@/lib/session";
import { canSignUpByEmail } from "@/lib/signup";
import { pageMeta } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({
  title: "Create your account", path: "/signup",
  description: "Set up an Askwarrant workspace, add your company's documents, and ask questions with sources.",
});

export default async function SignupPage() {
  if (await currentUser()) redirect("/ask");
  const providers = enabledProviders();
  const byEmail = canSignUpByEmail();
  return (
    <AuthShell>
      {!byEmail && !providers.length ? (<>
        <h1>Sign-up isn&apos;t open yet</h1>
        <p className="sub">If your team already uses Askwarrant, ask an admin there to send you an invite link.</p>
      </>) : (<>
        <h1>Create your account</h1>
        <p className="sub" style={{ margin: 0 }}>Set up a workspace for your team&apos;s documents.</p>
        <SsoButtons providers={providers} divider={byEmail ? "or use your email" : undefined} />
        {byEmail && <EmailLinkForm kind="signup" compact={providers.length > 0} />}
        <p className="auth-alt mute">See <Link className="link" href="/privacy">where your data goes</Link> before you add anything.</p>
      </>)}
      <p className="auth-alt">Already have an account? <Link className="link" href="/login">Sign in</Link></p>
    </AuthShell>
  );
}
