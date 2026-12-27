"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CloudUpload, Lock, TriangleAlert, Users } from "@/components/icons";

const MAX_MB = 20;
const ACCEPT = ".pdf,.docx,.md,.markdown,.txt,.html,.htm,.csv";
type Row = { name: string; state: "waiting" | "sending" | "reading" | "ok" | "failed"; text: string };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function json(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Upload failed. Please try again.");
  return data;
}

/** Sends one file in parts, then waits until it has been read and indexed. */
async function send(file: File, title: string, groupIds: string[], onState: (s: Row["state"], text: string) => void): Promise<string> {
  onState("sending", "Uploading…");
  const post = { method: "POST", headers: { "content-type": "application/json" } };
  const { id, partBytes } = await json("/api/uploads", { ...post, body: JSON.stringify({ name: file.name, mime: file.type, size: file.size, title: title || undefined, groupIds }) });
  const parts = Math.ceil(file.size / partBytes);
  for (let n = 0; n < parts; n++) {
    if (parts > 1) onState("sending", `Uploading… ${Math.round((n / parts) * 100)}%`);
    await json(`/api/uploads/${id}?part=${n}`, { method: "PUT", body: file.slice(n * partBytes, (n + 1) * partBytes) });
  }
  await json(`/api/uploads/${id}`, { method: "POST" });
  onState("reading", "Reading…");
  for (let i = 0; i < 600; i++) {
    await sleep(i < 10 ? 500 : 2000);
    const s = await json(`/api/uploads/${id}`);
    if (s.status === "failed") throw new Error(s.error);
    if (s.status === "done") {
      const r = s.result;
      return `${r.status === "created" ? "Added" : r.status === "unchanged" ? "Unchanged" : "Updated"} · v${r.version} · ${r.chunkCount} ${r.chunkCount === 1 ? "passage" : "passages"}`;
    }
  }
  throw new Error("This is taking longer than expected. Check your documents in a few minutes.");
}

/** `existing` is the documents this person can replace by uploading a file with the same title. */
export function UploadForm({ groups, existing }: { groups: { id: string; name: string }[]; existing: { title: string; mine: boolean }[] }) {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [visibility, setVisibility] = useState("private");
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // The same rule as the server's: the title, or else the file name without its extension.
  const titleOf = (f: File) => ((files.length === 1 && title) || f.name.replace(/\.[^.]+$/, "")).slice(0, 120);
  const replaces = files.flatMap((f) => existing.filter((d) => d.title === titleOf(f)));
  const allReplace = files.length > 0 && replaces.length === files.length;
  const choose = (list: FileList | null) => { if (list?.length && !busy) { setFiles([...list]); setRows([]); } };

  async function upload() {
    setBusy(true);
    const state: Row[] = files.map((f) => ({ name: f.name, state: "waiting", text: "Waiting" }));
    const set = (i: number, s: Row["state"], text: string) => { state[i] = { ...state[i], state: s, text }; setRows([...state]); };
    setRows([...state]);
    // One at a time, so a big batch doesn't swamp the server.
    for (const [i, f] of files.entries()) {
      if (f.size > MAX_MB * 1024 * 1024) { set(i, "failed", `Files can be up to ${MAX_MB} MB.`); continue; }
      try { set(i, "ok", await send(f, files.length === 1 ? title : "", visibility === "groups" ? picked : [], (s, t) => set(i, s, t))); }
      catch (e) { set(i, "failed", e instanceof Error ? e.message : "Upload failed."); }
    }
    setBusy(false); setTitle("");
    // Keep only what failed, ready to try again.
    setFiles(files.filter((_, i) => state[i].state === "failed"));
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); if (files.length) void upload(); }}>
      <label className={"dropzone" + (drag ? " over" : "")} htmlFor="file"
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files); }}>
        <span className="ic"><CloudUpload size={20} /></span>
        <span>
          {files.length ? <b style={{ fontWeight: 500 }}>{files.length === 1 ? files[0].name : `${files.length} files`}</b> : <><b style={{ fontWeight: 500 }}>Drop files here</b> or click to browse</>}
          <small>PDF, Word, Markdown, HTML or text · {MAX_MB} MB max each · scanned English PDFs are read too</small>
        </span>
        <input ref={input} id="file" type="file" multiple accept={ACCEPT} disabled={busy} onChange={(e) => choose(e.target.files)} />
      </label>
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        {files.length < 2 && <div style={{ minWidth: 220 }}>
          <label htmlFor="title">Title <span style={{ color: "var(--mute)", fontWeight: 400 }}>— optional, defaults to the file name</span></label>
          <input id="title" type="text" placeholder="e.g. Ops Runbook" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
        </div>}
        {!allReplace && <div style={{ flex: "0 0 auto" }}>
          <label>Who can read {files.length > 1 ? "them" : "it"}</label>
          <div className="seg" role="radiogroup">
            <button type="button" role="radio" aria-checked={visibility === "private"} className={visibility === "private" ? "on" : ""} onClick={() => setVisibility("private")}><Lock size={13} /> Only me</button>
            <button type="button" role="radio" aria-checked={visibility === "groups"} className={visibility === "groups" ? "on" : ""} onClick={() => setVisibility("groups")}><Users size={13} /> Groups</button>
          </div>
        </div>}
      </div>
      {!allReplace && visibility === "groups" && (
        <div className="checks">
          {groups.length ? groups.map((g) => <label key={g.id}><input type="checkbox" checked={picked.includes(g.id)} onChange={() => setPicked((p) => p.includes(g.id) ? p.filter((x) => x !== g.id) : [...p, g.id])} /> {g.name}</label>)
            : <span className="mute small">You&apos;re not in any groups yet.</span>}
        </div>
      )}
      {replaces.length > 0 && !busy && (
        <p className="ai-note" role="status" style={{ margin: "14px 0 0" }}><TriangleAlert size={16} />
          <span>{replaces.length === 1 ? <>This replaces the text of {replaces[0].mine ? "your document" : "someone else's document,"} &ldquo;{replaces[0].title}&rdquo;. Who can read it stays the same.</>
            : <>These replace documents you already have: {replaces.map((d) => d.title + (d.mine ? "" : " (someone else's)")).join(", ")}. Who can read them stays the same.</>}</span></p>
      )}
      <p className="mute small" style={{ margin: "14px 0 0" }}>We keep your file and its text. You can delete them at any time. <Link href="/privacy" className="link">Where your data goes</Link></p>
      <div className="form-foot"><button className="primary" disabled={busy || !files.length}>{busy ? "Uploading…" : files.length > 1 ? `Upload ${files.length} documents` : "Upload document"}</button></div>
      {rows.length > 0 && (
        <ul className="up-list" aria-live="polite">
          {rows.map((r, i) => <li key={i}><span>{r.name}</span><span className={r.state === "ok" ? "ok" : r.state === "failed" ? "err" : "mute"}>{r.text}</span></li>)}
        </ul>
      )}
    </form>
  );
}
