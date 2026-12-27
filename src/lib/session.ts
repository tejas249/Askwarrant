import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "./db";
import type { NextResponse } from "next/server";
import { readSession, signSession, type Session, type SignInMethod, type User } from "./auth";
import { maybePurge } from "./privacy";

export const SESSION_COOKIE = "aw_session";

export function setSession(res: NextResponse, userId: string, via: SignInMethod): NextResponse {
  res.cookies.set(SESSION_COOKIE, signSession(userId, via), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}

/** Signs this browser out. */
export function endSession(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

/** Always re-reads the user from the DB, so permission/group changes apply immediately. */
export async function currentSession(): Promise<Session> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  await maybePurge(db);
  return readSession(db, token);
}
export async function currentUser(): Promise<User | null> {
  const s = await currentSession();
  return s && "user" in s ? s.user : null;
}
export async function requireSession(): Promise<Extract<Session, { user: User }>> {
  const s = await currentSession();
  if (!s) redirect("/login");
  if ("blocked" in s) redirect(`/login?error=${s.blocked}`);
  return s;
}
export const requireUser = async (): Promise<User> => (await requireSession()).user;
