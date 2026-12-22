import type { Metadata } from "next";
import { PRIVATE } from "@/lib/site";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { inviteByToken } from "@/lib/team";
import { enabledProviders } from "@/lib/oauth";
import { Logo } from "@/components/Logo";
import { GoogleLogo, MicrosoftLogo } from "@/components/BrandLogos";
import { AcceptInviteForm } from "@/components/AcceptInviteForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Join your team", ...PRIVATE };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await inviteByToken(await getDb(), token);
  const providers = enabledProviders();
  return (
    <div className="auth auth-single">
      <main className="auth-main">
        <div className="auth-box">
          <Link href="/" className="auth-logo"><Logo /></Link>
          {!invite ? (<>
            <h1>Invite not valid</h1>
            <p className="sub">This invite has expired, was revoked, or has already been used. Ask your admin for a new one.</p>
            <p><Link href="/login">Go to sign in</Link></p>
          </>) : (<>
            <h1>Join {invite.org_name}</h1>
            <p className="sub" style={{ margin: 0 }}>You've been invited as <b>{invite.email}</b>.</p>
            {providers.length > 0 && (
              <div className="sso">
                {providers.includes("google") && <a className="btn sso-btn" href="/api/auth/oauth/google"><GoogleLogo /> Continue with Google</a>}
                {providers.includes("microsoft") && <a className="btn sso-btn" href="/api/auth/oauth/microsoft"><MicrosoftLogo /> Continue with Microsoft</a>}
                <p className="mute small" style={{ margin: 0 }}>Use the account for {invite.email}.</p>
                <div className="sso-or"><span>or set a password</span></div>
              </div>
            )}
            <AcceptInviteForm token={token} compact={providers.length > 0} />
          </>)}
        </div>
      </main>
    </div>
  );
}
