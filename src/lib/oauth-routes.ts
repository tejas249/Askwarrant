import type { NextRequest } from "next/server";
import type { ProviderId } from "./oauth";

/**
 * The redirect URI registered with Google / Microsoft. APP_URL pins it (set it in production);
 * otherwise it follows the host the request came in on, e.g. http://localhost:3000 in dev.
 */
export function callbackUrl(req: NextRequest, p: ProviderId): string {
  const base = (process.env.APP_URL || req.nextUrl.origin).replace(/\/$/, "");
  return `${base}/api/auth/oauth/${p}/callback`;
}
