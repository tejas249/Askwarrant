import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { documentFile, readDocument, restoreVersion } from "../src/lib/documents";
import { ingestDocument, KEEP_VERSIONS } from "../src/lib/ingest";
import { setSharing } from "../src/lib/sharing";
import { addPart, finishUpload, PART_BYTES, processUpload, startUpload, uploadStatus } from "../src/lib/uploads";
import { seededDb } from "./helpers";

let db: Db, seed: SeedResult;
beforeAll(async () => ({ db, seed } = await seededDb()));
afterAll(() => db.close());
const u = (n: string) => seed.users[n];
const enc = (s: string) => new TextEncoder().encode(s);
const put = (title: string, text: string) => ingestDocument(db, { orgId: seed.orgId, actor: u("carol"), title, type: "markdown", markdown: text, keepSharing: true, groupIds: [],
  file: { name: `${title}.md`, mime: "text/markdown", bytes: enc(text) } });

describe("reading a document", () => {
  it("shows readers the current version, and older ones only to the owner", async () => {
    const { docId } = await put("lynx", "Secret first draft.");
    await put("lynx", "Final text.");
    expect(await readDocument(db, u("dave"), docId)).toBeNull();
    await setSharing(db, u("carol"), docId, { groupIds: [], userIds: [u("dave").id] });
    const d = (await readDocument(db, u("dave"), docId))!;
    expect(d).toMatchObject({ text: "Final text.", version: 2, versions: [] });
    expect(await readDocument(db, u("dave"), docId, 1)).toBeNull();
    expect(await documentFile(db, u("dave"), docId, 1)).toBeNull();
    expect(Buffer.from((await documentFile(db, u("dave"), docId))!.bytes).toString()).toBe("Final text.");
    expect((await readDocument(db, u("carol"), docId, 1))!.text).toBe("Secret first draft.");
    // Admins get no exception.
    expect(await readDocument(db, u("alice"), docId)).toBeNull();
    expect(await documentFile(db, u("alice"), docId)).toBeNull();
    await expect(restoreVersion(db, u("dave"), docId, 1)).rejects.toMatchObject({ status: 404 });
    expect(await restoreVersion(db, u("carol"), docId, 1)).toMatchObject({ docId, version: 3 });
    expect((await readDocument(db, u("dave"), docId))!.text).toBe("Secret first draft.");
  });
  it("rebuilds the text of documents added before versions were kept", async () => {
    const { docId } = await put("old", "# Old\n\nKept from before.");
    await db.query("DELETE FROM doc_versions WHERE doc_id=$1", [docId]);
    expect((await readDocument(db, u("carol"), docId))!.text).toContain("Kept from before.");
  });
  it("keeps a limited number of versions", async () => {
    let docId = "";
    for (let i = 0; i < KEEP_VERSIONS + 2; i++) ({ docId } = await put("busy", `Text number ${i}.`));
    const v = (await readDocument(db, u("carol"), docId))!.versions.map((x) => x.version);
    expect(v).toHaveLength(KEEP_VERSIONS); expect(v.at(-1)).toBe(3);
  });
});

describe("uploading in parts", () => {
  it("puts the parts together and indexes them once", async () => {
    const text = "# Big\n\nThe ibex limit is 77.\n\n" + "Filler sentence about nothing much. ".repeat(100_000), bytes = enc(text);
    const id = await startUpload(db, u("bob"), { name: "big.md", mime: "text/markdown", size: bytes.length, groupIds: [] });
    await addPart(db, u("bob"), id, 1, bytes.slice(PART_BYTES));
    await expect(finishUpload(db, u("bob"), id)).rejects.toMatchObject({ status: 409 });
    await addPart(db, u("bob"), id, 0, bytes.slice(0, PART_BYTES));
    await finishUpload(db, u("bob"), id);
    await Promise.all([processUpload(db, id), processUpload(db, id)]);
    expect(await uploadStatus(db, u("bob"), id)).toMatchObject({ status: "done", result: { status: "created", version: 1 } });
    expect((await db.query("SELECT 1 FROM upload_parts")).rows).toHaveLength(0);
  }, 40_000);
  it("belongs to one person, who can only share with their own groups", async () => {
    await expect(startUpload(db, u("bob"), { name: "a.md", mime: "", size: 3, groupIds: [seed.groups["HR"]] })).rejects.toMatchObject({ status: 403 });
    const id = await startUpload(db, u("bob"), { name: "a.md", mime: "", size: 3, groupIds: [] });
    await expect(addPart(db, u("carol"), id, 0, enc("abc"))).rejects.toMatchObject({ status: 404 });
    await expect(addPart(db, u("bob"), id, 1, enc("abc"))).rejects.toMatchObject({ status: 404 });
    expect(await uploadStatus(db, u("carol"), id)).toBeNull();
  });
  it("says why a file failed", async () => {
    const id = await startUpload(db, u("bob"), { name: "a.docx", mime: "", size: 3, groupIds: [] });
    await addPart(db, u("bob"), id, 0, enc("abc")); await finishUpload(db, u("bob"), id); await processUpload(db, id);
    expect(await uploadStatus(db, u("bob"), id)).toMatchObject({ status: "failed", error: expect.stringContaining("Word file") });
  });
});
