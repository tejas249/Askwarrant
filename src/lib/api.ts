import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb, type Db } from "./db";
import { loadUser, readSession, type User } from "./auth";
import { SESSION_COOKIE } from "./session";
import { TeamError } from "./team";

/** Auth guard for route handlers: returns the user or a 401 response. */
export async function apiUser(): Promise<{ user: User; db: Db } | { error: NextResponse }> {
  const db = await getDb();
  const uid = readSession((await cookies()).get(SESSION_COOKIE)?.value);
  const user = uid ? await loadUser(db, uid) : null;
  if (!user) return { error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  return { user, db };
}

/** Auth guard for admin-only route handlers: 401 when signed out, 403 for non-admins. */
export async function apiAdmin(): Promise<{ user: User; db: Db } | { error: NextResponse }> {
  const a = await apiUser();
  if ("error" in a) return a;
  if (a.user.role !== "admin") return { error: NextResponse.json({ error: "admins only" }, { status: 403 }) };
  return a;
}

/** Runs a handler, turning TeamError into a JSON error response. */
export async function handle(fn: () => Promise<unknown>): Promise<NextResponse> {
  try {
    return NextResponse.json((await fn()) ?? { ok: true });
  } catch (e) {
    if (e instanceof TeamError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
