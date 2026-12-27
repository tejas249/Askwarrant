import { NextResponse } from "next/server";
import { apiUser } from "@/lib/api";
import { READABLE_DOCS_SQL } from "@/lib/retrieve";
import { ingestDocument, ForbiddenError } from "@/lib/ingest";
import { detectType, parseToMarkdown } from "@/lib/parse";
import { hit, LIMITS, tooMany } from "@/lib/ratelimit";

const MAX_BYTES = 10 * 1024 * 1024;

export async function GET() {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { rows } = await a.db.query(
    `SELECT d.id, d.title, d.version, d.source_type, d.updated_at, d.owner_id = $2 AS mine,
            (SELECT count(*)::int FROM chunks c WHERE c.doc_id = d.id) AS chunks
     FROM documents d WHERE d.id IN (${READABLE_DOCS_SQL}) ORDER BY d.title`,
    [a.user.orgId, a.user.id]);
  return NextResponse.json({ documents: rows });
}

export async function POST(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const v = hit(`upload:${a.user.id}`, LIMITS.uploadPerUser);
  if (!v.ok) return tooMany(v, "uploads");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "file is required" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "file too large (10 MB max)" }, { status: 413 });
  const visibility = String(form.get("visibility") ?? "private");
  let groupIds = form.getAll("groupIds").map(String);

  // A member can only share with groups they belong to; admins can share with any group in the org.
  const allowed = (await a.db.query<{ id: string }>(
    a.user.role === "admin"
      ? "SELECT id FROM groups WHERE org_id=$1"
      : "SELECT g.id FROM groups g JOIN group_members gm ON gm.group_id=g.id AND gm.user_id=$2 WHERE g.org_id=$1",
    a.user.role === "admin" ? [a.user.orgId] : [a.user.orgId, a.user.id])).rows.map((r) => r.id);
  if (visibility === "private") groupIds = [];
  else if (groupIds.some((g) => !allowed.includes(g))) return NextResponse.json({ error: "you can only share with your own groups" }, { status: 403 });

  try {
    const type = detectType(file.name, file.type);
    const markdown = await parseToMarkdown(new Uint8Array(await file.arrayBuffer()), type);
    const title = String(form.get("title") || file.name.replace(/\.[^.]+$/, "")).slice(0, 120);
    const result = await ingestDocument(a.db, { orgId: a.user.orgId, actor: a.user, title, type, markdown, groupIds, keepSharing: true });
    return NextResponse.json(result, { status: result.status === "created" ? 201 : 200 });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: e.message }, { status: 403 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "ingest failed" }, { status: 422 });
  }
}
