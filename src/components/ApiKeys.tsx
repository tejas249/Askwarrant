"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ApiKey } from "@/lib/api-keys";

const day = (s: string) => new Date(s).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });

export function ApiKeys({ keys, origin }: { keys: ApiKey[]; origin: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const run = async (method: string, url: string, body?: object) => {
    setBusy(true); setError("");
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setBusy(false);
    if (!res?.ok) { setError(data?.error ?? "Something went wrong. Please try again."); return null; }
    router.refresh();
    return data;
  };
  return (
    <div className="card">
      <div className="setting wide">
        <b>API keys</b>
        <p>For asking questions and adding documents from your own scripts. A key can do what you can do, so keep it secret.</p>
        <form className="inline-form" onSubmit={async (e) => { e.preventDefault(); const d = await run("POST", "/api/me/keys", { name }); if (d) { setFresh(d.key); setCopied(false); setName(""); } }}>
          <input type="text" aria-label="Key name" placeholder="What it's for, e.g. Weekly report" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <button disabled={busy || !name.trim()}>Create key</button>
        </form>
        {error && <p className="err" role="alert">{error}</p>}
        {fresh && <div className="new-key" role="status">
          <p>Copy it now. You won&apos;t be able to see it again.</p>
          <div className="inline-form"><input type="text" readOnly aria-label="New API key" value={fresh} onFocus={(e) => e.target.select()} />
            <button type="button" onClick={async () => { await navigator.clipboard.writeText(fresh); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button></div>
        </div>}
      </div>
      {keys.map((k) => (
        <div className="setting" key={k.id}>
          <div><b>{k.name}</b><p>Ends in {k.hint} · created {day(k.createdAt)} · {k.lastUsedAt ? `last used ${day(k.lastUsedAt)}` : "never used"}</p></div>
          <div className="act"><button className="danger" disabled={busy} onClick={() => { if (confirm(`Revoke "${k.name}"? Anything using it stops working.`)) void run("DELETE", `/api/me/keys/${k.id}`); }}>Revoke</button></div>
        </div>
      ))}
      <details className="setting wide"><summary>How to use it</summary>
        <pre className="chunk" style={{ marginTop: 10 }}>{`curl ${origin}/api/v1/ask \\
  -H "Authorization: Bearer aw_..." \\
  -H "Content-Type: application/json" \\
  -d '{"question": "How many days of leave do I get?"}'

curl ${origin}/api/v1/documents \\
  -H "Authorization: Bearer aw_..." \\
  -F file=@handbook.pdf`}</pre>
      </details>
    </div>
  );
}
