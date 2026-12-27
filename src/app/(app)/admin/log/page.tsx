import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Clock } from "@/components/icons";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { auditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Activity log" };

export default async function ActivityLog({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireUser();
  if (user.role !== "admin") notFound();
  const { page: p } = await searchParams;
  const page = p && /^\d{1,4}$/.test(p) ? Number(p) : 0;
  const { entries, more } = await auditLog(await getDb(), user, page);
  return (
    <>
      <div className="crumbs"><Link href="/admin">Admin</Link><ChevronRight size={13} /><span>Activity log</span></div>
      <div className="page-head">
        <div className="eyebrow"><Clock size={14} /> Workspace</div>
        <h1>Activity log</h1>
        <p className="sub">Changes to people, groups, settings and connected apps, kept for a year. It doesn&apos;t show what anyone asked or read.</p>
      </div>
      {entries.length === 0 ? <p className="mute">Nothing here yet.</p> : (
        <div className="card table-card"><table className="stack">
          <thead><tr><th>What</th><th>Details</th><th>Who</th><th>When</th></tr></thead>
          <tbody>{entries.map((e) => (
            <tr key={e.id}><td className="lead">{e.what}</td><td data-label="Details" className={e.detail ? "" : "empty"}>{e.detail}</td><td data-label="Who">{e.who}</td>
              <td data-label="When" className="num mute">{new Date(e.at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</td></tr>))}</tbody>
        </table></div>
      )}
      <div className="oops-btns">
        {page > 0 && <Link className="btn" href={`/admin/log?page=${page - 1}`}>Newer</Link>}
        {more && <Link className="btn" href={`/admin/log?page=${page + 1}`}>Older</Link>}
      </div>
    </>
  );
}
