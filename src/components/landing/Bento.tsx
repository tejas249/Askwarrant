"use client";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useId, useRef } from "react";

const INK = "#111111", LINE = "#e4e4e2", MUTE = "#8a8a8a", PANEL = "#f5f5f4", ACCENT = "#5b45f5", SOFT = "#ece9ff", GOOD = "#16a34a", BAD = "#dc2626";
const ease = [0.22, 1, 0.36, 1] as const;
const FONT = { fontFamily: "var(--font-sans)" };

/** Starts animations once the illustration scrolls into view. */
function useStart() {
  const ref = useRef<SVGSVGElement>(null);
  const seen = useInView(ref, { once: true, margin: "-60px" });
  const reduce = useReducedMotion();
  return { ref, on: seen || !!reduce, reduce: !!reduce };
}

function Shadow({ id }: { id: string }) {
  return (
    <filter id={id} x="-30%" y="-30%" width="160%" height="180%">
      <feDropShadow dx="0" dy="4" stdDeviation="6" floodColor="#1a1a2e" floodOpacity=".08" />
      <feDropShadow dx="0" dy="0" stdDeviation=".4" floodColor="#000" floodOpacity=".1" />
    </filter>
  );
}

/* ── 1. Hybrid search: query splits into semantic + keyword, fused into a ranked list ── */
function HybridArt() {
  const { ref, on, reduce } = useStart(); const id = useId().replace(/:/g, "");
  const draw = (d: number) => ({ initial: { pathLength: 0 }, animate: on ? { pathLength: 1 } : {}, transition: { delay: d, duration: 0.8, ease } });
  const dots = [[262, 46], [282, 62], [300, 40], [318, 70], [276, 84], [336, 50], [306, 88], [292, 66]];
  return (
    <svg ref={ref} viewBox="0 0 600 220" fill="none" style={FONT} aria-hidden="true">
      <defs><Shadow id={`s${id}`} /></defs>
      {/* query */}
      <g filter={`url(#s${id})`}><rect x="16" y="90" width="176" height="40" rx="20" fill="#fff" /></g>
      <circle cx="40" cy="110" r="6" stroke={INK} strokeWidth="1.6" /><path d="M44.5 114.5 48 118" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
      <text x="58" y="114.5" fontSize="12.5" fill={INK}>maintenance window</text>
      {/* branches */}
      <motion.path d="M192 110 C 218 110, 218 66, 244 66" stroke={INK} strokeWidth="1.4" {...draw(0.1)} />
      <motion.path d="M192 110 C 218 110, 218 158, 244 158" stroke={INK} strokeWidth="1.4" {...draw(0.1)} />
      {/* semantic */}
      <g filter={`url(#s${id})`}><rect x="244" y="22" width="112" height="86" rx="14" fill="#fff" /></g>
      <text x="256" y="102" fontSize="10" fill={MUTE}>Semantic</text>
      {dots.map(([x, y], i) => (
        <motion.circle key={i} cx={x} cy={y} r={i === 2 || i === 7 ? 4.5 : 3} fill={i === 2 || i === 7 ? ACCENT : "#d6d6d4"}
          initial={{ scale: 0 }} animate={on ? { scale: 1 } : {}} transition={{ delay: 0.5 + i * 0.05, type: "spring", stiffness: 400, damping: 18 }} style={{ transformOrigin: `${x}px ${y}px` }} />
      ))}
      {!reduce && on && <motion.circle cx="296" cy="54" r="22" stroke={ACCENT} strokeDasharray="3 4" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0], rotate: 180 }} transition={{ duration: 3.2, repeat: Infinity, ease: "linear" }} style={{ transformOrigin: "296px 54px" }} />}
      {/* keyword */}
      <g filter={`url(#s${id})`}><rect x="244" y="114" width="112" height="86" rx="14" fill="#fff" /></g>
      {[132, 148, 164].map((y, i) => <rect key={y} x="256" y={y - 4} width={[84, 70, 78][i]} height="6" rx="3" fill="#ececea" />)}
      <motion.rect x="276" y="144" height="8" rx="3" fill={SOFT} initial={{ width: 0 }} animate={on ? { width: 40 } : {}} transition={{ delay: 0.9, duration: 0.5 }} />
      <text x="256" y="194" fontSize="10" fill={MUTE}>Keyword</text>
      {/* fuse */}
      <motion.path d="M356 66 C 384 66, 384 110, 408 110" stroke={INK} strokeWidth="1.4" {...draw(1)} />
      <motion.path d="M356 158 C 384 158, 384 110, 408 110" stroke={INK} strokeWidth="1.4" {...draw(1)} />
      <g filter={`url(#s${id})`}><circle cx="424" cy="110" r="16" fill={INK} /></g>
      <text x="424" y="113.5" textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff" fontFamily="var(--font-mono)">RRF</text>
      <motion.path d="M440 110 L 458 110" stroke={INK} strokeWidth="1.4" {...draw(1.6)} />
      {/* ranked list */}
      <g filter={`url(#s${id})`}><rect x="458" y="44" width="128" height="132" rx="14" fill="#fff" /></g>
      {[0, 1, 2].map((i) => (
        <motion.g key={i} initial={{ opacity: 0, x: 8 }} animate={on ? { opacity: 1, x: 0 } : {}} transition={{ delay: 1.8 + i * 0.15, duration: 0.4 }}>
          <text x="470" y={72 + i * 38} fontSize="10" fontWeight="700" fill={i === 0 ? ACCENT : MUTE} fontFamily="var(--font-mono)">{i + 1}</text>
          <rect x="484" y={64 + i * 38} width={[70, 58, 46][i]} height="7" rx="3.5" fill="#e6e6e4" />
          <motion.rect x="484" y={76 + i * 38} height="4" rx="2" fill={i === 0 ? ACCENT : "#c9c9c7"} initial={{ width: 0 }} animate={on ? { width: [88, 62, 40][i] } : {}} transition={{ delay: 2 + i * 0.15, duration: 0.6, ease }} />
        </motion.g>
      ))}
    </svg>
  );
}

/* ── 2. Verified citations: a passage is highlighted and linked to its [1] ── */
function CiteArt() {
  const { ref, on } = useStart(); const id = useId().replace(/:/g, "");
  return (
    <svg ref={ref} viewBox="0 0 280 200" fill="none" style={FONT} aria-hidden="true">
      <defs><Shadow id={`s${id}`} /></defs>
      <g filter={`url(#s${id})`}><rect x="22" y="18" width="128" height="164" rx="12" fill="#fff" /></g>
      <rect x="36" y="34" width="60" height="8" rx="4" fill={INK} />
      {[58, 72, 86, 100, 114, 128, 142, 156].map((y, i) => <rect key={y} x="36" y={y} width={[96, 88, 100, 76, 92, 84, 98, 60][i]} height="5" rx="2.5" fill="#ececea" />)}
      <motion.rect x="33" y="96" height="13" rx="4" fill={SOFT} stroke={ACCENT} strokeOpacity=".35" initial={{ width: 0 }} animate={on ? { width: 82 } : {}} transition={{ delay: 0.3, duration: 0.6, ease }} />
      <motion.path d="M116 102 C 160 102, 170 70, 196 70" stroke={ACCENT} strokeWidth="1.5" strokeDasharray="4 4" initial={{ pathLength: 0 }} animate={on ? { pathLength: 1 } : {}} transition={{ delay: 0.8, duration: 0.7 }} />
      <motion.g initial={{ opacity: 0, y: 6 }} animate={on ? { opacity: 1, y: 0 } : {}} transition={{ delay: 1.2, duration: 0.5, ease }}>
        <g filter={`url(#s${id})`}><rect x="170" y="42" width="96" height="64" rx="12" fill="#fff" /></g>
        <rect x="182" y="56" width="58" height="5" rx="2.5" fill="#e3e3e1" />
        <rect x="182" y="68" width="40" height="5" rx="2.5" fill="#e3e3e1" />
        <rect x="226" y="64" width="16" height="13" rx="4" fill={SOFT} />
        <text x="234" y="74" textAnchor="middle" fontSize="9" fontWeight="700" fill={ACCENT} fontFamily="var(--font-mono)">1</text>
        <circle cx="190" cy="92" r="5" fill="#ecfdf3" /><path d="M187.7 92l1.6 1.6 2.9-3" stroke={GOOD} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <text x="199" y="95" fontSize="9" fontWeight="500" fill={GOOD}>Verified</text>
      </motion.g>
    </svg>
  );
}

/* ── 3. Uploads: PDF and Markdown become chunks ── */
function UploadArt() {
  const { ref, on, reduce } = useStart(); const id = useId().replace(/:/g, "");
  const file = (x: number, y: number, label: string, color: string, rot: number) => (
    <g transform={`rotate(${rot} ${x + 36} ${y + 44})`}>
      <g filter={`url(#s${id})`}><path d={`M${x} ${y + 8}a8 8 0 0 1 8-8h40l16 16v64a8 8 0 0 1-8 8H${x + 8}a8 8 0 0 1-8-8Z`} fill="#fff" /></g>
      <path d={`M${x + 48} ${y}v12a4 4 0 0 0 4 4h12`} stroke="#e0e0de" />
      {[34, 44, 54].map((d) => <rect key={d} x={x + 12} y={y + d} width={d === 54 ? 30 : 46} height="4" rx="2" fill="#ececea" />)}
      <rect x={x + 10} y={y + 64} width="30" height="14" rx="4" fill={color} />
      <text x={x + 25} y={y + 74} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#fff" fontFamily="var(--font-mono)">{label}</text>
    </g>
  );
  return (
    <svg ref={ref} viewBox="0 0 280 200" fill="none" style={FONT} aria-hidden="true">
      <defs><Shadow id={`s${id}`} /></defs>
      {file(34, 46, "PDF", "#e5484d", -8)}
      {file(82, 34, "MD", INK, 6)}
      <motion.g animate={on && !reduce ? { x: [0, 6, 0] } : {}} transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}>
        <path d="M176 100h22m-7-7 7 7-7 7" stroke={ACCENT} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </motion.g>
      {[0, 1, 2, 3].map((i) => (
        <motion.g key={i} initial={{ opacity: 0, x: -10 }} animate={on ? { opacity: 1, x: 0 } : {}} transition={{ delay: 0.4 + i * 0.15, duration: 0.4, ease }}>
          <g filter={`url(#s${id})`}><rect x="210" y={52 + i * 26} width="56" height="20" rx="6" fill="#fff" /></g>
          <rect x="218" y={59 + i * 26} width={[28, 36, 22, 32][i]} height="5" rx="2.5" fill={i === 1 ? SOFT : "#e9e9e7"} />
        </motion.g>
      ))}
      <text x="238" y="170" textAnchor="middle" fontSize="10" fill={MUTE}>chunks</text>
    </svg>
  );
}

/* ── 4. Model fallback: a rate-limited provider hands over to the next ── */
function FallbackArt() {
  const { ref, on, reduce } = useStart(); const id = useId().replace(/:/g, "");
  const nodes = [{ x: 46, name: "Groq", st: "429" }, { x: 140, name: "Gemini", st: "ok" }, { x: 234, name: "Offline", st: "idle" }];
  return (
    <svg ref={ref} viewBox="0 0 280 200" fill="none" style={FONT} aria-hidden="true">
      <defs><Shadow id={`s${id}`} /></defs>
      <path d="M72 100H114M166 100H208" stroke={LINE} strokeWidth="1.5" strokeDasharray="3 4" />
      {on && !reduce && (
        <motion.circle r="4" cy="100" fill={ACCENT} initial={{ cx: 72, opacity: 0 }} animate={{ cx: [72, 114], opacity: [0, 1, 1, 0] }} transition={{ duration: 1.4, repeat: Infinity, repeatDelay: 0.8, ease: "easeInOut" }} />
      )}
      {nodes.map((n, i) => (
        <motion.g key={n.name} initial={{ opacity: 0, y: 8 }} animate={on ? { opacity: 1, y: 0 } : {}} transition={{ delay: i * 0.12, duration: 0.5, ease }}>
          {n.st === "ok" && !reduce && on && (
            <motion.circle cx={n.x} cy="100" r="26" stroke={ACCENT} fill="none" animate={{ scale: [1, 1.5], opacity: [0.5, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }} style={{ transformOrigin: `${n.x}px 100px` }} />
          )}
          <g filter={`url(#s${id})`}><circle cx={n.x} cy="100" r="26" fill={n.st === "ok" ? INK : "#fff"} /></g>
          <path d={`M${n.x - 8} ${100 - 4}h16M${n.x - 8} 100h16M${n.x - 8} ${100 + 4}h10`} stroke={n.st === "ok" ? "#fff" : n.st === "idle" ? "#c4c4c2" : INK} strokeWidth="1.6" strokeLinecap="round" />
          <text x={n.x} y="148" textAnchor="middle" fontSize="11" fontWeight="600" fill={n.st === "idle" ? MUTE : INK}>{n.name}</text>
          {n.st === "429" && <g><rect x={n.x + 8} y="66" width="30" height="16" rx="8" fill="#fef2f2" /><text x={n.x + 23} y="77.5" textAnchor="middle" fontSize="9" fontWeight="700" fill={BAD} fontFamily="var(--font-mono)">429</text></g>}
          {n.st === "ok" && <g><circle cx={n.x + 20} cy="76" r="8" fill="#ecfdf3" stroke="#fff" strokeWidth="2" /><path d={`M${n.x + 16.5} 76l2.4 2.4 4.2-4.4`} stroke={GOOD} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></g>}
        </motion.g>
      ))}
    </svg>
  );
}

/* ── 5. Cost & latency sparkline ── */
function MetricsArt() {
  const { ref, on } = useStart(); const id = useId().replace(/:/g, "");
  const d = "M20 138 C 44 130, 52 108, 76 112 S 112 136, 132 118 S 168 76, 190 88 S 232 70, 260 54";
  return (
    <svg ref={ref} viewBox="0 0 280 200" fill="none" style={FONT} aria-hidden="true">
      <defs>
        <Shadow id={`s${id}`} />
        <linearGradient id={`a${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={ACCENT} stopOpacity=".16" /><stop offset="1" stopColor={ACCENT} stopOpacity="0" /></linearGradient>
      </defs>
      {[60, 98, 136].map((y) => <line key={y} x1="20" x2="260" y1={y} y2={y} stroke="#ececea" strokeDasharray="2 4" />)}
      <motion.path d={`${d} L 260 160 L 20 160 Z`} fill={`url(#a${id})`} initial={{ opacity: 0 }} animate={on ? { opacity: 1 } : {}} transition={{ delay: 0.9, duration: 0.6 }} />
      <motion.path d={d} stroke={ACCENT} strokeWidth="2" strokeLinecap="round" initial={{ pathLength: 0 }} animate={on ? { pathLength: 1 } : {}} transition={{ duration: 1.3, ease }} />
      <motion.g initial={{ scale: 0 }} animate={on ? { scale: 1 } : {}} transition={{ delay: 1.3, type: "spring", stiffness: 400, damping: 16 }} style={{ transformOrigin: "260px 54px" }}>
        <circle cx="260" cy="54" r="7" fill={SOFT} /><circle cx="260" cy="54" r="3.5" fill={ACCENT} />
      </motion.g>
      <motion.g initial={{ opacity: 0, y: 6 }} animate={on ? { opacity: 1, y: 0 } : {}} transition={{ delay: 1.1, duration: 0.4 }}>
        <g filter={`url(#s${id})`}><rect x="22" y="22" width="132" height="26" rx="13" fill="#fff" /></g>
        {[["tokens", 34], ["cost", 78], ["ms", 114]].map(([t, x]) => <text key={t as string} x={x as number} y="39" fontSize="10.5" fontWeight="500" fill={t === "cost" ? ACCENT : MUTE} fontFamily="var(--font-mono)">{t}</text>)}
      </motion.g>
      <text x="20" y="182" fontSize="10" fill={MUTE}>per request</text>
    </svg>
  );
}

/* ── 6. Postgres + pgvector ── */
function PostgresArt() {
  const { ref, on, reduce } = useStart(); const id = useId().replace(/:/g, "");
  const tables = ["documents", "doc_acl", "chunks"];
  return (
    <svg ref={ref} viewBox="0 0 420 200" fill="none" style={FONT} aria-hidden="true">
      <defs>
        <Shadow id={`s${id}`} />
        <linearGradient id={`c${id}`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#f3f3f1" /><stop offset=".5" stopColor="#fff" /><stop offset="1" stopColor="#ebebe9" /></linearGradient>
      </defs>
      <g filter={`url(#s${id})`}>
        <path d="M60 52v96c0 12 30 22 66 22s66-10 66-22V52" fill={`url(#c${id})`} />
        <ellipse cx="126" cy="52" rx="66" ry="22" fill="#fff" />
      </g>
      <ellipse cx="126" cy="52" rx="65.5" ry="21.5" stroke="#000" strokeOpacity=".07" />
      <path d="M60 84c0 12 30 22 66 22s66-10 66-22M60 116c0 12 30 22 66 22s66-10 66-22" stroke="#000" strokeOpacity=".07" />
      {/* vector points on the top face, lighting up in turn */}
      {[0, 60, 120, 180, 240, 300].map((a, i) => {
        const r = (a * Math.PI) / 180, cx = 126 + Math.cos(r) * 40, cy = 52 + Math.sin(r) * 11;
        return (
          <motion.circle key={a} cx={cx} cy={cy} r="3" fill={ACCENT}
            initial={{ opacity: 0.25 }} animate={on && !reduce ? { opacity: [0.25, 1, 0.25] } : { opacity: 0.6 }}
            transition={{ duration: 2.4, delay: i * 0.4, repeat: Infinity, ease: "easeInOut" }} />
        );
      })}
      <circle cx="126" cy="52" r="4" fill={INK} />
      <text x="126" y="108" textAnchor="middle" fontSize="11" fontWeight="600" fill={INK} fontFamily="var(--font-mono)">pgvector</text>
      {tables.map((t, i) => (
        <motion.g key={t} initial={{ opacity: 0, x: -10 }} animate={on ? { opacity: 1, x: 0 } : {}} transition={{ delay: 0.3 + i * 0.15, duration: 0.5, ease }}>
          <path d={`M192 ${80 + i * 34 - 10} C 220 ${80 + i * 34 - 10}, 220 ${60 + i * 40}, 246 ${60 + i * 40}`} stroke={LINE} strokeWidth="1.4" />
          <g filter={`url(#s${id})`}><rect x="246" y={44 + i * 40} width="150" height="32" rx="10" fill="#fff" /></g>
          <rect x="258" y={54 + i * 40} width="12" height="12" rx="3" fill={i === 1 ? SOFT : PANEL} stroke={i === 1 ? ACCENT : "#d4d4d2"} strokeOpacity=".6" />
          <path d={`M258 ${60 + i * 40}h12M264 ${54 + i * 40}v12`} stroke={i === 1 ? ACCENT : "#c4c4c2"} strokeOpacity=".6" />
          <text x="280" y={64 + i * 40} fontSize="11.5" fontWeight="500" fill={INK} fontFamily="var(--font-mono)">{t}</text>
        </motion.g>
      ))}
    </svg>
  );
}

/* ── 7. Feedback: thumbs on each answer roll up to the admin view ── */
function FeedbackArt() {
  const { ref, on, reduce } = useStart(); const id = useId().replace(/:/g, "");
  return (
    <svg ref={ref} viewBox="0 0 420 200" fill="none" style={FONT} aria-hidden="true">
      <defs><Shadow id={`s${id}`} /></defs>
      <g filter={`url(#s${id})`}><rect x="24" y="40" width="200" height="120" rx="16" fill="#fff" /></g>
      {[64, 80, 96].map((y, i) => <rect key={y} x="42" y={y} width={[150, 134, 96][i]} height="6" rx="3" fill="#ececea" />)}
      <line x1="42" x2="206" y1="120" y2="120" stroke="#f0f0ee" />
      <motion.g animate={on && !reduce ? { scale: [1, 1, 1.25, 1] } : {}} transition={{ duration: 2.4, repeat: Infinity, times: [0, 0.55, 0.65, 0.8] }} style={{ transformOrigin: "56px 140px" }}>
        <circle cx="56" cy="140" r="13" fill={SOFT} />
        <path d="M51 144v-6m0 0 3-5c1.4 0 2 .8 2 2v2h3.6c.8 0 1.4.8 1.2 1.6l-1 4.4c-.2.6-.7 1-1.3 1H51" stroke={ACCENT} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      </motion.g>
      <circle cx="88" cy="140" r="13" fill={PANEL} />
      <path d="M93 136v6m0 0-3 5c-1.4 0-2-.8-2-2v-2h-3.6c-.8 0-1.4-.8-1.2-1.6l1-4.4c.2-.6.7-1 1.3-1H93" stroke={MUTE} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      {on && !reduce && (
        <motion.g initial={{ opacity: 0 }} animate={{ x: [0, 190], y: [0, -40], opacity: [0, 1, 1, 0] }} transition={{ duration: 1.2, delay: 1.5, repeat: Infinity, repeatDelay: 1.2, ease: "easeInOut" }}>
          <rect x="64" y="128" width="26" height="16" rx="8" fill={ACCENT} />
          <text x="77" y="139.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#fff" fontFamily="var(--font-mono)">+1</text>
        </motion.g>
      )}
      <g filter={`url(#s${id})`}><rect x="256" y="40" width="140" height="120" rx="16" fill="#fff" /></g>
      <text x="272" y="64" fontSize="10.5" fontWeight="600" fill={MUTE}>Admin · feedback</text>
      {[0, 1, 2, 3, 4].map((i) => (
        <motion.rect key={i} x={274 + i * 22} width="14" rx="4" fill={i === 4 ? ACCENT : "#e3e3e1"}
          initial={{ height: 0, y: 144 }} animate={on ? { height: [30, 44, 26, 52, 64][i], y: 144 - [30, 44, 26, 52, 64][i] } : {}}
          transition={{ delay: 0.3 + i * 0.1, duration: 0.6, ease }} />
      ))}
    </svg>
  );
}

const CARDS: { span: string; title: string; body: string; Art: () => React.ReactElement }[] = [
  { span: "b-4", title: "Hybrid search", body: "Meaning-based and exact-term search run together and are fused, so names, codes and numbers aren't missed.", Art: HybridArt },
  { span: "b-2", title: "Verified citations", body: "Every [n] is checked against the passage it points to.", Art: CiteArt },
  { span: "b-2", title: "PDF and Markdown", body: "Parsed, split by heading and indexed on upload. Same title, new version.", Art: UploadArt },
  { span: "b-2", title: "Model fallback", body: "If one provider is rate-limited, the next one answers.", Art: FallbackArt },
  { span: "b-2", title: "Cost and latency", body: "Tokens, cost and time are recorded for every request.", Art: MetricsArt },
  { span: "b-3", title: "Runs on Postgres", body: "pgvector on your own database, or an embedded Postgres for local use.", Art: PostgresArt },
  { span: "b-3", title: "Feedback built in", body: "Thumbs up or down on any answer, rolled up for admins.", Art: FeedbackArt },
];

export function BentoGrid() {
  return (
    <div className="bento">
      {CARDS.map(({ span, title, body, Art }, i) => (
        <motion.article key={title} className={`bento-card ${span}`}
          initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.6, delay: (i % 3) * 0.08, ease }}>
          <div className="bento-art"><Art /></div>
          <div className="bento-copy"><h3>{title}</h3><p>{body}</p></div>
        </motion.article>
      ))}
    </div>
  );
}
