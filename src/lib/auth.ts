import crypto from "node:crypto";
import type { Db } from "./db";
import { config } from "./config";

export interface User { id: string; orgId: string; email: string; name: string; role: "admin" | "member" }

export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  return `scrypt$${salt}$${crypto.scryptSync(pw, salt, 32).toString("hex")}`;
}
export function verifyPassword(pw: string, stored: string | null): boolean {
  if (!stored) return false; // SSO-only account
  const [alg, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const a = Buffer.from(crypto.scryptSync(pw, salt, 32).toString("hex"));
  const b = Buffer.from(hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const mac = (p: string) => crypto.createHmac("sha256", config.authSecret).update(p).digest("base64url");

/** HMAC-signed, expiring token: `base64url(json).mac`. Used for sessions and OAuth state. */
export function signToken(data: object, ttlSec: number): string {
  const payload = b64(JSON.stringify({ ...data, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  return `${payload}.${mac(payload)}`;
}
export function readToken<T>(token: string | undefined): T | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expect = mac(payload);
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    return data.exp > Date.now() / 1000 ? data : null;
  } catch { return null; }
}

export type SignInMethod = "password" | "sso";
/** `iat` is when the session began, in ms. Sessions from before it was added have none. */
interface SessionToken { uid: string; via?: SignInMethod; iat?: number }
export const signSession = (userId: string, via: SignInMethod, ttlSec = 60 * 60 * 24 * 7) => signToken({ uid: userId, via, iat: Date.now() }, ttlSec);

export type Session = { user: User; via: SignInMethod } | { blocked: "sso_required" } | null;

/**
 * The signed-in user, re-read from the DB. An admin whose workspace requires Google/Microsoft
 * sign-in is blocked if this session began with a password, however long ago that was.
 */
export async function readSession(db: Db, token: string | undefined): Promise<Session> {
  const t = readToken<SessionToken>(token);
  const user = t?.uid ? await loadUser(db, t.uid, t.iat ?? 0) : null;
  if (!user) return null;
  const via = t!.via === "sso" ? "sso" : "password";
  return (await mustUseSso(db, user)) && via !== "sso" ? { blocked: "sso_required" } : { user, via };
}

export async function mustUseSso(db: Db, user: User): Promise<boolean> {
  if (user.role !== "admin") return false;
  return !!(await db.query<{ v: boolean }>("SELECT admins_require_sso AS v FROM orgs WHERE id=$1", [user.orgId])).rows[0]?.v;
}

/** An active user. With `sessionStart` (ms), only if a password reset hasn't ended that session since. */
export async function loadUser(db: Db, id: string, sessionStart: number | null = null): Promise<User | null> {
  const r = (await db.query("SELECT id, org_id, email, name, role FROM users WHERE id=$1 AND deactivated_at IS NULL AND ($2::float8 IS NULL OR sessions_valid_from IS NULL OR sessions_valid_from <= to_timestamp($2::float8/1000))", [id, sessionStart])).rows[0];
  return r ? { id: r.id, orgId: r.org_id, email: r.email, name: r.name, role: r.role } : null;
}

export async function login(db: Db, email: string, password: string): Promise<User | null> {
  const r = (await db.query("SELECT id, password_hash FROM users WHERE lower(email)=lower($1)", [email])).rows[0];
  if (!r || !verifyPassword(password, r.password_hash)) return null;
  return loadUser(db, r.id);
}
