"use client";
import { useState } from "react";
import { ArrowRight } from "@/components/icons";

export function AcceptInviteForm({ token, compact }: { token: string; compact: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form style={compact ? { marginTop: 0 } : undefined} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      const f = new FormData(e.currentTarget);
      const res = await fetch("/api/invites/accept", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, name: f.get("name"), password: f.get("password") }) });
      if (res.ok) { location.href = "/ask"; return; }
      setError((await res.json().catch(() => ({}))).error ?? "Couldn't join. Please try again."); setBusy(false);
    }}>
      <label htmlFor="name" style={{ marginTop: 0 }}>Your name</label>
      <input id="name" name="name" type="text" required autoComplete="name" maxLength={100} />
      <label htmlFor="password">Choose a password</label>
      <input id="password" name="password" type="password" required minLength={10} autoComplete="new-password" placeholder="At least 10 characters" />
      {error && <p className="err" role="alert" style={{ margin: "12px 0 0", fontSize: 13.5 }}>{error}</p>}
      <button className="primary" disabled={busy}>{busy ? "Joining…" : <>Join workspace <ArrowRight size={15} /></>}</button>
    </form>
  );
}
