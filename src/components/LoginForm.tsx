"use client";
import { useRef, useState } from "react";
import { ArrowRight } from "@/components/icons";

const DEMO = [
  ["alice", "Admin · Eng"], ["bob", "Engineering"], ["carol", "HR"], ["dave", "Sales"], ["erin", "Executives"],
] as const;

export function LoginForm() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const email = useRef<HTMLInputElement>(null);
  return (
    <>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        const f = new FormData(e.currentTarget);
        const res = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: f.get("email"), password: f.get("password") }) });
        if (res.ok) { location.href = "/ask"; return; }
        setError((await res.json().catch(() => ({}))).error ?? "Sign in failed"); setBusy(false);
      }}>
        <label htmlFor="email" style={{ marginTop: 0 }}>Email</label>
        <input ref={email} id="email" name="email" type="email" required autoFocus defaultValue="bob@acme.example" />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required placeholder="••••••••" />
        {error && <p className="err" style={{ margin: "12px 0 0", fontSize: 13.5 }}>{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Signing in…" : <>Sign in <ArrowRight size={15} /></>}</button>
      </form>
      <div className="demo">
        Demo accounts — all <code>@acme.example</code>, password <code>demo1234</code>:
        <div className="demo-users">
          {DEMO.map(([u, role]) => (
            <button key={u} type="button" onClick={() => { if (email.current) email.current.value = `${u}@acme.example`; }}>
              {u} <span style={{ color: "var(--mute)" }}>· {role}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
