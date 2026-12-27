import crypto from "node:crypto";
import { getDb } from "@/lib/db";
import { runDaily } from "@/lib/daily";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const same = (a: string, b: string) => crypto.timingSafeEqual(crypto.createHash("sha256").update(a).digest(), crypto.createHash("sha256").update(b).digest());

/** GET /api/cron/daily — clean-up and catching up. Vercel calls it (vercel.json) with CRON_SECRET. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !same(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const report = await runDaily(await getDb(), 50_000);
  return Response.json(report, { status: Object.values(report).includes("failed") ? 500 : 200 });
}
