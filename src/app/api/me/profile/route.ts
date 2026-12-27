import { NextResponse } from "next/server";
import { z } from "zod";
import { renameSelf } from "@/lib/account";
import { apiUser, handle } from "@/lib/api";

const Body = z.object({ name: z.string().max(500) });

/** PATCH /api/me/profile { name } */
export async function PATCH(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Please enter your name." }, { status: 400 });
  return handle(() => renameSelf(a.db, a.user, b.data.name));
}
