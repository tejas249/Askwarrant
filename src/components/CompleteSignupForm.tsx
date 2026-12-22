"use client";
import { useState } from "react";
import { ArrowRight } from "@/components/icons";
import { postJson } from "@/components/post";

export function CompleteSignupForm({ token, email, invite }: { token: string; email: string; invite: { id: string; orgName: string } | null }) {
  const [join, setJoin] = useState(!!invite);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const joining = join && invite;
  return (
    <>
      <h1>{joining ? `Join ${invite.orgName}` : "Set up your workspace"}</h1>
      <p className="sub" style={{ margin: 0 }}>{joining ? "You've been invited to this workspace." : "You'll be its admin and can invite your team."}</p>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        const f = new FormData(e.currentTarget);
        const r = await postJson("/api/auth/signup/complete", {
          token, name: f.get("name"), password: f.get("password"),
          ...(joining ? { inviteId: invite.id } : { workspace: f.get("workspace") }),
        });
        // A new workspace is empty, so start where documents are added.
        if (!r.error) { location.href = joining ? "/ask" : "/documents"; return; }
        setError(r.error); setBusy(false);
      }}>
        <label htmlFor="email" style={{ marginTop: 0 }}>Email</label>
        <input id="email" name="email" type="email" value={email} readOnly autoComplete="username" />
        <label htmlFor="name">Your name</label>
        <input id="name" name="name" type="text" required autoFocus autoComplete="name" maxLength={100} />
        {!joining && <>
          <label htmlFor="workspace">Workspace name</label>
          <input id="workspace" name="workspace" type="text" required autoComplete="organization" maxLength={80} placeholder="Your company or team" />
        </>}
        <label htmlFor="password">Choose a password</label>
        <input id="password" name="password" type="password" required minLength={10} maxLength={200} autoComplete="new-password" placeholder="At least 10 characters" />
        {error && <p className="err auth-err" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Creating…" : <>{joining ? "Join workspace" : "Create workspace"} <ArrowRight size={15} /></>}</button>
      </form>
      {invite && <p className="auth-alt"><button type="button" className="link" onClick={() => { setJoin(!join); setError(""); }}>
        {join ? "Create my own workspace instead" : `Join ${invite.orgName} instead`}</button></p>}
    </>
  );
}
