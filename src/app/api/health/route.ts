import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** GET /api/health — 200 when the app can reach its database. For load balancers and uptime checks. */
export async function GET() {
  try {
    await (await getDb()).query("SELECT 1");
    return Response.json({ ok: true });
  } catch (e) {
    console.error("[health]", e instanceof Error ? e.message : e);
    return Response.json({ ok: false }, { status: 503 });
  }
}
