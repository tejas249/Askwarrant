"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Lock, Search, TriangleAlert, Users } from "@/components/icons";
import type { ShareGroup, SharePerson } from "@/lib/sharing";

const countPeople = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const sharedIds = (list: { id: string; shared: boolean }[]) => new Set(list.filter((x) => x.shared).map((x) => x.id));
const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

export function SharingForm({ id, groups, people }: { id: string; groups: ShareGroup[]; people: SharePerson[] }) {
  const router = useRouter();
  const [saved, setSaved] = useState(() => ({ g: sharedIds(groups), p: sharedIds(people) }));
  const [g, setG] = useState(saved.g);
  const [p, setP] = useState(saved.p);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = !same(g, saved.g) || !same(p, saved.p);

  const toggle = (set: Set<string>, put: (s: Set<string>) => void, key: string) => {
    const next = new Set(set);
    if (!next.delete(key)) next.add(key);
    put(next); setMsg(null);
  };
  const find = q.trim().toLowerCase();
  const shown = people.filter((x) => !find || `${x.name} ${x.email}`.toLowerCase().includes(find));

  async function save() {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/documents/${id}/sharing`, {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ groupIds: [...g], userIds: [...p] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ ok: false, text: data.error ?? "Something went wrong. Please try again." });
      setSaved({ g, p }); setMsg({ ok: true, text: "Saved" });
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "Couldn't reach the server. Please try again." });
    } finally { setBusy(false); }
  }

  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <fieldset className="share-set" disabled={busy}>
        <legend>Groups</legend>
        {groups.length ? (
          <div className="checks">
            {groups.map((x) => (
              <label key={x.id}><input type="checkbox" checked={g.has(x.id)} onChange={() => toggle(g, setG, x.id)} /> {x.name} <span className="mute small">{countPeople(x.members)}</span></label>
            ))}
          </div>
        ) : <p className="mute small">You&apos;re not in any groups. An admin can add you to one.</p>}
      </fieldset>
      <fieldset className="share-set" disabled={busy}>
        <legend>People</legend>
        {people.length > 8 && (
          <label className="search-field"><Search size={16} />
            <input type="text" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} placeholder="Find someone" aria-label="Find someone" />
          </label>
        )}
        {people.length ? (
          <div className="share-people">
            {shown.map((x) => (
              <label key={x.id}><input type="checkbox" checked={p.has(x.id)} onChange={() => toggle(p, setP, x.id)} />
                <span><b>{x.name}</b>{!x.active && <span className="tag">deactivated</span>}<small>{x.email}</small></span></label>
            ))}
            {!shown.length && <p className="mute small">Nobody matches.</p>}
          </div>
        ) : <p className="mute small">Nobody else is in your workspace yet.</p>}
      </fieldset>
      <p className="share-sum" aria-live="polite">
        {g.size + p.size === 0 ? <><Lock size={14} /> Only you will be able to read it.</>
          : <><Users size={14} /> Shared with {[g.size && `${g.size} group${g.size === 1 ? "" : "s"}`, p.size && countPeople(p.size)].filter(Boolean).join(" and ")}.</>}
      </p>
      <div className="form-foot">
        <button className="primary" disabled={busy || !changed}>{busy ? "Saving…" : "Save sharing"}</button>
        <Link href="/documents" className="btn">Back to documents</Link>
        {msg && <span role="status" className={msg.ok ? "ok" : "err"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {msg.ok ? <CheckCircle2 size={15} /> : <TriangleAlert size={15} />} {msg.text}</span>}
      </div>
    </form>
  );
}
