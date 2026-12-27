import { keyUser } from "@/lib/api-keys";
import { isUuid } from "@/lib/api";
import { readDocument } from "@/lib/documents";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Document not found" }, { status: 404 });

/** GET /api/v1/documents/:id — its full text. */
export async function GET(req: Request, ctx: Ctx) {
  const a = await keyUser(req);
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const d = isUuid(id) ? await readDocument(a.db, a.user, id) : null;
  return d ? Response.json({ id: d.id, title: d.title, type: d.type, version: d.version, updated_at: d.updatedAt, mine: d.mine, text: d.text }) : notFound();
}

/** DELETE /api/v1/documents/:id — your own only, even with an admin's key. */
export async function DELETE(req: Request, ctx: Ctx) {
  const a = await keyUser(req);
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const r = await a.db.query("DELETE FROM documents WHERE id=$1 AND owner_id=$2 RETURNING id", [id, a.user.id]);
  return r.rows.length ? Response.json({ ok: true }) : notFound();
}
