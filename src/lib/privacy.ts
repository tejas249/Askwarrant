import type { Db } from "./db";
import type { SignInMethod, User } from "./auth";
import type { AiPolicy } from "./ai-policy";
import { TeamError, withoutSso } from "./team";
import { audit, AUDIT_DAYS } from "./audit";

/** Workspace privacy settings, people's control over their own data, and the document access log. */

export interface Privacy {
  aiPolicy: AiPolicy;
  historyDays: 30 | 90 | null;
  /** Admins can read questions asked from this moment on. null = they can't. */
  reviewSince: string | null;
  adminsRequireSso: boolean;
}

export async function getPrivacy(db: Db, orgId: string): Promise<Privacy> {
  const r = (await db.query<{ ai_policy: AiPolicy; history_days: 30 | 90 | null; question_review_since: string | Date | null; admins_require_sso: boolean }>(
    "SELECT ai_policy, history_days, question_review_since, admins_require_sso FROM orgs WHERE id=$1", [orgId])).rows[0];
  if (!r) throw new Error("unknown workspace");
  return {
    aiPolicy: r.ai_policy, historyDays: r.history_days, adminsRequireSso: r.admins_require_sso,
    reviewSince: r.question_review_since ? new Date(r.question_review_since).toISOString() : null,
  };
}

export interface PrivacyChange { aiPolicy?: AiPolicy; historyDays?: 30 | 90 | null; questionReview?: boolean; adminsRequireSso?: boolean }

export async function updatePrivacy(db: Db, admin: User, via: SignInMethod, c: PrivacyChange): Promise<void> {
  await db.tx(async (t) => {
    if (c.adminsRequireSso) {
      // Proves SSO works here, so turning this on can't lock everyone out.
      if (via !== "sso") throw new TeamError("Sign in with Google or Microsoft yourself first, then turn this on.", 409);
      const admins = (await t.query<{ id: string }>("SELECT id FROM users WHERE org_id=$1 AND role='admin' AND deactivated_at IS NULL", [admin.orgId])).rows;
      const stuck = await withoutSso(t, admin.orgId, admins.map((a) => a.id));
      if (stuck.length) throw new TeamError(`${stuck.join(", ")} can only sign in with a password and would be locked out. Change their role first.`, 409);
    }
    if (c.aiPolicy) await t.query("UPDATE orgs SET ai_policy=$2 WHERE id=$1", [admin.orgId, c.aiPolicy]);
    if (c.historyDays !== undefined) await t.query("UPDATE orgs SET history_days=$2 WHERE id=$1", [admin.orgId, c.historyDays]);
    if (c.adminsRequireSso !== undefined) await t.query("UPDATE orgs SET admins_require_sso=$2 WHERE id=$1", [admin.orgId, c.adminsRequireSso]);
    // Turning review on never exposes questions people asked while it was off.
    if (c.questionReview === true) await t.query("UPDATE orgs SET question_review_since=coalesce(question_review_since, now()) WHERE id=$1", [admin.orgId]);
    if (c.questionReview === false) await t.query("UPDATE orgs SET question_review_since=NULL WHERE id=$1", [admin.orgId]);
    const said = [
      c.aiPolicy && `AI: ${{ any: "any set up here", no_training: "only without training", local: "only our own servers" }[c.aiPolicy]}`,
      c.historyDays !== undefined && `Question history: ${c.historyDays ? `${c.historyDays} days` : "kept"}`,
      c.questionReview !== undefined && `Question review: ${c.questionReview ? "on" : "off"}`,
      c.adminsRequireSso !== undefined && `Admins must use Google or Microsoft: ${c.adminsRequireSso ? "on" : "off"}`,
    ].filter(Boolean);
    if (said.length) await audit(t, admin, "settings.changed", said.join(", "));
  });
  if (c.historyDays) await purgeExpired(db);
}

// ---- Retention -------------------------------------------------------------------------------
export const ACCESS_LOG_DAYS = 365;

/** Deletes questions past their workspace's limit, access-log entries older than a year, and expired email links. */
export async function purgeExpired(db: Db): Promise<number> {
  const r = await db.query(
    `DELETE FROM messages m USING orgs o
     WHERE o.id=m.org_id AND o.history_days IS NOT NULL AND m.created_at < now() - make_interval(days => o.history_days) RETURNING m.id`);
  // Chats are only as old as their newest question, and empty ones have nothing left to show.
  await db.query("DELETE FROM conversations c WHERE c.updated_at < now() - interval '1 hour' AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id)");
  await db.query("DELETE FROM doc_access WHERE created_at < now() - make_interval(days => $1)", [ACCESS_LOG_DAYS]);
  await db.query("DELETE FROM audit_log WHERE created_at < now() - make_interval(days => $1)", [AUDIT_DAYS]);
  await db.query("DELETE FROM uploads WHERE created_at < now() - interval '1 day'");
  await db.query("DELETE FROM email_links WHERE expires_at < now()");
  await db.query("DELETE FROM rate_limits WHERE reset_at < now()");
  return r.rows.length;
}

const PURGE_EVERY_MS = 60 * 60_000;
let lastPurge = 0;
/** Runs the purge at most hourly while the app is in use. `npm run purge` does it on a schedule. */
export async function maybePurge(db: Db, now = Date.now()): Promise<void> {
  if (now - lastPurge < PURGE_EVERY_MS) return;
  lastPurge = now;
  try { await purgeExpired(db); } catch (e) { lastPurge = 0; console.error("[privacy] purge failed", e); }
}

// ---- A person's own data ------------------------------------------------------------------------
export async function historyCount(db: Db, userId: string): Promise<number> {
  return (await db.query<{ n: number }>("SELECT count(*)::int n FROM messages WHERE user_id=$1", [userId])).rows[0].n;
}

/** Deletes this person's questions, answers and ratings. */
export async function deleteHistory(db: Db, userId: string): Promise<number> {
  return db.tx(async (t) => {
    const n = (await t.query("DELETE FROM messages WHERE user_id=$1 RETURNING id", [userId])).rows.length;
    await t.query("DELETE FROM conversations WHERE user_id=$1", [userId]);
    return n;
  });
}

/** Joins a document's passages back into one text, dropping the overlap repeated between them. */
export function joinChunks(chunks: { heading: string | null; content: string }[]): string {
  let out = "", prev: { heading: string | null; content: string } | null = null;
  for (const c of chunks) {
    let text = c.content;
    if (prev && prev.heading === c.heading) {
      // The overlap is the tail of the last passage, then a blank line; it may contain blank lines too.
      let overlap = 0;
      for (let i = text.indexOf("\n\n"); i > 0; i = text.indexOf("\n\n", i + 1)) if (prev.content.endsWith(text.slice(0, i))) overlap = i + 2;
      text = text.slice(overlap);
      out += "\n\n" + text;
    } else {
      out += `${out ? "\n\n" : ""}${c.heading ? `## ${c.heading}\n\n` : ""}${text}`;
    }
    prev = c;
  }
  return out;
}

export async function exportUserData(db: Db, user: User) {
  const [profile, identities, groups, docs, chunks, messages, access] = await Promise.all([
    db.query("SELECT u.name, u.email, u.role, u.created_at, o.name AS workspace FROM users u JOIN orgs o ON o.id=u.org_id WHERE u.id=$1", [user.id]),
    db.query("SELECT provider, email, created_at AS linked_at FROM user_identities WHERE user_id=$1 ORDER BY provider", [user.id]),
    db.query<{ name: string }>("SELECT g.name FROM groups g JOIN group_members gm ON gm.group_id=g.id WHERE gm.user_id=$1 ORDER BY g.name", [user.id]),
    db.query(
      `SELECT d.id, d.title, d.source_type AS type, d.version, d.created_at, d.updated_at,
              coalesce((SELECT array_agg(coalesce(g.name, u.name) ORDER BY 1) FROM doc_acl a LEFT JOIN groups g ON g.id=a.group_id
                        LEFT JOIN users u ON u.id=a.user_id WHERE a.doc_id=d.id), '{}') AS shared_with
       FROM documents d WHERE d.owner_id=$1 ORDER BY d.title`, [user.id]),
    db.query<{ doc_id: string; heading: string | null; content: string }>(
      `SELECT c.doc_id, c.heading, c.content FROM chunks c JOIN documents d ON d.id=c.doc_id AND d.version=c.doc_version
       WHERE d.owner_id=$1 ORDER BY c.doc_id, c.ord`, [user.id]),
    db.query(
      `SELECT m.created_at AS asked_at, m.question, m.answer, m.citations, m.model,
              (SELECT f.value FROM feedback f WHERE f.message_id=m.id AND f.user_id=$1) AS rating,
              (SELECT f.comment FROM feedback f WHERE f.message_id=m.id AND f.user_id=$1) AS rating_comment
       FROM messages m WHERE m.user_id=$1 ORDER BY m.created_at`, [user.id]),
    db.query(
      `SELECT a.created_at AS at, a.how, d.title AS document FROM doc_access a JOIN documents d ON d.id=a.doc_id
       WHERE a.user_id=$1 ORDER BY a.created_at`, [user.id]),
  ]);
  return {
    exported_at: new Date().toISOString(),
    profile: { ...profile.rows[0], sign_in_accounts: identities.rows, groups: groups.rows.map((g) => g.name) },
    documents: docs.rows.map(({ id, ...d }: any) => ({ ...d, text: joinChunks(chunks.rows.filter((c) => c.doc_id === id)) })),
    questions: messages.rows,
    document_access_log_entries_about_you: access.rows,
  };
}

// ---- Document access log ------------------------------------------------------------------------
export type AccessKind = "answer" | "opened";

/**
 * Records that `user` saw text from these documents. The owner's own reads are skipped, and repeats
 * within five minutes (a page refresh, a second citation) count once.
 */
export async function logAccess(db: Db, user: User, docIds: string[], how: AccessKind): Promise<void> {
  if (!docIds.length) return;
  await db.query(
    `INSERT INTO doc_access (doc_id, user_id, how)
     SELECT d.id, $1, $2 FROM documents d
     WHERE d.id = ANY($3::uuid[]) AND d.org_id=$4 AND d.owner_id <> $1
       AND NOT EXISTS (SELECT 1 FROM doc_access a WHERE a.doc_id=d.id AND a.user_id=$1 AND a.how=$2 AND a.created_at > now() - interval '5 minutes')`,
    [user.id, how, [...new Set(docIds)], user.orgId]);
}

export interface AccessEntry { who: string | null; how: AccessKind; at: string }

/** A document's log, for its owner only (admins get no exception). null when it isn't theirs. */
export async function accessLog(db: Db, user: User, docId: string): Promise<{ title: string; people: number; entries: AccessEntry[] } | null> {
  const doc = (await db.query<{ title: string }>("SELECT title FROM documents WHERE id=$1 AND org_id=$2 AND owner_id=$3", [docId, user.orgId, user.id])).rows[0];
  if (!doc) return null;
  const rows = (await db.query<{ who: string | null; how: AccessKind; at: string | Date }>(
    `SELECT u.name AS who, a.how, a.created_at AS at FROM doc_access a LEFT JOIN users u ON u.id=a.user_id
     WHERE a.doc_id=$1 ORDER BY a.created_at DESC LIMIT 200`, [docId])).rows;
  const { people } = (await db.query<{ people: number }>("SELECT count(DISTINCT user_id)::int AS people FROM doc_access WHERE doc_id=$1", [docId])).rows[0];
  return { title: doc.title, people, entries: rows.map((r) => ({ who: r.who, how: r.how, at: new Date(r.at).toISOString() })) };
}
