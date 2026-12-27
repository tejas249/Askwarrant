"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus, Trash2, Users } from "@/components/icons";
import { DeleteMemberDialog } from "@/components/DeleteMemberDialog";
import type { Group, Invite, InviteOutcome, Member } from "@/lib/team";

type Props = { me: string; members: Member[]; groups: Group[]; invites: Invite[]; sso: string[]; email: boolean };

const OUTCOME: Record<InviteOutcome["status"], string> = {
  invited: "invited",
  already_member: "is already in your workspace",
  other_workspace: "already has an account in another workspace",
  invalid: "isn't a valid email address",
};
const SIGN_IN: Record<string, string> = { google: "Google", microsoft: "Microsoft", password: "Password" };
const fmtDate = (s: string) => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** Sends a JSON request; returns the server's error message, or null on success. */
async function call(method: string, url: string, body?: unknown): Promise<{ error: string | null; data: any }> {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { error: res.ok ? null : data.error ?? "Something went wrong.", data };
}

export function TeamView({ me, members, groups, invites, sso, email }: Props) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<Member | null>(null);
  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? "";
  const run = async (method: string, url: string, body?: unknown, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return null;
    setError("");
    const r = await call(method, url, body);
    if (r.error) setError(r.error); else router.refresh();
    return r;
  };
  const active = members.filter((m) => m.active);

  return (
    <>
      <div className="page-head">
        <div className="eyebrow"><Users size={14} /> Workspace</div>
        <h1>Team</h1>
        <p className="sub">Invite people, set who's an admin, and organise people into groups. Documents can be shared with groups or people.</p>
      </div>
      {error && <p className="err team-err" role="alert">{error}</p>}

      <InviteForm groups={groups} sso={sso} email={email} onDone={() => router.refresh()} />

      {invites.length > 0 && <>
        <h2>Pending invites <span className="count">{invites.length}</span></h2>
        <div className="card table-card">
          <table className="stack">
            <thead><tr><th>Email</th><th>Role</th><th>Groups</th><th>Invited by</th><th>Expires</th><th></th></tr></thead>
            <tbody>
              {invites.map((i) => (
                <tr key={i.id}>
                  <td className="lead">{i.email}{i.emailedAt && <span className="tag" style={{ marginLeft: 8 }}>emailed</span>}</td>
                  <td data-label="Role"><span className="tag">{i.role}</span></td>
                  <td data-label="Groups">{i.groupIds.map(groupName).filter(Boolean).join(", ") || <span className="mute">—</span>}</td>
                  <td data-label="Invited by" className="mute">{i.invitedBy ?? "—"}</td>
                  <td data-label="Expires" className="mute num">{fmtDate(i.expiresAt)}</td>
                  <td className="row-btns">
                    <CopyLink token={i.token} />
                    {email && <EmailAgain invite={i} run={run} />}
                    <button className="ghost small" onClick={() => run("DELETE", `/api/admin/invites/${i.id}`, undefined, `Revoke the invite for ${i.email}? The link will stop working.`)}>Revoke</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}

      <h2>Members <span className="count">{active.length}</span></h2>
      <div className="card table-card">
        <table className="stack">
          <thead><tr><th>Person</th><th>Signs in with</th><th>Role</th><th>Groups</th><th></th></tr></thead>
          <tbody>
            {members.map((m) => <MemberRow key={m.id} m={m} me={m.id === me} groups={groups} groupName={groupName} run={run} onDelete={() => setDeleting(m)} />)}
          </tbody>
        </table>
      </div>

      <h2>Groups <span className="count">{groups.length}</span></h2>
      <GroupsCard groups={groups} run={run} />

      {deleting && <DeleteMemberDialog key={deleting.id} m={deleting} me={me} people={active}
        onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); setError(""); router.refresh(); }} />}
    </>
  );
}

function InviteForm({ groups, sso, email, onDone }: { groups: Group[]; sso: string[]; email: boolean; onDone: () => void }) {
  const [emails, setEmails] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ error?: string; results?: InviteOutcome[] } | null>(null);
  const names = sso.map((p) => SIGN_IN[p]).join(" or ");
  const how = email
    ? `We'll email each person a link to set a password.${names ? ` They can also sign in with ${names} using that email.` : ""}`
    : names ? `They can sign in with ${names} using that email, or open their invite link to set a password.`
      : "Send each person their invite link; it lets them set a password.";
  return (
    <form className="card invite" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setResult(null);
      const list = emails.split(/[\s,;]+/).filter(Boolean);
      const r = await call("POST", "/api/admin/invites", { emails: list, role, groupIds: picked });
      setBusy(false);
      if (r.error) { setResult({ error: r.error }); return; }
      setResult({ results: r.data.results });
      if (r.data.results.some((x: InviteOutcome) => x.status === "invited")) { setEmails(""); onDone(); }
    }}>
      <h3>Invite people</h3>
      <p className="sub small">{how} Invites last 14 days.</p>
      <label htmlFor="invite-emails">Email addresses</label>
      <textarea id="invite-emails" rows={2} value={emails} onChange={(e) => setEmails(e.target.value)}
        placeholder="ana@company.com, ben@company.com" required />
      <div className="invite-opts">
        <div>
          <label>Role</label>
          <div className="seg" role="radiogroup" aria-label="Role">
            {(["member", "admin"] as const).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={role === r} className={role === r ? "on" : ""} onClick={() => setRole(r)}>
                {r === "member" ? "Member" : "Admin"}
              </button>
            ))}
          </div>
        </div>
        {groups.length > 0 && (
          <div>
            <label>Add to groups</label>
            <GroupPicker groups={groups} value={picked} onChange={setPicked} />
          </div>
        )}
      </div>
      <div className="invite-foot">
        <button className="primary" disabled={busy || !emails.trim()}>{busy ? "Inviting…" : <><Plus size={14} /> Send invites</>}</button>
        {result?.error && <span className="err small">{result.error}</span>}
        {result?.results && (
          <ul className="outcomes">
            {result.results.map((r) => <li key={r.email} className={r.status === "invited" ? "ok" : "err"}>{r.email} {OUTCOME[r.status]}{r.emailed === false && ", but the email wasn't sent. Copy the link below instead."}</li>)}
          </ul>
        )}
      </div>
    </form>
  );
}

function GroupPicker({ groups, value, onChange }: { groups: Group[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="chips">
      {groups.map((g) => {
        const on = value.includes(g.id);
        return (
          <button key={g.id} type="button" className={`chip${on ? " on" : ""}`} aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== g.id) : [...value, g.id])}>
            {on && <Check size={11} />}{g.name}
          </button>
        );
      })}
    </div>
  );
}

function CopyLink({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button className="ghost small" onClick={async () => {
      await navigator.clipboard.writeText(`${location.origin}/invite/${token}`);
      setCopied(true); setTimeout(() => setCopied(false), 1600);
    }}>{copied ? <><Check size={12} /> Copied</> : "Copy link"}</button>
  );
}

function EmailAgain({ invite, run }: { invite: Invite; run: Run }) {
  const [text, setText] = useState("");
  return (
    <button className="ghost small" disabled={!!text} onClick={async () => {
      setText("Sending…");
      const r = (await run("POST", "/api/admin/invites", { emails: [invite.email], role: invite.role, groupIds: invite.groupIds })) as { data: any } | null;
      setText(r?.data?.results?.[0]?.emailed ? "Sent" : "Not sent"); setTimeout(() => setText(""), 3000);
    }}>{text || (invite.emailedAt ? "Email again" : "Email")}</button>
  );
}

type Run = (method: string, url: string, body?: unknown, confirmText?: string) => Promise<unknown>;

function MemberRow({ m, me, groups, groupName, run, onDelete }: {
  m: Member; me: boolean; groups: Group[]; groupName: (id: string) => string; run: Run; onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState(m.groupIds);
  const url = `/api/admin/members/${m.id}`;
  return (
    <tr className={m.active ? "" : "inactive"}>
      <td className="lead">
        <div className="person"><b>{m.name}{me && <span className="tag">you</span>}</b><span className="mute">{m.email}</span></div>
      </td>
      <td data-label="Signs in with">{m.signIn.length ? m.signIn.map((s) => <span key={s} className="tag">{SIGN_IN[s] ?? s}</span>) : <span className="mute">—</span>}</td>
      <td data-label="Role">
        {m.active ? (
          <select aria-label={`Role for ${m.name}`} value={m.role} className="compact"
            onChange={(e) => run("PATCH", url, { role: e.target.value },
              e.target.value === "member" && me ? "Remove your own admin access? You won't be able to manage the team afterwards." : undefined)}>
            <option value="member">Member</option><option value="admin">Admin</option>
          </select>
        ) : <span className="tag">deactivated</span>}
      </td>
      <td data-label="Groups">
        {editing ? (
          <div className="group-edit">
            {groups.length ? <GroupPicker groups={groups} value={picked} onChange={setPicked} /> : <span className="mute">Create a group first.</span>}
            <div className="row-actions">
              <button className="primary small" onClick={async () => { await run("PATCH", url, { groupIds: picked }); setEditing(false); }}>Save</button>
              <button className="ghost small" onClick={() => { setPicked(m.groupIds); setEditing(false); }}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="chips">
            {m.groupIds.map((id) => <span key={id} className="tag">{groupName(id)}</span>)}
            {m.active && <button className="ghost small" onClick={() => setEditing(true)}>{m.groupIds.length ? "Edit" : "Add to group"}</button>}
          </div>
        )}
      </td>
      <td className="row-btns">
        {!me && (m.active
          ? <button className="ghost small danger" onClick={() => run("PATCH", url, { active: false },
              `Deactivate ${m.name}? They'll be signed out and can't sign in. Their documents stay.`)}>Deactivate</button>
          : <>
              <button className="ghost small" onClick={() => run("PATCH", url, { active: true })}>Reactivate</button>
              <button className="ghost small danger" onClick={onDelete}>Delete</button>
            </>)}
      </td>
    </tr>
  );
}

function GroupsCard({ groups, run }: { groups: Group[]; run: Run }) {
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  return (
    <div className="card table-card">
      <form className="group-new" onSubmit={async (e) => {
        e.preventDefault();
        const r = (await run("POST", "/api/admin/groups", { name })) as { error: string | null } | null;
        if (r && !r.error) setName("");
      }}>
        <input type="text" aria-label="New group name" placeholder="New group, e.g. Finance" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        <button disabled={!name.trim()}><Plus size={14} /> Create group</button>
      </form>
      {groups.length === 0 ? <p className="mute empty-note">No groups yet. Groups decide who can read which documents.</p> : (
        <table className="stack">
          <thead><tr><th>Group</th><th>Members</th><th>Documents</th><th></th></tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.id}>
                <td className="lead">
                  {renaming === g.id ? (
                    <form className="rename" onSubmit={async (e) => {
                      e.preventDefault();
                      const r = (await run("PATCH", `/api/admin/groups/${g.id}`, { name: draft })) as { error: string | null } | null;
                      if (r && !r.error) setRenaming(null);
                    }}>
                      <input type="text" aria-label="Group name" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={60} autoFocus />
                      <button className="primary small">Save</button>
                      <button type="button" className="ghost small" onClick={() => setRenaming(null)}>Cancel</button>
                    </form>
                  ) : <b>{g.name}</b>}
                </td>
                <td data-label="Members" className="num">{g.members}</td>
                <td data-label="Documents" className="num">{g.docs}</td>
                <td className="row-btns">
                  {renaming !== g.id && <button className="ghost small" onClick={() => { setRenaming(g.id); setDraft(g.name); }}>Rename</button>}
                  <button className="icon ghost" title={`Delete ${g.name}`} aria-label={`Delete ${g.name}`} onClick={() => run("DELETE", `/api/admin/groups/${g.id}`, undefined,
                    `Delete "${g.name}"? ${g.docs ? `Its members lose access to the ${g.docs} document${g.docs === 1 ? "" : "s"} shared with it.` : ""}`.trim())}>
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
