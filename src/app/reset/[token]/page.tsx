import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";
import { getDb } from "@/lib/db";
import { linkEmail } from "@/lib/signup";
import { PRIVATE } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Choose a new password", ...PRIVATE };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const email = await linkEmail(await getDb(), "reset", token);
  return (
    <AuthShell>
      {email ? (<>
        <h1>Choose a new password</h1>
        <p className="sub" style={{ margin: 0 }}>This signs you out on every other device.</p>
        <ResetPasswordForm token={token} email={email} />
      </>) : (<>
        <h1>This link doesn&apos;t work any more</h1>
        <p className="sub">It has expired or was already used.</p>
        <p className="auth-alt"><Link className="link" href="/forgot">Get a new link</Link></p>
      </>)}
    </AuthShell>
  );
}
