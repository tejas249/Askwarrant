import type { Db } from "./db";
import { loadUser, type User } from "./auth";
import { ForbiddenError, ingestDocument, type IngestResult } from "./ingest";
import { detectType, parseToMarkdown } from "./parse";
import { checkShareGroups } from "./sharing";
import { TeamError } from "./team";

/**
 * Uploads in three steps: start, send the file in parts, finish. Reading and indexing happen after the
 * reply, so a large file can't hit the host's limits on request size or time while someone waits.
 */
export const MAX_BYTES = 20 * 1024 * 1024;
export const PART_BYTES = 3 * 1024 * 1024;
const MAX_ATTEMPTS = 3;

export const titleFor = (title: string | undefined, fileName: string) => (title || fileName.replace(/\.[^.]+$/, "")).slice(0, 120);

export async function startUpload(db: Db, user: User, f: { name: string; mime: string; size: number; title?: string; groupIds: string[] }): Promise<string> {
  if (f.size < 1) throw new TeamError("This file is empty.");
  if (f.size > MAX_BYTES) throw new TeamError(`Files can be up to ${MAX_BYTES / 1024 / 1024} MB.`, 413);
  const groupIds = await checkShareGroups(db, user, f.groupIds);
  return (await db.query<{ id: string }>(
    "INSERT INTO uploads (org_id, user_id, name, mime, size, title, group_ids) VALUES ($1,$2,$3,$4,$5,$6,$7::uuid[]) RETURNING id",
    [user.orgId, user.id, f.name.slice(0, 255), f.mime.slice(0, 200), f.size, titleFor(f.title, f.name), groupIds])).rows[0].id;
}

export async function addPart(db: Db, user: User, id: string, n: number, data: Uint8Array): Promise<void> {
  if (!data.length || data.length > PART_BYTES) throw new TeamError("bad part", 400);
  const r = await db.query(
    `INSERT INTO upload_parts (upload_id, n, data) SELECT u.id, $3, $4 FROM uploads u
     WHERE u.id=$1 AND u.user_id=$2 AND u.status='sending' AND $3::int >= 0 AND $3::int < ceil(u.size::numeric / $5)
     ON CONFLICT (upload_id, n) DO UPDATE SET data=EXCLUDED.data RETURNING n`, [id, user.id, n, Buffer.from(data), PART_BYTES]);
  if (!r.rows.length) throw new TeamError("Upload not found", 404);
}

/** Every part is in: ready to be read. */
export async function finishUpload(db: Db, user: User, id: string): Promise<void> {
  const r = await db.query(
    `UPDATE uploads u SET status='queued' WHERE u.id=$1 AND u.user_id=$2 AND u.status='sending'
       AND u.size = (SELECT coalesce(sum(length(data)),0) FROM upload_parts WHERE upload_id=u.id) RETURNING id`, [id, user.id]);
  if (!r.rows.length) throw new TeamError("The file didn't arrive in full. Please try again.", 409);
}

/** Reads and indexes one upload. Only one caller gets it; one left behind by a crash is picked up again after three minutes. */
export async function processUpload(db: Db, id: string): Promise<void> {
  const u = (await db.query(
    `UPDATE uploads SET status='working', started_at=now(), attempts=attempts+1
     WHERE id=$1 AND attempts < $2 AND (status='queued' OR (status='working' AND started_at < now() - interval '3 minutes')) RETURNING *`, [id, MAX_ATTEMPTS])).rows[0];
  if (!u) return;
  const end = (status: "done" | "failed", result: IngestResult | null, error: string | null) => db.tx(async (t) => {
    await t.query("UPDATE uploads SET status=$2, result=$3::jsonb, error=$4 WHERE id=$1", [id, status, result && JSON.stringify(result), error]);
    await t.query("DELETE FROM upload_parts WHERE upload_id=$1", [id]);
  });
  try {
    // Re-read, in case they were deactivated or left a group since.
    const user = await loadUser(db, u.user_id);
    if (!user) return await end("failed", null, "This account is no longer active.");
    const groupIds = await checkShareGroups(db, user, u.group_ids);
    const parts = (await db.query<{ data: Uint8Array }>("SELECT data FROM upload_parts WHERE upload_id=$1 ORDER BY n", [id])).rows;
    const bytes = new Uint8Array(Buffer.concat(parts.map((p) => p.data)));
    const type = detectType(u.name, u.mime);
    const result = await ingestDocument(db, {
      orgId: user.orgId, actor: user, title: u.title, type, markdown: await parseToMarkdown(bytes, type), groupIds, keepSharing: true,
      file: { name: u.name, mime: u.mime, bytes },
    });
    await end("done", result, null);
  } catch (e) {
    if (!(e instanceof ForbiddenError || e instanceof TeamError)) console.error("[upload]", e);
    await end("failed", null, uploadError(e));
  }
}

/** Our own messages are written for people; anything from a library or the database isn't. */
export function uploadError(e: unknown): string {
  const m = e instanceof Error ? e.message : "";
  return e instanceof ForbiddenError || e instanceof TeamError || /^(This|Document has)/.test(m) ? m : "Something went wrong reading this file. Please try again.";
}

export interface UploadStatus { status: "sending" | "queued" | "working" | "done" | "failed"; result: IngestResult | null; error: string | null; stuck: boolean }
export async function uploadStatus(db: Db, user: User, id: string): Promise<UploadStatus | null> {
  const r = (await db.query(
    `SELECT status, result, error, attempts, started_at < now() - interval '3 minutes' AS old FROM uploads WHERE id=$1 AND user_id=$2`, [id, user.id])).rows[0];
  if (!r) return null;
  const old = r.status === "working" && r.old;
  if (old && r.attempts >= MAX_ATTEMPTS) return { status: "failed", result: null, error: "This file took too long to read. Try splitting it into smaller files.", stuck: false };
  return { status: r.status, result: r.result, error: r.error, stuck: old };
}

/** Uploads whose server stopped before reading them, for the daily job. */
export async function resumeUploads(db: Db): Promise<number> {
  const rows = (await db.query<{ id: string }>(
    `SELECT id FROM uploads WHERE attempts < $1 AND (status='queued' AND created_at < now() - interval '3 minutes' OR status='working' AND started_at < now() - interval '3 minutes')
     ORDER BY created_at LIMIT 5`, [MAX_ATTEMPTS])).rows;
  for (const r of rows) await processUpload(db, r.id);
  return rows.length;
}
