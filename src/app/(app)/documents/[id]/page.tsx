import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Eye } from "@/components/icons";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/api";
import { accessLog } from "@/lib/privacy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Who has read this" };

/** A document's access log. Owner only: anyone else, admins included, gets a 404. */
export default async function AccessLog({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const log = isUuid(id) ? await accessLog(await getDb(), user, id) : null;
  if (!log) notFound();
  return (
    <div className="narrow">
      <div className="crumbs"><Link href="/documents">Documents</Link><ChevronRight size={13} /><span>{log.title}</span></div>
      <div className="page-head">
        <div className="eyebrow"><Eye size={14} /> Access log</div>
        <h1>Who has read this</h1>
        <p className="sub">Other people who saw text from &ldquo;{log.title}&rdquo;, for the past year. Only you, its owner, can see this. It never shows what they asked.</p>
      </div>
      <div className="card table-card">
        {log.entries.length ? (
          <table className="stack">
            <thead><tr><th>Person</th><th>What happened</th><th>When</th></tr></thead>
            <tbody>
              {log.entries.map((e, i) => (
                <tr key={i}>
                  <td className="lead">{e.who ?? <span className="mute">Someone since removed</span>}</td>
                  <td data-label="What happened">{e.how === "opened" ? "Opened a cited passage" : "Got an answer that cites it"}</td>
                  <td data-label="When" className="num mute">{new Date(e.at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="mute empty-note" style={{ paddingTop: 14 }}>Nobody else has read it yet.</p>}
      </div>
      {log.entries.length === 200 && <p className="mute small">Showing the latest 200.</p>}
    </div>
  );
}
