import type { Metadata } from "next";
import { FileText, FolderOpen, Users } from "@/components/icons";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { READABLE_DOCS_SQL } from "@/lib/retrieve";
import { UploadForm } from "@/components/UploadForm";
import { DeleteButton } from "@/components/DeleteButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Documents" };

export default async function Documents() {
  const user = await requireUser();
  const db = await getDb();
  const docs = (await db.query(
    `SELECT d.id, d.title, d.version, d.source_type, d.updated_at, d.owner_id = $2 AS mine,
            (SELECT count(*)::int FROM chunks c WHERE c.doc_id = d.id) AS chunks,
            coalesce((SELECT string_agg(g.name, ', ' ORDER BY g.name) FROM doc_acl a JOIN groups g ON g.id=a.group_id WHERE a.doc_id=d.id), 'owner only') AS shared_with
     FROM documents d WHERE d.id IN (${READABLE_DOCS_SQL}) ORDER BY d.title`, [user.orgId, user.id])).rows;
  const groups = (await db.query<{ id: string; name: string }>(
    user.role === "admin"
      ? "SELECT id, name FROM groups WHERE org_id=$1 ORDER BY name"
      : "SELECT g.id, g.name FROM groups g JOIN group_members gm ON gm.group_id=g.id AND gm.user_id=$2 WHERE g.org_id=$1 ORDER BY g.name",
    user.role === "admin" ? [user.orgId] : [user.orgId, user.id])).rows;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><FolderOpen size={14} /> Library</div>
          <h1>Documents</h1>
          <p className="sub">Only documents you can read are listed. Uploading a file with an existing title creates a new version.</p>
        </div>
      </div>
      <UploadForm groups={groups} />
      <h2>Readable by you <span className="tag" style={{ marginLeft: 6 }}>{docs.length}</span></h2>
      <div className="card table-card">
        <table>
          <thead><tr><th>Title</th><th>Shared with</th><th>Version</th><th>Chunks</th><th></th></tr></thead>
          <tbody>
            {docs.map((d: any) => (
              <tr key={d.id}>
                <td><span className="doc-title"><span className="doc-icon"><FileText size={15} /></span>{d.title} <span className="tag">{d.source_type}</span></span></td>
                <td><span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--ink-2)" }}><Users size={13} color="var(--mute)" /> {d.shared_with}</span></td>
                <td className="num">v{d.version}</td><td className="num">{d.chunks}</td>
                <td style={{ textAlign: "right" }}>{(d.mine || user.role === "admin") && <DeleteButton id={d.id} />}</td>
              </tr>
            ))}
            {docs.length === 0 && <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--mute)", padding: 32 }}>No documents yet — upload one above.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
