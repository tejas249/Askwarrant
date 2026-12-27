"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CloudUpload, Lock, TriangleAlert, Users } from "@/components/icons";

/** `existing` is the documents this person can replace by uploading a file with the same title. */
export function UploadForm({ groups, existing }: { groups: { id: string; name: string }[]; existing: { title: string; mine: boolean }[] }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [visibility, setVisibility] = useState("private");
  const [fileName, setFileName] = useState("");
  const [title, setTitle] = useState("");
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // The same rule as the server's: the title, or else the file name without its extension.
  const finalTitle = (title || fileName.replace(/\.[^.]+$/, "")).slice(0, 120);
  const replaces = existing.find((d) => d.title === finalTitle);
  return (
    <form className="card" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setMsg(null);
      const res = await fetch("/api/documents", { method: "POST", body: new FormData(e.currentTarget) });
      const j = await res.json().catch(() => ({}));
      setBusy(false);
      if (!res.ok) return setMsg({ ok: false, text: j.error ?? "Upload failed" });
      setMsg({ ok: true, text: `${j.status === "created" ? "Added" : j.status === "unchanged" ? "Unchanged" : "Updated"} · v${j.version} · ${j.chunkCount} passages` });
      setTimeout(() => location.reload(), 700);
    }}>
      <label className={"dropzone" + (drag ? " over" : "")} htmlFor="file"
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault(); setDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (!f || !fileRef.current) return;
          const dt = new DataTransfer(); dt.items.add(f); fileRef.current.files = dt.files; setFileName(f.name);
        }}>
        <span className="ic"><CloudUpload size={20} /></span>
        <span>
          {fileName ? <b style={{ fontWeight: 500 }}>{fileName}</b> : <><b style={{ fontWeight: 500 }}>Drop a file here</b> or click to browse</>}
          <small>PDF, Markdown or text · 10 MB max</small>
        </span>
        <input ref={fileRef} id="file" name="file" type="file" accept=".pdf,.md,.markdown,.txt" required onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")} />
      </label>
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ minWidth: 220 }}>
          <label htmlFor="title">Title <span style={{ color: "var(--mute)", fontWeight: 400 }}>— optional, defaults to the file name</span></label>
          <input id="title" name="title" type="text" placeholder="e.g. Ops Runbook" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        {!replaces && <div style={{ flex: "0 0 auto" }}>
          <label>Who can read it</label>
          <input type="hidden" name="visibility" value={visibility} />
          <div className="seg" role="radiogroup">
            <button type="button" role="radio" aria-checked={visibility === "private"} className={visibility === "private" ? "on" : ""} onClick={() => setVisibility("private")}><Lock size={13} /> Only me</button>
            <button type="button" role="radio" aria-checked={visibility === "groups"} className={visibility === "groups" ? "on" : ""} onClick={() => setVisibility("groups")}><Users size={13} /> Groups</button>
          </div>
        </div>}
      </div>
      {replaces && (
        <p className="ai-note" role="status" style={{ margin: "14px 0 0" }}><TriangleAlert size={16} />
          <span>This replaces the text of {replaces.mine ? "your document" : "someone else's document,"} &ldquo;{replaces.title}&rdquo;. Who can read it stays the same.</span></p>
      )}
      {!replaces && visibility === "groups" && (
        <div className="checks">
          {groups.map((g) => <label key={g.id}><input type="checkbox" name="groupIds" value={g.id} /> {g.name}</label>)}
        </div>
      )}
      <p className="mute small" style={{ margin: "14px 0 0" }}>We keep the text of your file, not the file itself. You can delete it at any time. <Link href="/privacy" className="link">Where your data goes</Link></p>
      <div className="form-foot">
        <button className="primary" disabled={busy}>{busy ? "Ingesting…" : "Upload document"}</button>
        {msg && <span className={msg.ok ? "ok" : "err"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {msg.ok ? <CheckCircle2 size={15} /> : <TriangleAlert size={15} />} {msg.text}</span>}
      </div>
    </form>
  );
}
