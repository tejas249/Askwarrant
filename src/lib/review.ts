import type { Db } from "./db";
import type { User } from "./auth";

/**
 * What answers got wrong, for admins. Only questions asked since question review was turned on: the
 * check is in SQL, so anything earlier never leaves the database.
 */
export interface Gap { question: string; times: number; people: number; last: string }
export interface Complaint { id: string; question: string; answer: string; comment: string | null; who: string; at: string }

const SINCE = "m.org_id=$1 AND m.created_at >= (SELECT question_review_since FROM orgs WHERE id=$1)";

/** Questions the documents couldn't answer, most asked first. */
export async function unanswered(db: Db, admin: User, limit = 20): Promise<Gap[]> {
  const rows = (await db.query(
    `SELECT (array_agg(q ORDER BY at DESC))[1] AS question, count(*)::int AS times, count(DISTINCT user_id)::int AS people, max(at) AS last
     FROM (SELECT coalesce(m.search_query, m.question) AS q, m.user_id, m.created_at AS at FROM messages m WHERE ${SINCE} AND m.refused) x
     GROUP BY trim(regexp_replace(lower(q), '[^[:alnum:]]+', ' ', 'g')) ORDER BY times DESC, last DESC LIMIT $2`, [admin.orgId, limit])).rows;
  return rows.map((r: any) => ({ ...r, last: new Date(r.last).toISOString() }));
}

/** Answers people rated down, newest first, with what they said was wrong. */
export async function complaints(db: Db, admin: User, limit = 20): Promise<Complaint[]> {
  const rows = (await db.query(
    `SELECT m.id, m.question, m.answer, f.comment, u.name AS who, f.created_at AS at
     FROM feedback f JOIN messages m ON m.id=f.message_id JOIN users u ON u.id=f.user_id
     WHERE ${SINCE} AND f.value=-1 ORDER BY f.created_at DESC LIMIT $2`, [admin.orgId, limit])).rows;
  return rows.map((r: any) => ({ ...r, at: new Date(r.at).toISOString() }));
}
