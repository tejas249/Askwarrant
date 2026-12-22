import { NextResponse } from "next/server";
import { getDb, type Db } from "./db";
import type { SignInMethod, User } from "./auth";
import { currentSession } from "./session";
import { TeamError } from "./team";

type Guarded = { user: User; via: SignInMethod; db: Db } | { error: NextResponse };

/** Auth guard for route handlers: returns the user or a 401 response. */
export async function apiUser(): Promise<Guarded> {
  const s = await currentSession();
  if (!s) return { error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  if ("blocked" in s) return { error: NextResponse.json({ error: SSO_REQUIRED }, { status: 401 }) };
  return { ...s, db: await getDb() };
}
export const SSO_REQUIRED = "Admins in this workspace sign in with Google or Microsoft.";

/** Auth guard for admin-only route handlers: 401 when signed out, 403 for non-admins. */
export async function apiAdmin(): Promise<Guarded> {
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
