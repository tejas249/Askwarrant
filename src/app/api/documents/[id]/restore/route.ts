import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, handle, isUuid } from "@/lib/api";
import { restoreVersion } from "@/lib/documents";

export const maxDuration = 60;
const Body = z.object({ version: z.number().int().positive() });

/** POST /api/documents/:id/restore { version } — owner only. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!isUuid(id) || !b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => restoreVersion(a.db, a.user, id, b.data.version));
}
