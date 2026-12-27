import { NextResponse } from "next/server";
import { apiUser, isUuid } from "@/lib/api";
import { syncConnection } from "@/lib/connections";

export const maxDuration = 60;

/** POST /api/connections/:id/sync — works for up to 35 seconds; `more` in the reply means call again. */
export async function POST(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  if (!isUuid(id) || !(await a.db.query("SELECT 1 FROM connections WHERE id=$1 AND user_id=$2", [id, a.user.id])).rows.length) return NextResponse.json({ error: "Connection not found" }, { status: 404 });
  const r = await syncConnection(a.db, id, 35_000);
  return r ? NextResponse.json(r) : NextResponse.json({ error: "It's already syncing. Check back in a few minutes." }, { status: 409 });
}
