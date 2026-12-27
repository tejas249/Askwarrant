import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { LandingNav } from "@/components/landing/Motion";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getPrivacy } from "@/lib/privacy";
import { answerServices } from "@/lib/llm";
import { embedAllowed, embedService } from "@/lib/embed";
import { tracingTo } from "@/lib/trace";
import { emailHost } from "@/lib/mail";
import { enabledProviders } from "@/lib/oauth";
import { summarize, uniqueServices } from "@/lib/ai-policy";
import { config } from "@/lib/config";
import { billingEnabled } from "@/lib/billing";
import { pageMeta } from "@/lib/site";
import baseline from "../../../evals/baseline.json";
import golden from "../../../evals/golden.json";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({
  path: "/privacy",
  title: "Where your data goes",
  description: "What Askwarrant stores, for how long, which outside services see it, and who in your company can.",
});

const REPO = "https://github.com/tejas249/Askwarrant/blob/main";

/** Built from the running configuration and the workspace's settings, so it can't drift from them. */
export default async function PrivacyPage() {
  const user = await currentUser();
  const p = user ? await getPrivacy(await getDb(), user.orgId) : null;
  const policy = p?.aiPolicy ?? "any";
  const services = uniqueServices(answerServices(policy));
  const outside = services.filter((s) => !s.local);
  const embed = embedService();
  const indexing = !embed.local && embedAllowed(policy) ? embed : null;
  const tracing = tracingTo(policy);
  const sso = enabledProviders().map((x) => (x === "google" ? "Google" : "Microsoft"));
  const forbidden = (golden as { type: string }[]).filter((c) => c.type === "forbidden").length;
  const leaks = baseline.mock.permission_leaks;

  return (
    <>
      <LandingNav signedIn={!!user} />
      <main className="trust-main prose">
        <h1>Where your data goes</h1>
        <p className="sub">{user ? "This describes your workspace as it's set up right now." : "This describes how this server is set up right now. Once you sign in, it shows your own workspace's settings."}</p>

        <h2 style={{ marginTop: 28 }}>In short</h2>
        <ul>
          <li>Your documents can only be read by you and the people you share them with.</li>
          <li>{summarize(services)}</li>
          <li>Askwarrant doesn&apos;t train AI on your data, sell it, or show ads.</li>
          <li>You can <Link href="/settings" className="link">download or delete your data</Link> yourself.</li>
        </ul>

        <h2>What we store, and for how long</h2>
        <div className="card table-card">
          <table className="stack">
            <thead><tr><th>What</th><th>Kept until</th></tr></thead>
            <tbody>
              <tr><td className="lead">Each document&apos;s text and the file you uploaded, for its latest 10 versions</td><td data-label="Kept until">You or an admin deletes it, or you delete your account without handing it over</td></tr>
              <tr><td className="lead">Your questions, the answers and your ratings</td><td data-label="Kept until">
                {p?.historyDays ? `${p.historyDays} days, or sooner if you delete them` : p ? "You delete them" : "You delete them, or 30 or 90 days if your workspace chooses"}</td></tr>
              <tr><td className="lead">Who read each document, without what they asked</td><td data-label="Kept until">One year, or when the document is deleted</td></tr>
              <tr><td className="lead">Your name, email, role and groups. Passwords are stored scrambled (hashed), never as typed.</td><td data-label="Kept until">You or an admin deletes your account</td></tr>
              <tr><td className="lead">Changes to people, groups, settings and connected apps, with the name of who made them</td><td data-label="Kept until">One year, even if their account is deleted</td></tr>
              <tr><td className="lead">Your email address, when you ask for a sign-up or password link</td><td data-label="Kept until">About a day</td></tr>
            </tbody>
          </table>
        </div>
        <p>
          {process.env.DATA_STORE_NOTE ? `It's all stored in ${process.env.DATA_STORE_NOTE}.`
            : config.databaseUrl ? "It's all stored in one Postgres database, run by whoever hosts this server. Ask them where it is and whether its disks are encrypted."
            : "It's all stored in a database folder on the server itself. Askwarrant doesn't encrypt that folder, so it relies on the server's own disk encryption."}
          {" "}Expired questions are cleared within about an hour while the app is in use. If the database is backed up, deleted data stays in those backups until they expire.
        </p>

        <h2>Which outside services see it</h2>
        {outside.length || indexing || (tracing && !tracing.local) ? (
          <div className="card table-card">
            <table className="stack">
              <thead><tr><th>Service</th><th>What it receives</th><th>What it does with it</th></tr></thead>
              <tbody>
                {outside.map((s) => (
                  <tr key={s.id}><td className="lead">{s.name}</td><td data-label="Receives">Your question and up to {config.topK} matching passages</td>
                    <td data-label="What it does with it">{s.note} {s.terms && <a className="link" href={s.terms} target="_blank" rel="noreferrer">Its terms</a>}</td></tr>
                ))}
                {indexing && <tr><td className="lead">{indexing.name}</td><td data-label="Receives">The full text of each document and each question, to index them for search</td>
                  <td data-label="What it does with it">{indexing.note} {indexing.terms && <a className="link" href={indexing.terms} target="_blank" rel="noreferrer">Its terms</a>}</td></tr>}
                {tracing && !tracing.local && <tr><td className="lead">Langfuse</td><td data-label="Receives">Questions, matching passages and answers, to find faults</td>
                  <td data-label="What it does with it">Keeps them on its own schedule. Deleting your history here doesn&apos;t delete them there.</td></tr>}
              </tbody>
            </table>
          </div>
        ) : <p>None. Answers are written without sending anything to an outside AI company.</p>}
        {outside.length > 1 && <p>Only one of these writes each answer. If the first is busy, the next one is tried, so more than one may receive the same question.</p>}
        {outside.length > 0 && <p>If the passages you can read don&apos;t cover your question, Askwarrant may answer &ldquo;I don&apos;t know&rdquo; without contacting any of them. {p ? <>Admins choose which are allowed in <Link href="/settings" className="link">privacy settings</Link>.</> : "Each workspace chooses which are allowed, including none."}</p>}
        {sso.length > 0 && <p>If you sign in with {sso.join(" or ")}, they tell us your name and email. We don&apos;t send them your documents or questions.</p>}

        {emailHost() && <p>Invite, sign-up and password emails are sent through {emailHost()}, which sees your email address and those messages. It doesn&apos;t get your documents or questions.</p>}

        <p>If you connect Notion, Slack or Google Drive, we copy what you chose from there into your documents. The key that lets us read it is stored encrypted, and deleted when you disconnect. We don&apos;t send your documents or questions to them.</p>
        {billingEnabled() && <p>Payments are handled by Stripe, which sees the email address of the admin who pays and their card. We never see card details.</p>}

        <h2>If you try it without an account</h2>
        <p>The <Link href="/try" className="link">try-it page</Link> uses a made-up company&apos;s documents. We don&apos;t save the questions you ask there. To write an answer, your question can go to an outside AI service, but only one that says it doesn&apos;t train on it. To limit how many questions one visitor can ask, we keep a scrambled (hashed) form of your IP address for a short time, never the address itself.</p>

        <h2>Who in your company can see it</h2>
        <ul>
          <li><b>Documents:</b> the owner, and the people and groups it&apos;s shared with. Being an admin doesn&apos;t give access. An admin can add themselves to a group and then read what&apos;s shared with it, and can delete any document. When someone&apos;s account is deleted, an admin can give their documents, private ones included, to another member, who can then read them.</li>
          <li><b>Questions:</b> {p ? (p.reviewSince ? "you, and your workspace's admins, because question review is on. That includes your ratings and comments. They can't read questions asked before it was turned on." : "only you. Admins see totals such as cost and speed, not what you asked.")
            : "only you, unless your workspace turns on question review. Everyone is told when it's on."}</li>
          <li><b>Who read a document:</b> its owner, on the Documents page.</li>
          <li><b>The people who run this server</b> can reach the database directly, as with any hosted app.</li>
        </ul>

        <h2>How we check that access rules hold</h2>
        <div className="card proof"><b>{leaks}</b><span>leaks in the last recorded run, from {forbidden} questions that try to reach a document the person asking isn&apos;t allowed to read. They&apos;re part of a test set of {golden.length} questions, and a single leak fails it.</span></div>
        <p>
          You can read <a className="link" href={`${REPO}/src/lib/retrieve.ts`} target="_blank" rel="noreferrer">the access check</a>,{" "}
          <a className="link" href={`${REPO}/evals/golden.json`} target="_blank" rel="noreferrer">the questions</a>,{" "}
          <a className="link" href={`${REPO}/tests/permissions.test.ts`} target="_blank" rel="noreferrer">the tests</a> and{" "}
          <a className="link" href={`${REPO}/evals/baseline.json`} target="_blank" rel="noreferrer">the recorded result</a>. These are our own tests. Askwarrant hasn&apos;t had an outside security test or a SOC 2 audit.
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
