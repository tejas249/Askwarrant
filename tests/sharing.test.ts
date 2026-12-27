import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { signSession } from "../src/lib/auth";
import { ForbiddenError, ingestDocument } from "../src/lib/ingest";
import { readableDocIds, retrieve } from "../src/lib/retrieve";
import { getSharing, setSharing } from "../src/lib/sharing";
import { register } from "../src/instrumentation";
import { seededDb } from "./helpers";

let db: Db, seed: SeedResult;
beforeAll(async () => ({ db, seed } = await seededDb()));
afterAll(() => db.close());

const canRead = async (who: string, docId: string) => (await readableDocIds(db, seed.orgId, seed.users[who].id)).includes(docId);
/** An upload as the API makes it. */
const upload = (who: string, title: string, text: string, groupIds: string[] = []) =>
  ingestDocument(db, { orgId: seed.orgId, actor: seed.users[who], title, type: "markdown", markdown: `# T\n\n${text}`, groupIds, keepSharing: true });
const share = (who: string, docId: string, groups: string[], people: string[] = []) =>
  setSharing(db, seed.users[who], docId, { groupIds: groups.map((g) => seed.groups[g]), userIds: people.map((p) => seed.users[p].id) });

describe("uploading a new version", () => {
  it("applies the chosen groups to a new document, and keeps sharing on an existing one", async () => {
    const { docId } = await upload("alice", "travel", "Trains are first choice.", [seed.groups["All Staff"]]);
    expect(await canRead("bob", docId)).toBe(true);
    expect(await upload("alice", "travel", "Planes are first choice.")).toMatchObject({ docId, status: "updated", version: 2 });
    expect(await canRead("bob", docId)).toBe(true);
  });

  it("doesn't widen sharing either, and the same text is still a no-op", async () => {
    const { docId } = await upload("carol", "carol-notes", "Private walrus plans.");
    expect((await upload("carol", "carol-notes", "Private walrus plans.", [seed.groups["All Staff"]])).status).toBe("unchanged");
    await upload("carol", "carol-notes", "New walrus plans.", [seed.groups["All Staff"]]);
    expect(await canRead("bob", docId)).toBe(false);
  });

  it("an admin can't replace a document they can't read", async () => {
    const { docId } = await upload("carol", "carol-secret", "Original walrus text.");
    await expect(upload("alice", "carol-secret", "Unrelated file.")).rejects.toBeInstanceOf(ForbiddenError);
    const text = (await db.query<{ content: string }>("SELECT content FROM chunks WHERE doc_id=$1", [docId])).rows.map((r) => r.content).join();
    expect(text).toContain("Original walrus text");
  });
});

describe("editing sharing", () => {
  it("shares with a person and a group, then takes it away, from the next search", async () => {
    const { docId } = await upload("carol", "otter-policy", "The otter allowance is nine fish.");
    const finds = async (who: string) => (await retrieve(db, { orgId: seed.orgId, userId: seed.users[who].id, query: "otter allowance fish", k: 10 })).some((h) => h.docId === docId);
    expect(await finds("dave")).toBe(false);
    await share("carol", docId, ["HR"], ["dave"]);
    expect(await finds("dave")).toBe(true);
    expect(await finds("erin")).toBe(false);
    const s = (await getSharing(db, seed.users.carol, docId))!;
    expect(s.groups.filter((g) => g.shared).map((g) => g.name)).toEqual(["HR"]);
    expect(s.people.filter((p) => p.shared).map((p) => p.id)).toEqual([seed.users.dave.id]);
    await share("carol", docId, []);
    expect(await finds("dave")).toBe(false);
    expect(await finds("carol")).toBe(true);
  });

  it("is for the owner only, admins and readers included", async () => {
    const { docId } = await upload("carol", "owner-only", "Text for carol.");
    await share("carol", docId, [], ["bob"]);
    for (const who of ["alice", "bob"]) {
      expect(await getSharing(db, seed.users[who], docId)).toBeNull();
      await expect(share(who, docId, [], [who])).rejects.toMatchObject({ status: 404 });
    }
    expect(await canRead("alice", docId)).toBe(false);
  });

  it("refuses groups the member isn't in and people outside the workspace, changing nothing", async () => {
    const { docId } = await upload("carol", "limits", "Text about limits.");
    await share("carol", docId, [], ["dave"]);
    await expect(share("carol", docId, ["Executives"])).rejects.toMatchObject({ status: 403 });
    const org = (await db.query<{ id: string }>("INSERT INTO orgs (name) VALUES ('Other') RETURNING id")).rows[0].id;
    const outsider = (await db.query<{ id: string }>("INSERT INTO users (org_id,email,name) VALUES ($1,'o@other.example','O') RETURNING id", [org])).rows[0].id;
    await expect(setSharing(db, seed.users.carol, docId, { groupIds: [], userIds: [outsider] })).rejects.toMatchObject({ status: 403 });
    expect(await canRead("dave", docId)).toBe(true);
  });

  it("keeps access the owner couldn't grant today, until they remove it", async () => {
    const { docId } = await upload("carol", "handed-over", "Text handed over.");
    await db.query("INSERT INTO doc_acl (doc_id, group_id) VALUES ($1,$2)", [docId, seed.groups["Executives"]]);
    await share("carol", docId, ["Executives"], ["dave"]);
    expect(await canRead("erin", docId)).toBe(true);
    await share("carol", docId, [], ["dave"]);
    await expect(share("carol", docId, ["Executives"])).rejects.toMatchObject({ status: 403 });
  });

  it("doesn't offer deactivated people", async () => {
    const { docId } = await upload("carol", "leavers", "Text about leavers.");
    await db.query("UPDATE users SET deactivated_at=now() WHERE id=$1", [seed.users.erin.id]);
    expect((await getSharing(db, seed.users.carol, docId))!.people.some((p) => p.id === seed.users.erin.id)).toBe(false);
    await expect(share("carol", docId, [], ["erin"])).rejects.toMatchObject({ status: 403 });
  });
});

describe("AUTH_SECRET", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("must be set to something private in production", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NODE_ENV", "production");
    for (const bad of [undefined, "", "  ", "dev-only-secret-change-me", "change-me-to-a-long-random-string"]) {
      vi.stubEnv("AUTH_SECRET", bad);
      await expect(register()).rejects.toThrow(/AUTH_SECRET/);
      expect(() => signSession("x", "password")).toThrow(/AUTH_SECRET/);
    }
    vi.stubEnv("AUTH_SECRET", "a-private-test-value");
    await expect(register()).resolves.toBeUndefined();
  });
  it("has a default in development", async () => {
    vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("AUTH_SECRET", undefined);
    expect(signSession("x", "password")).toContain(".");
  });
});
