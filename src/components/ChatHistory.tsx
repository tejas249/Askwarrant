"use client";
import { useState } from "react";
import { MessageCircle, Plus, Trash2 } from "@/components/icons";
import type { ConversationSummary } from "@/lib/conversations";

/** Saved chats: a rail beside the chat on wide screens, and a fold-out list on narrow ones. */
export function ChatHistory({ chats, current, onDeleted }: { chats: ConversationSummary[]; current: string | null; onDeleted: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const shown = chats.filter((c) => c.title.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <aside className={"chats" + (open ? " open" : "")} aria-label="Your chats">
      <div className="chats-top">
        {/* A full page load, so nothing from the open chat carries over. */}
        <a className="btn" href="/ask"><Plus size={14} /> New chat</a>
        {chats.length > 0 && <button type="button" className="ghost chats-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}><MessageCircle size={15} /> Your chats</button>}
      </div>
      <div className="chats-body">
        {chats.length > 10 && <input type="text" placeholder="Find a chat" aria-label="Find a chat" value={q} onChange={(e) => setQ(e.target.value)} />}
        {error && <p className="err small" role="alert">{error}</p>}
        <ul>
          {shown.map((c) => (
            <li key={c.id} className={c.id === current ? "on" : ""}>
              <a href={`/ask/${c.id}`} aria-current={c.id === current ? "page" : undefined} title={c.title}>{c.title}</a>
              <button type="button" className="ghost" aria-label={`Delete chat: ${c.title}`} title="Delete" onClick={async () => {
                if (!confirm(`Delete "${c.title}"? Its questions and answers are deleted for good.`)) return;
                const res = await fetch(`/api/conversations/${c.id}`, { method: "DELETE" }).catch(() => null);
                if (res?.ok || res?.status === 404) { setError(""); onDeleted(c.id); } else setError("Couldn't delete that chat. Please try again.");
              }}><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
        {q && !shown.length && <p className="mute small">No chats match.</p>}
      </div>
    </aside>
  );
}
