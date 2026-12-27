"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnswerMarkdown } from "./AnswerMarkdown";
import { streamAnswer } from "./askStream";
import { motion } from "motion/react";
import { ChatHistory } from "./ChatHistory";
import type { ConversationSummary } from "@/lib/conversations";
import { ArrowRight, ArrowUp, BadgeCheck, CircleHelp, Clock, Coins, Eye, FileText, Plus, ThumbsDown, ThumbsUp, TriangleAlert } from "@/components/icons";

export interface Src { n: number; chunkId: string; docTitle: string; heading: string | null; content?: string; gone?: boolean }
export interface Verification { ok: boolean; invalid: number[]; unsupported: string[]; uncited: string[] }
export interface Turn {
  /** What was searched for, when a follow-up was rewritten to stand alone. */
  searched?: string;
  question: string; answer: string; sources: Src[]; done: boolean; refused?: boolean; error?: string;
  messageId?: string; latencyMs?: number; costUsd?: number; verification?: Verification | null; rating?: 1 | -1;
}

/** About the seeded demo documents, so only shown to people who can read them. */
const SUGGESTIONS = [
  "When is the weekly maintenance window?",
  "What is the salary band for a Senior Engineer?",
  "When are production deploys frozen?",
  "How much is the home office stipend?",
];

/** `onOpen` shows a cited passage in place, instead of linking to its page. */
export function Answer({ turn, onOpen }: { turn: Turn; onOpen?: (chunkId: string) => void }) {
  return (
    <div className={"a" + (turn.refused ? " refused" : "")}>
      <AnswerMarkdown text={turn.answer} sources={turn.sources} onOpen={onOpen} />
      {!turn.done && turn.answer && <span className="caret" aria-hidden="true" />}
    </div>
  );
}

function SourceLink({ id, gone, onOpen, className, children }: { id: string; gone?: boolean; onOpen?: (chunkId: string) => void; className: string; children: React.ReactNode }) {
  if (gone) return <span className={`source gone ${className}`} title="This passage has changed, or you can't read it any more">{children}</span>;
  return onOpen ? <button type="button" className={`source ${className}`} onClick={() => onOpen(id)}>{children}</button>
    : <a href={`/sources/${id}`} target="_blank" className={className}>{children}</a>;
}

/** Cited sources first; the rest of what retrieval returned folds away. */
export function Sources({ turn, onOpen }: { turn: Turn; onOpen?: (chunkId: string) => void }) {
  const [open, setOpen] = useState(false);
  const cited = new Set([...turn.answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
  const used = turn.sources.filter((s) => cited.has(s.n));
  const rest = turn.sources.filter((s) => !cited.has(s.n));
  const shown = used.length ? (open ? [...used, ...rest] : used) : turn.sources;
  return (
    <div className="sources-wrap">
      <div className="sources-h">Sources</div>
      <ol className="sources">
        {shown.map((s) => (
          <li key={s.chunkId}>
            <SourceLink id={s.chunkId} gone={s.gone} onOpen={onOpen} className={cited.has(s.n) ? "" : "dim"}>
              <span className="n">{s.n}</span><span className="t">{s.docTitle}</span>{s.heading && <span className="h">{s.heading}</span>}
            </SourceLink>
          </li>
        ))}
        {used.length > 0 && rest.length > 0 && (
          <li><button type="button" className="more" onClick={() => setOpen((o) => !o)}>{open ? "Show less" : `+${rest.length} more retrieved`}</button></li>
        )}
      </ol>
    </div>
  );
}

/** Shown after a thumbs down. */
function WhyNot({ reviewed, onSend }: { reviewed: boolean; onSend: (comment: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"" | "busy" | "sent" | "failed">("");
  if (state === "sent") return <p className="why ok small" role="status">Thanks, that helps.</p>;
  return (
    <form className="why" onSubmit={async (e) => { e.preventDefault(); setState("busy"); setState((await onSend(text.trim())) ? "sent" : "failed"); }}>
      <input type="text" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="What was wrong? (optional)" aria-label="What was wrong with this answer?" />
      <button className="small" disabled={!text.trim() || state === "busy"}>Send</button>
      {reviewed && <span className="mute small">Admins can read this.</span>}
      {state === "failed" && <span className="err small" role="alert">Couldn&apos;t send that. Please try again.</span>}
    </form>
  );
}

export function Chat({ docCount, firstName, reviewed, suggest, chatId, initial, chats }: {
  suggest: boolean; docCount: number; firstName: string; reviewed: boolean;
  chatId: string | null; initial: Turn[]; chats: ConversationSummary[];
}) {
  const [turns, setTurns] = useState<Turn[]>(initial);
  const [current, setCurrent] = useState(chatId);
  const [list, setList] = useState(chats);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Grow the textarea with its content.
  useEffect(() => {
    const el = inputRef.current; if (!el) return;
    el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [q]);

  // A reopened chat starts at its latest answer.
  useEffect(() => { if (initial.length) endRef.current?.scrollIntoView({ block: "end" }); }, []);

  const patch = (i: number, p: Partial<Turn>) => setTurns((t) => t.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function ask(question: string) {
    if (question.length < 3 || busy) return;
    const i = turns.length;
    setQ(""); setBusy(true);
    setTurns((t) => [...t, { question, answer: "", sources: [], done: false }]);
    requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" }));
    try {
      let answer = "";
      await streamAnswer("/api/ask", { question, conversationId: current ?? undefined }, (ev) => {
        if (ev.type === "sources") patch(i, { sources: ev.sources });
        else if (ev.type === "searched") patch(i, { searched: ev.query });
        else if (ev.type === "token") { answer += ev.text; patch(i, { answer }); }
        else if (ev.type === "done") { saved(ev.conversationId, question); patch(i, { done: true, refused: ev.refused, messageId: ev.messageId, latencyMs: ev.latencyMs, costUsd: ev.costUsd, verification: ev.verification }); }
        else if (ev.type === "error") patch(i, { error: ev.message, done: true });
        endRef.current?.scrollIntoView({ block: "end" });
      });
    } catch (err) {
      patch(i, { error: err instanceof Error ? err.message : "failed", done: true });
    } finally { setBusy(false); inputRef.current?.focus(); }
  }

  /** The first answer names the chat; later ones move it to the top. */
  function saved(id: string | null, question: string) {
    if (!id) return;
    if (id !== current) { setCurrent(id); window.history.replaceState(null, "", `/ask/${id}`); }
    setList((l) => [{ id, title: l.find((c) => c.id === id)?.title ?? (question.length > 80 ? question.slice(0, 79) + "…" : question), updatedAt: new Date().toISOString() }, ...l.filter((c) => c.id !== id)]);
  }

  async function rate(i: number, value: 1 | -1, comment?: string): Promise<boolean> {
    const t = turns[i]; if (!t.messageId) return false;
    patch(i, { rating: value });
    const res = await fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messageId: t.messageId, value, comment }) }).catch(() => null);
    return !!res?.ok;
  }

  return (
    <>
    <ChatHistory chats={list} current={current} onDeleted={(id) => { setList((l) => l.filter((c) => c.id !== id)); if (id === current) location.href = "/ask"; }} />
    <div className="chat">
      {turns.length === 0 ? (
        <motion.div className="chat-empty" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
          <h1>What do you want to know, {firstName}?</h1>
          {docCount ? <p>Answers cite their sources and only use the {docCount} document{docCount === 1 ? "" : "s"} you can read.</p>
            : <p>There&apos;s nothing to answer from yet. Add a document, or ask a teammate to share one with you.</p>}
          <div className="suggestions">
            {!docCount && <Link className="btn primary" href="/documents">Add a document <ArrowRight size={15} /></Link>}
            {suggest && SUGGESTIONS.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}
          </div>
        </motion.div>
      ) : (
        <div className="turns">
          {turns.map((t, i) => (
            <motion.div className="turn" key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
              <div className="q">{t.question}</div>
              {t.searched && <p className="searched">Searched for: {t.searched}</p>}
              <div className="ans">
                {t.done && t.refused && <div className="refused-note"><CircleHelp size={13} /> Not covered by your documents</div>}
                {t.error ? <p className="err" style={{ margin: 0, display: "flex", gap: 6, alignItems: "center" }}><TriangleAlert size={15} /> {t.error}</p> : <Answer turn={t} />}
                {!t.done && !t.answer && <span className="thinking"><span className="shimmer">Searching your documents…</span></span>}
                {t.done && !t.refused && t.sources.length > 0 && <Sources turn={t} />}
                {t.done && !t.error && (
                  <div className="meta">
                    {t.verification && (
                      <span className={"pill " + (t.verification.ok ? "ok" : "err")}>
                        {t.verification.ok ? <><BadgeCheck size={14} /> Citations verified</> : <><TriangleAlert size={14} /> Citation check failed</>}
                      </span>
                    )}
                    {t.latencyMs != null && <span className="pill"><Clock size={13} /> {(t.latencyMs / 1000).toFixed(2)}s</span>}
                    {t.costUsd != null && t.costUsd > 0 && <span className="pill"><Coins size={13} /> ${t.costUsd.toFixed(4)}</span>}
                    <span className="spacer" />
                    <button disabled={t.rating === 1} onClick={() => rate(i, 1)} aria-label="Helpful" title="Helpful"><ThumbsUp size={14} /></button>
                    <button disabled={t.rating === -1} onClick={() => rate(i, -1)} aria-label="Not helpful" title="Not helpful"><ThumbsDown size={14} /></button>
                  </div>
                )}
                {t.rating === -1 && !initial.includes(t) && <WhyNot reviewed={reviewed} onSend={(c) => rate(i, -1, c)} />}
              </div>
            </motion.div>
          ))}
        </div>
      )}
      <div ref={endRef} />

      <div className="composer-wrap">
        <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(q.trim()); }}>
          <textarea
            ref={inputRef} rows={1} value={q} autoFocus aria-label="Question"
            placeholder="Ask anything about your documents…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(q.trim()); } }}
          />
          <div className="composer-bar">
            <Link href="/documents" className="composer-chip icon-only" title="Upload a document" aria-label="Upload a document"><Plus size={17} /></Link>
            <Link href="/documents" className="composer-chip" title="Documents you can read"><FileText size={14} /> {docCount} document{docCount === 1 ? "" : "s"}</Link>
            <span className="composer-hint">Enter to send · Shift + Enter for a new line</span>
            <button className="send" disabled={busy || q.trim().length < 3} aria-label="Send">
              {busy ? <span className="spin" /> : <ArrowUp size={19} />}
            </button>
          </div>
        </form>
        {reviewed && <p className="composer-note"><Eye size={13} /> Admins in your workspace can read the questions you ask here. <Link href="/settings" className="link">Details</Link></p>}
      </div>
    </div>
    </>
  );
}
