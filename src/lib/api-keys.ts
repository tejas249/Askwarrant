import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { Db } from "./db";
import { getDb } from "./db";
import { loadUser, type User } from "./auth";
import { audit } from "./audit";
import { TeamError } from "./team";

/** Keys for /api/v1. A key acts as the person who made it: same documents, same limits, never more. */
export interface ApiKey { id: string; name: string; hint: string; createdAt: string; lastUsedAt: string | null }
export const MAX_KEYS = 10;
const hash = (key: string) => crypto.createHash("sha256").update(key).digest("hex");

export async function listKeys(db: Db, user: User): Promise<ApiKey[]> {
  return (await db.query("SELECT id, name, hint, created_at, last_used_at FROM api_keys WHERE user_id=$1 ORDER BY created_at DESC", [user.id])).rows
    .map((r: any) => ({ id: r.id, name: r.name, hint: r.hint, createdAt: new Date(r.created_at).toISOString(), lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null }));
}

/** The key itself is returned once, here, and can't be read again. */
export async function createKey(db: Db, user: User, name: string): Promise<string> {
  const n = name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!n) throw new TeamError("Give the key a name, so you can tell what uses it.");
  if ((await listKeys(db, user)).length >= MAX_KEYS) throw new TeamError(`You can have up to ${MAX_KEYS} keys. Revoke one you no longer use.`, 409);
  const key = `aw_${crypto.randomBytes(32).toString("base64url")}`;
  await db.tx(async (t) => {
    await t.query("INSERT INTO api_keys (user_id, name, token_hash, hint) VALUES ($1,$2,$3,$4)", [user.id, n, hash(key), key.slice(-4)]);
    await audit(t, user, "key.created", n);
  });
  return key;
}

export async function revokeKey(db: Db, user: User, id: string): Promise<void> {
  await db.tx(async (t) => {
    const r = (await t.query<{ name: string }>("DELETE FROM api_keys WHERE id=$1 AND user_id=$2 RETURNING name", [id, user.id])).rows[0];
    if (!r) throw new TeamError("Key not found", 404);
    await audit(t, user, "key.revoked", r.name);
  });
}

export async function userForKey(db: Db, key: string): Promise<User | null> {
  if (!/^aw_[\w-]{43}$/.test(key)) return null;
  const r = (await db.query<{ id: string; user_id: string; stale: boolean }>(
    "SELECT id, user_id, last_used_at IS NULL OR last_used_at < now() - interval '5 minutes' AS stale FROM api_keys WHERE token_hash=$1", [hash(key)])).rows[0];
  const user = r ? await loadUser(db, r.user_id) : null;
  if (user && r.stale) await db.query("UPDATE api_keys SET last_used_at=now() WHERE id=$1", [r.id]);
  return user;
}

/** Auth guard for /api/v1: only a key works there, never the browser's session. */
export async function keyUser(req: Request): Promise<{ user: User; db: Db } | { error: NextResponse }> {
  const db = await getDb();
  const user = await userForKey(db, req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? "");
  return user ? { user, db } : { error: NextResponse.json({ error: "Missing or unknown API key. Send it as: Authorization: Bearer aw_…" }, { status: 401, headers: { "www-authenticate": "Bearer" } }) };
}
