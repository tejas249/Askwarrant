import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser } from "@/lib/api";
import { scoreTrace } from "@/lib/trace";
import { getPrivacy } from "@/lib/privacy";

const Body = z.object({ messageId: z.string().uuid(), value: z.union([z.literal(1), z.literal(-1)]), comment: z.string().max(500).optional() });

export async function POST(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "invalid body" }, { status: 400 });
  // Only the author can rate a message.
  const msg = (await a.db.query<{ trace_id: string }>("SELECT trace_id FROM messages WHERE id=$1 AND user_id=$2", [p.data.messageId, a.user.id])).rows[0];
  if (!msg) return NextResponse.json({ error: "not found" }, { status: 404 });
  await a.db.query(
    `INSERT INTO feedback (message_id,user_id,value,comment) VALUES ($1,$2,$3,$4)
     ON CONFLICT (message_id,user_id) DO UPDATE SET value=EXCLUDED.value, comment=coalesce(EXCLUDED.comment, CASE WHEN feedback.value=EXCLUDED.value THEN feedback.comment END)`,
    [p.data.messageId, a.user.id, p.data.value, p.data.comment ?? null]);
  const { aiPolicy } = await getPrivacy(a.db, a.user.orgId);
  void scoreTrace(msg.trace_id, p.data.value, p.data.comment, aiPolicy);
  return NextResponse.json({ ok: true });
}
