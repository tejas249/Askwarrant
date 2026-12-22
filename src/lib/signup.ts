import crypto from "node:crypto";
import type { Db } from "./db";
import { hashPassword, loadUser, type User } from "./auth";
import { emailEnabled, letter, sendMail, type Mail } from "./mail";
import { SITE_URL } from "./site";
import { acceptInvite, checkNewPassword, isUniqueViolation, passwordAdminBlocked, TeamError } from "./team";

/**
 * Email sign-up and password reset. Both start with an emailed one-time link, so an account made here
 * always belongs to someone who can read that mailbox.
 *
 * Asking for a link gives the same reply whether or not the address has an account, and always sends
 * one email, so neither the reply nor its timing reveals who has an account. The email itself says.
 */

export const SIGNUP_TTL_HOURS = 24;
export const RESET_TTL_HOURS = 1;
/** Emails one address can be sent in an hour, so this can't be used to flood someone's inbox. */
export const MAILS_PER_HOUR = 4;

export const canSignUpByEmail = () => emailEnabled() && process.env.EMAIL_SIGNUP !== "off";
export const canResetByEmail = () => emailEnabled();

type Kind = "signup" | "reset";
type Send = (m: Mail) => Promise<void>;
const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

/** Links always use the configured address, never the request's Host header, which a caller can forge. */
const at = (path: string) => `${SITE_URL}${path}`;

interface Account { active: boolean; has_password: boolean; providers: string[] }
const accountFor = async (db: Db, email: string) => (await db.query<Account>(
  `SELECT deactivated_at IS NULL AS active, password_hash IS NOT NULL AS has_password,
          coalesce((SELECT array_agg(provider ORDER BY provider) FROM user_identities WHERE user_id=u.id), '{}') AS providers
   FROM users u WHERE lower(email)=$1`, [email])).rows[0];

async function record(db: Db, kind: Kind | "note", email: string): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.query("INSERT INTO email_links (kind, email, token_hash, expires_at) VALUES ($1,$2,$3, now() + make_interval(hours => $4))",
    [kind, email, kind === "note" ? null : sha256(token), kind === "reset" ? RESET_TTL_HOURS : SIGNUP_TTL_HOURS]);
  return token;
}

const IGNORE = "If you didn't ask for this, you can ignore this email.";
const providerNames = (a: Account) => a.providers.map((p) => (p === "google" ? "Google" : "Microsoft")).join(" or ");
const DEACTIVATED = ["Your Askwarrant account has been deactivated.", "Ask an admin in your workspace to restore it."];

async function begin(db: Db, rawEmail: string, send: Send, build: (email: string, account: Account | undefined) => Promise<Mail>) {
  const email = rawEmail.trim().toLowerCase();
  const { n } = (await db.query<{ n: number }>(
    "SELECT count(*)::int n FROM email_links WHERE email=$1 AND created_at > now() - interval '1 hour'", [email])).rows[0];
  if (n >= MAILS_PER_HOUR) throw new TeamError("We've already sent several emails to this address. Check your spam folder, or try again in an hour.", 429);
  const mail = await build(email, await accountFor(db, email));
  try { await send(mail); } catch (e) {
    console.error("[email] sending failed:", e instanceof Error ? e.message : e);
    throw new TeamError("We couldn't send the email. Please try again in a few minutes.", 502);
  }
}

export const requestSignup = (db: Db, email: string, send: Send = sendMail) => begin(db, email, send, async (to, account) => {
  if (!account) {
    const token = await record(db, "signup", to);
    return letter(to, "Finish creating your Askwarrant account",
      ["Open this link to choose a password and set up your workspace.", `It works once, for ${SIGNUP_TTL_HOURS} hours. ${IGNORE}`],
      { label: "Create my account", url: at(`/signup/${token}`) });
  }
  await record(db, "note", to);
  if (!account.active) return letter(to, "Your Askwarrant account", DEACTIVATED);
  return letter(to, "You already have an Askwarrant account",
    [account.has_password ? "This email address already has an account, so there's nothing to set up. You can sign in, or reset your password from the sign-in page."
      : `This email address already has an account. Sign in with ${providerNames(account)}.`, IGNORE],
    { label: "Sign in", url: at("/login") });
});

export const requestReset = (db: Db, email: string, send: Send = sendMail) => begin(db, email, send, async (to, account) => {
  if (account?.active && account.has_password) {
    const token = await record(db, "reset", to);
    return letter(to, "Reset your Askwarrant password",
      ["Open this link to choose a new password.", `It works once, for ${RESET_TTL_HOURS} hour. ${IGNORE} Your password won't change.`],
      { label: "Choose a new password", url: at(`/reset/${token}`) });
  }
  await record(db, "note", to);
  if (!account) return letter(to, "No Askwarrant account for this email",
    ["Someone asked to reset the password for this email address, but it has no Askwarrant account. If that was you, try the address you signed up with.", IGNORE]);
  if (!account.active) return letter(to, "Your Askwarrant account", DEACTIVATED);
  // Such an account's email may be unverified, so a password isn't added to it here.
  return letter(to, "How to sign in to Askwarrant",
    [`Your account doesn't have a password. Sign in with ${providerNames(account)}.`, IGNORE], { label: "Sign in", url: at("/login") });
});

/** The email address a working link was sent to, without using the link up. */
export async function linkEmail(db: Db, kind: Kind, token: string): Promise<string | null> {
  return (await db.query<{ email: string }>(
    "SELECT email FROM email_links WHERE token_hash=$1 AND kind=$2 AND used_at IS NULL AND expires_at > now()", [sha256(token), kind])).rows[0]?.email ?? null;
}

/** Uses up a link, and any other unused one of its kind for that address. Call inside a transaction. */
async function redeem(t: Db, kind: Kind, token: string): Promise<string> {
  const r = (await t.query<{ email: string }>(
    "UPDATE email_links SET used_at=now() WHERE token_hash=$1 AND kind=$2 AND used_at IS NULL AND expires_at > now() RETURNING email", [sha256(token), kind])).rows[0];
  if (!r) throw new TeamError("This link has expired or was already used. Ask for a new one.", 404);
  await t.query("UPDATE email_links SET used_at=now() WHERE email=$1 AND kind=$2 AND used_at IS NULL", [r.email, kind]);
  return r.email;
}

export interface OfferedInvite { id: string; orgName: string }
/** The newest workspace this address has been invited to, offered during sign-up. */
export async function offeredInvite(db: Db, email: string): Promise<OfferedInvite | null> {
  const r = (await db.query(
    `SELECT i.id, o.name FROM invites i JOIN orgs o ON o.id=i.org_id
     WHERE lower(i.email)=$1 AND i.accepted_at IS NULL AND i.expires_at > now() ORDER BY i.created_at DESC LIMIT 1`, [email])).rows[0];
  return r ? { id: r.id, orgName: r.name } : null;
}

/** Creates the account: in the invite the person chose to accept, or as admin of a new workspace. */
export async function completeSignup(db: Db, token: string, o: { name: string; password: string; workspace?: string; inviteId?: string }): Promise<User> {
  const name = o.name.trim().slice(0, 100);
  if (!name) throw new TeamError("Please enter your name.");
  checkNewPassword(o.password);
  const workspace = (o.workspace ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!o.inviteId && !workspace) throw new TeamError("Please name your workspace.");
  try {
    return await db.tx(async (t) => {
      const email = await redeem(t, "signup", token);
      if (await accountFor(t, email)) throw new TeamError("An account with this email already exists. Sign in instead.", 409);
      const passwordHash = hashPassword(o.password);
      if (o.inviteId) {
        const inv = (await t.query<{ id: string; org_id: string; role: "admin" | "member"; group_ids: string[] }>(
          `SELECT id, org_id, role, group_ids FROM invites WHERE id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND expires_at > now()`, [o.inviteId, email])).rows[0];
        if (!inv) throw new TeamError("That invite is no longer valid. Reload the page to create your own workspace.", 409);
        await passwordAdminBlocked(t, inv);
        return (await loadUser(t, await acceptInvite(t, inv, { email, name, passwordHash, emailVerified: true })))!;
      }
      const orgId = (await t.query<{ id: string }>("INSERT INTO orgs (name) VALUES ($1) RETURNING id", [workspace])).rows[0].id;
      const id = (await t.query<{ id: string }>(
        "INSERT INTO users (org_id, email, name, password_hash, role, email_verified) VALUES ($1,$2,$3,$4,'admin',true) RETURNING id",
        [orgId, email, name, passwordHash])).rows[0].id;
      return (await loadUser(t, id))!;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new TeamError("An account with this email already exists. Sign in instead.", 409);
    throw e;
  }
}

/** Sets a new password and signs the account out everywhere else. */
export async function completeReset(db: Db, token: string, password: string, now = Date.now()): Promise<User> {
  checkNewPassword(password);
  return db.tx(async (t) => {
    const email = await redeem(t, "reset", token);
    // Opening the link proves they own the mailbox, so the address now counts as verified.
    const r = (await t.query<{ id: string }>(
      `UPDATE users SET password_hash=$2, email_verified=true, sessions_valid_from=to_timestamp($3::float8/1000)
       WHERE lower(email)=$1 AND password_hash IS NOT NULL AND deactivated_at IS NULL RETURNING id`, [email, hashPassword(password), now])).rows[0];
    if (!r) throw new TeamError("This account can't use a password. Go back to sign in.", 409);
    return (await loadUser(t, r.id))!;
  });
}
