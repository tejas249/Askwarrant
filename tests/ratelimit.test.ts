import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMemoryDb, type Db } from "../src/lib/db";
import { clear, hit } from "../src/lib/ratelimit";

const L = { max: 3, windowMs: 1000 };
let db: Db;
beforeAll(async () => { db = await createMemoryDb(); });
beforeEach(() => db.query("DELETE FROM rate_limits"));
afterAll(() => db.close());

describe("rate limiter", () => {
  it("allows up to max then rejects with a retry hint", async () => {
    for (let i = 0; i < 3; i++) expect((await hit(db, "k", L, 0)).ok).toBe(true);
    const v = await hit(db, "k", L, 100);
    expect(v.ok).toBe(false);
    expect(v.retryAfterSec).toBe(1);
  });
  it("resets after the window", async () => {
    for (let i = 0; i < 4; i++) await hit(db, "k", L, 0);
    expect((await hit(db, "k", L, 1001)).ok).toBe(true);
  });
  it("keeps keys apart, and clear() lifts one", async () => {
    for (let i = 0; i < 4; i++) await hit(db, "a", L, 0);
    expect((await hit(db, "b", L, 0)).ok).toBe(true);
    await clear(db, "a");
    expect((await hit(db, "a", L, 0)).ok).toBe(true);
  });
  it("counts parallel requests once each", async () => {
    const v = await Promise.all(Array.from({ length: 10 }, () => hit(db, "p", L, 0)));
    expect(v.filter((x) => x.ok)).toHaveLength(3);
  });
  it("never stores the address itself", async () => {
    await hit(db, "login:ana@company.com:203.0.113.9", L);
    expect(JSON.stringify((await db.query("SELECT * FROM rate_limits")).rows)).not.toMatch(/ana@|203\.0/);
  });
});
