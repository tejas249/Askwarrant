import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { ingestDocument, ForbiddenError } from "../src/lib/ingest";
import { retrieve } from "../src/lib/retrieve";
import { embedOne } from "../src/lib/embed";
import { vec } from "../src/lib/db";
import { seededDb } from "./helpers";

let db: Db, seed: SeedResult;
beforeAll(async () => ({ db, seed } = await seededDb()));
afterAll(() => db.close());

const input = (markdown: string, actor = "alice") => ({
  orgId: seed.orgId, actor: seed.users[actor], title: "freeze-policy", type: "markdown" as const, markdown,
  groupIds: [seed.groups["All Staff"]],
});
const search = (q: string) => retrieve(db, { orgId: seed.orgId, userId: seed.users.bob.id, query: q, k: 10 });

describe("document updates", () => {
  it("replaces chunks on update — the old text is no longer retrievable", async () => {
    const v1 = await ingestDocument(db, input("# Freeze\n\nThe holiday code freeze starts on Friday at 14:00 UTC."));
    expect(v1).toMatchObject({ status: "created", version: 1 });
    const v2 = await ingestDocument(db, input("# Freeze\n\nThe holiday code freeze starts on Thursday at 12:00 UTC."));
    expect(v2).toMatchObject({ status: "updated", version: 2, docId: v1.docId });
    const hits = (await search("when does the holiday code freeze start")).filter((h) => h.docTitle === "freeze-policy");
    expect(hits.map((h) => h.content).join(" ")).toContain("Thursday");
    expect(hits.map((h) => h.content).join(" ")).not.toContain("Friday at 14:00");
    expect(hits.every((h) => h.docVersion === 2)).toBe(true);
  });

  it("re-uploading identical content is a no-op", async () => {
    const r = await ingestDocument(db, input("# Freeze\n\nThe holiday code freeze starts on Thursday at 12:00 UTC."));
    expect(r.status).toBe("unchanged");
  });

  it("defense in depth: a stale-version chunk that survives a bad migration is still never returned", async () => {
    const doc = (await db.query<{ id: string; version: number }>("SELECT id, version FROM documents WHERE title='freeze-policy'")).rows[0];
    const v = vec(await embedOne("holiday code freeze starts Friday 14:00 UTC stale"));
    await db.query(
      "INSERT INTO chunks (org_id,doc_id,doc_version,ord,heading,content,embedding) VALUES ($1,$2,$3,99,'Freeze','STALE: holiday code freeze starts Friday stale chunk',$4::vector)",
      [seed.orgId, doc.id, doc.version - 1, v]);
    const hits = await search("holiday code freeze starts Friday stale");
    expect(hits.some((h) => h.content.includes("STALE"))).toBe(false);
  });

  it("only the owner or an admin can overwrite an existing document", async () => {
    await expect(ingestDocument(db, input("# Freeze\n\nHijacked.", "bob"))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(ingestDocument(db, input("# Freeze\n\nAdmin edit is fine.", "alice"))).resolves.toMatchObject({ status: "updated" });
  });
});
