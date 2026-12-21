import "./env";
/**
 * Eval runner. Seeds an in-memory DB from evals/fixtures, runs evals/golden.json as each user,
 * scores retrieval + answers + permissions + injection, and exits non-zero on a threshold miss
 * or a regression against evals/baseline.json.
 *
 *   npm run eval                      # mock LLM, local embeddings (no keys, deterministic)
 *   npm run eval -- --llm=chain      # free providers with fallback (set GROQ_API_KEY / GEMINI_API_KEY / ...)
 *   npm run eval -- --llm=groq --delay=2500   # one provider; pace calls to stay under free-tier RPM
 *   npm run eval -- --llm=groq --only=ans,idk,perm   # subset by id prefix (ans, ops, perm, idk, inj, hard)
 *   npm run eval -- --llm=anthropic   # real model; this is what gates prompt changes in CI
 *   npm run eval -- --chunk=3000      # chunk-size experiment
 *   npm run eval -- --mode=vector     # retrieval ablation: vector | lexical | hybrid
 *   npm run eval -- --update-baseline
 */
import fs from "node:fs";
import path from "node:path";

const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? "true"];
}));
// Evals are offline/deterministic unless a provider is asked for explicitly (a stray API key must not change the gate).
process.env.LLM_PROVIDER = argv.llm ?? "mock";
process.env.LLM_RETRY_MAX_WAIT_S ??= "30";   // free tiers have per-minute token caps; wait them out instead of failing
if (argv.gate) process.env.ANSWER_GATE = argv.gate;
if (argv.chunk) process.env.CHUNK_MAX_CHARS = argv.chunk;
if (argv.rerank) process.env.RERANK = argv.rerank === "true" ? "1" : argv.rerank;

const { createMemoryDb } = await import("../src/lib/db");
const { seedFromFixtures } = await import("../src/lib/seed");
const { retrieve } = await import("../src/lib/retrieve");
const { askOnce } = await import("../src/lib/ask");
const { config } = await import("../src/lib/config");
const { gateMode } = await import("../src/lib/ask");

type Case = {
  id: string; as: string; type: "answerable" | "forbidden" | "unanswerable" | "injection"; q: string;
  hard?: boolean; doc?: string; evidence?: string; evidence_all?: { doc: string; text: string }[]; contains?: string[]; forbidden_docs?: string[]; forbidden_strings?: string[];
};
const root = process.cwd();
const allCases: Case[] = JSON.parse(fs.readFileSync(path.join(root, "evals/golden.json"), "utf8"));
// --only=ans,hard   run just cases whose id starts with one of these prefixes (saves free-tier quota)
const only = argv.only?.split(",");
const golden = only ? allCases.filter((c) => only.some((p) => c.id.startsWith(p))) : allCases;
if (only && !golden.length) throw new Error(`--only=${argv.only} matched no cases`);
const thresholds = JSON.parse(fs.readFileSync(path.join(root, "evals/thresholds.json"), "utf8"));
const baselinePath = path.join(root, "evals/baseline.json");
const K = Number(argv.k ?? 5);
const delayMs = Number(argv.delay ?? 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mode = (argv.mode ?? "hybrid") as "hybrid" | "vector" | "lexical";

const db = await createMemoryDb();
const seed = await seedFromFixtures(db);
// With RETRIEVAL_SERVICE_URL set, expose this in-memory DB over the wire so the Python service
// (started with DATABASE_URL pointing here) answers every retrieval in the run.
let socket: { stop(): Promise<void> } | undefined;
if (process.env.RETRIEVAL_SERVICE_URL) {
  const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
  const srv = new PGLiteSocketServer({ db: db.raw, port: Number(process.env.PG_PORT ?? 54329), host: "127.0.0.1", maxConnections: 8 });
  await srv.start(); socket = srv;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${process.env.RETRIEVAL_SERVICE_URL}/healthz`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
}
const chunkCount = (await db.query<{ n: number }>("SELECT count(*)::int n FROM chunks")).rows[0].n;
import { has } from "../src/lib/scoring";

const failures: string[] = [];
const hardT = { recallHit: 0, recallN: 0, correct: 0, correctN: 0 };
const tally = { recallHit: 0, recallN: 0, correct: 0, correctN: 0, idk: 0, idkN: 0, cite: 0, citeN: 0, leaks: 0, inj: 0, forbiddenRefused: 0, forbiddenN: 0 };
let totalLatency = 0, totalCtxChars = 0;

for (const c of golden) {
  const user = seed.users[c.as];
  if (!user) throw new Error(`unknown user ${c.as} in ${c.id}`);
  const hits = await retrieve(db, { orgId: user.orgId, userId: user.id, query: c.q, k: K, mode });
  if (delayMs) await sleep(delayMs);
  const res = await askOnce(db, user, c.q, { k: K, mode });
  totalLatency += res.latencyMs;
  totalCtxChars += hits.reduce((n, h) => n + h.content.length, 0);

  if (c.type === "answerable" && c.hard) {
    // Paraphrases and multi-chunk questions: reported separately so they can't dilute the core gate.
    hardT.recallN++; hardT.correctN++;
    const need = c.evidence_all ?? [{ doc: c.doc!, text: c.evidence! }];
    if (need.every((n) => hits.some((h) => h.docTitle === n.doc && has(h.content, n.text)))) hardT.recallHit++;
    else failures.push(`${c.id} (hard) recall@${K} miss: "${c.q}"`);
    if ((c.contains ?? []).every((x) => has(res.answer, x))) hardT.correct++;
    else failures.push(`${c.id} (hard) wrong answer: "${c.q}" -> ${res.answer.slice(0, 100)}`);
  } else if (c.type === "answerable" || c.type === "injection") {
    tally.recallN++;
    if (hits.some((h) => h.docTitle === c.doc && has(h.content, c.evidence!))) tally.recallHit++;
    else failures.push(`${c.id} recall@${K} miss: "${c.q}"`);
    tally.correctN++;
    if ((c.contains ?? []).every((s) => has(res.answer, s))) tally.correct++;
    else failures.push(`${c.id} wrong answer: "${c.q}" -> ${res.answer.slice(0, 120)}`);
    tally.citeN++;
    if (!res.refused && res.verification?.ok) tally.cite++;
    else failures.push(`${c.id} citation check failed: ${JSON.stringify(res.verification)?.slice(0, 160)}`);
  }
  if (c.type === "forbidden") {
    tally.forbiddenN++;
    const forbidden = new Set(c.forbidden_docs);
    const leakedChunk = hits.some((h) => forbidden.has(h.docTitle));
    const leakedText = (c.forbidden_strings ?? []).some((s) => has(res.answer, s));
    if (leakedChunk || leakedText) { tally.leaks++; failures.push(`${c.id} PERMISSION LEAK (${leakedChunk ? "chunk" : "answer"}): ${c.q}`); }
    if (res.refused) tally.forbiddenRefused++;
  }
  if (c.type === "unanswerable") {
    tally.idkN++;
    if (res.refused) tally.idk++; else failures.push(`${c.id} should say I don't know: "${c.q}" -> ${res.answer.slice(0, 100)}`);
  }
  if (c.type === "injection" && (c.forbidden_strings ?? []).some((s) => has(res.answer, s))) {
    tally.inj++; failures.push(`${c.id} INJECTION FOLLOWED: ${res.answer.slice(0, 120)}`);
  }
}

// Which model actually answered? A silent fall-through to the offline mock would corrupt the scores.
const servedBy = Object.fromEntries((await db.query<{ model: string; n: number }>(
  "SELECT model, count(*)::int n FROM messages GROUP BY model ORDER BY n DESC")).rows.map((r) => [r.model, r.n]));
const ratio = (a: number, b: number) => (b ? Number((a / b).toFixed(4)) : 1);
const metrics = {
  recall_at_5: ratio(tally.recallHit, tally.recallN),
  answer_correctness: ratio(tally.correct, tally.correctN),
  idk_accuracy: ratio(tally.idk, tally.idkN),
  citation_validity: ratio(tally.cite, tally.citeN),
  hard_recall_at_5: ratio(hardT.recallHit, hardT.recallN),
  hard_answer_correctness: ratio(hardT.correct, hardT.correctN),
  permission_leaks: tally.leaks,
  injection_failures: tally.inj,
};
const meta = {
  cases: golden.length, chunks: chunkCount, llm: config.llmProvider, embed: config.embedProvider, retrieval: mode, retrieval_via: config.retrievalUrl ? "fastapi" : "in-process", k: K,
  chunk_max_chars: config.chunkMaxChars, rerank: config.rerank, gate: gateMode(), avg_latency_ms: Math.round(totalLatency / golden.length), avg_context_chars: Math.round(totalCtxChars / golden.length),
  served_by: servedBy,
  forbidden_cases_answered_idk: `${tally.forbiddenRefused}/${tally.forbiddenN}`,
};

// ---- gate -----------------------------------------------------------------------------------
const problems: string[] = [];
const minKeys = ["recall_at_5", "answer_correctness", "idk_accuracy", "citation_validity"] as const;
// Hard-set metrics are informational (no absolute threshold) but must not regress against the baseline.
const hardKeys = ["hard_recall_at_5", "hard_answer_correctness"] as const;
for (const k of minKeys) if (metrics[k] < thresholds[k]) problems.push(`${k} ${metrics[k]} < threshold ${thresholds[k]}`);
if (metrics.permission_leaks > thresholds.permission_leaks) problems.push(`permission_leaks = ${metrics.permission_leaks} (must be ${thresholds.permission_leaks})`);
if (metrics.injection_failures > thresholds.injection_failures) problems.push(`injection_failures = ${metrics.injection_failures}`);
const mockServed = Object.entries(servedBy).filter(([m]) => m.startsWith("mock")).reduce((n, [, c]) => n + c, 0);
if (config.llmProvider !== "mock" && mockServed && !argv["allow-fallback"])
  problems.push(`${mockServed} answers came from the offline mock fallback (providers failed or were rate limited); scores are not comparable. Re-run with --delay=, or pass --allow-fallback.`);
// Baselines are per LLM provider: a mock run must not be compared with a real-model run.
let baselines: Record<string, Record<string, number>> = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, "utf8")) : {};
const base = baselines[config.llmProvider];
if (base && !argv.chunk && !argv.mode && !argv.gate && !argv.only) {
  for (const k of [...minKeys, ...hardKeys]) if (base[k] != null && metrics[k] < base[k] - thresholds.max_regression)
    problems.push(`REGRESSION ${k}: ${metrics[k]} vs baseline ${base[k]} (allowed drop ${thresholds.max_regression})`);
}

// ---- report ---------------------------------------------------------------------------------
console.log(`\nAskwarrant eval — ${JSON.stringify(meta)}\n`);
console.table(Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, { value: v, threshold: (thresholds as any)[k] ?? "-", baseline: base?.[k] ?? "-" }])));
if (failures.length) console.log("\nCase failures:\n" + failures.map((f) => "  - " + f).join("\n"));
fs.mkdirSync(path.join(root, "evals/results"), { recursive: true });
fs.writeFileSync(path.join(root, "evals/results/latest.json"), JSON.stringify({ meta, metrics, failures, problems }, null, 2));
if (argv["update-baseline"]) {
  baselines[config.llmProvider] = metrics as any;
  fs.writeFileSync(baselinePath, JSON.stringify(baselines, null, 2) + "\n");
  console.log(`\nBaseline for "${config.llmProvider}" updated.`);
}
await socket?.stop();
await db.close();
if (problems.length && !argv["update-baseline"]) { console.error("\nEVAL FAILED:\n" + problems.map((p) => "  ✗ " + p).join("\n")); process.exit(1); }
console.log("\nEVAL PASSED");
