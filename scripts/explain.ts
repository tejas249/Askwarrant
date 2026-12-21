import "./env";
export {};
/**
 * Explain one answer end to end: what the user could read, what retrieval ranked and why, whether the
 * support gate passed, what the model saw, what it said, and what the verifier thought.
 *   npm run explain -- --as=bob "When is the weekly maintenance window?"
 *   npm run explain -- --as=bob --expect="Tuesdays" "When is the weekly maintenance window?"
 */
const argv = process.argv.slice(2);
const flag = (n: string) => argv.find((a) => a.startsWith(`--${n}=`))?.split("=").slice(1).join("=");
const question = argv.filter((a) => !a.startsWith("--")).join(" ");
const who = flag("as") ?? "bob", expect = flag("expect"), K = Number(flag("k") ?? 6);
if (flag("llm")) process.env.LLM_PROVIDER = flag("llm");
if (!question) { console.error('usage: npm run explain -- --as=bob [--expect="text"] "question"'); process.exit(2); }

const { createMemoryDb } = await import("../src/lib/db");
const { seedFromFixtures } = await import("../src/lib/seed");
const { retrieve, readableDocIds } = await import("../src/lib/retrieve");
const { ask, supportScore, MIN_COVERAGE, buildUserPrompt, SYSTEM_PROMPT } = await import("../src/lib/ask");
const { contentTerms } = await import("../src/lib/text");

const db = await createMemoryDb();
const seed = await seedFromFixtures(db);
const user = seed.users[who];
if (!user) { console.error(`unknown user ${who}; try ${Object.keys(seed.users).join(", ")}`); process.exit(2); }
const h = (s: string) => console.log(`\n── ${s} ${"─".repeat(Math.max(0, 70 - s.length))}`);
const clip = (s: string, n = 110) => s.replace(/\s+/g, " ").slice(0, n) + (s.length > n ? "…" : "");

h(`question as ${who}`); console.log(question);
const readable = new Set(await readableDocIds(db, user.orgId, user.id));
h("1. permissions"); console.log("readable:", Object.entries(seed.docs).filter(([, id]) => readable.has(id)).map(([t]) => t).join(", "));
console.log("hidden:  ", Object.entries(seed.docs).filter(([, id]) => !readable.has(id)).map(([t]) => t).join(", ") || "-");

h("2. retrieval (RRF of vector rank + lexical rank)");
const hits = await retrieve(db, { orgId: user.orgId, userId: user.id, query: question, k: K });
hits.forEach((x, i) => console.log(`${String(i + 1).padStart(2)}. rrf=${x.score.toFixed(4)} cos=${x.similarity.toFixed(3)} vec#${x.vecRank ?? "-"} lex#${x.lexRank ?? "-"}  ${x.docTitle} › ${x.heading ?? ""}\n      ${clip(x.content)}`));
if (expect) {
  const at = hits.findIndex((x) => x.content.toLowerCase().includes(expect.toLowerCase()));
  console.log(at >= 0 ? `\n✓ expected text "${expect}" is in retrieved chunk #${at + 1}` : `\n✗ expected text "${expect}" is NOT in the top ${K}: this is a retrieval problem`);
}

h("3. support gate");
const s = supportScore(question, hits);
console.log("question terms:", [...new Set(contentTerms(question))].join(", "));
console.log(`best-chunk coverage ${s.coverage.toFixed(2)} (needs ≥ ${MIN_COVERAGE}); entities missing from sources: ${s.missingEntities.join(", ") || "none"}`);

h("4. answer");
const sources = hits.map((x, i) => ({ n: i + 1, chunkId: x.chunkId, docId: x.docId, docTitle: x.docTitle, heading: x.heading, content: x.content }));
let answer = "", done: any;
for await (const ev of ask(db, user, question, { k: K })) { if (ev.type === "token") answer += ev.text; if (ev.type === "done") done = ev; }
console.log(answer.trim());
console.log(`\nmodel: ${(await db.query<{ model: string }>("SELECT model FROM messages WHERE id=$1", [done.messageId])).rows[0].model}   refused: ${done.refused}   verification: ${JSON.stringify(done.verification)}`);
if (expect) console.log(answer.toLowerCase().includes(expect.toLowerCase()) ? `✓ answer contains "${expect}"` : `✗ answer does not contain "${expect}"${hits.some((x) => x.content.toLowerCase().includes(expect.toLowerCase())) ? ": retrieval found it, so this is a generation/selection problem" : ""}`);
if (flag("prompt")) { h("5. exact prompt"); console.log(SYSTEM_PROMPT + "\n\n" + buildUserPrompt(question, sources)); }
await db.close();
