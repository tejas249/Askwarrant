import type { Db } from "./db";
import type { User } from "./auth";
import { TeamError } from "./team";

/** Who can read a document, for its owner only. Admins get no exception, or they could let themselves in. */

export interface ShareGroup { id: string; name: string; members: number; shared: boolean }
export interface SharePerson { id: string; name: string; email: string; active: boolean; shared: boolean }
export interface Sharing { title: string; groups: ShareGroup[]; people: SharePerson[] }

/**
 * A document's sharing, and everyone it could be shared with: active people in the workspace, and the
 * owner's own groups (any group, for an admin). Whoever already has access is listed too, so it can be
 * removed. null when the document isn't this user's.
 */
export async function getSharing(db: Db, user: User, docId: string): Promise<Sharing | null> {
  const doc = (await db.query<{ title: string }>("SELECT title FROM documents WHERE id=$1 AND org_id=$2 AND owner_id=$3", [docId, user.orgId, user.id])).rows[0];
  if (!doc) return null;
  const groups = (await db.query<ShareGroup>(
    `SELECT * FROM (
       SELECT g.id, g.name,
              (SELECT count(*)::int FROM group_members gm JOIN users u ON u.id=gm.user_id WHERE gm.group_id=g.id AND u.deactivated_at IS NULL) AS members,
              EXISTS (SELECT 1 FROM doc_acl a WHERE a.doc_id=$2 AND a.group_id=g.id) AS shared
       FROM groups g WHERE g.org_id=$1) x
     WHERE shared OR $4::boolean OR EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id=x.id AND gm.user_id=$3)
     ORDER BY lower(name)`, [user.orgId, docId, user.id, user.role === "admin"])).rows;
  const people = (await db.query<SharePerson>(
    `SELECT * FROM (
       SELECT u.id, u.name, u.email, u.deactivated_at IS NULL AS active,
              EXISTS (SELECT 1 FROM doc_acl a WHERE a.doc_id=$2 AND a.user_id=u.id) AS shared
       FROM users u WHERE u.org_id=$1 AND u.id <> $3) x
     WHERE active OR shared ORDER BY lower(name), email`, [user.orgId, docId, user.id])).rows;
  return { title: doc.title, groups, people };
}

/** Replaces a document's sharing. Applies to the next question anyone asks. */
export async function setSharing(db: Db, user: User, docId: string, want: { groupIds: string[]; userIds: string[] }): Promise<void> {
  await db.tx(async (t) => {
    // Locked so two saves at once can't mix their lists.
    await t.query("SELECT 1 FROM documents WHERE id=$1 AND org_id=$2 AND owner_id=$3 FOR UPDATE", [docId, user.orgId, user.id]);
    const cur = await getSharing(t, user, docId);
    if (!cur) throw new TeamError("Document not found", 404);
    const groupIds = [...new Set(want.groupIds)], userIds = [...new Set(want.userIds)];
    if (groupIds.some((id) => !cur.groups.some((g) => g.id === id))) throw new TeamError("You can only share with groups you're in.", 403);
    if (userIds.some((id) => !cur.people.some((p) => p.id === id))) throw new TeamError("You can only share with active people in your workspace.", 403);
    await t.query("DELETE FROM doc_acl WHERE doc_id=$1", [docId]);
    await t.query("INSERT INTO doc_acl (doc_id, group_id) SELECT $1, unnest($2::uuid[])", [docId, groupIds]);
    await t.query("INSERT INTO doc_acl (doc_id, user_id) SELECT $1, unnest($2::uuid[])", [docId, userIds]);
  });
}

/** The groups a new document may be shared with: a member's own, or any for an admin. Throws on any other. */
export async function checkShareGroups(db: Db, user: User, groupIds: string[]): Promise<string[]> {
  const ids = [...new Set(groupIds)];
  if (!ids.length) return [];
  const ok = (await db.query<{ id: string }>(
    `SELECT g.id FROM groups g WHERE g.org_id=$1 AND g.id = ANY($3::uuid[])
       AND ($4::boolean OR EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id=g.id AND gm.user_id=$2))`, [user.orgId, user.id, ids, user.role === "admin"])).rows;
  if (ok.length !== ids.length) throw new TeamError("You can only share with your own groups.", 403);
  return ids;
}
