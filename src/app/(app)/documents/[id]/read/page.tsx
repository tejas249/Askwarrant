import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ChevronRight, Download, FileText } from "@/components/icons";
import { RestoreButton } from "@/components/RestoreButton";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/api";
import { readDocument } from "@/lib/documents";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Document" };
/** Rendering a very long document as Markdown would freeze the page, so it's shown as plain text. */
const PLAIN_OVER = 400_000;

export default async function ReadDocument({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { v } = await searchParams;
  const ok = isUuid(id) && (v === undefined || /^\d{1,9}$/.test(v));
  const d = ok ? await readDocument(await getDb(), user, id, v === undefined ? undefined : Number(v)) : null;
  if (!d) notFound();
  const old = d.version !== d.current;
  const plain = d.type === "text" || d.text.length > PLAIN_OVER;
  return (
    <>
      <div className="crumbs"><Link href="/documents">Documents</Link><ChevronRight size={13} /><span>{d.title}</span><span className="tag">v{d.version}</span></div>
      <div className="page-head row-head">
        <div>
          <div className="eyebrow"><FileText size={14} /> Document</div>
          <h1>{d.title}</h1>
          {old && <p className="sub">This is an older version. Answers use version {d.current}. <Link className="link" href={`/documents/${id}/read`}>See the current one</Link></p>}
          {d.externalUrl && <p className="sub"><a className="link" href={d.externalUrl} target="_blank" rel="noreferrer noopener">Open the original</a></p>}
        </div>
        <div className="head-btns">
          {old && <RestoreButton id={id} version={d.version} />}
          {d.hasFile && <a className="btn" href={`/api/documents/${id}/file?v=${d.version}`} download><Download size={15} /> {d.fileName}</a>}
        </div>
      </div>
      <article className="card doc-text">
        {plain ? <pre className="chunk">{d.text}</pre> : (
          <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{
            img: ({ alt }) => <>{alt}</>,
            a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
            table: ({ children }) => <div className="md-table"><table>{children}</table></div>,
          }}>{d.text}</ReactMarkdown></div>
        )}
      </article>
      {d.versions.length > 1 && <>
        <h2>Versions <span className="count">{d.versions.length}</span></h2>
        <p className="mute small" style={{ margin: "-6px 0 12px" }}>Only you, the owner, can open older versions. The latest 10 are kept.</p>
        <div className="card table-card"><table className="stack">
          <thead><tr><th>Version</th><th>Added</th><th>By</th><th>File</th></tr></thead>
          <tbody>{d.versions.map((x) => (
            <tr key={x.version}>
              <td className="lead"><Link className="link" href={`/documents/${id}/read?v=${x.version}`}>Version {x.version}</Link>{x.version === d.current && <span className="tag" style={{ marginLeft: 8 }}>current</span>}</td>
              <td data-label="Added" className="num mute">{new Date(x.at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</td>
              <td data-label="By">{x.by ?? <span className="mute">Someone since removed</span>}</td>
              <td data-label="File">{x.hasFile ? <a className="link" href={`/api/documents/${id}/file?v=${x.version}`} download>{x.fileName}</a> : <span className="mute">Text only</span>}</td>
            </tr>))}</tbody>
        </table></div>
      </>}
    </>
  );
}
