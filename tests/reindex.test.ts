import { afterEach, expect, it, vi } from "vitest";
import { retrieve } from "../src/lib/retrieve";
import { reindex } from "../src/lib/reindex";
import { localEmbed } from "../src/lib/embed";
import { seededDb } from "./helpers";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("never compares vectors from different embedders, and re-indexing brings passages back", async () => {
  const { db, seed } = await seededDb();
  const search = (mode?: "vector") => retrieve(db, { orgId: seed.orgId, userId: seed.users.bob.id, query: "home office stipend", mode });
  vi.stubEnv("EMBED_PROVIDER", "openai"); vi.stubEnv("OPENAI_API_KEY", "k");
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => {
    const { input } = JSON.parse(String(init.body));
    return Response.json({ data: input.map((t: string, index: number) => ({ index, embedding: [...localEmbed(t)].reverse() })) });
  }));
  expect(await search("vector")).toEqual([]);
  const before = await search();
  expect(before.length).toBeGreaterThan(0);
  expect(before.every((h) => h.vecRank === null && h.similarity === 0)).toBe(true);
  // A workspace that rules the service out keeps the built-in embedder, and nothing to do.
  await db.query("UPDATE orgs SET ai_policy='local'");
  expect(await reindex(db)).toEqual({ done: 0, left: 0 });
  await db.query("UPDATE orgs SET ai_policy='any'");
  expect((await reindex(db, { budgetMs: 0 })).done).toBe(0);
  const r = await reindex(db);
  expect(r.done).toBeGreaterThan(40);
  expect(r.left).toBe(0);
  expect((await search("vector")).length).toBeGreaterThan(0);
  // The service failing leaves keyword search working.
  vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 400 })));
  expect((await search()).length).toBeGreaterThan(0);
  await db.close();
});
