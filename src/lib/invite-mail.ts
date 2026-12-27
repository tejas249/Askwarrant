import type { Db } from "./db";
import type { User } from "./auth";
import { emailEnabled, letter, sendMail, type Mail } from "./mail";
import { hit, LIMITS } from "./ratelimit";
import { SITE_URL } from "./site";
import { INVITE_TTL_DAYS, type InviteOutcome } from "./team";

/** Invites leave room under the hourly limit in signup.ts, so they can't block someone's sign-up or reset email. */
const PER_ADDRESS_HOUR = 2;
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Anyone can name a workspace, so a name that reads as a link or an address is left out of the email. */
export const safeName = (name: string) => (/[/@]|\w\.\w{2,}/.test(name) ? null : name.replace(/\s+/g, " ").slice(0, 60));

export function inviteMail(to: string, workspace: string, token: string): Mail {
  const name = safeName(workspace);
  const m = letter(to, "You've been invited to Askwarrant",
    ["You've been invited to join WORKSPACE on Askwarrant, where people ask questions and get answers from their company's documents.",
      `The invite lasts ${INVITE_TTL_DAYS} days. If you weren't expecting it, you can ignore this email.`],
    { label: "Accept the invite", url: `${SITE_URL}/invite/${token}` });
  return { ...m, text: m.text.replace("WORKSPACE", () => (name ? `"${name}"` : "a workspace")), html: m.html.replace("WORKSPACE", () => (name ? `<b>${escape(name)}</b>` : "a workspace")) };
}

/** Emails everyone just invited. Never throws: an invite whose email fails still has a link to copy. */
export async function mailInvites(db: Db, admin: User, results: InviteOutcome[], send: (m: Mail) => Promise<void> = sendMail): Promise<InviteOutcome[]> {
  if (!emailEnabled()) return results;
  const org = (await db.query<{ name: string }>("SELECT name FROM orgs WHERE id=$1", [admin.orgId])).rows[0];
  const one = async (r: InviteOutcome): Promise<InviteOutcome> => {
    if (r.status !== "invited") return r;
    try {
      const { n } = (await db.query<{ n: number }>("SELECT count(*)::int n FROM email_links WHERE email=$1 AND created_at > now() - interval '1 hour'", [r.email])).rows[0];
      if (n >= PER_ADDRESS_HOUR || !(await hit(db, `invite-mail:${admin.orgId}`, LIMITS.inviteMailPerOrg)).ok) return { ...r, emailed: false };
      const { token } = (await db.query<{ token: string }>("SELECT token FROM invites WHERE org_id=$1 AND lower(email)=$2 AND accepted_at IS NULL", [admin.orgId, r.email])).rows[0];
      await db.query("INSERT INTO email_links (kind, email, expires_at) VALUES ('note', $1, now() + interval '24 hours')", [r.email]);
      await send(inviteMail(r.email, org.name, token));
      await db.query("UPDATE invites SET emailed_at=now() WHERE org_id=$1 AND lower(email)=$2 AND accepted_at IS NULL", [admin.orgId, r.email]);
      return { ...r, emailed: true };
    } catch (e) {
      console.error("[email] invite failed:", e instanceof Error ? e.message : e);
      return { ...r, emailed: false };
    }
  };
  const out: InviteOutcome[] = [];
  for (let i = 0; i < results.length; i += 10) out.push(...(await Promise.all(results.slice(i, i + 10).map(one))));
  return out;
}
