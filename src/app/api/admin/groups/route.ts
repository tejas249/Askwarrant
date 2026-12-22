import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAdmin, handle } from "@/lib/api";
import { createGroup } from "@/lib/team";

/** POST /api/admin/groups { name } */
export async function POST(req: Request) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const b = z.object({ name: z.string() }).safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(async () => ({ id: await createGroup(a.db, a.user.orgId, b.data.name) }));
}
