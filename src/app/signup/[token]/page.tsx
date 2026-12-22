import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";
import { CompleteSignupForm } from "@/components/CompleteSignupForm";
import { getDb } from "@/lib/db";
import { linkEmail, offeredInvite } from "@/lib/signup";
import { PRIVATE } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up your account", ...PRIVATE };

export default async function CompleteSignupPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const email = await linkEmail(db, "signup", token);
  return (
    <AuthShell>
      {email ? <CompleteSignupForm token={token} email={email} invite={await offeredInvite(db, email)} /> : (<>
        <h1>This link doesn&apos;t work any more</h1>
        <p className="sub">It has expired or was already used. If you finished signing up, just sign in.</p>
        <p className="auth-alt"><Link className="link" href="/login">Sign in</Link> or <Link className="link" href="/signup">get a new link</Link></p>
      </>)}
    </AuthShell>
  );
}
