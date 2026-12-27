import crypto from "node:crypto";
import { signToken, readToken } from "../auth";
import { detectType, parseToMarkdown } from "../parse";
import { MAX_BYTES } from "../uploads";
import { call, ConnectError } from "./http";
import { MAX_ITEMS, type Item, type Source } from "./types";

/** Google Drive uses the same Google client as sign-in, with one more permission, so it's switched on separately. */
export const driveEnabled = () => process.env.GOOGLE_DRIVE_IMPORT === "1" && !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;

export const DRIVE_COOKIE = "aw_drive";
export interface DriveState { uid: string; state: string; verifier: string; folder: string; groupIds: string[] }
export const readDriveState = (cookie: string | undefined) => readToken<DriveState>(cookie);

/** The id in a folder's link, or an id on its own. */
export const folderId = (s: string): string | null => s.trim().match(/\/folders\/([\w-]{10,100})/)?.[1] ?? (/^[\w-]{10,100}$/.test(s.trim()) ? s.trim() : null);

export function startDrive(uid: string, redirectUri: string, folder: string, groupIds: string[]) {
  const rand = () => crypto.randomBytes(32).toString("base64url");
  const st: DriveState = { uid, state: rand(), verifier: rand(), folder, groupIds };
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  for (const [k, v] of Object.entries({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri, response_type: "code", scope: "https://www.googleapis.com/auth/drive.readonly",
    state: st.state, code_challenge: crypto.createHash("sha256").update(st.verifier).digest("base64url"), code_challenge_method: "S256",
    // Both are needed for Google to return a refresh token every time.
    access_type: "offline", prompt: "consent",
  })) url.searchParams.set(k, v);
  return { url: url.toString(), cookie: signToken(st, 600) };
}

async function tokenRequest(params: Record<string, string>): Promise<any> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...params }),
  }).catch(() => { throw new ConnectError("Couldn't reach Google. Please try again later."); });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) throw new ConnectError(r.error === "invalid_grant" ? "Google no longer accepts this connection. Disconnect it and connect again." : `Google returned an error (${res.status}).`);
  return r;
}
/** Swaps the code from Google for a long-lived refresh token. */
export async function finishDrive(code: string, redirectUri: string, verifier: string): Promise<string> {
  const r = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier });
  if (!r.refresh_token || !String(r.scope ?? "").includes("drive.readonly")) throw new ConnectError("Google didn't give access to Drive. Try again and tick the box that allows it.");
  return r.refresh_token;
}

const FOLDER = "application/vnd.google-apps.folder";
const EXPORT: Record<string, string> = { "application/vnd.google-apps.document": "text/markdown", "application/vnd.google-apps.spreadsheet": "text/csv", "application/vnd.google-apps.presentation": "text/plain" };
const readable = (f: any) => EXPORT[f.mimeType] || (/\.(pdf|docx|md|markdown|txt|html?|csv)$/i.test(f.name) && Number(f.size ?? 0) <= MAX_BYTES);

/** One Drive folder and the folders inside it. */
export function drive(refreshToken: string, folder: string): Source {
  let access: Promise<string> | undefined;
  const get = async (path: string, params: Record<string, string>) => {
    access ??= tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken }).then((r) => r.access_token);
    return call("Google Drive", `https://www.googleapis.com/drive/v3/files${path}?${new URLSearchParams({ supportsAllDrives: "true", ...params })}`, { headers: { authorization: `Bearer ${await access}` } });
  };
  const files = new Map<string, any>();
  let whole = false;
  return {
    async list() {
      const root = await get(`/${folder}`, { fields: "id,mimeType,trashed" });
      const r = root.status === 404 ? null : await root.json();
      if (!r || r.trashed || r.mimeType !== FOLDER) throw new ConnectError("That Google Drive folder can't be opened. Check the link and who it's shared with.");
      const queue = [folder], seen = new Set(queue);
      let more = false;
      for (let id = queue.shift(); id; id = queue.shift()) {
        let pageToken = "";
        do {
          const p = await (await get("", { q: `'${id}' in parents and trashed=false`, fields: "nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink,size)", pageSize: "200", includeItemsFromAllDrives: "true", ...(pageToken ? { pageToken } : {}) })).json();
          for (const f of p.files ?? []) {
            if (f.mimeType === FOLDER) { if (!seen.has(f.id) && seen.size < 200) { seen.add(f.id); queue.push(f.id); } else if (!seen.has(f.id)) more = true; }
            else if (readable(f)) { if (files.size < MAX_ITEMS) files.set(f.id, f); else more = true; }
          }
          pageToken = p.nextPageToken ?? "";
        } while (pageToken && !more);
        if (more) break;
      }
      whole = !more;
      const items: Item[] = [...files.values()].map((f) => ({ id: f.id, title: f.name.replace(/\.(pdf|docx|md|markdown|txt|html?|csv)$/i, ""), version: f.modifiedTime, url: f.webViewLink ?? null }));
      return { items, complete: whole };
    },
    async read(item) {
      const f = files.get(item.id), as = EXPORT[f.mimeType];
      const res = as ? await get(`/${item.id}/export`, { mimeType: as }) : await get(`/${item.id}`, { alt: "media" });
      if (res.status === 404) throw new ConnectError("This file is no longer shared.");
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > MAX_BYTES) throw new Error("This file is too large.");
      // Google embeds pictures in exported Markdown as very long links; they'd swamp the text.
      if (as) return { type: "drive", markdown: new TextDecoder().decode(bytes).replace(/^\[image\d+\]: <data:[^>]*>$/gm, "").replace(/!\[([^\]]*)\]\[image\d+\]/g, "$1").trim() };
      const type = detectType(f.name, f.mimeType);
      return { type, markdown: await parseToMarkdown(bytes, type), file: { name: f.name, mime: f.mimeType, bytes } };
    },
    async gone(id) { return whole && !files.has(id); },
  };
}
