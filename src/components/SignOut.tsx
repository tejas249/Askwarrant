"use client";
import { LogOut } from "@/components/icons";

export function SignOut() {
  return (
    <button className="icon ghost" title="Sign out" aria-label="Sign out"
      onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); location.href = "/login"; }}>
      <LogOut size={16} />
    </button>
  );
}
