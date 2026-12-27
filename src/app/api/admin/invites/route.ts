import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAdmin, handle } from "@/lib/api";
import { mailInvites } from "@/lib/invite-mail";
import { createInvites } from "@/lib/team";

export const maxDuration = 60;

const Body = z.object({
  emails: z.array(z.string()).min(1).max(100),
  role: z.enum(["admin", "member"]).default("member"),
  groupIds: z.array(z.string().uuid()).default([]),
});

/** POST /api/admin/invites { emails, role, groupIds } -> per-email outcome. */
export async function POST(req: Request) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Enter at least one email address." }, { status: 400 });
  return handle(async () => ({ results: await mailInvites(a.db, a.user, await createInvites(a.db, a.user, b.data.emails, b.data.role, b.data.groupIds)) }));
}
