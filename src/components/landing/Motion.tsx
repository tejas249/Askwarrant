"use client";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, BadgeCheck, CircleHelp, FileText, Lock } from "@/components/icons";
import { Logo } from "@/components/Logo";

const ease = [0.22, 1, 0.36, 1] as const;

/** Fades its children into view once. Deliberately subtle. */
export function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div className={className}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.6, delay, ease }}>
      {children}
    </motion.div>
  );
}

/** `trying`: the "try it" page itself, where the main button is the next step instead. */
export function LandingNav({ signedIn, trying }: { signedIn: boolean; trying?: { canSignUp: boolean } }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on(); window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={"lp-nav" + (scrolled ? " scrolled" : "")}>
      <div className="container">
        <Link href="/" aria-label="Askwarrant home" className="brand"><Logo /></Link>
        <nav className="links">
          <a href="/#product">Product</a>
          <a href="/#features">Features</a>
          <a href="/#platform">Platform</a>
          <a href="/#faq">FAQ</a>
          <Link href="/guides">Guides</Link>
        </nav>
        <div className="cta">
          {signedIn ? <Link href="/ask" className="btn primary">Open app</Link> : (<>
            <Link href="/login" className={trying && !trying.canSignUp ? "btn" : "btn ghost"}>Sign in</Link>
            {!trying ? <Link href="/try" className="btn primary">Try it</Link>
              : trying.canSignUp && <Link href="/signup" className="btn primary">Create an account</Link>}
          </>)}
        </div>
      </div>
    </header>
  );
}

/* ── Typing helper: runs a looping script while the element is on screen ── */
function useLoop(steps: number[], active: boolean) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setStep((s) => (s + 1) % steps.length), steps[step]);
    return () => clearTimeout(t);
  }, [step, active, steps]);
  return step;
}

function useTyped(text: string, run: boolean, speed = 28) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!run) { setN(0); return; }
    if (n >= text.length) return;
    const t = setTimeout(() => setN((x) => x + 1), speed);
    return () => clearTimeout(t);
  }, [n, run, text, speed]);
  return text.slice(0, n);
}

const Q = "When is the weekly maintenance window?";
const HERO_STEPS = [700, 1600, 1100, 5200, 900];

/** Hero product window: question is typed, sent, then a cited answer streams in. */
export function HeroDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-100px" });
  const reduce = useReducedMotion();
  const step = useLoop(HERO_STEPS, inView && !reduce);
  const s = reduce ? 3 : step;  // 0 idle · 1 typing · 2 thinking · 3 answer · 4 fade
  const typed = useTyped(Q, s === 1, 32);

  return (
    <div className="window" ref={ref}>
      <aside className="window-side">
        <div className="h">Readable by you</div>
        <div className="it on"><FileText size={14} /> Ops Runbook</div>
        <div className="it"><FileText size={14} /> Engineering Handbook</div>
        <div className="it"><FileText size={14} /> Company Handbook</div>
        <div className="h">Not shared with you</div>
        <div className="it off"><FileText size={14} /> HR Compensation <Lock size={12} className="r" /></div>
        <div className="it off"><FileText size={14} /> Board Notes <Lock size={12} className="r" /></div>
      </aside>
      <div className="window-main">
        <AnimatePresence>
          {s >= 2 && s <= 3 && (
            <motion.div key="q" className="mini-q" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>{Q}</motion.div>
          )}
          {s === 2 && (
            <motion.div key="t" className="thinking" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><span className="shimmer">Searching 3 readable documents…</span></motion.div>
          )}
          {s === 3 && (
            <motion.div key="a" className="mini-a" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4, ease }}>
              Planned maintenance happens on <b>Tuesdays, 06:00–08:00 UTC</b> and is announced 72 hours ahead on the status page<span className="cite">1</span>. Production deploys are also frozen on Fridays after 14:00 UTC<span className="cite">2</span>.
              <motion.div className="mini-src" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>
                <span><b>1</b> Ops Runbook › Planned maintenance</span>
                <span><b>2</b> Engineering Handbook › Deploying</span>
              </motion.div>
              <motion.div className="mini-ok" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }}><BadgeCheck size={14} /> Citations verified</motion.div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="mini-input">
          <span style={{ color: s === 1 ? "var(--ink)" : undefined }}>{s === 1 ? <>{typed}<span className="caret" /></> : "Ask anything about your documents…"}</span>
          <span className="s"><ArrowUp size={15} /></span>
        </div>
      </div>
    </div>
  );
}

/** Same library, two people: rows lock and unlock as the viewer switches. */
export function AccessDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const reduce = useReducedMotion();
  const step = useLoop([2600, 2600], inView && !reduce);
  const carol = step === 1;
  const rows: [string, boolean, string][] = [
    ["Company Handbook", true, "All staff"],
    ["Engineering Handbook", !carol, "Engineering"],
    ["Ops Runbook", !carol, "Engineering"],
    ["HR Compensation", carol, "HR"],
  ];
  return (
    <div className="float tight" ref={ref}>
      <div className="user-switch"><span className={!carol ? "on" : ""}>Bob · Engineering</span><span className={carol ? "on" : ""}>Carol · HR</span></div>
      {rows.map(([title, ok, group]) => (
        <div key={title} className={"doc-row" + (ok ? "" : " locked")}>
          {ok ? <FileText size={15} /> : <Lock size={15} />} {title}
          <motion.span key={String(ok)} className={"st " + (ok ? "yes" : "no")} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25 }}>
            {ok ? "Can read" : `${group} only`}
          </motion.span>
        </div>
      ))}
    </div>
  );
}

export function RefuseDemo() {
  return (
    <div className="float" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="mini-q">What is the salary band for a Senior Engineer?</div>
      <div>
        <div className="refused-note"><CircleHelp size={13} /> Not covered by your documents</div>
        <div className="mini-a" style={{ color: "var(--mute)" }}>I don&apos;t know. None of the documents you can read cover salary bands, so I won&apos;t guess.</div>
      </div>
      <div style={{ fontSize: 12, color: "var(--faint)", borderTop: "1px solid var(--line)", paddingTop: 12 }}>Refused before any model call</div>
    </div>
  );
}

const EVALS: [string, number, number][] = [
  ["recall_at_5", 1.0, 0.9], ["answer_correctness", 0.98, 0.85], ["idk_accuracy", 1.0, 0.85], ["citation_validity", 1.0, 0.9],
];
export function EvalDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true });
  return (
    <div className="float tight" ref={ref}>
      <table className="evals">
        <thead><tr><th>metric</th><th></th><th>score</th><th>min</th></tr></thead>
        <tbody>
          {EVALS.map(([k, v, min], i) => (
            <tr key={k}>
              <td>{k}</td>
              <td><div className="bar"><motion.i initial={{ width: 0 }} animate={{ width: inView ? `${v * 100}%` : 0 }} transition={{ duration: 0.9, delay: i * 0.12, ease }} /></div></td>
              <td className="pass">{v.toFixed(2)}</td><td style={{ color: "var(--faint)" }}>{min.toFixed(2)}</td>
            </tr>
          ))}
          <tr><td>permission_leaks</td><td /><td className="pass">0</td><td style={{ color: "var(--faint)" }}>0</td></tr>
        </tbody>
      </table>
    </div>
  );
}
