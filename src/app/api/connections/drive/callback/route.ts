import { NextResponse, type NextRequest } from "next/server";
import { ConnectError } from "@/lib/connect/http";
import { DRIVE_COOKIE, driveEnabled, finishDrive, readDriveState } from "@/lib/connect/drive";
import { addConnection } from "@/lib/connections";
import { getDb } from "@/lib/db";
import { driveCallback } from "@/lib/oauth-routes";
import { currentUser } from "@/lib/session";
import { TeamError } from "@/lib/team";

/** GET /api/connections/drive/callback — Google sends the browser back here. */
export async function GET(req: NextRequest) {
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/documents/import?${q}`, req.nextUrl.origin));
    res.cookies.set(DRIVE_COOKIE, "", { path: "/api/connections/drive", maxAge: 0 });
    return res;
  };
  const user = await currentUser(), st = readDriveState(req.cookies.get(DRIVE_COOKIE)?.value), q = req.nextUrl.searchParams, code = q.get("code");
  if (q.get("error")) return back("error=cancelled");
  // Must be the same person, in the same browser, who started it.
  if (!driveEnabled() || !user || !st || st.uid !== user.id || !code || q.get("state") !== st.state) return back("error=expired");
  try {
    const secret = await finishDrive(code, driveCallback(req), st.verifier);
    const id = await addConnection(await getDb(), user, { provider: "drive", secret, name: "Google Drive folder", config: { folder: st.folder }, groupIds: st.groupIds });
    return back(`sync=${id}`);
  } catch (e) {
    if (!(e instanceof ConnectError || e instanceof TeamError)) console.error("[drive]", e);
    return back("error=failed");
  }
}
