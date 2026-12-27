import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, FolderOpen } from "@/components/icons";
import { Connections } from "@/components/Connections";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { listConnections } from "@/lib/connections";
import { driveEnabled } from "@/lib/connect/drive";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Import from other apps" };
const ERRORS: Record<string, string> = {
  cancelled: "Google Drive wasn't connected, because access wasn't allowed.", expired: "That took too long, or was started in another browser. Please try again.",
  failed: "Google Drive couldn't be connected. Try again, and tick the box that allows access to your files.",
};

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ sync?: string; error?: string }> }) {
  const user = await requireUser(), db = await getDb(), q = await searchParams;
  const [connections, groups] = await Promise.all([
    listConnections(db, user),
    db.query<{ id: string; name: string }>("SELECT g.id, g.name FROM groups g WHERE g.org_id=$1 AND ($3::boolean OR EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=$2)) ORDER BY lower(g.name)", [user.orgId, user.id, user.role === "admin"]).then((r) => r.rows),
  ]);
  return (
    <div className="narrow">
      <div className="crumbs"><Link href="/documents">Documents</Link><ChevronRight size={13} /><span>Import</span></div>
      <div className="page-head">
        <div className="eyebrow"><FolderOpen size={14} /> Documents</div>
        <h1>Import from other apps</h1>
        <p className="sub">Imported documents are yours, and are kept up to date once a day. Only you can read them unless you choose groups.</p>
      </div>
      {q.error && <p className="err team-err" role="alert">{ERRORS[q.error] ?? ERRORS.failed}</p>}
      <Connections connections={connections} groups={groups} drive={driveEnabled()} syncNow={connections.some((c) => c.id === q.sync) ? q.sync! : null} />
    </div>
  );
}
