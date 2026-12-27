import type { NextRequest } from "next/server";
import type { ProviderId } from "./oauth";

/**
 * The redirect URI registered with Google / Microsoft. APP_URL pins it (set it in production);
 * otherwise it follows the host the request came in on, e.g. http://localhost:3000 in dev.
 */
const base = (req: NextRequest) => (process.env.APP_URL || req.nextUrl.origin).replace(/\/$/, "");
export const callbackUrl = (req: NextRequest, p: ProviderId): string => `${base(req)}/api/auth/oauth/${p}/callback`;
/** Google Drive import needs its own redirect URI registered. */
export const driveCallback = (req: NextRequest): string => `${base(req)}/api/connections/drive/callback`;
