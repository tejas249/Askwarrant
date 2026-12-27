import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "@/components/icons";
import { BillingCard } from "@/components/BillingCard";
import { billingEnabled, getBilling } from "@/lib/billing";
import { ApiKeys } from "@/components/ApiKeys";
import { listKeys } from "@/lib/api-keys";
import { SITE_URL } from "@/lib/site";
import { DangerZone, WorkspaceName, YourAccount } from "@/components/AccountSettings";
import { MyData, WorkspacePrivacy, type PolicyOption } from "@/components/PrivacySettings";
import { requireSession } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getPrivacy, historyCount } from "@/lib/privacy";
import { hasPassword, leaving } from "@/lib/account";
import { answerServices } from "@/lib/llm";
import { embedAllowed, embedService } from "@/lib/embed";
import { enabledProviders } from "@/lib/oauth";
import { uniqueServices, type AiPolicy } from "@/lib/ai-policy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

const LABELS: Record<AiPolicy, [string, string]> = {
  any: ["Any AI this server has set up", "Includes free services that may use what they receive to improve their products."],
  no_training: ["Only AI that doesn't train on your data", "Services whose terms rule out training on it. They may still log text for a limited time to check for abuse."],
  local: ["Only AI on our own servers", "Nothing you upload or ask is sent to an outside AI company."],
};

export default async function Settings({ searchParams }: { searchParams: Promise<{ upgraded?: string }> }) {
  const { user, via } = await requireSession();
  const db = await getDb();
  const [privacy, questions, password, leave, keys, org, people] = await Promise.all([
    getPrivacy(db, user.orgId), historyCount(db, user.id), hasPassword(db, user.id), leaving(db, user), listKeys(db, user),
    db.query<{ name: string; members: number }>("SELECT name, (SELECT count(*)::int FROM users WHERE org_id=o.id) AS members FROM orgs o WHERE id=$1", [user.orgId]).then((r) => r.rows[0]),
    db.query<{ id: string; name: string }>("SELECT id, name FROM users WHERE org_id=$1 AND id<>$2 AND deactivated_at IS NULL ORDER BY lower(name)", [user.orgId, user.id]).then((r) => r.rows),
  ]);
  const admin = user.role === "admin";
  const billing = admin && billingEnabled() ? await getBilling(db, user.orgId) : null;

  const policies: PolicyOption[] = (Object.keys(LABELS) as AiPolicy[]).map((id) => {
    const services = uniqueServices(answerServices(id));
    const builtIn = services.every((s) => s.id === "mock");
    return {
      id, label: LABELS[id][0], help: LABELS[id][1],
      uses: builtIn ? "No such AI is set up here, so answers would be sentences quoted straight from your documents."
        : `Uses ${services.map((s) => s.name).join(", ")}.`,
      search: embedService().local ? null : embedAllowed(id) ? `${embedService().name} also receives your documents' text, to search it by meaning.`
        : "Search matches words rather than meaning, because that needs an outside service.",
    };
  });
  const ssoBlocked = !enabledProviders().length ? "Not available: Google and Microsoft sign-in aren't set up on this server."
    : via !== "sso" ? "To turn this on, first sign in with Google or Microsoft yourself." : null;

  return (
    <div className="narrow">
      <div className="page-head">
        <div className="eyebrow"><ShieldCheck size={14} /> {org.name}</div>
        <h1>Settings</h1>
        <p className="sub">Your account, what&apos;s kept about you, and the rules your workspace follows. <Link href="/privacy" className="link">Where your data goes</Link></p>
      </div>
      <h2>Your account</h2>
      <YourAccount name={user.name} email={user.email} password={password} />
      <h2>Your data</h2>
      <MyData questions={questions} />
      <h2>API</h2>
      <ApiKeys keys={keys} origin={SITE_URL} />
      <h2>Your workspace</h2>
      {!admin && <p className="mute small" style={{ margin: "-6px 0 12px" }}>Only admins can change these.</p>}
      {admin && <WorkspaceName name={org.name} />}
      <WorkspacePrivacy admin={admin} privacy={privacy} policies={policies} ssoBlocked={ssoBlocked} />
      {billing && <><h2>Plan</h2><BillingCard b={billing} upgraded={(await searchParams).upgraded === "1"} /></>}
      <h2>Delete</h2>
      <DangerZone {...{ admin, password, people }} email={user.email} workspace={org.name} members={org.members} leaving={leave} />
    </div>
  );
}
