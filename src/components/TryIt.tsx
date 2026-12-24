"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUp, BadgeCheck, CircleHelp, FileText, Lock, TriangleAlert } from "@/components/icons";
import { DEMO_PEOPLE, DEMO_QUESTIONS, demoCanRead, EVERYONE, type DemoPerson } from "@/content/demo";
import { AnswerMarkdown } from "./AnswerMarkdown";
import { streamAnswer } from "./askStream";
import { Answer, Sources, type Turn } from "./Chat";
import css from "./TryIt.module.css";

interface Doc { title: string; group: string; text: string }
interface DemoTurn extends Turn { as: DemoPerson; basic?: boolean }
interface Reading { title: string; sub: string; text: string }
const personOf = (key: DemoPerson) => DEMO_PEOPLE.find((p) => p.key === key)!;

/** The app on a made-up company's documents, for visitors without an account. */
export function TryIt({ docs, canSignUp }: { docs: Doc[]; canSignUp: boolean }) {
  const [as, setAs] = useState<DemoPerson>("bob");
  const [turns, setTurns] = useState<DemoTurn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const me = personOf(as);
  const last = turns.at(-1);

  const patch = (i: number, p: Partial<DemoTurn>) => setTurns((t) => t.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function ask(question: string, person = as) {
    if (question.length < 3 || busy) return;
    const i = turns.length;
    const toEnd = (behavior?: ScrollBehavior) => endRef.current?.scrollIntoView({ block: "end", behavior });
    setAs(person); setQ(""); setBusy(true);
    setTurns((t) => [...t, { question, as: person, answer: "", sources: [], done: false }]);
    requestAnimationFrame(() => toEnd("smooth"));
    try {
      let answer = "";
      await streamAnswer("/api/try", { question, as: person }, (ev) => {
        if (ev.type === "basic") patch(i, { basic: true });
        else if (ev.type === "sources") patch(i, { sources: ev.sources });
        else if (ev.type === "token") { answer += ev.text; patch(i, { answer }); }
        else if (ev.type === "done") patch(i, { done: true, refused: ev.refused, verification: ev.verification });
        else if (ev.type === "error") patch(i, { error: ev.message, done: true });
      });
    } catch (e) {
      patch(i, { error: e instanceof Error ? e.message : "Something went wrong.", done: true });
    } finally { setBusy(false); requestAnimationFrame(() => toEnd("smooth")); }
  }

  const open = useCallback((chunkId: string) => {
    const s = turns.flatMap((t) => t.sources).find((x) => x.chunkId === chunkId);
    if (s) setReading({ title: s.docTitle, sub: s.heading ?? "Cited passage", text: s.content ?? "" });
  }, [turns]);

  return (
    <div className={css.page}>
      <aside className={css.side}>
        <fieldset className={css.people} disabled={busy}>
          <legend>Ask as</legend>
          {DEMO_PEOPLE.map((p) => (
            <label key={p.key} className={as === p.key ? css.on : ""}>
              <input type="radio" name="as" checked={as === p.key} onChange={() => setAs(p.key)} />
              <span className="avatar" aria-hidden="true">{p.name[0]}</span>
              <span><b>{p.name}</b><small>{p.team}</small></span>
            </label>
          ))}
        </fieldset>
        <h2 id="try-docs">What {me.name} can read</h2>
        <ul className={css.docs} aria-labelledby="try-docs">
          {docs.map((d) => (
            <li key={d.title}>
              {demoCanRead(as, d)
                ? <button type="button" onClick={() => setReading({ title: d.title, sub: d.group === EVERYONE ? "Shared with everyone" : `Shared with ${d.group}`, text: d.text })}><FileText size={15} /> {d.title}</button>
                : <span className={css.locked}><Lock size={15} /> {d.title}<small>{d.group} only</small></span>}
            </li>
          ))}
        </ul>
      </aside>

      <section className={css.main} aria-label="Ask a question">
        {!last ? (
          <div className={css.empty}>
            <h1>Ask a question. Then ask it as someone else.</h1>
            <p>These documents belong to a made-up company. You&apos;re {me.name} from {me.team}, so answers only use what {me.name} can read.</p>
            <div className="suggestions">{DEMO_QUESTIONS.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}</div>
          </div>
        ) : (
          <div className="turns">
            {turns.map((t, i) => (
              <div className="turn" key={i}>
                <div className={css.asked}>{personOf(t.as).name} · {personOf(t.as).team}</div>
                <div className="q">{t.question}</div>
                <div className="ans" aria-live={i === turns.length - 1 ? "polite" : undefined} aria-busy={!t.done}>
                  {t.done && t.refused && <div className="refused-note"><CircleHelp size={13} /> Not in anything {personOf(t.as).name} can read</div>}
                  {t.error ? <p className={`err ${css.error}`}><TriangleAlert size={15} /> {t.error}</p> : <Answer turn={t} onOpen={open} />}
                  {!t.done && !t.answer && <span className="thinking"><span className="shimmer">Searching what {personOf(t.as).name} can read…</span></span>}
                  {t.done && !t.refused && t.sources.length > 0 && <Sources turn={t} onOpen={open} />}
                  {t.done && t.verification?.ok && <div className="meta"><span className="pill ok"><BadgeCheck size={14} /> Citations verified</span></div>}
                  {t.done && t.basic && !t.refused && <p className={css.basic}>The demo is busy today, so this answer quotes the documents directly instead of using an AI model.</p>}
                </div>
              </div>
            ))}
            {last.done && !last.error && (
              <div className={css.again}>
                <span>Ask the same question as</span>
                {DEMO_PEOPLE.filter((p) => p.key !== last.as).map((p) => (
                  <button key={p.key} className="small" disabled={busy} onClick={() => ask(last.question, p.key)}>{p.name} · {p.team}</button>
                ))}
              </div>
            )}
          </div>
        )}
        <div ref={endRef} className={css.end} />

        <div className="composer-wrap">
          <form className="composer" onSubmit={(e) => { e.preventDefault(); void ask(q.trim()); }}>
            <textarea rows={1} value={q} maxLength={300} aria-label="Question" placeholder={`Ask as ${me.name}…`}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(q.trim()); } }} />
            <div className="composer-bar">
              <span className={css.hint}>Sample documents. Questions here aren&apos;t saved. <Link className="link" href="/privacy">Privacy</Link></span>
              <button className="send" disabled={busy || q.trim().length < 3} aria-label="Send">{busy ? <span className="spin" /> : <ArrowUp size={19} />}</button>
            </div>
          </form>
          {canSignUp && last?.done && <p className="composer-note">Want this for your own documents? <Link className="link" href="/signup">Create an account <ArrowRight size={12} /></Link></p>}
        </div>
      </section>

      {reading && <Reader r={reading} onClose={() => setReading(null)} />}
    </div>
  );
}

function Reader({ r, onClose }: { r: Reading; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={css.reader} aria-labelledby="reader-title" onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className={css.sheet}>
        <header><div><h2 id="reader-title">{r.title}</h2><small>{r.sub}</small></div>
          <button type="button" className="small" onClick={() => ref.current?.close()}>Close</button></header>
        {/* The file's own top heading repeats the title above. */}
        <AnswerMarkdown text={r.text.replace(/^# .*\n+/, "")} sources={[]} />
      </div>
    </dialog>
  );
}
