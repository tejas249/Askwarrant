import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { applySchema } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { ask, type AskEvent, type AskOpts } from "../src/lib/ask";
import { deleteConversation, getConversation, joinFollowUp, listConversations, recentTurns, renameConversation, standaloneQuestion } from "../src/lib/conversations";
import { ingestDocument } from "../src/lib/ingest";
import { deleteHistory, purgeExpired } from "../src/lib/privacy";
import type { Llm } from "../src/lib/llm";
import { seededDb } from "./helpers";

let db: Db, seed: SeedResult;
beforeAll(async () => { process.env.LLM_PROVIDER = "mock"; ({ db, seed } = await seededDb()); });
afterAll(() => db.close());

const run = async (who: string, q: string, conversation: AskOpts["conversation"]) => {
  const evs: AskEvent[] = [];
  for await (const e of ask(db, seed.users[who], q, { conversation })) evs.push(e);
  return { evs, done: evs.find((e) => e.type === "done") as AskEvent & { type: "done" } };
};
const says = (text: string): Llm => ({ name: "fake", async *stream() { yield { type: "text", text }; yield { type: "usage", inputTokens: 5, outputTokens: 2 }; } });

describe("saved chats", () => {
  it("saves a chat, continues it, and finds the subject of a follow-up", async () => {
    const first = await run("bob", "How much is the home office stipend?", "new");
    const id = first.done.conversationId!;
    const past = (await recentTurns(db, seed.users.bob, id))!;
    expect(past).toHaveLength(1);
    const next = await run("bob", "and who approves it?", { id, past });
    expect(next.done.conversationId).toBe(id);
    expect(next.evs.find((e) => e.type === "searched")).toMatchObject({ query: expect.stringContaining("stipend") });
    const chat = (await getConversation(db, seed.users.bob, id))!;
    expect(chat.turns.map((t) => t.question)).toEqual(["How much is the home office stipend?", "and who approves it?"]);
    expect(chat.turns[0].sources.every((s) => !s.gone)).toBe(true);
  });

  it("is private to the person who asked, admins included", async () => {
    const { done } = await run("bob", "When are production deploys frozen?", "new");
    const id = done.conversationId!;
    for (const who of ["alice", "carol"]) {
      expect(await getConversation(db, seed.users[who], id)).toBeNull();
      expect(await recentTurns(db, seed.users[who], id)).toBeNull();
      expect((await listConversations(db, seed.users[who])).some((c) => c.id === id)).toBe(false);
      await expect(renameConversation(db, seed.users[who], id, "x")).rejects.toMatchObject({ status: 404 });
      await expect(deleteConversation(db, seed.users[who], id)).rejects.toMatchObject({ status: 404 });
    }
    // Even passed straight in, someone else's chat id saves nothing to it.
    expect((await run("carol", "When are production deploys frozen?", { id, past: [] })).done.conversationId).toBeNull();
    expect((await getConversation(db, seed.users.bob, id))!.turns).toHaveLength(1);
  });

  it("marks a source whose passage has since been replaced", async () => {
    const up = (text: string) => ingestDocument(db, { orgId: seed.orgId, actor: seed.users.bob, title: "yak", type: "markdown", markdown: `# Yak\n\n${text}` });
    await up("The yak budget is 400 dollars.");
    const { done } = await run("bob", "What is the yak budget?", "new");
    await up("The yak budget is 500 dollars.");
    const s = (await getConversation(db, seed.users.bob, done.conversationId!))!.turns[0].sources;
    expect(s.filter((x) => x.docTitle === "yak")).toMatchObject([{ gone: true }]);
  });

  it("goes when it's deleted, when history is, and when its questions expire", async () => {
    const a = (await run("dave", "How much is the home office stipend?", "new")).done.conversationId!;
    await deleteConversation(db, seed.users.dave, a);
    expect((await db.query("SELECT 1 FROM messages WHERE user_id=$1", [seed.users.dave.id])).rows).toHaveLength(0);
    await run("dave", "How much is the home office stipend?", "new");
    expect(await deleteHistory(db, seed.users.dave.id)).toBe(1);
    expect(await listConversations(db, seed.users.dave)).toEqual([]);
    const old = (await run("dave", "How much is the home office stipend?", "new")).done.conversationId!;
    await db.query("UPDATE orgs SET history_days=30 WHERE id=$1", [seed.orgId]);
    await db.query("UPDATE messages SET created_at=now()-interval '40 days' WHERE conversation_id=$1", [old]);
    await db.query("UPDATE conversations SET updated_at=now()-interval '40 days' WHERE id=$1", [old]);
    await purgeExpired(db);
    expect(await getConversation(db, seed.users.dave, old)).toBeNull();
  });
});

describe("rewriting follow-ups", () => {
  const past = [{ question: "How much parental leave do we get?", answer: "16 weeks [1]." }];
  it("uses the model's rewrite, and falls back when it isn't a usable question", async () => {
    expect((await standaloneQuestion(says('"How much parental leave do contractors get?"'), "what about contractors?", past)).question).toBe("How much parental leave do contractors get?");
    for (const bad of ["", "x".repeat(600), "I don't know based on the documents you have access to."])
      expect((await standaloneQuestion(says(bad), "what about contractors?", past)).question).toContain("parental leave");
    const broken: Llm = { name: "b", async *stream() { throw new Error("down"); } };
    expect((await standaloneQuestion(broken, "what about contractors?", past)).question).toContain("parental leave");
  });
  it("leaves the first question, and a clear change of subject, alone", async () => {
    expect((await standaloneQuestion(says("nope"), "Who?", [])).question).toBe("Who?");
    expect(joinFollowUp("When are production deploys frozen?", past[0].question)).toBe("When are production deploys frozen?");
  });
});

it("applies the schema once per version", async () => {
  expect(await applySchema(db)).toBe(true);
  expect(await applySchema(db)).toBe(false);
});
