import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "@/components/icons";
import { MyData, WorkspacePrivacy, type PolicyOption } from "@/components/PrivacySettings";
import { requireSession } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getPrivacy, historyCount } from "@/lib/privacy";
import { answerServices } from "@/lib/llm";
import { embedAllowed, embedService } from "@/lib/embed";
import { enabledProviders } from "@/lib/oauth";
import { uniqueServices, type AiPolicy } from "@/lib/ai-policy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Privacy and data" };

const LABELS: Record<AiPolicy, [string, string]> = {
  any: ["Any AI this server has set up", "Includes free services that may use what they receive to improve their products."],
  no_training: ["Only AI that doesn't train on your data", "Services whose terms rule out training on it. They may still log text for a limited time to check for abuse."],
  local: ["Only AI on our own servers", "Nothing you upload or ask is sent to an outside AI company."],
};

export default async function Settings() {
  const { user, via } = await requireSession();
  const db = await getDb();
  const [privacy, questions] = await Promise.all([getPrivacy(db, user.orgId), historyCount(db, user.id)]);
  const admin = user.role === "admin";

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
        <div className="eyebrow"><ShieldCheck size={14} /> Privacy</div>
        <h1>Privacy and data</h1>
        <p className="sub">What&apos;s kept about you, and the rules your workspace follows. <Link href="/privacy" className="link">Where your data goes</Link></p>
      </div>
      <h2>Your data</h2>
      <MyData questions={questions} />
      <h2>Your workspace</h2>
      {!admin && <p className="mute small" style={{ margin: "-6px 0 12px" }}>Only admins can change these.</p>}
      <WorkspacePrivacy admin={admin} privacy={privacy} policies={policies} ssoBlocked={ssoBlocked} />
    </div>
  );
}
