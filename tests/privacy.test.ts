import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { readSession, signSession } from "../src/lib/auth";
import { allows, describeService, isLocalUrl, summarize } from "../src/lib/ai-policy";
import { answerServices, buildChain, getLlm, resetCooldowns, serviceFor } from "../src/lib/llm";
import { askOnce } from "../src/lib/ask";
import { ingestDocument } from "../src/lib/ingest";
import { embedderFor } from "../src/lib/embed";
import { chunkMarkdown } from "../src/lib/chunk";
import { tracingTo } from "../src/lib/trace";
import { accessLog, deleteHistory, exportUserData, getPrivacy, historyCount, joinChunks, logAccess, purgeExpired, updatePrivacy } from "../src/lib/privacy";
import { updateMember } from "../src/lib/team";
import { seededDb } from "./helpers";

const KEYS = ["GROQ_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "CEREBRAS_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "LLM_PROVIDER", "LLM_CHAIN",
  "OLLAMA_MODEL", "OLLAMA_BASE_URL", "GROQ_BASE_URL", "LLM_MOCK_FALLBACK", "NO_TRAINING_PROVIDERS", "LOCAL_AI_HOSTS", "EMBED_PROVIDER", "LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY", "LANGFUSE_HOST"];
beforeEach(() => { for (const k of KEYS) vi.stubEnv(k, undefined); resetCooldowns(); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("which AI may see a workspace's text", () => {
  const ids = (p: "any" | "no_training" | "local") => answerServices(p).map((s) => s.id);

  it("filters providers by policy, and never falls back to one that's ruled out", () => {
    vi.stubEnv("GROQ_API_KEY", "k"); vi.stubEnv("GEMINI_API_KEY", "k");
    expect(ids("any")).toEqual(["groq", "groq_fast", "gemini", "gemini_lite"]);
    expect(ids("no_training")).toEqual(["groq", "groq_fast"]);
    expect(ids("local")).toEqual(["mock"]);
  });

  it("uses the built-in answerer when nothing is allowed, even with the mock fallback off", () => {
    vi.stubEnv("GEMINI_API_KEY", "k"); vi.stubEnv("LLM_MOCK_FALLBACK", "0");
    expect(buildChain("no_training").name).toBe("mock-extractive");
    vi.stubEnv("LLM_PROVIDER", "gemini");
    expect(getLlm("no_training").name).toBe("mock-extractive");
    expect(getLlm("any").name).toContain("gemini");
  });

  it("lets the operator vouch for a paid plan", () => {
    vi.stubEnv("GEMINI_API_KEY", "k"); vi.stubEnv("NO_TRAINING_PROVIDERS", "gemini");
    expect(ids("no_training")).toEqual(["gemini", "gemini_lite"]);
  });

  it("only counts an address as local when it really is", () => {
    for (const u of ["http://localhost:11434/v1", "http://127.0.0.1:1", "http://[::1]:1"]) expect(isLocalUrl(u), u).toBe(true);
    for (const u of ["https://localhost.evil.com", "https://127.0.0.1.evil.com", "http://10.0.0.5:11434", "nonsense"]) expect(isLocalUrl(u), u).toBe(false);
    vi.stubEnv("LOCAL_AI_HOSTS", "ollama");
    expect(isLocalUrl("http://ollama:11434/v1")).toBe(true);
  });

  it("doesn't treat a redirected or cloud-forwarded provider as trusted", () => {
    vi.stubEnv("OLLAMA_MODEL", "llama3.1:8b");
    expect(serviceFor("ollama").local).toBe(true);
    vi.stubEnv("OLLAMA_MODEL", "gpt-oss:120b-cloud");
    expect(allows("local", serviceFor("ollama"))).toBe(false);
    vi.stubEnv("GROQ_BASE_URL", "https://proxy.example/v1");
    expect(allows("no_training", serviceFor("groq"))).toBe(false);
  });

  it("says plainly who may train on the data", () => {
    vi.stubEnv("GROQ_API_KEY", "k");
    expect(summarize(answerServices("any"))).toBe("Answers in this workspace are written by Groq. It doesn't train on your data.");
    vi.stubEnv("GEMINI_API_KEY", "k");
    expect(summarize(answerServices("any"))).toContain("Google Gemini may use the text");
    expect(summarize([describeService("x", "https://a.example", "")])).toContain("can't confirm");
  });

  it("keeps traces off outside servers unless any service is allowed", () => {
    vi.stubEnv("LANGFUSE_PUBLIC_KEY", "a"); vi.stubEnv("LANGFUSE_SECRET_KEY", "b");
    expect(tracingTo("any")).not.toBeNull();
    expect(tracingTo("no_training")).toBeNull();
    vi.stubEnv("LANGFUSE_HOST", "http://localhost:3001");
    expect(tracingTo("local")).not.toBeNull();
  });
});

describe("with a workspace", () => {
  let db: Db, seed: SeedResult;
  beforeEach(async () => { ({ db, seed } = await seededDb()); });
  afterEach(() => db.close());
  const u = (n: string) => seed.users[n];
  const Q = "When is the weekly maintenance window?";

  it("makes no network call at all under the local setting", async () => {
    await updatePrivacy(db, u("alice"), "password", { aiPolicy: "local" });
    for (const k of ["GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY"]) vi.stubEnv(k, "k");
    const f = vi.fn(async () => new Response("no", { status: 500 }));
    vi.stubGlobal("fetch", f);
    const r = await askOnce(db, u("bob"), Q);
    expect(r.refused).toBe(false);
    await expect(ingestDocument(db, { orgId: seed.orgId, actor: u("bob"), title: "x", type: "text", markdown: "Some text here." })).resolves.toMatchObject({ status: "created" });
    expect(f).not.toHaveBeenCalled();
  });

  it("indexes with the outside service only where the workspace allows it", async () => {
    vi.stubEnv("GEMINI_API_KEY", "k"); vi.stubEnv("EMBED_PROVIDER", "gemini");
    expect(embedderFor("any").id).toBe("gemini:gemini-embedding-2");
    expect(embedderFor("no_training").id).toBe("local");
    vi.stubEnv("NO_TRAINING_PROVIDERS", "gemini");
    expect(embedderFor("no_training").id).toBe("gemini:gemini-embedding-2");
    expect(embedderFor("local").id).toBe("local");
  });

  it("deletes only questions past the limit, and only where a limit is set", async () => {
    await askOnce(db, u("bob"), Q); await askOnce(db, u("bob"), Q);
    await db.query("UPDATE messages SET created_at = now() - interval '40 days' WHERE id = (SELECT id FROM messages LIMIT 1)");
    expect(await purgeExpired(db)).toBe(0);
    await updatePrivacy(db, u("alice"), "password", { historyDays: 90 });
    expect(await historyCount(db, u("bob").id)).toBe(2);
    await updatePrivacy(db, u("alice"), "password", { historyDays: 30 });
    expect(await historyCount(db, u("bob").id)).toBe(1);
  });

  it("deletes one person's history and nobody else's", async () => {
    await askOnce(db, u("bob"), Q); await askOnce(db, u("alice"), Q);
    expect(await deleteHistory(db, u("bob").id)).toBe(1);
    expect(await historyCount(db, u("alice").id)).toBe(1);
  });

  it("exports a person's own data and no one else's", async () => {
    const markdown = "# Notes\n\nThe office cat is called Biscuit.";
    await ingestDocument(db, { orgId: seed.orgId, actor: u("bob"), title: "bobs-notes", type: "markdown", markdown });
    await askOnce(db, u("bob"), Q); await askOnce(db, u("carol"), "What is the salary band for a senior engineer?");
    const out = await exportUserData(db, u("bob"));
    expect(out.profile).toMatchObject({ email: "bob@acme.example" });
    expect(out.documents.find((d: any) => d.title === "bobs-notes").text).toContain("Biscuit");
    expect(out.questions.map((q: any) => q.question)).toEqual([Q]);
    const text = JSON.stringify(out);
    expect(text).not.toContain("$142,000");
    expect(text).not.toMatch(/scrypt|password_hash/);
  });

  it("rejoins passages without repeating their overlap", () => {
    const paras = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} says thing ${i}. It goes on for a while so that passages must split.`);
    const chunks = chunkMarkdown(`# T\n\n${paras.join("\n\n")}`, { maxChars: 300, overlapChars: 120 });
    expect(chunks.length).toBeGreaterThan(2);
    expect(joinChunks(chunks)).toBe(`## T\n\n${paras.join("\n\n")}`);
  });

  it("logs answers and opened passages for the owner only, without the owner's own reads", async () => {
    const doc = (await ingestDocument(db, { orgId: seed.orgId, actor: u("carol"), title: "zebra-policy", type: "text",
      markdown: "The zebra enclosure opens at 7:15 every morning.", groupIds: [seed.groups["All Staff"]] })).docId;
    const ask = (who: string) => askOnce(db, u(who), "When does the zebra enclosure open?");
    expect((await ask("bob")).refused).toBe(false);
    await ask("bob"); await ask("carol");
    await logAccess(db, u("bob"), [doc], "opened");
    const log = (await accessLog(db, u("carol"), doc))!;
    expect(log.entries.map((e) => [e.who?.split(" ")[0], e.how]).sort()).toEqual([["Bob", "answer"], ["Bob", "opened"]]);
    expect(log.people).toBe(1);
    expect(await accessLog(db, u("alice"), doc)).toBeNull();
    expect(await accessLog(db, u("bob"), doc)).toBeNull();
  });

  it("question review never reaches back before it was turned on", async () => {
    await updatePrivacy(db, u("alice"), "password", { questionReview: true });
    const first = (await getPrivacy(db, seed.orgId)).reviewSince!;
    expect(Date.parse(first)).toBeGreaterThan(Date.now() - 60_000);
    await updatePrivacy(db, u("alice"), "password", { questionReview: false });
    expect((await getPrivacy(db, seed.orgId)).reviewSince).toBeNull();
  });

  it("blocks admins' password sessions once Google/Microsoft is required", async () => {
    const pw = signSession(u("alice").id, "password"), sso = signSession(u("alice").id, "sso");
    await expect(updatePrivacy(db, u("alice"), "password", { adminsRequireSso: true })).rejects.toThrow(/yourself first/);
    await updatePrivacy(db, u("alice"), "sso", { adminsRequireSso: true });
    expect(await readSession(db, pw)).toEqual({ blocked: "sso_required" });
    expect(await readSession(db, sso)).toMatchObject({ via: "sso" });
    expect(await readSession(db, signSession(u("bob").id, "password"))).toMatchObject({ via: "password" });
    await db.query("UPDATE users SET email_verified=false WHERE id=$1", [u("bob").id]);
    await expect(updateMember(db, u("alice"), u("bob").id, { role: "admin" })).rejects.toThrow(/password/);
  });

  it("won't require it while another admin would be locked out", async () => {
    await updateMember(db, u("alice"), u("bob").id, { role: "admin" });
    await db.query("UPDATE users SET email_verified=false WHERE id=$1", [u("bob").id]);
    await expect(updatePrivacy(db, u("alice"), "sso", { adminsRequireSso: true })).rejects.toThrow(/locked out/);
  });
});
