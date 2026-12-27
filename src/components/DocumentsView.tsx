"use client";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { Eye, FolderOpen, Lock, Plus, Search, ShieldCheck, Users } from "@/components/icons";
import { UploadForm } from "./UploadForm";
import { DeleteButton } from "./DeleteButton";

export interface Doc {
  id: string; title: string; version: number; source_type: string; updated_at: string;
  chunks: number; shared_groups: string[]; shared_people: number; mine: boolean; canDelete: boolean;
}

const TYPE: Record<string, { label: string; color: string }> = {
  pdf: { label: "PDF", color: "#c2352b" },
  markdown: { label: "MD", color: "#2b2a28" },
  text: { label: "TXT", color: "#625e57" },
  docx: { label: "DOC", color: "#1763cf" },
  html: { label: "HTML", color: "#8f4e0b" },
  notion: { label: "NOTE", color: "#2b2a28" },
  slack: { label: "CHAT", color: "#1a7440" },
  drive: { label: "GDOC", color: "#1763cf" },
};

function FileIcon({ type }: { type: string }) {
  const t = TYPE[type] ?? { label: type.slice(0, 3).toUpperCase(), color: "#625e57" };
  return (
    <svg width="34" height="40" viewBox="0 0 34 40" fill="none" aria-hidden="true" className="file-ic">
      <path d="M4 1.5h17.5L32.5 12.5V36a2.5 2.5 0 0 1-2.5 2.5H4A2.5 2.5 0 0 1 1.5 36V4A2.5 2.5 0 0 1 4 1.5Z" fill="#fbf9f6" stroke="#2b2a28" />
      <path d="M21.5 1.5v8.5a2.5 2.5 0 0 0 2.5 2.5h8.5" stroke="#2b2a28" />
      <rect x="6" y="17" width="16" height="2.5" rx="1.25" fill="#dfdad1" />
      <rect x="6" y="22" width="12" height="2.5" rx="1.25" fill="#dfdad1" />
      <rect x="4" y="27.5" width="22" height="9" rx="3" fill={t.color} />
      <text x="15" y="34.4" textAnchor="middle" fontSize="6.6" fontWeight="700" fill="#fff" fontFamily="var(--font-mono)">{t.label}</text>
    </svg>
  );
}

const fmtDate = (s: string) => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
type Filter = "all" | "shared" | "private";

export function DocumentsView({ docs, groups, ai }: { docs: Doc[]; groups: { id: string; name: string }[]; ai: string }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [uploading, setUploading] = useState(docs.length === 0);

  const isPrivate = (d: Doc) => !d.shared_groups.length && !d.shared_people;
  const stats = useMemo(() => ({
    docs: docs.length,
    chunks: docs.reduce((n, d) => n + d.chunks, 0),
    shared: docs.filter((d) => !isPrivate(d)).length,
    priv: docs.filter(isPrivate).length,
  }), [docs]);

  const shown = docs.filter((d) =>
    (filter === "all" || (filter === "private" ? isPrivate(d) : !isPrivate(d))) &&
    (!q || `${d.title} ${d.shared_groups.join(" ")}`.toLowerCase().includes(q.toLowerCase())));

  return (
    <>
      <div className="page-head row-head">
        <div>
          <div className="eyebrow"><FolderOpen size={14} /> Library</div>
          <h1>Documents</h1>
          <p className="sub">Everything you can ask about. Upload a file with an existing title to create a new version; its sharing stays the same.</p>
        </div>
        <div className="head-btns">
          <Link className="btn" href="/documents/import">Import</Link>
          <button className={uploading ? "" : "primary"} onClick={() => setUploading((u) => !u)}>
            {uploading ? "Close" : <><Plus size={15} /> Upload</>}
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {uploading && (
          <motion.div key="up" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} style={{ overflow: "hidden" }}>
            <div style={{ paddingBottom: 18 }}><UploadForm groups={groups} existing={docs.filter((d) => d.canDelete).map((d) => ({ title: d.title, mine: d.mine }))} /></div>
          </motion.div>
        )}
      </AnimatePresence>

      <p className="ai-note"><ShieldCheck size={16} /><span>{ai} <Link href="/privacy" className="link">Where your data goes</Link></span></p>

      <div className="doc-stats">
        <div><b>{stats.docs}</b><span>Documents</span></div>
        <div><b>{stats.chunks}</b><span>Passages indexed</span></div>
        <div><b>{stats.shared}</b><span>Shared</span></div>
        <div><b>{stats.priv}</b><span>Private</span></div>
      </div>

      <div className="doc-toolbar">
        <label className="search-field">
          <Search size={16} />
          <input type="text" placeholder="Search documents" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search documents" />
        </label>
        <div className="seg" role="tablist">
          {(["all", "shared", "private"] as Filter[]).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : f === "shared" ? "Shared" : "Private"}
            </button>
          ))}
        </div>
      </div>

      <div className="doc-list">
        {shown.map((d, i) => (
          <motion.div key={d.id} className="doc-item" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }}>
            <FileIcon type={d.source_type} />
            <div className="doc-main">
              <Link className="doc-name" href={`/documents/${d.id}/read`}>{d.title}</Link>
              <div className="doc-meta">
                <span>v{d.version}</span><span>{d.chunks} passages</span><span>Updated {fmtDate(d.updated_at)}</span>
              </div>
            </div>
            <div className="doc-share">
              {isPrivate(d)
                ? <span className="chip"><Lock size={12} /> Only you</span>
                : <>
                    {d.shared_groups.map((g) => <span key={g} className="chip"><Users size={12} /> {g}</span>)}
                    {d.shared_people > 0 && <span className="chip"><Users size={12} /> {d.shared_people} {d.shared_people === 1 ? "person" : "people"}</span>}
                  </>}
            </div>
            <div className="doc-act">{d.mine && <Link href={`/documents/${d.id}/sharing`} className="btn ghost icon" title="Edit sharing" aria-label={`Edit who can read ${d.title}`}><Users size={15} /></Link>}{d.mine && <Link href={`/documents/${d.id}`} className="btn ghost icon" title="Who has read this" aria-label={`Who has read ${d.title}`}><Eye size={15} /></Link>}{d.canDelete && <DeleteButton id={d.id} />}</div>
          </motion.div>
        ))}
        {shown.length === 0 && (
          <div className="doc-empty">
            <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
              <rect x="10" y="8" width="34" height="44" rx="6" fill="#fbf9f6" stroke="#2b2a28" />
              <rect x="20" y="14" width="34" height="44" rx="6" fill="#fbf9f6" stroke="#2b2a28" />
              <rect x="27" y="24" width="18" height="3" rx="1.5" fill="#dfdad1" /><rect x="27" y="31" width="20" height="3" rx="1.5" fill="#dfdad1" /><rect x="27" y="38" width="12" height="3" rx="1.5" fill="#dfdad1" />
            </svg>
            <b>{docs.length === 0 ? "No documents yet" : "Nothing matches"}</b>
            <span>{docs.length === 0 ? "Upload a PDF, Word or Markdown file to start asking questions." : "Try a different search or filter."}</span>
          </div>
        )}
      </div>
    </>
  );
}
