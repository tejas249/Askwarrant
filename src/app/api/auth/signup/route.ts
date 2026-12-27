import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { getDb } from "@/lib/db";
import { clientIp, hit, LIMITS, tooMany } from "@/lib/ratelimit";
import { canSignUpByEmail, requestSignup } from "@/lib/signup";

const Body = z.object({ email: z.string().trim().max(254).email() });

/** POST /api/auth/signup { email } — emails a one-time link. The reply is the same whether or not an account exists. */
export async function POST(req: Request) {
  if (!canSignUpByEmail()) return NextResponse.json({ error: "This isn't available here." }, { status: 404 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  const rl = await hit(await getDb(), `email:${clientIp(req)}`, LIMITS.emailPerIp);
  if (!rl.ok) return tooMany(rl, "requests");
  return handle(async () => requestSignup(await getDb(), b.data.email));
}
