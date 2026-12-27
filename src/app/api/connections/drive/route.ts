import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { apiUser, handle } from "@/lib/api";
import { DRIVE_COOKIE, driveEnabled, folderId, startDrive } from "@/lib/connect/drive";
import { driveCallback } from "@/lib/oauth-routes";
import { checkShareGroups } from "@/lib/sharing";

const Body = z.object({ folder: z.string().max(500), groupIds: z.array(z.string().uuid()).max(50).default([]) });

/** POST /api/connections/drive { folder, groupIds } -> { url } of Google's permission page. */
export async function POST(req: NextRequest) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  if (!driveEnabled()) return NextResponse.json({ error: "not available" }, { status: 404 });
  const b = Body.safeParse(await req.json().catch(() => null));
  const folder = b.success ? folderId(b.data.folder) : null;
  if (!b.success || !folder) return NextResponse.json({ error: "Paste a link to a Google Drive folder." }, { status: 400 });
  let cookie = "";
  const res = await handle(async () => {
    const s = startDrive(a.user.id, driveCallback(req), folder, await checkShareGroups(a.db, a.user, b.data.groupIds));
    cookie = s.cookie;
    return { url: s.url };
  });
  if (cookie) res.cookies.set(DRIVE_COOKIE, cookie, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/connections/drive", maxAge: 600 });
  return res;
}
