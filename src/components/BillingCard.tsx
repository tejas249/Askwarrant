"use client";
import { useState } from "react";
import type { Billing } from "@/lib/billing";

export function BillingCard({ b, upgraded }: { b: Billing; upgraded: boolean }) {
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const paid = b.plan === "paid";
  return (
    <div className="card"><div className="setting">
      <div>
        <b>{paid ? "Paid plan" : "Free plan"}</b>
        <p>{paid ? `No limits. ${b.used.people} people, ${b.used.documents} documents.` : `${b.used.people} of ${b.limits.people} people and ${b.used.documents} of ${b.limits.documents} documents used.`}</p>
        {upgraded && !paid && <p role="status">Thanks! Your payment is being confirmed. Reload in a moment.</p>}
        {state.error && <p className="err" role="alert">{state.error}</p>}
      </div>
      <div className="act"><button className={paid ? "" : "primary"} disabled={state.busy} onClick={async () => {
        setState({ busy: true });
        const res = await fetch("/api/admin/billing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ go: paid ? "portal" : "checkout" }) }).catch(() => null);
        const data = await res?.json().catch(() => ({}));
        if (res?.ok) location.href = data.url; else setState({ error: data?.error ?? "Something went wrong. Please try again." });
      }}>{paid ? "Manage billing" : "Upgrade"}</button></div>
    </div></div>
  );
}
