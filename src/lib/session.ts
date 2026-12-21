import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "./db";
import { loadUser, readSession, type User } from "./auth";

export const SESSION_COOKIE = "aw_session";

/** Always re-reads the user from the DB, so permission/group changes apply immediately. */
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const uid = readSession(token);
  return uid ? loadUser(await getDb(), uid) : null;
}
export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}
