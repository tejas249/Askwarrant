"use client";
import { useState } from "react";

export function RestoreButton({ id, version }: { id: string; version: number }) {
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  return (
    <>
      {state.error && <span className="err small" role="alert">{state.error}</span>}
      <button className="primary" disabled={state.busy} onClick={async () => {
        if (!confirm(`Make version ${version} the current one? The version in use now is kept in the list.`)) return;
        setState({ busy: true });
        const res = await fetch(`/api/documents/${id}/restore`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version }) }).catch(() => null);
        if (res?.ok) location.href = `/documents/${id}/read`;
        else setState({ error: (await res?.json().catch(() => null))?.error ?? "Couldn't restore it. Please try again." });
      }}>{state.busy ? "Restoring…" : "Use this version"}</button>
    </>
  );
}
