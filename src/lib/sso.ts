import type { Db } from "./db";
import { loadUser, type User } from "./auth";
import type { Profile } from "./oauth";

export class SsoError extends Error {
  constructor(public code: "email_in_use", message: string) { super(message); }
}

const orgNameFromDomain = (domain: string) => {
  const label = domain.split(".")[0] || domain;
  return label.charAt(0).toUpperCase() + label.slice(1);
};

/**
 * Signs in a Google / Microsoft account, creating the user (and their org) on first sign-in.
 *
 * 1. Known identity -> that user.
 * 2. Verified email matching a user whose email is verified -> link the identity to that user.
 * 3. Otherwise a new user:
 *    - company account (Google Workspace domain / Microsoft tenant): joins the org that tenant
 *      belongs to as a member, or creates it and becomes its admin if it's the first;
 *    - personal account: gets a workspace of their own, as admin.
 */
export async function signInWithProfile(db: Db, p: Profile): Promise<{ user: User; created: boolean }> {
  return db.tx(async (t) => {
    const known = (await t.query<{ user_id: string }>(
      "SELECT user_id FROM user_identities WHERE provider=$1 AND subject=$2", [p.provider, p.subject])).rows[0];
    if (known) {
      await t.query("UPDATE user_identities SET email=$3 WHERE provider=$1 AND subject=$2", [p.provider, p.subject, p.email]);
      return { user: (await loadUser(t, known.user_id))!, created: false };
    }

    const existing = (await t.query<{ id: string; email_verified: boolean }>(
      "SELECT id, email_verified FROM users WHERE lower(email)=lower($1)", [p.email])).rows[0];
    if (existing) {
      if (!p.emailVerified || !existing.email_verified) {
        throw new SsoError("email_in_use", "An account with this email already exists. Sign in the way you did before.");
      }
      await link(t, p, existing.id);
      return { user: (await loadUser(t, existing.id))!, created: false };
    }

    let orgId: string | undefined;
    let role: "admin" | "member" = "admin";
    if (p.tenant) {
      // Claim the tenant for a new org; if someone else already has (or just did), join theirs.
      const domain = p.email.split("@")[1];
      const fresh = (await t.query<{ id: string }>("INSERT INTO orgs (name) VALUES ($1) RETURNING id", [orgNameFromDomain(domain)])).rows[0].id;
      const claimed = (await t.query<{ org_id: string }>(
        `INSERT INTO org_sso (provider, tenant, org_id) VALUES ($1,$2,$3)
         ON CONFLICT (provider, tenant) DO NOTHING RETURNING org_id`, [p.provider, p.tenant, fresh])).rows[0];
      if (claimed) orgId = fresh;
      else {
        await t.query("DELETE FROM orgs WHERE id=$1", [fresh]);
        orgId = (await t.query<{ org_id: string }>(
          "SELECT org_id FROM org_sso WHERE provider=$1 AND tenant=$2", [p.provider, p.tenant])).rows[0].org_id;
        role = "member";
      }
    } else {
      orgId = (await t.query<{ id: string }>("INSERT INTO orgs (name) VALUES ($1) RETURNING id", [`${p.name}'s workspace`])).rows[0].id;
    }

    const userId = (await t.query<{ id: string }>(
      `INSERT INTO users (org_id, email, name, password_hash, role, email_verified)
       VALUES ($1,$2,$3,NULL,$4,$5) RETURNING id`, [orgId, p.email, p.name, role, p.emailVerified])).rows[0].id;
    await link(t, p, userId);
    return { user: (await loadUser(t, userId))!, created: true };
  });
}

async function link(t: Db, p: Profile, userId: string) {
  await t.query("INSERT INTO user_identities (provider, subject, user_id, email) VALUES ($1,$2,$3,$4)",
    [p.provider, p.subject, userId, p.email]);
}
