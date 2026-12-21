import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb, type Db } from "./db";
import { loadUser, readSession, type User } from "./auth";
import { SESSION_COOKIE } from "./session";

/** Auth guard for route handlers: returns the user or a 401 response. */
export async function apiUser(): Promise<{ user: User; db: Db } | { error: NextResponse }> {
  const db = await getDb();
  const uid = readSession((await cookies()).get(SESSION_COOKIE)?.value);
  const user = uid ? await loadUser(db, uid) : null;
  if (!user) return { error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  return { user, db };
}
