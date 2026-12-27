import type { Db } from "./db";
import { hashPassword, loadUser, verifyPassword, type User } from "./auth";
import { audit } from "./audit";
import { cancelSubscription } from "./billing";
import { checkNewPassword, TeamError } from "./team";

/** What people can change about their own account, and admins about the workspace itself. */

const clean = (s: string) => s.trim().replace(/\s+/g, " ");

export async function renameSelf(db: Db, user: User, name: string): Promise<void> {
  const n = clean(name).slice(0, 100);
  if (!n) throw new TeamError("Please enter your name.");
  await db.query("UPDATE users SET name=$2 WHERE id=$1", [user.id, n]);
}

export async function renameWorkspace(db: Db, admin: User, name: string): Promise<void> {
  const n = clean(name).slice(0, 80);
  if (!n) throw new TeamError("Please name your workspace.");
  await db.query("UPDATE orgs SET name=$2 WHERE id=$1", [admin.orgId, n]);
  await audit(db, admin, "workspace.renamed", n);
}

export const hasPassword = async (db: Db, userId: string): Promise<boolean> =>
  !!(await db.query<{ v: boolean }>("SELECT password_hash IS NOT NULL AS v FROM users WHERE id=$1", [userId])).rows[0]?.v;

async function checkPassword(db: Db, userId: string, password: string): Promise<void> {
  const h = (await db.query<{ password_hash: string | null }>("SELECT password_hash FROM users WHERE id=$1", [userId])).rows[0]?.password_hash ?? null;
  if (!verifyPassword(password, h)) throw new TeamError("That's not your current password.", 403);
}

/** Changes the password and signs the account out everywhere else. The caller starts a new session here. */
export async function changePassword(db: Db, user: User, current: string, next: string, now = Date.now()): Promise<void> {
  checkNewPassword(next);
  await checkPassword(db, user.id, current);
  await db.query("UPDATE users SET password_hash=$2, sessions_valid_from=to_timestamp($3::float8/1000) WHERE id=$1", [user.id, hashPassword(next), now]);
}

/** Someone at an unlocked computer shouldn't be able to delete everything: ask for the password, or the email where there is none. */
export interface Proof { password?: string; email?: string }
async function prove(db: Db, user: User, p: Proof): Promise<void> {
  if (await hasPassword(db, user.id)) await checkPassword(db, user.id, p.password ?? "");
  else if ((p.email ?? "").trim().toLowerCase() !== user.email.toLowerCase()) throw new TeamError("Type your email address exactly to confirm.", 403);
}

export interface Leaving { shared: number; private: number; soleAdmin: boolean; alone: boolean }
/** What deleting this account would affect. */
export async function leaving(db: Db, user: User): Promise<Leaving> {
  const r = (await db.query(
    `SELECT (SELECT count(*)::int FROM documents WHERE owner_id=$1) AS docs,
            (SELECT count(*)::int FROM documents d WHERE d.owner_id=$1 AND EXISTS (SELECT 1 FROM doc_acl a WHERE a.doc_id=d.id AND a.user_id IS DISTINCT FROM $1)) AS shared,
            (SELECT count(*)::int FROM users WHERE org_id=$2 AND id<>$1 AND role='admin' AND deactivated_at IS NULL) AS admins,
            (SELECT count(*)::int FROM users WHERE org_id=$2 AND id<>$1) AS others`, [user.id, user.orgId])).rows[0];
  return { shared: r.shared, private: r.docs - r.shared, soleAdmin: user.role === "admin" && r.admins === 0, alone: r.others === 0 };
}

/** Deletes the account. Shared documents can go to someone else first; private ones are always deleted. */
export async function deleteAccount(db: Db, user: User, proof: Proof, transferTo?: string): Promise<void> {
  await prove(db, user, proof);
  await db.tx(async (t) => {
    // One at a time per workspace, or the last two admins could both leave at once.
    await t.query("SELECT 1 FROM orgs WHERE id=$1 FOR UPDATE", [user.orgId]);
    const me = await loadUser(t, user.id);
    if (!me) throw new TeamError("Account not found", 404);
    if ((await leaving(t, me)).soleAdmin) throw new TeamError("You're the only admin. Make someone else an admin first, or delete the workspace.", 409);
    await t.query("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", [user.id]);
    if (transferTo) {
      const to = (await t.query("SELECT 1 FROM users WHERE id=$1 AND org_id=$2 AND id<>$3 AND deactivated_at IS NULL FOR UPDATE", [transferTo, user.orgId, user.id])).rows[0];
      if (!to) throw new TeamError("Choose an active member of your workspace to take over the documents.");
      await t.query(
        `UPDATE documents d SET owner_id=$2 WHERE d.owner_id=$1 AND EXISTS (SELECT 1 FROM doc_acl a WHERE a.doc_id=d.id AND a.user_id IS DISTINCT FROM $1)`, [user.id, transferTo]);
    }
    await t.query("DELETE FROM users WHERE id=$1", [user.id]);
    await audit(t, user, "member.left", `${user.email}${transferTo ? ", shared documents handed over" : ""}`);
  });
}

/** Deletes the workspace with everyone and everything in it. */
export async function deleteWorkspace(db: Db, admin: User, name: string, proof: Proof): Promise<void> {
  await prove(db, admin, proof);
  const org = (await db.query<{ name: string }>("SELECT name FROM orgs WHERE id=$1", [admin.orgId])).rows[0];
  if (!org || clean(name) !== clean(org.name)) throw new TeamError("Type the workspace's name exactly to confirm.", 403);
  await cancelSubscription(db, admin.orgId);
  await db.query("DELETE FROM orgs WHERE id=$1", [admin.orgId]);
}
