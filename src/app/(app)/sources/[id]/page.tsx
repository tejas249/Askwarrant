import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Quote } from "@/components/icons";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { READABLE_DOCS_SQL } from "@/lib/retrieve";
import { logAccess } from "@/lib/privacy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Source" };

/** Citation target. Uses the same ACL SQL as retrieval, so a guessed chunk id reveals nothing. */
export default async function Source({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const row = (await db.query(
    `SELECT c.doc_id, c.heading, c.content, c.ord, c.doc_version, d.title
     FROM chunks c JOIN documents d ON d.id=c.doc_id AND d.version=c.doc_version
     WHERE c.id=$3 AND c.org_id=$1 AND c.doc_id IN (${READABLE_DOCS_SQL})`, [user.orgId, user.id, id])).rows[0];
  if (!row) notFound();
  await logAccess(db, user, [row.doc_id], "opened");
  return (
    <>
      <div className="crumbs">
        <Link href="/documents">Documents</Link><ChevronRight size={13} />
        <Link href={`/documents/${row.doc_id}/read`}>{row.title}</Link><span className="tag">v{row.doc_version}</span><ChevronRight size={13} />
        <span>Section {row.ord + 1}</span>
      </div>
      <div className="eyebrow"><Quote size={14} /> Cited source</div>
      <h1 style={{ marginBottom: 20 }}>{row.heading ?? row.title}</h1>
      <div className="card" style={{ padding: "24px 28px", borderLeft: "3px solid var(--accent)" }}>
        <pre className="chunk">{row.content}</pre>
      </div>
      <p style={{ marginTop: 16 }}><Link className="btn" href={`/documents/${row.doc_id}/read`}>Read the whole document</Link></p>
    </>
  );
}
