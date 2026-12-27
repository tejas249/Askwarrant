"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Connection, SyncReport } from "@/lib/connections";

type Group = { id: string; name: string };
type App = "notion" | "slack" | "drive";
const APPS: { id: App; name: string; about: string; field: string; placeholder: string; steps: string[]; link?: [string, string] }[] = [
  { id: "notion", name: "Notion", about: "The pages you share with it.", field: "Integration token", placeholder: "ntn_…",
    link: ["https://www.notion.so/profile/integrations", "Open Notion integrations"],
    steps: ["Create an internal integration that can read content, and copy its token.", "In Notion, open each page you want, then add the integration under Connections. Pages inside it are included."] },
  { id: "slack", name: "Slack", about: "The last three months of public channels you add it to.", field: "Bot token", placeholder: "xoxb-…",
    link: ["https://api.slack.com/apps", "Open Slack apps"],
    steps: ["Create an app for your workspace with the bot permissions channels:read, channels:history and users:read, install it, and copy the bot token.", "In Slack, add the app to each channel you want."] },
  { id: "drive", name: "Google Drive", about: "One folder: Docs, Sheets, Slides, PDF, Word and text files.", field: "Link to the folder", placeholder: "https://drive.google.com/drive/folders/…",
    steps: ["Paste the folder's link. Google then asks you to allow read-only access."] },
];

async function api(method: string, url: string, body?: object): Promise<{ data?: any; error?: string }> {
  try {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { data } : { error: data.error ?? "Something went wrong. Please try again." };
  } catch { return { error: "Couldn't reach the server. Please try again." }; }
}

export function Connections({ connections, groups, drive, syncNow }: { connections: Connection[]; groups: Group[]; drive: boolean; syncNow: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Record<string, { ok: boolean; text: string }>>({});
  const started = useRef(false);

  async function sync(id: string) {
    setBusy(id); setSaid((s) => ({ ...s, [id]: { ok: true, text: "Importing…" } }));
    const sum = { added: 0, updated: 0, removed: 0 };
    for (let i = 0; i < 40; i++) {
      const { data, error } = await api("POST", `/api/connections/${id}/sync`);
      if (error) { setSaid((s) => ({ ...s, [id]: { ok: false, text: error } })); break; }
      const r = data as SyncReport;
      sum.added += r.added; sum.updated += r.updated; sum.removed += r.removed;
      const text = sum.added + sum.updated + sum.removed ? `${sum.added} added, ${sum.updated} updated, ${sum.removed} removed.` : "Nothing new.";
      setSaid((s) => ({ ...s, [id]: { ok: true, text: r.more ? `${text} Still going…` : text } }));
      if (!r.more) break;
    }
    setBusy(null); router.refresh();
  }
  useEffect(() => {
    if (!syncNow || started.current) return;
    started.current = true; history.replaceState(null, "", "/documents/import"); void sync(syncNow);
  });

  return (
    <>
      {connections.length > 0 && <>
        <h2>Connected</h2>
        <div className="card">
          {connections.map((c) => (
            <div className="setting" key={c.id}>
              <div>
                <b>{APPS.find((a) => a.id === c.provider)!.name}{c.name && c.name !== "Google Drive folder" && `: ${c.name}`}</b>
                <p>{c.docs} {c.docs === 1 ? "document" : "documents"} · {c.syncedAt ? `synced ${new Date(c.syncedAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}` : "not synced yet"} · {c.groupIds.map((g) => groups.find((x) => x.id === g)?.name).filter(Boolean).join(", ") || "only you"}</p>
                {said[c.id] && <p className={said[c.id].ok ? "ok" : "err"} role="status">{said[c.id].text}</p>}
                {c.problem && busy !== c.id && <p className="err">{c.problem}</p>}
              </div>
              <div className="act head-btns">
                <button disabled={!!busy} onClick={() => sync(c.id)}>{busy === c.id ? "Syncing…" : "Sync now"}</button>
                <Disconnect c={c} disabled={!!busy} onDone={() => router.refresh()} />
              </div>
            </div>
          ))}
        </div>
      </>}
      <h2>Add an app</h2>
      <div className="card">{APPS.map((a) => <Add key={a.id} app={a} groups={groups} off={a.id === "drive" && !drive} onAdded={(id) => { router.refresh(); void sync(id); }} />)}</div>
    </>
  );
}

function Disconnect({ c, disabled, onDone }: { c: Connection; disabled: boolean; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const go = async (documents: "keep" | "delete") => {
    const r = await api("DELETE", `/api/connections/${c.id}?documents=${documents}`);
    if (r.error) setError(r.error); else onDone();
  };
  if (!asking) return <button className="ghost" disabled={disabled} onClick={() => (c.docs ? setAsking(true) : void go("keep"))}>Disconnect</button>;
  return <>
    <button onClick={() => go("keep")}>Keep the documents</button>
    <button className="danger" onClick={() => go("delete")}>Delete them too</button>
    <button className="ghost" onClick={() => setAsking(false)}>Cancel</button>
    {error && <span className="err small" role="alert">{error}</span>}
  </>;
}

function Add({ app, groups, off, onAdded }: { app: (typeof APPS)[number]; groups: Group[]; off: boolean; onAdded: (id: string) => void }) {
  const [value, setValue] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <details className="setting wide">
      <summary><b style={{ display: "inline" }}>{app.name}</b><p>{off ? "Not set up on this server." : app.about}</p></summary>
      {!off && <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        const r = app.id === "drive" ? await api("POST", "/api/connections/drive", { folder: value, groupIds: picked })
          : await api("POST", "/api/connections", { provider: app.id, token: value, groupIds: picked });
        if (r.error) { setError(r.error); setBusy(false); return; }
        if (app.id === "drive") { location.href = r.data.url; return; }
        setBusy(false); setValue(""); onAdded(r.data.id);
      }}>
        <ol className="steps">{app.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        {app.link && <p><a className="link" href={app.link[0]} target="_blank" rel="noreferrer">{app.link[1]}</a></p>}
        <label htmlFor={`add-${app.id}`}>{app.field}</label>
        <input id={`add-${app.id}`} type={app.id === "drive" ? "text" : "password"} autoComplete="off" placeholder={app.placeholder} value={value} required onChange={(e) => setValue(e.target.value)} />
        {groups.length > 0 && <><label style={{ marginTop: 12 }}>Also let these groups read what&apos;s imported</label>
          <div className="checks">{groups.map((g) => <label key={g.id}><input type="checkbox" checked={picked.includes(g.id)} onChange={() => setPicked((p) => p.includes(g.id) ? p.filter((x) => x !== g.id) : [...p, g.id])} /> {g.name}</label>)}</div></>}
        {error && <p className="err" role="alert">{error}</p>}
        <div className="form-foot"><button className="primary" disabled={busy || !value.trim()}>{busy ? "Connecting…" : `Connect ${app.name}`}</button></div>
      </form>}
    </details>
  );
}
