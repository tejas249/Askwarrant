import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { createKey, listKeys, MAX_KEYS, revokeKey, userForKey } from "../src/lib/api-keys";
import { auditLog } from "../src/lib/audit";
import { runDaily } from "../src/lib/daily";
import { deleteDocument, ingestDocument } from "../src/lib/ingest";
import { purgeExpired, updatePrivacy } from "../src/lib/privacy";
import { updateMember } from "../src/lib/team";
import { startUpload } from "../src/lib/uploads";
import { seededDb } from "./helpers";

let db: Db, seed: SeedResult;
beforeAll(async () => { ({ db, seed } = await seededDb()); });
afterAll(() => db.close());
afterEach(() => { vi.unstubAllEnvs(); });
const u = (n: string) => seed.users[n];

describe("API keys", () => {
  it("act as their owner until revoked or the owner is deactivated", async () => {
    const key = await createKey(db, u("bob"), "Report");
    expect((await userForKey(db, key))?.id).toBe(u("bob").id);
    expect(await userForKey(db, key.slice(0, -1) + (key.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(await userForKey(db, "")).toBeNull();
    const [k] = await listKeys(db, u("bob"));
    expect(k.lastUsedAt).not.toBeNull();
    expect(JSON.stringify((await db.query("SELECT * FROM api_keys")).rows)).not.toContain(key);
    await expect(revokeKey(db, u("carol"), k.id)).rejects.toMatchObject({ status: 404 });
    await updateMember(db, u("alice"), u("bob").id, { active: false });
    expect(await userForKey(db, key)).toBeNull();
    await updateMember(db, u("alice"), u("bob").id, { active: true });
    await revokeKey(db, u("bob"), k.id);
    expect(await userForKey(db, key)).toBeNull();
  });
  it("are limited in number", async () => {
    for (let i = 0; i < MAX_KEYS; i++) await createKey(db, u("dave"), `k${i}`);
    await expect(createKey(db, u("dave"), "one more")).rejects.toMatchObject({ status: 409 });
  });
});

describe("activity log", () => {
  it("records who changed what, without private titles", async () => {
    const add = async (title: string, groupIds: string[]) => (await ingestDocument(db, { orgId: seed.orgId, actor: u("carol"), title, type: "text", markdown: `About ${title}.`, groupIds })).docId;
    await deleteDocument(db, seed.orgId, u("alice"), await add("My salary worries", []));
    await deleteDocument(db, seed.orgId, u("alice"), await add("HR picnic", [seed.groups["HR"]]));
    await deleteDocument(db, seed.orgId, u("carol"), await add("Own", []));
    await updatePrivacy(db, u("alice"), "password", { historyDays: 90, questionReview: false });
    const { entries } = await auditLog(db, u("alice"));
    const text = entries.map((e) => `${e.who}|${e.what}|${e.detail}`);
    expect(text).toContain(`${u("alice").name}|Deleted someone else's document|HR picnic`);
    expect(text).toContain(`${u("alice").name}|Deleted someone else's document|A private document`);
    expect(text).toContain(`${u("alice").name}|Changed a setting|Question history: 90 days, Question review: off`);
    expect(text.join()).not.toMatch(/salary|\|Own/);
  });
  it("belongs to one workspace, and is kept for a year", async () => {
    const other = (await db.query("INSERT INTO orgs (name) VALUES ('Other') RETURNING id")).rows[0].id;
    expect((await auditLog(db, { ...u("alice"), orgId: other })).entries).toEqual([]);
    await db.query("UPDATE audit_log SET created_at = now() - interval '366 days'");
    await purgeExpired(db);
    expect((await auditLog(db, u("alice"))).entries).toEqual([]);
  });
});

it("the daily job finishes uploads a crashed server left, and reports each part", async () => {
  const id = await startUpload(db, u("bob"), { name: "left.md", mime: "", size: 14, groupIds: [] });
  await db.query("INSERT INTO upload_parts VALUES ($1,0,$2)", [id, Buffer.from("Left behind ok")]);
  await db.query("UPDATE uploads SET status='working', attempts=1, started_at=now() - interval '10 minutes' WHERE id=$1", [id]);
  expect(await runDaily(db)).toMatchObject({ resumedUploads: 1, reindex: { left: 0 } });
  expect((await db.query("SELECT status FROM uploads WHERE id=$1", [id])).rows[0].status).toBe("done");
});
