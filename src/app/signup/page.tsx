import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "@/components/icons";
import { AuthShell } from "@/components/AuthShell";
import { EmailLinkForm } from "@/components/EmailLinkForm";
import { SsoButtons } from "@/components/SsoButtons";
import { enabledProviders } from "@/lib/oauth";
import { currentUser } from "@/lib/session";
import { canSignUpByEmail } from "@/lib/signup";
import { pageMeta } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({
  title: "Get started", path: "/signup",
  description: "Set up an Askwarrant workspace, add your company's documents, and ask questions with sources.",
});

export default async function SignupPage() {
  if (await currentUser()) redirect("/ask");
  const providers = enabledProviders();
  const byEmail = canSignUpByEmail();
  if (!byEmail && !providers.length) return (
    <AuthShell showcase>
      <h1>Try Askwarrant first</h1>
      <p className="sub auth-sub">Ask questions about a sample company&apos;s documents, as different people in it. You don&apos;t need an account.</p>
      <Link href="/try" className="btn primary auth-go">Try it now <ArrowRight size={15} /></Link>
      <div className="auth-more">
        <h2>Is your team already using it?</h2>
        <p>Open the invite link your admin sent you, or <Link className="link" href="/login">sign in</Link>. New workspaces aren&apos;t open to everyone yet.</p>
      </div>
    </AuthShell>
  );
  return (
    <AuthShell showcase>
      <h1>Create your account</h1>
      <p className="sub auth-sub">Set up a workspace for your team&apos;s documents.</p>
      <SsoButtons providers={providers} divider={byEmail ? "or use your email" : undefined} />
      {byEmail && <EmailLinkForm kind="signup" compact={providers.length > 0} />}
      <p className="auth-alt mute">See <Link className="link" href="/privacy">where your data goes</Link> before you add anything.</p>
      <div className="auth-more">
        <p>Not ready to sign up? <Link className="link" href="/try">Try it on sample documents</Link></p>
        <p>Already have an account? <Link className="link" href="/login">Sign in</Link></p>
      </div>
    </AuthShell>
  );
}
