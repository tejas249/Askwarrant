import { NextResponse } from "next/server";
import { z } from "zod";
import { apiUser, handle } from "@/lib/api";
import { createKey } from "@/lib/api-keys";

/** POST /api/me/keys { name } -> { key }, shown this once. */
export async function POST(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const b = z.object({ name: z.string().max(300) }).safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Give the key a name." }, { status: 400 });
  return handle(async () => ({ key: await createKey(a.db, a.user, b.data.name) }));
}
