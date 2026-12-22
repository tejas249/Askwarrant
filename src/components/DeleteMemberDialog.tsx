"use client";
import { useEffect, useRef, useState } from "react";
import type { Member } from "@/lib/team";
import css from "./DeleteMemberDialog.module.css";

const count = (n: number, what = "document") => `${n} ${what}${n === 1 ? "" : "s"}`;

/** Confirms deleting a deactivated member, and asks what should happen to the documents they own. */
export function DeleteMemberDialog({ m, me, people, onClose, onDone }: {
  m: Member; me: string; people: Member[]; onClose: () => void; onDone: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [handOver, setHandOver] = useState(m.docs > 0);
  const [to, setTo] = useState("");
  const [withPrivate, setWithPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { ref.current?.showModal(); }, []);

  const shared = m.sharedDocs.length;
  // With only private documents, choosing to hand over can only mean those.
  const includePrivate = handOver && m.privateDocs > 0 && (withPrivate || shared === 0);
  const deleted = handOver ? (includePrivate ? 0 : m.privateDocs) : m.docs;

  return (
    <dialog ref={ref} className={css.dialog} aria-labelledby="delete-member-title"
      onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try {
          const res = await fetch(`/api/admin/members/${m.id}`, { method: "DELETE", headers: { "content-type": "application/json" },
            body: JSON.stringify(handOver ? { documents: "transfer", transferTo: to, includePrivate } : { documents: "delete" }) });
          if (res.ok) { onDone(); return; }
          setError((await res.json().catch(() => ({}))).error ?? "Something went wrong.");
        } catch { setError("Couldn't reach the server. Please try again."); }
        setBusy(false);
      }}>
        <h2 id="delete-member-title">Delete {m.name}?</h2>
        <p>Their account, questions and feedback will be permanently deleted.{m.docs > 0 && ` They own ${count(m.docs)}.`}</p>

        {shared > 0 && <ul className={css.docs} aria-label="Shared documents">{m.sharedDocs.map((t) => <li key={t}>{t}</li>)}</ul>}
        {m.privateDocs > 0 && <p style={{ marginTop: 12 }}>
          {shared > 0 ? "Plus " : ""}{count(m.privateDocs, "private document")} that only {m.name} could read.
        </p>}

        {m.docs > 0 && (
          <fieldset className={css.options} disabled={busy} aria-label="What happens to their documents">
            <label className={css.option}>
              <input type="radio" name="documents" checked={handOver} onChange={() => setHandOver(true)} />
              <span>Give their documents to someone else<small>The new owner can read and replace them. Groups keep their access.</small></span>
            </label>
            {handOver && (
              <div className={css.nested}>
                <select aria-label="New owner" required value={to} onChange={(e) => setTo(e.target.value)}>
                  <option value="" disabled>Choose a person…</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === me ? " (you)" : ""} · {p.email}</option>)}
                </select>
                {shared > 0 && m.privateDocs > 0 && (
                  <label className={css.option}>
                    <input type="checkbox" checked={withPrivate} onChange={(e) => setWithPrivate(e.target.checked)} />
                    <span>Include {count(m.privateDocs, "private document")}<small>The new owner will be able to read {m.privateDocs === 1 ? "it" : "them"}. If you leave this off, {m.privateDocs === 1 ? "it's" : "they're"} deleted.</small></span>
                  </label>
                )}
              </div>
            )}
            <label className={css.option}>
              <input type="radio" name="documents" checked={!handOver} onChange={() => setHandOver(false)} />
              <span>Delete their documents too<small>Everyone they were shared with loses them.</small></span>
            </label>
          </fieldset>
        )}
        {error && <p className={css.error} role="alert">{error}</p>}
        <div className={css.foot}>
          <button type="button" className="ghost" disabled={busy} onClick={() => ref.current?.close()}>Cancel</button>
          <button className="danger" disabled={busy || (handOver && !to)}>
            {busy ? "Deleting…" : `Delete ${deleted ? `person and ${count(deleted)}` : "person"}`}
          </button>
        </div>
      </form>
    </dialog>
  );
}
