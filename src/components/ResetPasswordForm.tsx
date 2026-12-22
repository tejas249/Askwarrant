"use client";
import { useState } from "react";
import { ArrowRight } from "@/components/icons";
import { postJson } from "@/components/post";

export function ResetPasswordForm({ token, email }: { token: string; email: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      const r = await postJson("/api/auth/reset/complete", { token, password: new FormData(e.currentTarget).get("password") });
      if (!r.error) { location.href = r.next ?? "/ask"; return; }
      setError(r.error); setBusy(false);
    }}>
      <label htmlFor="email" style={{ marginTop: 0 }}>Email</label>
      <input id="email" type="email" value={email} readOnly autoComplete="username" />
      <label htmlFor="password">New password</label>
      <input id="password" name="password" type="password" required minLength={10} maxLength={200} autoFocus autoComplete="new-password" placeholder="At least 10 characters" />
      {error && <p className="err auth-err" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? "Saving…" : <>Save and sign in <ArrowRight size={15} /></>}</button>
    </form>
  );
}
