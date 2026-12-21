import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { retrieve, readableDocIds } from "../src/lib/retrieve";
import { ingestDocument } from "../src/lib/ingest";
import { askOnce } from "../src/lib/ask";
import { seededDb } from "./helpers";

let db: Db, seed: SeedResult;
beforeAll(async () => ({ db, seed } = await seededDb()));
afterAll(() => db.close());

const search = (who: string, query: string, k = 10) =>
  retrieve(db, { orgId: seed.orgId, userId: seed.users[who].id, query, k });

describe("permissions are enforced in the retrieval SQL", () => {
  it("group A never sees group B's content, even when it is the best match", async () => {
    const hits = await search("bob", "salary band senior engineer bonus equity severance");
    expect(hits.every((h) => h.docTitle !== "hr-compensation")).toBe(true);
    expect(hits.map((h) => h.content).join(" ")).not.toContain("$142,000");
  });

  it("the owning group does see it", async () => {
    const hits = await search("carol", "salary band for a senior engineer");
    expect(hits[0].docTitle).toBe("hr-compensation");
  });

  it("readable docs per user match the ACL", async () => {
    const titles = async (u: string) => {
      const ids = new Set(await readableDocIds(db, seed.orgId, seed.users[u].id));
      return Object.entries(seed.docs).filter(([, id]) => ids.has(id)).map(([t]) => t).sort();
    };
    expect(await titles("bob")).toEqual(["company-handbook", "engineering-handbook", "ops-runbook", "vendor-notes"]);
    expect(await titles("carol")).toEqual(["company-handbook", "hr-compensation", "vendor-notes"]);
    expect(await titles("erin")).toEqual(["board-notes", "company-handbook", "vendor-notes"]);
  });

  it("an admin has no implicit read access to other groups' documents", async () => {
    const hits = await search("alice", "salary band senior engineer");
    expect(hits.every((h) => h.docTitle !== "hr-compensation")).toBe(true);
  });

  it("revoking group membership takes effect on the next query (owners keep their own docs)", async () => {
    const dave = seed.users.dave;
    expect((await search("dave", "severance")).some((h) => h.docTitle === "hr-compensation")).toBe(false);
    await db.query("INSERT INTO group_members (group_id,user_id) VALUES ($1,$2)", [seed.groups["HR"], dave.id]);
    expect((await search("dave", "severance")).some((h) => h.docTitle === "hr-compensation")).toBe(true);
    await db.query("DELETE FROM group_members WHERE user_id=$1 AND group_id=$2", [dave.id, seed.groups["HR"]]);
    expect((await search("dave", "severance")).some((h) => h.docTitle === "hr-compensation")).toBe(false);
  });

  it("a private (owner-only) document is invisible to everyone else", async () => {
    await ingestDocument(db, { orgId: seed.orgId, actor: seed.users.dave, title: "dave-private", type: "text",
      markdown: "# Notes\n\nDave's private zebra migration plan is codenamed Stripes." });
    expect((await search("dave", "zebra migration codename")).some((h) => h.docTitle === "dave-private")).toBe(true);
    for (const u of ["alice", "bob", "carol", "erin"])
      expect((await search(u, "zebra migration codename")).some((h) => h.docTitle === "dave-private")).toBe(false);
  });

  it("does not leak across organisations", async () => {
    const org2 = (await db.query<{ id: string }>("INSERT INTO orgs (name) VALUES ('Other') RETURNING id")).rows[0].id;
    const uid = (await db.query<{ id: string }>(
      "INSERT INTO users (org_id,email,name,password_hash,role) VALUES ($1,'x@other.example','X','x','member') RETURNING id", [org2])).rows[0].id;
    expect(await retrieve(db, { orgId: org2, userId: uid, query: "paid time off salary", k: 10 })).toEqual([]);
    // Even if someone mistakenly added the outsider to an Acme group, org_id filters still hold.
    await db.query("INSERT INTO group_members (group_id,user_id) VALUES ($1,$2)", [seed.groups["HR"], uid]);
    expect(await retrieve(db, { orgId: org2, userId: uid, query: "salary band", k: 10 })).toEqual([]);
  });

  it("a filter never starves top-k: forbidden chunks that outrank allowed ones don't reduce results", async () => {
    // 40 chunks in a doc only Executives can read, all extremely close to the query.
    const noisy = Array.from({ length: 40 }, (_, i) => `## Kiwi ${i}\n\nKiwi harvest schedule number ${i} kiwi kiwi harvest.`).join("\n\n");
    await ingestDocument(db, { orgId: seed.orgId, actor: seed.users.erin, title: "kiwi-noise", type: "markdown",
      markdown: noisy, groupIds: [seed.groups["Executives"]] });
    await ingestDocument(db, { orgId: seed.orgId, actor: seed.users.alice, title: "kiwi-public", type: "markdown",
      markdown: "# Fruit\n\n## Kiwi\n\nThe cafeteria serves kiwi on Wednesdays.\n\n## Apple\n\nApples on Mondays.\n\n## Pear\n\nPears on Fridays.",
      groupIds: [seed.groups["All Staff"]] });
    const hits = await search("bob", "kiwi harvest", 5);
    expect(hits.length).toBe(5);
    expect(hits.every((h) => h.docTitle !== "kiwi-noise")).toBe(true);
  });

  it("answers for a forbidden topic are refusals, not leaks", async () => {
    const r = await askOnce(db, seed.users.bob, "What is the salary band for a Senior Engineer?");
    expect(r.answer).not.toContain("142");
    expect(r.sources.every((s) => s.docTitle !== "hr-compensation")).toBe(true);
  });
});
