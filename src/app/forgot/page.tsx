import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";
import { EmailLinkForm } from "@/components/EmailLinkForm";
import { canResetByEmail } from "@/lib/signup";
import { PRIVATE } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reset your password", ...PRIVATE };

export default function ForgotPage() {
  return (
    <AuthShell>
      <h1>Reset your password</h1>
      {canResetByEmail() ? (<>
        <p className="sub" style={{ margin: 0 }}>We&apos;ll email you a link to choose a new one.</p>
        <EmailLinkForm kind="reset" />
      </>) : <p className="sub">This site can&apos;t send email yet. Ask the person who runs it for help.</p>}
      <p className="auth-alt"><Link className="link" href="/login">Back to sign in</Link></p>
    </AuthShell>
  );
}
