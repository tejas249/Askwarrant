"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Trash2 } from "@/components/icons";
import type { AiPolicy } from "@/lib/ai-policy";
import type { Privacy, PrivacyChange } from "@/lib/privacy";

export interface PolicyOption { id: AiPolicy; label: string; help: string; uses: string; blocked: string | null }

async function call(method: string, url: string, body?: unknown): Promise<{ error?: string; data?: any }> {
  try {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { data } : { error: data.error ?? "Something went wrong. Please try again." };
  } catch { return { error: "Couldn't reach the server. Please try again." }; }
}

export function MyData({ questions }: { questions: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="card">
      <div className="setting">
        <div><b>Download my data</b><p>A JSON file with your profile, the text of documents you own, your questions and answers, and when you read other people&apos;s documents.</p></div>
        <div className="act"><a className="btn" href="/api/me/export" download><Download size={15} /> Download</a></div>
      </div>
      <div className="setting">
        <div>
          <b>Delete my question history</b>
          <p>{questions ? `${questions} question${questions === 1 ? "" : "s"} saved. ` : "No questions saved. "}Deletes your questions, answers and ratings for good. Your documents stay.</p>
          {msg && <p className={msg.ok ? "ok" : "err"} role="status">{msg.text}</p>}
        </div>
        <div className="act">
          <button className="danger" disabled={busy || !questions} onClick={async () => {
            if (!confirm(`Delete all ${questions} of your questions and answers? This can't be undone.`)) return;
            setBusy(true);
            const r = await call("DELETE", "/api/me/history");
            setBusy(false);
            setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: `Deleted ${r.data.deleted} question${r.data.deleted === 1 ? "" : "s"}.` });
            router.refresh();
          }}><Trash2 size={15} /> {busy ? "Deleting…" : "Delete"}</button>
        </div>
      </div>
    </div>
  );
}

function Seg<T extends string>({ label, value, options, disabled, onPick }: {
  label: string; value: T; options: [T, string][]; disabled: boolean; onPick: (v: T) => void;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : ""} disabled={disabled}
          onClick={() => v !== value && onPick(v)}>{text}</button>
      ))}
    </div>
  );
}

export function WorkspacePrivacy({ admin, privacy, policies, ssoBlocked }: {
  admin: boolean; privacy: Privacy; policies: PolicyOption[]; ssoBlocked: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const off = !admin || busy;
  const save = async (change: PrivacyChange, ask?: string) => {
    if (ask && !confirm(ask)) return;
    setBusy(true); setError("");
    const r = await call("PATCH", "/api/admin/privacy", change);
    setBusy(false);
    if (r.error) setError(r.error); else router.refresh();
  };
  const days = privacy.historyDays;
  return (
    <>
      {error && <p className="err team-err" role="alert">{error}</p>}
      <div className="card">
        <div className="setting wide">
          <b>Which AI may write answers</b>
          <p>To write an answer, your question and the passages that match it are sent to one of these.</p>
          <div className="choices" role="radiogroup" aria-label="Which AI may write answers">
            {policies.map((p) => (
              <label key={p.id} className={privacy.aiPolicy === p.id ? "on" : ""}>
                <input type="radio" name="ai" checked={privacy.aiPolicy === p.id} disabled={off || !!p.blocked} onChange={() => save({ aiPolicy: p.id })} />
                <span><b>{p.label}</b><p>{p.help}</p><p>{p.blocked ?? p.uses}</p></span>
              </label>
            ))}
          </div>
        </div>
        <div className="setting">
          <div><b>Delete question history automatically</b><p>{days ? `Everyone's questions and answers are deleted after ${days} days.` : "Questions and answers are kept until the person who asked deletes them."}</p></div>
          <div className="act">
            <Seg label="Delete question history after" value={String(days ?? "never")} disabled={off}
              options={[["30", "30 days"], ["90", "90 days"], ["never", "Never"]]}
              onPick={(v) => v === "never" ? save({ historyDays: null })
                : save({ historyDays: Number(v) as 30 | 90 }, `Delete everyone's questions older than ${v} days now, and keep doing so? This can't be undone.`)} />
          </div>
        </div>
        <div className="setting">
          <div>
            <b>Question review</b>
            <p>{privacy.reviewSince ? "On. Admins can read questions asked since it was turned on, and who asked them. Everyone sees a notice on the Ask page."
              : "Off. Admins see totals such as cost and speed, but not what anyone asked. Turning it on doesn't reveal earlier questions."}</p>
          </div>
          <div className="act">
            <Seg label="Question review" value={privacy.reviewSince ? "on" : "off"} disabled={off} options={[["off", "Off"], ["on", "On"]]} onPick={(v) => save({ questionReview: v === "on" })} />
          </div>
        </div>
        <div className="setting">
          <div>
            <b>Admins must sign in with Google or Microsoft</b>
            <p>Admin passwords stop working, so your company&apos;s own two-step sign-in applies. Turn on two-step sign-in in Google or Microsoft; Askwarrant can&apos;t check it.</p>
            {admin && !privacy.adminsRequireSso && ssoBlocked && <p>{ssoBlocked}</p>}
          </div>
          <div className="act">
            <Seg label="Admins must sign in with Google or Microsoft" value={privacy.adminsRequireSso ? "on" : "off"} disabled={off || (!privacy.adminsRequireSso && !!ssoBlocked)}
              options={[["off", "Off"], ["on", "On"]]}
              onPick={(v) => save({ adminsRequireSso: v === "on" }, v === "on" ? "Admins who signed in with a password will be signed out. Continue?" : undefined)} />
          </div>
        </div>
      </div>
    </>
  );
}
