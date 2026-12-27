import crypto from "node:crypto";
import type { Db } from "./db";
import { vec } from "./db";
import { chunkMarkdown, embeddingText } from "./chunk";
import { embedderFor } from "./embed";
import { getPrivacy } from "./privacy";
import { readableDocIds } from "./retrieve";
import type { SourceType } from "./parse";

export class ForbiddenError extends Error {}

/** Older versions than this are dropped, so a document edited daily doesn't grow without end. */
export const KEEP_VERSIONS = 10;

export interface IngestInput {
  orgId: string;
  actor: { id: string; role: "admin" | "member" };
  title: string;
  /** Update this document, whatever its title. Otherwise the title decides. */
  docId?: string;
  /** The uploaded file, kept so it can be downloaded again. */
  file?: { name: string; mime: string; bytes: Uint8Array };
  type: SourceType;
  markdown: string;
  /** Groups that may read the doc. The owner can always read it. Omit on update to keep the current ACL. */
  groupIds?: string[];
  userIds?: string[];
  /** Use groupIds and userIds only for a new document; an existing one keeps its sharing. */
  keepSharing?: boolean;
}
export interface IngestResult {
  docId: string; version: number; chunkCount: number;
  status: "created" | "updated" | "unchanged";
}

export async function ingestDocument(db: Db, input: IngestInput): Promise<IngestResult> {
  // Postgres text can't hold NUL, which some PDFs contain.
  input = { ...input, markdown: input.markdown.replace(/\0/g, "") };
  const hash = crypto.createHash("sha256").update(input.markdown).digest("hex");
  const existing = (await db.query<{ id: string; owner_id: string; version: number; content_hash: string }>(
    "SELECT id, owner_id, version, content_hash FROM documents WHERE org_id=$1 AND CASE WHEN $3::uuid IS NULL THEN title=$2 ELSE id=$3 END",
    [input.orgId, input.title, input.docId ?? null],
  )).rows[0];

  // Admins may update other people's documents, but not ones they can't read: they'd be replacing text
  // they have never seen, most likely because two titles happen to match.
  if (existing && existing.owner_id !== input.actor.id
    && !(input.actor.role === "admin" && (await readableDocIds(db, input.orgId, input.actor.id)).includes(existing.id))) {
    throw new ForbiddenError("Someone else's document already has this title. Choose a different title.");
  }
  const aclProvided = !(existing && input.keepSharing) && (input.groupIds !== undefined || input.userIds !== undefined);
  let aclChanged = !existing || aclProvided;
  if (existing && aclProvided) {
    const cur = (await db.query<{ k: string }>(
      "SELECT coalesce('g:'||group_id::text,'u:'||user_id::text) k FROM doc_acl WHERE doc_id=$1", [existing.id])).rows.map((r) => r.k);
    const want = [...(input.groupIds ?? []).map((g) => "g:" + g), ...(input.userIds ?? []).map((u) => "u:" + u)];
    aclChanged = new Set(cur).size !== new Set(want).size || want.some((k) => !cur.includes(k));
  }
  if (existing && existing.content_hash === hash && !aclChanged) {
    const n = (await db.query<{ n: number }>("SELECT count(*)::int n FROM chunks WHERE doc_id=$1", [existing.id])).rows[0].n;
    return { docId: existing.id, version: existing.version, chunkCount: n, status: "unchanged" };
  }

  // Embed outside the transaction: network calls must not hold a DB transaction open.
  const chunks = chunkMarkdown(input.markdown);
  if (!chunks.length) throw new Error("Document has no extractable text");
  const embedder = embedderFor((await getPrivacy(db, input.orgId)).aiPolicy);
  const vectors = await embedder.embed(chunks.map(embeddingText));

  return db.tx(async (t) => {
    let docId: string;
    let version: number;
    if (existing) {
      docId = existing.id;
      version = existing.version + 1;
      await t.query("UPDATE documents SET version=$2, content_hash=$3, source_type=$4, updated_at=now() WHERE id=$1",
        [docId, version, hash, input.type]);
      // Old chunks must go in the same transaction as the version bump (see README: stale chunks).
      await t.query("DELETE FROM chunks WHERE doc_id=$1", [docId]);
    } else {
      version = 1;
      docId = (await t.query<{ id: string }>(
        `INSERT INTO documents (org_id, owner_id, title, source_type, version, content_hash)
         VALUES ($1,$2,$3,$4,1,$5) RETURNING id`,
        [input.orgId, input.actor.id, input.title, input.type, hash],
      )).rows[0].id;
    }
    if (aclChanged) {
      await t.query("DELETE FROM doc_acl WHERE doc_id=$1", [docId]);
      for (const gid of new Set(input.groupIds ?? []))
        await t.query("INSERT INTO doc_acl (doc_id, group_id) SELECT $1, id FROM groups WHERE id=$2 AND org_id=$3", [docId, gid, input.orgId]);
      for (const uid of new Set(input.userIds ?? []))
        await t.query("INSERT INTO doc_acl (doc_id, user_id) SELECT $1, id FROM users WHERE id=$2 AND org_id=$3", [docId, uid, input.orgId]);
    }
    // In batches: one round trip per passage makes a long document take minutes on a remote database.
    for (let i = 0; i < chunks.length; i += 200) {
      const part = chunks.slice(i, i + 200);
      await t.query(
        `INSERT INTO chunks (org_id, doc_id, doc_version, ord, heading, content, embedding, embed_model)
         SELECT $1, $2, $3, x.ord, x.heading, x.content, x.v::vector, $4
         FROM unnest($5::int[], $6::text[], $7::text[], $8::text[]) AS x(ord, heading, content, v)`,
        [input.orgId, docId, version, embedder.id, part.map((c) => c.ord), part.map((c) => c.heading), part.map((c) => c.content), vectors.slice(i, i + 200).map(vec)],
      );
    }
    await t.query(
      `INSERT INTO doc_versions (doc_id, version, source_type, markdown, file_name, mime, file, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [docId, version, input.type, input.markdown, input.file?.name ?? null, input.file?.mime ?? null, input.file ? Buffer.from(input.file.bytes) : null, input.actor.id]);
    await t.query("DELETE FROM doc_versions WHERE doc_id=$1 AND version <= $2", [docId, version - KEEP_VERSIONS]);
    return { docId, version, chunkCount: chunks.length, status: existing ? "updated" : "created" } as IngestResult;
  });
}

export async function deleteDocument(db: Db, orgId: string, actor: { id: string; role: string }, docId: string) {
  const r = await db.query(
    "DELETE FROM documents WHERE id=$1 AND org_id=$2 AND (owner_id=$3 OR $4='admin') RETURNING id",
    [docId, orgId, actor.id, actor.role],
  );
  return r.rows.length > 0;
}
