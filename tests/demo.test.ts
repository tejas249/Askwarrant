import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryDb, setDbForTests, type Db } from "../src/lib/db";
import { DEMO_ORG_ID, demoUser, withinDemoBudget } from "../src/lib/demo";
import { DEMO_DOCS, DEMO_PEOPLE, DEMO_QUESTIONS, demoCanRead } from "../src/content/demo";
import { readableDocIds } from "../src/lib/retrieve";
import { login } from "../src/lib/auth";
import { resetAll } from "../src/lib/ratelimit";
import { POST } from "../src/app/api/try/route";

beforeEach(() => { vi.stubEnv("LLM_PROVIDER", "mock"); vi.stubEnv("EMBED_PROVIDER", undefined); resetAll(); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const post = (body: unknown, ip = "1.1.1.1") => POST(new Request("http://localhost/api/try", {
  method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) }));
const events = async (r: Response) => (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
const count = async (db: Db, table: string) => (await db.query<{ n: number }>(`SELECT count(*)::int n FROM ${table}`)).rows[0].n;

describe("public demo", () => {
  it("sets up once, even when two visitors arrive together, and each person reads what the page says", async () => {
    const db = await createMemoryDb();
    await Promise.all([demoUser(db, "bob"), demoUser(db, "carol")]);
    expect(await count(db, "documents")).toBe(DEMO_DOCS.length);
    for (const p of DEMO_PEOPLE) {
      const ids = await readableDocIds(db, DEMO_ORG_ID, (await demoUser(db, p.key)).id);
      const titles = (await db.query<{ title: string }>("SELECT title FROM documents WHERE id = ANY($1::uuid[])", [ids])).rows.map((r) => r.title);
      expect(titles.sort()).toEqual(DEMO_DOCS.filter((d) => demoCanRead(p.key, d)).map((d) => d.title).sort());
    }
  });

  it("nobody can sign in to it", async () => {
    const db = await createMemoryDb();
    const u = await demoUser(db, "bob");
    for (const pw of ["", "demo1234"]) expect(await login(db, u.email, pw)).toBeNull();
  });

  it("answers by person, sends no locked passage, and saves nothing", async () => {
    const db = await createMemoryDb(); setDbForTests(Promise.resolve(db));
    vi.stubEnv("LANGFUSE_PUBLIC_KEY", "k"); vi.stubEnv("LANGFUSE_SECRET_KEY", "k"); vi.stubEnv("LANGFUSE_HOST", "http://localhost:9");
    const net = vi.fn(); vi.stubGlobal("fetch", net);
    const audience = ["carol", "bob", "dave", null];
    for (const [i, question] of DEMO_QUESTIONS.entries()) for (const p of DEMO_PEOPLE) {
      const evs = await events(await post({ question, as: p.key }));
      const done = evs.find((e) => e.type === "done");
      expect(done.refused, `${p.key}: ${question}`).toBe(audience[i] !== null && audience[i] !== p.key);
      for (const s of evs.find((e) => e.type === "sources").sources) {
        expect(demoCanRead(p.key, DEMO_DOCS.find((d) => d.title === s.docTitle)!)).toBe(true);
        expect(s.content).toBeTruthy();
      }
    }
    expect(await count(db, "messages")).toBe(0);
    expect(await count(db, "doc_access")).toBe(0);
    expect(net).not.toHaveBeenCalled();
  });

  it("stops using outside AI once the day's limit is reached", async () => {
    const db = await createMemoryDb(); setDbForTests(Promise.resolve(db));
    expect([await withinDemoBudget(db, 2), await withinDemoBudget(db, 2), await withinDemoBudget(db, 2)]).toEqual([true, true, false]);
    vi.stubEnv("LLM_PROVIDER", undefined); vi.stubEnv("GROQ_API_KEY", "k"); vi.stubEnv("DEMO_ASKS_PER_DAY", "0");
    const net = vi.fn(); vi.stubGlobal("fetch", net);
    const evs = await events(await post({ question: DEMO_QUESTIONS[1], as: "bob" }));
    expect(evs[0]).toEqual({ type: "basic" });
    expect(evs.at(-1)).toMatchObject({ type: "done", refused: false });
    expect(net).not.toHaveBeenCalled();
  });

  it("limits each visitor and rejects unknown people and long questions", async () => {
    setDbForTests(createMemoryDb());
    expect((await post({ question: "hello there", as: "alice" })).status).toBe(400);
    expect((await post({ question: "x".repeat(301), as: "bob" })).status).toBe(400);
    for (let i = 0; i < 20; i++) await (await post({ question: "zzz qqq", as: "bob" }, "2.2.2.2")).text();
    expect((await post({ question: "zzz qqq", as: "bob" }, "2.2.2.2")).status).toBe(429);
    expect((await post({ question: "zzz qqq", as: "bob" }, "3.3.3.3")).status).toBe(200);
  });
});
