"use client";
import { useState } from "react";
import { ArrowRight } from "@/components/icons";
import { postJson } from "@/components/post";

/** Asks for an email address and has a sign-up or password-reset link sent to it. */
export function EmailLinkForm({ kind, compact = false }: { kind: "signup" | "reset"; compact?: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const send = async (email: string) => {
    setBusy(true); setError("");
    const r = await postJson(`/api/auth/${kind}`, { email });
    setBusy(false);
    if (r.error) setError(r.error); else setSentTo(email);
  };
  if (sentTo) return (
    <div className="auth-sent" role="status">
      <h2>Check your email</h2>
      <p>We sent an email to <b>{sentTo}</b>. Open the link in it to {kind === "signup" ? "finish creating your account" : "choose a new password"}.</p>
      <p className="mute small">Nothing there? Look in your spam folder, or <button type="button" className="link" onClick={() => setSentTo("")}>try again</button>.</p>
    </div>
  );
  return (
    <form style={compact ? { marginTop: 0 } : undefined} onSubmit={(e) => { e.preventDefault(); void send(String(new FormData(e.currentTarget).get("email")).trim()); }}>
      <label htmlFor="email" style={{ marginTop: 0 }}>{kind === "signup" ? "Work email" : "Email"}</label>
      <input id="email" name="email" type="email" required maxLength={254} autoFocus={!compact} autoComplete="email" />
      {error && <p className="err auth-err" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? "Sending…" : <>{kind === "signup" ? "Continue" : "Email me a link"} <ArrowRight size={15} /></>}</button>
    </form>
  );
}
