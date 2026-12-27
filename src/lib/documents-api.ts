import { NextResponse } from "next/server";
import type { Db } from "./db";
import type { User } from "./auth";
import { READABLE_DOCS_SQL } from "./retrieve";
import { ingestDocument, ForbiddenError } from "./ingest";
import { detectType, parseToMarkdown } from "./parse";
import { checkShareGroups } from "./sharing";
import { TeamError } from "./team";
import { MAX_BYTES, titleFor, uploadError } from "./uploads";
import { hit, LIMITS, tooMany } from "./ratelimit";

/** Shared by the app's own routes and the public API. */
export async function listDocuments(db: Db, user: User) {
  const { rows } = await db.query(
    `SELECT d.id, d.title, d.version, d.source_type, d.updated_at, d.owner_id = $2 AS mine,
            (SELECT count(*)::int FROM chunks c WHERE c.doc_id = d.id) AS chunks
     FROM documents d WHERE d.id IN (${READABLE_DOCS_SQL}) ORDER BY d.title`,
    [user.orgId, user.id]);
  return NextResponse.json({ documents: rows });
}

export async function addDocument(req: Request, db: Db, user: User) {
  const v = await hit(db, `upload:${user.id}`, LIMITS.uploadPerUser);
  if (!v.ok) return tooMany(v, "uploads");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File) || !file.size) return NextResponse.json({ error: "file is required" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: `file too large (${MAX_BYTES / 1024 / 1024} MB max)` }, { status: 413 });
  const wanted = String(form.get("visibility") ?? "private") === "private" ? [] : form.getAll("groupIds").map(String);
  try {
    const groupIds = await checkShareGroups(db, user, wanted);
    const type = detectType(file.name, file.type), bytes = new Uint8Array(await file.arrayBuffer());
    const result = await ingestDocument(db, {
      orgId: user.orgId, actor: user, title: titleFor(String(form.get("title") ?? ""), file.name), type, markdown: await parseToMarkdown(bytes, type), groupIds, keepSharing: true,
      file: { name: file.name, mime: file.type, bytes },
    });
    return NextResponse.json(result, { status: result.status === "created" ? 201 : 200 });
  } catch (e) {
    return NextResponse.json({ error: uploadError(e) }, { status: e instanceof TeamError ? e.status : e instanceof ForbiddenError ? 403 : 422 });
  }
}
