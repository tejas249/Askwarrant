import crypto from "node:crypto";
import type { Db } from "./db";
import { hashPassword, loadUser, type User } from "./auth";
import { audit } from "./audit";
import { requireRoom } from "./billing";

/** Admin-side team management: invites, members, groups. Every function is scoped to one org. */

export const INVITE_TTL_DAYS = 14;
export const MIN_PASSWORD = 10;

export class TeamError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export interface Member {
  id: string; name: string; email: string; role: "admin" | "member"; active: boolean;
  signIn: string[]; groupIds: string[]; createdAt: string;
  /** Documents this person owns. */
  docs: number;
  /** Titles of the ones shared with someone else; only filled in for deactivated members. */
  sharedDocs: string[];
  /** How many only they can read. A count, so admins don't learn the titles. */
  privateDocs: number;
}
export interface Group { id: string; name: string; members: number; docs: number }
export interface Invite {
  id: string; email: string; role: "admin" | "member"; groupIds: string[]; token: string;
  invitedBy: string | null; createdAt: string; expiresAt: string; emailedAt: string | null;
}

export async function listMembers(db: Db, orgId: string): Promise<Member[]> {
  const rows = (await db.query(
    `SELECT u.id, u.name, u.email, u.role, u.deactivated_at IS NULL AS active, u.created_at,
            u.password_hash IS NOT NULL AS has_password,
            coalesce((SELECT array_agg(provider ORDER BY provider) FROM user_identities WHERE user_id=u.id), '{}') AS providers,
            coalesce((SELECT array_agg(group_id) FROM group_members WHERE user_id=u.id), '{}') AS group_ids,
            (SELECT count(*)::int FROM documents WHERE owner_id=u.id) AS docs,
            (SELECT count(*)::int FROM documents d WHERE d.owner_id=u.id
               AND NOT EXISTS (SELECT 1 FROM doc_acl a WHERE a.doc_id=d.id AND a.user_id IS DISTINCT FROM u.id)) AS private_docs,
            CASE WHEN u.deactivated_at IS NULL THEN '{}' ELSE
              coalesce((SELECT array_agg(d.title ORDER BY d.title) FROM documents d WHERE d.owner_id=u.id
                 AND EXISTS (SELECT 1 FROM doc_acl a WHERE a.doc_id=d.id AND a.user_id IS DISTINCT FROM u.id)), '{}') END AS shared_docs
     FROM users u WHERE u.org_id=$1
     ORDER BY u.deactivated_at IS NOT NULL, u.role, lower(u.name)`, [orgId])).rows;
  return rows.map((r: any) => ({
    id: r.id, name: r.name, email: r.email, role: r.role, active: r.active, groupIds: r.group_ids,
    docs: r.docs, sharedDocs: r.shared_docs, privateDocs: r.private_docs,
    signIn: [...r.providers, ...(r.has_password ? ["password"] : [])], createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function listGroups(db: Db, orgId: string): Promise<Group[]> {
  return (await db.query(
    `SELECT g.id, g.name,
            (SELECT count(*)::int FROM group_members gm JOIN users u ON u.id=gm.user_id
              WHERE gm.group_id=g.id AND u.deactivated_at IS NULL) AS members,
            (SELECT count(DISTINCT doc_id)::int FROM doc_acl WHERE group_id=g.id) AS docs
     FROM groups g WHERE g.org_id=$1 ORDER BY lower(g.name)`, [orgId])).rows;
}

export async function listInvites(db: Db, orgId: string): Promise<Invite[]> {
  const rows = (await db.query(
    `SELECT i.id, i.email, i.role, i.group_ids, i.token, i.created_at, i.expires_at, i.emailed_at, u.name AS invited_by
     FROM invites i LEFT JOIN users u ON u.id=i.invited_by
     WHERE i.org_id=$1 AND i.accepted_at IS NULL ORDER BY i.created_at DESC`, [orgId])).rows;
  return rows.map((r: any) => ({
    id: r.id, email: r.email, role: r.role, groupIds: r.group_ids, token: r.token, invitedBy: r.invited_by,
    createdAt: new Date(r.created_at).toISOString(), expiresAt: new Date(r.expires_at).toISOString(),
    emailedAt: r.emailed_at ? new Date(r.emailed_at).toISOString() : null,
  }));
}

async function checkGroups(db: Db, orgId: string, groupIds: string[]): Promise<string[]> {
  const ids = [...new Set(groupIds)];
  if (!ids.length) return [];
  const found = (await db.query<{ id: string }>("SELECT id FROM groups WHERE org_id=$1 AND id = ANY($2::uuid[])", [orgId, ids])).rows;
  if (found.length !== ids.length) throw new TeamError("Unknown group");
  return ids;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** `emailed` is set once an email was tried. */
export type InviteOutcome = { email: string; status: "invited" | "already_member" | "other_workspace" | "invalid"; emailed?: boolean };

/** Invites each email (or refreshes a pending invite: new role/groups, new expiry, same link). */
export async function createInvites(db: Db, admin: User, emails: string[], role: "admin" | "member", groupIds: string[]): Promise<InviteOutcome[]> {
  const groups = await checkGroups(db, admin.orgId, groupIds);
  const out: InviteOutcome[] = [];
  for (const raw of [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))]) {
    if (!EMAIL.test(raw)) { out.push({ email: raw, status: "invalid" }); continue; }
    const user = (await db.query<{ org_id: string }>("SELECT org_id FROM users WHERE lower(email)=$1", [raw])).rows[0];
    if (user) { out.push({ email: raw, status: user.org_id === admin.orgId ? "already_member" : "other_workspace" }); continue; }
    const pending = (await db.query("SELECT 1 FROM invites WHERE org_id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND expires_at > now()", [admin.orgId, raw])).rows.length > 0;
    if (!pending) await requireRoom(db, admin.orgId, "people");
    await db.query(
      `INSERT INTO invites (org_id, email, role, group_ids, token, invited_by, expires_at)
       VALUES ($1,$2,$3,$4::uuid[],$5,$6, now() + make_interval(days => $7))
       ON CONFLICT (org_id, lower(email)) WHERE accepted_at IS NULL
       DO UPDATE SET role=EXCLUDED.role, group_ids=EXCLUDED.group_ids, invited_by=EXCLUDED.invited_by, expires_at=EXCLUDED.expires_at`,
      [admin.orgId, raw, role, groups, crypto.randomBytes(24).toString("base64url"), admin.id, INVITE_TTL_DAYS]);
    await audit(db, admin, "invite.sent", `${raw} as ${role}`);
    out.push({ email: raw, status: "invited" });
  }
  return out;
}

export async function revokeInvite(db: Db, admin: User, id: string): Promise<boolean> {
  const r = (await db.query<{ email: string }>("DELETE FROM invites WHERE id=$1 AND org_id=$2 AND accepted_at IS NULL RETURNING email", [id, admin.orgId])).rows[0];
  if (r) await audit(db, admin, "invite.revoked", r.email);
  return !!r;
}

/** A pending, unexpired invite by its link token, with the org's name. */
export async function inviteByToken(db: Db, token: string) {
  return (await db.query<{ id: string; org_id: string; org_name: string; email: string; role: "admin" | "member"; group_ids: string[] }>(
    `SELECT i.id, i.org_id, o.name AS org_name, i.email, i.role, i.group_ids
     FROM invites i JOIN orgs o ON o.id=i.org_id
     WHERE i.token=$1 AND i.accepted_at IS NULL AND i.expires_at > now()`, [token])).rows[0] ?? null;
}

/** The newest pending invite for an email, if any (used when an invited person signs in with SSO). */
export async function pendingInviteFor(db: Db, email: string) {
  return (await db.query<{ id: string; org_id: string; role: "admin" | "member"; group_ids: string[] }>(
    `SELECT id, org_id, role, group_ids FROM invites
     WHERE lower(email)=lower($1) AND accepted_at IS NULL AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1`, [email])).rows[0] ?? null;
}

/** Creates the invited user in the invite's org and marks the invite used. Call inside a transaction. */
export async function acceptInvite(
  t: Db, inv: { id: string; org_id: string; role: "admin" | "member"; group_ids: string[] },
  u: { email: string; name: string; passwordHash: string | null; emailVerified: boolean },
): Promise<string> {
  const userId = (await t.query<{ id: string }>(
    `INSERT INTO users (org_id, email, name, password_hash, role, email_verified) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [inv.org_id, u.email.toLowerCase(), u.name, u.passwordHash, inv.role, u.emailVerified])).rows[0].id;
  // Groups deleted since the invite was sent are skipped.
  await t.query(
    `INSERT INTO group_members (group_id, user_id) SELECT id, $2 FROM groups WHERE org_id=$1 AND id = ANY($3::uuid[]) ON CONFLICT DO NOTHING`,
    [inv.org_id, userId, inv.group_ids]);
  await t.query("UPDATE invites SET accepted_at=now(), accepted_by=$2 WHERE id=$1", [inv.id, userId]);
  await audit(t, { orgId: inv.org_id, name: u.name }, "member.joined", `${u.email.toLowerCase()} as ${inv.role}`);
  return userId;
}

export function checkNewPassword(password: string): void {
  if (password.length < MIN_PASSWORD) throw new TeamError(`Use at least ${MIN_PASSWORD} characters for your password.`);
}

/** Refuses an admin invite accepted with a password where admins must use Google/Microsoft. */
export async function passwordAdminBlocked(db: Db, inv: { org_id: string; role: "admin" | "member" }): Promise<void> {
  if (inv.role === "admin" && (await adminsRequireSso(db, inv.org_id))) {
    throw new TeamError("Admins in this workspace sign in with Google or Microsoft. Use that instead of a password.", 403);
  }
}

/** Accepting an invite link by choosing a name and password. */
export async function acceptInviteWithPassword(db: Db, token: string, name: string, password: string): Promise<User> {
  checkNewPassword(password);
  if (!name.trim()) throw new TeamError("Please enter your name.");
  return db.tx(async (t) => {
    const inv = await inviteByToken(t, token);
    if (!inv) throw new TeamError("This invite has expired or was already used.", 404);
    await passwordAdminBlocked(t, inv);
    if ((await t.query("SELECT 1 FROM users WHERE lower(email)=lower($1)", [inv.email])).rows.length) {
      throw new TeamError("An account with this email already exists. Sign in instead.", 409);
    }
    // The link proves the admin chose this person, not that they own the mailbox, so the email
    // stays unverified and is never matched to a Google/Microsoft account by address.
    const id = await acceptInvite(t, inv, { email: inv.email, name: name.trim().slice(0, 100), passwordHash: hashPassword(password), emailVerified: false });
    return (await loadUser(t, id))!;
  });
}

async function memberOf(db: Db, orgId: string, userId: string) {
  const m = (await db.query<{ id: string; role: string; active: boolean; name: string; email: string }>(
    "SELECT id, role, name, email, deactivated_at IS NULL AS active FROM users WHERE id=$1 AND org_id=$2", [userId, orgId])).rows[0];
  if (!m) throw new TeamError("Member not found", 404);
  return m;
}

async function otherActiveAdmins(db: Db, orgId: string, userId: string): Promise<number> {
  return (await db.query<{ n: number }>(
    "SELECT count(*)::int n FROM users WHERE org_id=$1 AND role='admin' AND deactivated_at IS NULL AND id<>$2", [orgId, userId])).rows[0].n;
}

const adminsRequireSso = async (db: Db, orgId: string): Promise<boolean> =>
  !!(await db.query<{ v: boolean }>("SELECT admins_require_sso AS v FROM orgs WHERE id=$1", [orgId])).rows[0]?.v;

/**
 * Of these users, the names of those who couldn't sign in with Google/Microsoft: nothing linked, and
 * an unverified email, which is never matched to an account by address (see sso.ts).
 */
export async function withoutSso(db: Db, orgId: string, ids: string[]): Promise<string[]> {
  return (await db.query<{ name: string }>(
    `SELECT u.name FROM users u WHERE u.org_id=$1 AND u.id = ANY($2::uuid[]) AND NOT u.email_verified
       AND NOT EXISTS (SELECT 1 FROM user_identities i WHERE i.user_id=u.id) ORDER BY u.name`, [orgId, ids])).rows.map((r) => r.name);
}

export async function updateMember(
  db: Db, admin: User, userId: string,
  change: { role?: "admin" | "member"; groupIds?: string[]; active?: boolean },
): Promise<void> {
  await db.tx(async (t) => {
    const m = await memberOf(t, admin.orgId, userId);
    if (change.active === false && userId === admin.id) throw new TeamError("You can't deactivate yourself.");
    const losesAdmin = m.role === "admin" && m.active && (change.role === "member" || change.active === false);
    if (losesAdmin && (await otherActiveAdmins(t, admin.orgId, userId)) === 0) {
      throw new TeamError("Your workspace needs at least one admin. Make someone else an admin first.");
    }
    if (change.role === "admin" && m.role !== "admin" && (await adminsRequireSso(t, admin.orgId)) && (await withoutSso(t, admin.orgId, [userId])).length) {
      throw new TeamError("Admins here must use Google or Microsoft, and this person can only sign in with a password.");
    }
    const who = `${m.name} (${m.email})`;
    if (change.role && change.role !== m.role) {
      await t.query("UPDATE users SET role=$2 WHERE id=$1", [userId, change.role]);
      await audit(t, admin, "member.role", `${who} is now ${change.role === "admin" ? "an admin" : "a member"}`);
    }
    if (change.active !== undefined && change.active !== m.active) {
      if (change.active) await requireRoom(t, admin.orgId, "people");
      await audit(t, admin, change.active ? "member.reactivated" : "member.deactivated", who);
      await t.query(`UPDATE users SET deactivated_at = ${change.active ? "NULL" : "now()"} WHERE id=$1`, [userId]);
    }
    if (change.groupIds) {
      const groups = await checkGroups(t, admin.orgId, change.groupIds);
      await t.query("DELETE FROM group_members WHERE user_id=$1 AND NOT (group_id = ANY($2::uuid[]))", [userId, groups]);
      await t.query(
        "INSERT INTO group_members (group_id, user_id) SELECT unnest($2::uuid[]), $1 ON CONFLICT DO NOTHING", [userId, groups]);
      const names = (await t.query<{ name: string }>("SELECT name FROM groups WHERE id = ANY($1::uuid[]) ORDER BY name", [groups])).rows.map((g) => g.name);
      await audit(t, admin, "member.groups", `${who}: ${names.join(", ") || "none"}`);
    }
  });
}

/** What to do with the documents a deleted member owns. */
export type DocumentsPlan =
  | { documents: "delete" }
  | { documents: "transfer"; transferTo: string; includePrivate?: boolean };

/**
 * Permanently deletes a member, their questions and feedback, and their sign-in links.
 * Only a deactivated member can be deleted, so it is always a deliberate second step.
 *
 * If they own documents, the caller must say what happens to them. A transfer changes the owner
 * and leaves sharing as it is. Documents nobody else could read only move with `includePrivate`,
 * because that lets the new owner read them; otherwise they are deleted.
 */
export async function deleteMember(db: Db, admin: User, userId: string, plan?: DocumentsPlan): Promise<void> {
  await db.tx(async (t) => {
    const m = await memberOf(t, admin.orgId, userId);
    if (userId === admin.id) throw new TeamError("You can't delete yourself.");
    if (m.active) throw new TeamError("Deactivate this person before deleting them.");
    // Locked so an upload still in progress can't add a document between the transfer and the delete.
    await t.query("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", [userId]);
    if (!plan && (await t.query("SELECT 1 FROM documents WHERE owner_id=$1 LIMIT 1", [userId])).rows.length) {
      throw new TeamError("Choose what happens to this person's documents first.", 409);
    }
    if (plan?.documents === "transfer") {
      const to = (await t.query(
        "SELECT 1 FROM users WHERE id=$1 AND org_id=$2 AND deactivated_at IS NULL FOR UPDATE", [plan.transferTo, admin.orgId])).rows[0];
      if (!to) throw new TeamError("Choose an active member of your workspace to take over the documents.");
      await t.query(
        `UPDATE documents d SET owner_id=$2 WHERE d.owner_id=$1 AND d.org_id=$3
           AND ($4::boolean OR EXISTS (SELECT 1 FROM doc_acl a WHERE a.doc_id=d.id AND a.user_id IS DISTINCT FROM $1))`,
        [userId, plan.transferTo, admin.orgId, plan.includePrivate ?? false]);
    }
    await t.query("DELETE FROM users WHERE id=$1 AND org_id=$2", [userId, admin.orgId]);
    await audit(t, admin, "member.deleted", `${m.name} (${m.email})${plan?.documents === "transfer" ? ", documents handed over" : ""}`);
  });
}

const groupName = (name: string) => {
  const n = name.trim().replace(/\s+/g, " ");
  if (!n) throw new TeamError("Give the group a name.");
  if (n.length > 60) throw new TeamError("Group names can be up to 60 characters.");
  return n;
};
export const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "23505" || /unique|duplicate/i.test(String((e as Error)?.message));

export async function createGroup(db: Db, admin: User, name: string): Promise<string> {
  const n = groupName(name);
  try {
    const id = (await db.query<{ id: string }>("INSERT INTO groups (org_id, name) VALUES ($1,$2) RETURNING id", [admin.orgId, n])).rows[0].id;
    await audit(db, admin, "group.created", n);
    return id;
  } catch (e) {
    if (isUniqueViolation(e)) throw new TeamError(`There's already a group called "${n}".`, 409);
    throw e;
  }
}

export async function renameGroup(db: Db, admin: User, id: string, name: string): Promise<void> {
  const n = groupName(name);
  try {
    const r = await db.query("UPDATE groups SET name=$3 WHERE id=$1 AND org_id=$2 RETURNING id", [id, admin.orgId, n]);
    if (!r.rows.length) throw new TeamError("Group not found", 404);
    await audit(db, admin, "group.renamed", n);
  } catch (e) {
    if (isUniqueViolation(e)) throw new TeamError(`There's already a group called "${n}".`, 409);
    throw e;
  }
}

/** Deleting a group removes its members' access to documents shared with it (owners keep theirs). */
export async function deleteGroup(db: Db, admin: User, id: string): Promise<void> {
  const r = await db.query<{ name: string }>("DELETE FROM groups WHERE id=$1 AND org_id=$2 RETURNING name", [id, admin.orgId]);
  if (!r.rows.length) throw new TeamError("Group not found", 404);
  await audit(db, admin, "group.deleted", r.rows[0].name);
}
