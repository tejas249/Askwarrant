import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, handle } from "@/lib/api";
import { connectWithToken } from "@/lib/connections";
import { hit, LIMITS, tooMany } from "@/lib/ratelimit";

const Body = z.object({ provider: z.enum(["notion", "slack"]), token: z.string().min(1).max(500), groupIds: z.array(z.string().uuid()).max(1000).default([]) });

/** POST /api/connections { provider, token, groupIds } -> { id } */
export async function POST(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Paste the token first." }, { status: 400 });
  const v = await hit(a.db, `connect:${a.user.id}`, LIMITS.exportPerUser);
  if (!v.ok) return tooMany(v, "attempts");
  return handle(async () => ({ id: await connectWithToken(a.db, a.user, b.data.provider, b.data.token, b.data.groupIds) }));
}
