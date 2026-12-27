import type { Db } from "./db";
import type { User } from "./auth";
import { READABLE_DOCS_SQL } from "./retrieve";
import { ingestDocument, type IngestResult } from "./ingest";
import { joinChunks, logAccess } from "./privacy";
import type { SourceType } from "./parse";
import { TeamError } from "./team";

export interface VersionInfo { version: number; at: string; by: string | null; fileName: string | null; hasFile: boolean }
export interface FullDocument {
  id: string; title: string; type: string; mine: boolean; current: number; version: number; text: string; updatedAt: string;
  fileName: string | null; hasFile: boolean; externalUrl: string | null;
  /** Older versions too, for the owner only: they may hold text that was taken out on purpose. */
  versions: VersionInfo[];
}

/** A document's whole text. null when they can't read it, or asked for a version they can't see. */
export async function readDocument(db: Db, user: User, id: string, version?: number): Promise<FullDocument | null> {
  const d = (await db.query(
    `SELECT d.id, d.title, d.source_type, d.version, d.updated_at, d.external_url, d.owner_id=$2 AS mine FROM documents d
     WHERE d.id=$3 AND d.id IN (${READABLE_DOCS_SQL})`, [user.orgId, user.id, id])).rows[0];
  if (!d) return null;
  const want = version ?? d.version;
  if (want !== d.version && !d.mine) return null;
  const v = (await db.query("SELECT markdown, file_name, file IS NOT NULL AS has_file FROM doc_versions WHERE doc_id=$1 AND version=$2", [id, want])).rows[0];
  let text = v?.markdown as string | undefined;
  if (text === undefined) {
    if (want !== d.version) return null;
    // Added before versions were kept: put it back together from its passages.
    text = joinChunks((await db.query("SELECT heading, content FROM chunks WHERE doc_id=$1 AND doc_version=$2 ORDER BY ord", [id, d.version])).rows);
  }
  const versions = d.mine ? (await db.query(
    `SELECT v.version, v.created_at, v.file_name, v.file IS NOT NULL AS has_file, u.name FROM doc_versions v LEFT JOIN users u ON u.id=v.created_by
     WHERE v.doc_id=$1 ORDER BY v.version DESC`, [id])).rows : [];
  await logAccess(db, user, [id], "opened");
  return {
    id, title: d.title, type: d.source_type, mine: d.mine, current: d.version, version: want, text, updatedAt: new Date(d.updated_at).toISOString(),
    fileName: v?.file_name ?? null, hasFile: v?.has_file ?? false, externalUrl: d.external_url,
    versions: versions.map((x: any) => ({ version: x.version, at: new Date(x.created_at).toISOString(), by: x.name, fileName: x.file_name, hasFile: x.has_file })),
  };
}

/** The uploaded file behind a version, under the same rules as its text. */
export async function documentFile(db: Db, user: User, id: string, version?: number): Promise<{ name: string; bytes: Uint8Array } | null> {
  const r = (await db.query<{ file_name: string; file: Uint8Array }>(
    `SELECT v.file_name, v.file FROM documents d JOIN doc_versions v ON v.doc_id=d.id AND v.version=coalesce($4::int, d.version)
     WHERE d.id=$3 AND d.id IN (${READABLE_DOCS_SQL}) AND v.file IS NOT NULL AND (v.version=d.version OR d.owner_id=$2)`, [user.orgId, user.id, id, version ?? null])).rows[0];
  if (!r) return null;
  await logAccess(db, user, [id], "opened");
  return { name: r.file_name, bytes: r.file };
}

/** Makes an older version current again, as a new version, so nothing is lost. Owner only. */
export async function restoreVersion(db: Db, user: User, id: string, version: number): Promise<IngestResult> {
  const r = (await db.query(
    `SELECT d.title, v.source_type, v.markdown, v.file_name, v.mime, v.file FROM documents d JOIN doc_versions v ON v.doc_id=d.id
     WHERE d.id=$1 AND d.org_id=$2 AND d.owner_id=$3 AND v.version=$4`, [id, user.orgId, user.id, version])).rows[0];
  if (!r) throw new TeamError("That version no longer exists.", 404);
  return ingestDocument(db, {
    orgId: user.orgId, actor: user, docId: id, title: r.title, type: r.source_type as SourceType, markdown: r.markdown, keepSharing: true,
    file: r.file ? { name: r.file_name, mime: r.mime, bytes: r.file } : undefined,
  });
}
