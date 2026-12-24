"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

const INK = "#2b2a28", PAPER = "#fbf9f6", LINE = "#8d877c", MUTE = "#625e57", PANEL = "#ebe7e0", LIME = "#f1fdb8", SKY = "#d5e9fd", ACCENT = "#3b87f5", GOOD = "#1a7440", BAD = "#c2352b";
const ease = [0.22, 1, 0.36, 1] as const;

/** Headline word that cycles through document types. */
export function Rotator({ words, interval = 2200 }: { words: string[]; interval?: number }) {
  const [i, setI] = useState(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setI((x) => (x + 1) % words.length), interval);
    return () => clearInterval(t);
  }, [words.length, interval, reduce]);
  return (
    <span className="rotator" aria-live="polite">
      {/* invisible longest word reserves the width so the line never jumps; drawn by CSS so it isn't in the heading's text */}
      <span className="rotator-sizer" aria-hidden="true" data-word={words.reduce((a, b) => (b.length > a.length ? b : a))} />
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={words[i]} className="rotator-word"
          initial={{ y: "70%", opacity: 0, filter: "blur(4px)" }}
          animate={{ y: "0%", opacity: 1, filter: "blur(0px)" }}
          exit={{ y: "-70%", opacity: 0, filter: "blur(4px)" }}
          transition={{ duration: 0.5, ease }}>
          {words[i]}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function DocGlyph({ x, y, color = INK }: { x: number; y: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y})`} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 1.5h6.5L13 5v9.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z" />
      <path d="M9.5 1.5V5H13M5 9h6M5 12h4" />
    </g>
  );
}

const DOCS = [
  { y: 46, title: "Ops Runbook", sub: "Engineering", ok: true },
  { y: 186, title: "Company Handbook", sub: "All staff", ok: true },
  { y: 326, title: "HR Compensation", sub: "HR only", ok: false },
];

/**
 * Hero illustration: documents flow through the permission check into a cited answer.
 * The restricted document's path stops at a block marker.
 */
export function HeroFlow() {
  const reduce = useReducedMotion();
  const flow = reduce ? {} : { animate: { strokeDashoffset: [0, -32] }, transition: { duration: 1.2, repeat: Infinity, ease: "linear" as const } };
  const float = (d: number) => (reduce ? {} : { animate: { y: [0, -6, 0] }, transition: { duration: 5, delay: d, repeat: Infinity, ease: "easeInOut" as const } });

  return (
    <svg className="hero-art" viewBox="0 0 540 420" fill="none" role="img" aria-label="Documents you can read flow into a cited answer; a restricted document is blocked." style={{ fontFamily: "var(--font-sans)" }}>
      {/* connectors */}
      <path d="M182 81 C 236 81, 232 211, 262 211" stroke={LINE} strokeWidth="1.5" />
      <path d="M182 221 L 262 211" stroke={LINE} strokeWidth="1.5" />
      <path d="M182 361 C 214 361, 222 318, 230 300" stroke={LINE} strokeWidth="1.5" strokeDasharray="3 5" />
      <path d="M338 211 C 356 211, 354 216, 372 216" stroke={LINE} strokeWidth="1.5" />
      <motion.path d="M182 81 C 236 81, 232 211, 262 211" stroke={ACCENT} strokeWidth="1.8" strokeLinecap="round" strokeDasharray="6 10" {...flow} />
      <motion.path d="M182 221 L 262 211" stroke={ACCENT} strokeWidth="1.8" strokeLinecap="round" strokeDasharray="6 10" {...flow} />
      <motion.path d="M338 211 C 356 211, 354 216, 372 216" stroke={ACCENT} strokeWidth="1.8" strokeLinecap="round" strokeDasharray="6 10" {...flow} />

      {/* blocked marker on the restricted path */}
      <motion.g initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 1.1, type: "spring", stiffness: 300, damping: 18 }} style={{ transformOrigin: "234px 292px" }}>
        <circle cx="234" cy="292" r="12" fill={PAPER} stroke={INK} />
        <path d="M229.5 287.5l9 9m0-9-9 9" stroke={BAD} strokeWidth="1.8" strokeLinecap="round" />
      </motion.g>

      {/* source documents */}
      {DOCS.map((d, i) => (
        <motion.g key={d.title} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.12, duration: 0.6, ease }}>
          <g stroke={INK}>
            <rect x="10" y={d.y} width="172" height="70" rx="10" fill={PAPER} />
          </g>
          <rect x="24" y={d.y + 17} width="36" height="36" rx="10" fill={d.ok ? PANEL : PANEL} />
          <DocGlyph x={34} y={d.y + 27} color={d.ok ? INK : "#a49d91"} />
          <text x="68" y={d.y + 32} fontSize="11.5" fontWeight="600" fill={d.ok ? INK : "#a49d91"}>{d.title}</text>
          <text x="68" y={d.y + 50} fontSize="11" fill={MUTE}>{d.sub}</text>
          {d.ok ? (
            <g><circle cx="166" cy={d.y + 14} r="7" fill={LIME} /><path d={`M162.8 ${d.y + 14}l2.2 2.2 4-4`} stroke={GOOD} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></g>
          ) : (
            <g transform={`translate(160 ${d.y + 7})`} stroke="#a49d91" strokeWidth="1.4" fill="none"><rect x="1.5" y="5.5" width="9" height="7" rx="1.5" /><path d="M3.5 5.5V4a2.5 2.5 0 0 1 5 0v1.5" /></g>
          )}
        </motion.g>
      ))}

      {/* hub */}
      {!reduce && [0, 1].map((k) => (
        <motion.circle key={k} cx="300" cy="211" r="38" stroke={ACCENT} strokeWidth="1" fill="none"
          initial={{ opacity: 0.5, scale: 1 }} animate={{ opacity: 0, scale: 1.9 }}
          transition={{ duration: 2.6, delay: k * 1.3, repeat: Infinity, ease: "easeOut" }} style={{ transformOrigin: "300px 211px" }} />
      ))}
      <g stroke={INK}><circle cx="300" cy="211" r="38" fill={LIME} /></g>
      <g transform="translate(284 195)">
        <rect x="0" y="0" width="32" height="32" rx="9" fill={INK} />
        <path d="M8 9.5A2.5 2.5 0 0 1 10.5 7h11A2.5 2.5 0 0 1 24 9.5v8a2.5 2.5 0 0 1-2.5 2.5H15l-4.4 3.4c-.5.4-1.2 0-1.2-.6V20A2.5 2.5 0 0 1 8 17.5v-8Z" fill={PAPER} />
        <path d="m12.4 13.6 2.4 2.4 4.8-4.8" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <text x="300" y="270" textAnchor="middle" fontSize="11" fontWeight="500" fill={MUTE}>Permission check</text>

      {/* answer card */}
      <motion.g initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.7, duration: 0.6, ease }}>
        <g stroke={INK}><rect x="372" y="130" width="160" height="172" rx="10" fill={PAPER} /></g>
        <text x="388" y="156" fontSize="11" fontWeight="600" fill={MUTE}>Answer</text>
        <AnswerLines />
      </motion.g>

      {/* floating chips */}
      <motion.g {...float(0)}>
        <g stroke={INK}><rect x="372" y="56" width="160" height="30" rx="8" fill={PAPER} /></g>
        <circle cx="389" cy="71" r="4" fill={GOOD} />
        <text x="400" y="75" fontSize="11.5" fontWeight="500" fill={INK}>2 readable · 1 blocked</text>
      </motion.g>
      <motion.g {...float(1.6)}>
        <g stroke={INK}><rect x="388" y="330" width="128" height="30" rx="8" fill={PAPER} /></g>
        <path d="M403 345l2.4 2.4 4.6-4.8" stroke={GOOD} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <text x="416" y="349" fontSize="11.5" fontWeight="500" fill={INK}>Citations verified</text>
      </motion.g>
    </svg>
  );
}

/** Skeleton answer that "streams" in on a loop, with citation chips. */
function AnswerLines() {
  const reduce = useReducedMotion();
  const [k, setK] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setK((x) => x + 1), 5200);
    return () => clearInterval(t);
  }, [reduce]);
  const bars: [number, number, number | null][] = [[176, 112, null], [194, 92, 1], [212, 120, null], [230, 64, 2]];
  return (
    <g key={k}>
      {bars.map(([y, w, cite], i) => (
        <g key={i}>
          <motion.rect x="388" y={y - 6} width={w} height="8" rx="4" fill="#d3cdc2" style={{ originX: 0 }}
            initial={{ scaleX: reduce ? 1 : 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.9 + i * 0.35, duration: 0.5, ease }} />
          {cite && (
            <motion.g initial={{ opacity: reduce ? 1 : 0, scale: reduce ? 1 : 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 1.3 + i * 0.35, type: "spring", stiffness: 400, damping: 20 }} style={{ transformOrigin: `${394 + w}px ${y - 2}px` }}>
              <rect x={392 + w} y={y - 9} width="16" height="14" rx="4" fill={LIME} stroke={INK} />
              <text x={400 + w} y={y + 1.5} textAnchor="middle" fontSize="9.5" fontWeight="700" fill={INK} fontFamily="var(--font-mono)">{cite}</text>
            </motion.g>
          )}
        </g>
      ))}
      <motion.g initial={{ opacity: reduce ? 1 : 0, y: reduce ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 2.6, duration: 0.4 }}>
        <line x1="388" y1="250" x2="516" y2="250" stroke={LINE} />
        <rect x="384" y="260" width="64" height="22" rx="5" fill={PANEL} />
        <text x="391" y="275" fontSize="10" fill={INK}><tspan fontWeight="700" fontFamily="var(--font-mono)">1</tspan> Runbook</text>
        <rect x="452" y="260" width="72" height="22" rx="5" fill={PANEL} />
        <text x="459" y="275" fontSize="10" fill={INK}><tspan fontWeight="700" fontFamily="var(--font-mono)">2</tspan> Handbook</text>
      </motion.g>
    </g>
  );
}

const Glyph = ({ y, ok }: { y: number; ok: boolean }) => (
  <g><rect x="236" y={y} width="22" height="22" rx="5" fill={ok ? LIME : "#fde4e1"} stroke={INK} />
    <path d={ok ? `M242 ${y + 11.5}l3.5 3.5 7-7.5` : `M243 ${y + 7}l8 8m0-8-8 8`} stroke={INK} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></g>
);

/** The same question, asked by two people: one gets the answer, the other doesn't. */
export function TwoAnswers() {
  return (
    <svg viewBox="0 0 280 214" fill="none" role="img" aria-label="Asked about salary bands, Carol in HR gets a cited answer and Bob in Engineering gets I don't know." style={{ width: "100%", height: "auto", fontFamily: "var(--font-sans)" }}>
      <rect x="40" y="1" width="200" height="34" rx="9" fill={SKY} stroke={INK} />
      <text x="140" y="22.5" textAnchor="middle" fontSize="12.5" fontWeight="500" fill={INK}>Senior Engineer salary band?</text>
      <path d="M140 35v34M140 127v16" stroke={INK} />
      {([["Carol · HR", 69, true, "$142,000 to $175,000"], ["Bob · Engineering", 143, false, "I don't know"]] as const).map(([who, y, ok, text]) => (
        <g key={who}>
          <rect x="10" y={y} width="260" height="58" rx="10" fill={PAPER} stroke={INK} />
          <text x="26" y={y + 23} fontSize="11.5" fill={MUTE}>{who}</text>
          <text x="26" y={y + 43} fontSize="13.5" fontWeight="600" fill={INK}>{text}</text>
          <Glyph y={y + 18} ok={ok} />
        </g>
      ))}
    </svg>
  );
}
