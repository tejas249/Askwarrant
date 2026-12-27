import crypto from "node:crypto";
import type { Db } from "./db";
import { config } from "./config";

/**
 * Fixed-window counters, kept in the database so every server shares them. Keys hold IP and email
 * addresses, so only a keyed hash of each is stored, and it's deleted soon after its window ends.
 */
export interface Limit { max: number; windowMs: number }
export interface Verdict { ok: boolean; remaining: number; retryAfterSec: number }

const hashed = (key: string) => crypto.createHmac("sha256", config.authSecret).update(`limit:${key}`).digest("base64url");

/** Counts one use. A single statement, so parallel requests can't slip past the limit. */
export async function hit(db: Db, key: string, limit: Limit, now = Date.now()): Promise<Verdict> {
  const r = (await db.query<{ count: number; reset_at: string | Date }>(
    `INSERT INTO rate_limits AS l (key, count, reset_at) VALUES ($1, 1, to_timestamp($3::float8/1000))
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN l.reset_at <= to_timestamp($2::float8/1000) THEN 1 ELSE l.count + 1 END,
       reset_at = CASE WHEN l.reset_at <= to_timestamp($2::float8/1000) THEN EXCLUDED.reset_at ELSE l.reset_at END
     RETURNING count, reset_at`, [hashed(key), now, now + limit.windowMs])).rows[0];
  return { ok: r.count <= limit.max, remaining: Math.max(0, limit.max - r.count), retryAfterSec: Math.max(1, Math.ceil((new Date(r.reset_at).getTime() - now) / 1000)) };
}

/** Forgets the count, for example after a correct password. */
export const clear = async (db: Db, key: string): Promise<void> => { await db.query("DELETE FROM rate_limits WHERE key=$1", [hashed(key)]); };

export const LIMITS = {
  loginFailures: { max: 5, windowMs: 15 * 60_000 },   // per email+ip
  emailPerIp: { max: 10, windowMs: 60 * 60_000 },     // sign-up and reset emails
  linkPerIp: { max: 20, windowMs: 15 * 60_000 },       // using such a link
  askPerUser: { max: Number(process.env.ASK_PER_MIN ?? 20), windowMs: 60_000 },
  tryPerIp: { max: 20, windowMs: 10 * 60_000 },        // public demo
  uploadPerUser: { max: 100, windowMs: 60 * 60_000 },
  exportPerUser: { max: 10, windowMs: 60 * 60_000 },
  inviteMailPerOrg: { max: 100, windowMs: 24 * 60 * 60_000 },
} as const;

export const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";

export const tooMany = (v: Verdict, what: string) =>
  Response.json({ error: `Too many ${what}. Try again in ${v.retryAfterSec}s.` }, { status: 429, headers: { "retry-after": String(v.retryAfterSec) } });
