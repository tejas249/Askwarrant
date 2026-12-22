import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAdmin, handle } from "@/lib/api";
import { updatePrivacy } from "@/lib/privacy";

const Body = z.object({
  aiPolicy: z.enum(["any", "no_training", "local"]).optional(),
  historyDays: z.union([z.literal(30), z.literal(90), z.null()]).optional(),
  questionReview: z.boolean().optional(),
  adminsRequireSso: z.boolean().optional(),
}).strict();

/** PATCH /api/admin/privacy { aiPolicy?, historyDays?, questionReview?, adminsRequireSso? } */
export async function PATCH(req: Request) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(() => updatePrivacy(a.db, a.user, a.via, b.data));
}
