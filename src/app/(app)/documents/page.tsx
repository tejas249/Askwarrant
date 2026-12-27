import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { READABLE_DOCS_SQL } from "@/lib/retrieve";
import { getPrivacy } from "@/lib/privacy";
import { answerServices } from "@/lib/llm";
import { summarize } from "@/lib/ai-policy";
import { DocumentsView, type Doc } from "@/components/DocumentsView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Documents" };

export default async function Documents() {
  const user = await requireUser();
  const db = await getDb();
  const rows = (await db.query(
    `SELECT d.id, d.title, d.version, d.source_type, d.updated_at, d.owner_id = $2 AS mine,
            (SELECT count(*)::int FROM chunks c WHERE c.doc_id = d.id) AS chunks,
            coalesce((SELECT array_agg(g.name ORDER BY g.name) FROM doc_acl a JOIN groups g ON g.id=a.group_id WHERE a.doc_id=d.id), '{}') AS shared_groups,
            (SELECT count(*)::int FROM doc_acl a WHERE a.doc_id=d.id AND a.user_id IS NOT NULL) AS shared_people
     FROM documents d WHERE d.id IN (${READABLE_DOCS_SQL}) ORDER BY d.title`, [user.orgId, user.id])).rows;
  const groups = (await db.query<{ id: string; name: string }>(
    user.role === "admin"
      ? "SELECT id, name FROM groups WHERE org_id=$1 ORDER BY name"
      : "SELECT g.id, g.name FROM groups g JOIN group_members gm ON gm.group_id=g.id AND gm.user_id=$2 WHERE g.org_id=$1 ORDER BY g.name",
    user.role === "admin" ? [user.orgId] : [user.orgId, user.id])).rows;

  const docs: Doc[] = rows.map((d: any) => ({
    id: d.id, title: d.title, version: d.version, source_type: d.source_type,
    updated_at: new Date(d.updated_at).toISOString(), chunks: d.chunks, shared_groups: d.shared_groups, shared_people: d.shared_people,
    mine: d.mine, canDelete: d.mine || user.role === "admin",
  }));
  const { aiPolicy } = await getPrivacy(db, user.orgId);
  return <DocumentsView docs={docs} groups={groups} ai={summarize(answerServices(aiPolicy))} />;
}
