/**
 * Production uses the `pg` driver; everything else in the suite runs on PGlite directly.
 * This serves a seeded PGlite over the Postgres wire protocol and drives it through `pg`,
 * so the Pool/transaction/vector-parameter code path is exercised for real.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createMemoryDb, makePg, type Db } from "../src/lib/db";
import { seedFromFixtures, type SeedResult } from "../src/lib/seed";
import { ingestDocument } from "../src/lib/ingest";
import { retrieve } from "../src/lib/retrieve";
import { askOnce } from "../src/lib/ask";

const PORT = 54411;
let backing: Db, pg: Db, server: PGLiteSocketServer, seed: SeedResult;

beforeAll(async () => {
  backing = await createMemoryDb();
  seed = await seedFromFixtures(backing);
  server = new PGLiteSocketServer({ db: backing.raw, port: PORT, host: "127.0.0.1", maxConnections: 8 });
  await server.start();
  pg = await makePg(`postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`);
});
afterAll(async () => { await pg.close(); await server.stop(); await backing.close(); });

describe("pg driver", () => {
  it("answers permission-filtered retrieval", async () => {
    const bob = seed.users.bob, carol = seed.users.carol;
    const asBob = await retrieve(pg, { orgId: bob.orgId, userId: bob.id, query: "salary band senior engineer", k: 10 });
    expect(asBob.some((h) => h.docTitle === "hr-compensation")).toBe(false);
    const asCarol = await retrieve(pg, { orgId: carol.orgId, userId: carol.id, query: "salary band senior engineer", k: 3 });
    expect(asCarol[0].docTitle).toBe("hr-compensation");
  });

  it("runs the whole ask pipeline and records the message", async () => {
    const r = await askOnce(pg, seed.users.bob, "How long is an on-call rotation?");
    expect(r.answer).toContain("one week");
    expect(r.verification?.ok).toBe(true);
    const n = (await pg.query<{ n: number }>("SELECT count(*)::int n FROM messages WHERE id=$1", [r.messageId])).rows[0].n;
    expect(n).toBe(1);
  });

  it("commits a transaction (document update replaces chunks atomically)", async () => {
    const actor = seed.users.alice, base = { orgId: seed.orgId, actor, title: "pg-doc", type: "markdown" as const, groupIds: [seed.groups["All Staff"]] };
    expect((await ingestDocument(pg, { ...base, markdown: "# P\n\nThe pgfreeze starts Friday." })).status).toBe("created");
    expect((await ingestDocument(pg, { ...base, markdown: "# P\n\nThe pgfreeze starts Monday." })).version).toBe(2);
    const hits = await retrieve(pg, { orgId: seed.orgId, userId: seed.users.bob.id, query: "pgfreeze starts", k: 5 });
    expect(hits.filter((h) => h.docTitle === "pg-doc").map((h) => h.content).join()).toContain("Monday");
    expect(hits.some((h) => h.content.includes("Friday") && h.docTitle === "pg-doc")).toBe(false);
  });

  it("rolls back a failed transaction", async () => {
    await expect(pg.tx(async (t) => {
      await t.query("INSERT INTO orgs (name) VALUES ('rolled-back')");
      throw new Error("boom");
    })).rejects.toThrow("boom");
    expect((await pg.query("SELECT 1 FROM orgs WHERE name='rolled-back'")).rows.length).toBe(0);
  });

  it("returns typed rows (uuid as string, jsonb parsed, ints as numbers)", async () => {
    const r = (await pg.query("SELECT citations, latency_ms, id FROM messages LIMIT 1")).rows[0];
    expect(typeof r.id).toBe("string");
    expect(Array.isArray(r.citations)).toBe(true);
    expect(typeof r.latency_ms).toBe("number");
  });
});
