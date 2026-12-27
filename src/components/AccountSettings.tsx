"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Leaving } from "@/lib/account";
import css from "./DeleteMemberDialog.module.css";

async function send(method: string, url: string, body: object): Promise<string | null> {
  try {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return res.ok ? null : (await res.json().catch(() => ({}))).error ?? "Something went wrong. Please try again.";
  } catch { return "Couldn't reach the server. Please try again."; }
}
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

function NameForm({ id, label, help, value, max, url }: { id: string; label: string; help: string; value: string; max: number; url: string }) {
  const router = useRouter();
  const [name, setName] = useState(value);
  const [state, setState] = useState<{ busy?: boolean; error?: string | null; ok?: boolean }>({});
  return (
    <form className="setting wide" onSubmit={async (e) => {
      e.preventDefault(); setState({ busy: true });
      const error = await send("PATCH", url, { name });
      setState({ error, ok: !error }); if (!error) router.refresh();
    }}>
      <label htmlFor={id}><b>{label}</b></label>
      <p>{help}</p>
      <div className="inline-form">
        <input id={id} type="text" value={name} maxLength={max} required onChange={(e) => { setName(e.target.value); setState({}); }} />
        <button disabled={state.busy || !name.trim() || name.trim() === value}>{state.busy ? "Saving…" : "Save"}</button>
      </div>
      {state.error && <p className="err" role="alert">{state.error}</p>}{state.ok && <p className="ok" role="status">Saved.</p>}
    </form>
  );
}

function PasswordForm({ email }: { email: string }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string | null; ok?: boolean }>({});
  return (
    <form className="setting wide" onSubmit={async (e) => {
      e.preventDefault(); setState({ busy: true });
      const error = await send("POST", "/api/me/password", { current, next });
      setState({ error, ok: !error }); if (!error) { setCurrent(""); setNext(""); }
    }}>
      <b>Change password</b>
      <p>Use at least 10 characters. You&apos;ll be signed out on your other devices.</p>
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className="inline-form">
        <input type="password" aria-label="Current password" placeholder="Current password" autoComplete="current-password" value={current} required onChange={(e) => setCurrent(e.target.value)} />
        <input type="password" aria-label="New password" placeholder="New password" autoComplete="new-password" minLength={10} value={next} required onChange={(e) => setNext(e.target.value)} />
        <button disabled={state.busy || !current || !next}>{state.busy ? "Changing…" : "Change"}</button>
      </div>
      {state.error && <p className="err" role="alert">{state.error}</p>}{state.ok && <p className="ok" role="status">Password changed.</p>}
    </form>
  );
}

export function YourAccount({ name, email, password }: { name: string; email: string; password: boolean }) {
  return (
    <div className="card">
      <NameForm id="my-name" label="Your name" help={`Shown to people in your workspace. You sign in as ${email}.`} value={name} max={100} url="/api/me/profile" />
      {password && <PasswordForm email={email} />}
    </div>
  );
}

export function WorkspaceName({ name }: { name: string }) {
  return <div className="card" style={{ marginBottom: 16 }}><NameForm id="workspace-name" label="Workspace name" help="Shown in invites." value={name} max={80} url="/api/admin/workspace" /></div>;
}

type Person = { id: string; name: string };
export function DangerZone({ email, password, admin, workspace, members, leaving, people }: {
  email: string; password: boolean; admin: boolean; workspace: string; members: number; leaving: Leaving; people: Person[];
}) {
  const [open, setOpen] = useState<"account" | "workspace" | null>(null);
  return (
    <>
      <div className="card">
        <div className="setting">
          <div><b>Delete my account</b><p>{leaving.soleAdmin
            ? leaving.alone ? "You're the only person here, so delete the workspace instead." : "You're the only admin. Make someone else an admin first, or delete the workspace."
            : "Deletes your account, questions and private documents for good."}</p></div>
          <div className="act"><button className="danger" disabled={leaving.soleAdmin} onClick={() => setOpen("account")}>Delete account</button></div>
        </div>
        {admin && <div className="setting">
          <div><b>Delete the workspace</b><p>Deletes {workspace} for everyone: {count(members, "account")}, every document and every question.</p></div>
          <div className="act"><button className="danger" onClick={() => setOpen("workspace")}>Delete workspace</button></div>
        </div>}
      </div>
      {open && <ConfirmDelete what={open} {...{ email, password, workspace, leaving, people }} onClose={() => setOpen(null)} />}
    </>
  );
}

function ConfirmDelete({ what, email, password, workspace, leaving, people, onClose }: {
  what: "account" | "workspace"; email: string; password: boolean; workspace: string; leaving: Leaving; people: Person[]; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [proof, setProof] = useState("");
  const [typed, setTyped] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const account = what === "account";
  return (
    <dialog ref={ref} className={css.dialog} aria-labelledby="confirm-delete-title" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError(null);
        const who = password ? { password: proof } : { email: proof };
        const err = account ? await send("DELETE", "/api/me/account", { ...who, transferTo: to || undefined })
          : await send("DELETE", "/api/admin/workspace", { ...who, name: typed });
        if (!err) { location.href = "/"; return; }
        setError(err); setBusy(false);
      }}>
        <h2 id="confirm-delete-title">Delete {account ? "your account" : workspace}?</h2>
        <p>{account ? "Your account, questions and ratings will be permanently deleted." : "Everyone's accounts, documents and questions will be permanently deleted. Nobody will be able to sign in to it again."} This can&apos;t be undone.</p>
        {account && leaving.private > 0 && <p style={{ marginTop: 12 }}>{count(leaving.private, "private document")} will be deleted.</p>}
        {account && leaving.shared > 0 && <>
          <label htmlFor="hand-over" style={{ marginTop: 14 }}>What happens to the {count(leaving.shared, "document")} you share</label>
          <select id="hand-over" value={to} onChange={(e) => setTo(e.target.value)} disabled={busy}>
            <option value="">Delete {leaving.shared === 1 ? "it" : "them"} too</option>
            {people.map((p) => <option key={p.id} value={p.id}>Give to {p.name}</option>)}
          </select>
        </>}
        {!account && <><label htmlFor="type-name" style={{ marginTop: 14 }}>Type the workspace&apos;s name: {workspace}</label>
          <input id="type-name" type="text" autoComplete="off" required value={typed} onChange={(e) => setTyped(e.target.value)} disabled={busy} /></>}
        <label htmlFor="proof" style={{ marginTop: 14 }}>{password ? "Your password" : `Type your email: ${email}`}</label>
        <input id="proof" type={password ? "password" : "text"} autoComplete={password ? "current-password" : "off"} required value={proof} onChange={(e) => setProof(e.target.value)} disabled={busy} />
        {error && <p className={css.error} role="alert">{error}</p>}
        <div className={css.foot}>
          <button type="button" className="ghost" disabled={busy} onClick={() => ref.current?.close()}>Cancel</button>
          <button className="danger" disabled={busy || !proof || (!account && !typed)}>{busy ? "Deleting…" : `Delete ${account ? "my account" : "workspace"}`}</button>
        </div>
      </form>
    </dialog>
  );
}
