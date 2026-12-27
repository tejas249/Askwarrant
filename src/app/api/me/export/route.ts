import { apiUser } from "@/lib/api";
import { exportUserData } from "@/lib/privacy";
import { hit, LIMITS, tooMany } from "@/lib/ratelimit";

/** GET /api/me/export — everything held about the signed-in person, as a JSON download. */
export async function GET() {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const v = await hit(a.db, `export:${a.user.id}`, LIMITS.exportPerUser);
  if (!v.ok) return tooMany(v, "exports");
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(await exportUserData(a.db, a.user), null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
      "content-disposition": `attachment; filename="askwarrant-export-${day}.json"`,
    },
  });
}
