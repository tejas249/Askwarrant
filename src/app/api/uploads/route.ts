import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, handle } from "@/lib/api";
import { PART_BYTES, startUpload } from "@/lib/uploads";
import { hit, LIMITS, tooMany } from "@/lib/ratelimit";

const Body = z.object({
  name: z.string().min(1).max(500), mime: z.string().max(200).default(""), size: z.number().int(),
  title: z.string().max(500).optional(), groupIds: z.array(z.string().uuid()).max(1000).default([]),
});

/** POST /api/uploads — starts an upload. Then PUT each part and POST to /api/uploads/:id. */
export async function POST(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const v = await hit(a.db, `upload:${a.user.id}`, LIMITS.uploadPerUser);
  if (!v.ok) return tooMany(v, "uploads");
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return handle(async () => ({ id: await startUpload(a.db, a.user, b.data), partBytes: PART_BYTES }));
}
