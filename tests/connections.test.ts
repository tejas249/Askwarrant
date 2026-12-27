import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { ConnectError } from "../src/lib/connect/http";
import { folderId } from "../src/lib/connect/drive";
import { plainMarkdown } from "../src/lib/connect/notion";
import type { Item, Source } from "../src/lib/connect/types";
import { addConnection, connectWithToken, listConnections, removeConnection, seal, syncConnection, unseal } from "../src/lib/connections";
import { readableDocIds } from "../src/lib/retrieve";
import { seededDb } from "./helpers";

let db: Db, seed: SeedResult;
beforeAll(async () => { ({ db, seed } = await seededDb()); });
afterAll(() => db.close());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
const u = (n: string) => seed.users[n];
const docs = async (id: string) => (await db.query("SELECT id, title, version, external_version FROM documents WHERE connection_id=$1 ORDER BY title", [id])).rows as any[];
/** A pretend web server: the first route whose path starts the URL answers. */
const server = (routes: [string, (url: URL, init: RequestInit) => unknown][]) => {
  const f = vi.fn(async (input: string, init: RequestInit = {}) => {
    const r = routes.find(([p]) => String(input).startsWith(p));
    if (!r) return new Response("{}", { status: 404 });
    const v = r[1](new URL(input), init);
    return v instanceof Response ? v : Response.json(v);
  });
  vi.stubGlobal("fetch", f);
  return f;
};

describe("syncing", () => {
  const items = new Map<string, Item & { text: string }>();
  const set = (id: string, title: string, version: string, text: string) => items.set(id, { id, title, version, text, url: null });
  const read = vi.fn(async (i: Item) => { const t = items.get(i.id)!.text; if (t === "BROKEN") throw new Error("x"); return { type: "notion" as const, markdown: t }; });
  const source: Source = { list: async () => ({ items: [...items.values()], complete: true }), read, gone: async (id) => !items.has(id) };
  const sync = (id: string, budget?: number) => syncConnection(db, id, budget, () => source);

  it("adds, updates, renames and removes, reading only what changed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The same title as someone else's private document: neither replaced nor blocked.
    const taken = (await db.query("SELECT id, title, version FROM documents WHERE owner_id<>$1 LIMIT 1", [u("bob").id])).rows[0] as any;
    set("a", taken.title, "1", "Alpha text."); set("b", "Beta", "1", "Beta text."); set("c", "Bad", "1", "BROKEN");
    const id = await addConnection(db, u("bob"), { provider: "notion", secret: "s", name: "N", groupIds: [] });
    expect(await sync(id)).toMatchObject({ added: 2, failed: 1, more: false, problem: "1 item couldn't be read." });
    expect((await docs(id)).map((d) => d.title).sort()).toEqual([`${taken.title} (Notion)`, "Beta"].sort());
    expect((await db.query("SELECT version FROM documents WHERE id=$1", [taken.id])).rows[0].version).toBe(taken.version);
    const beta = (await docs(id)).find((d) => d.title === "Beta")!.id;
    expect(await readableDocIds(db, seed.orgId, u("carol").id)).not.toContain(beta);

    items.delete("c"); set("b", "Beta renamed", "2", "Beta text, edited."); read.mockClear();
    expect(await sync(id)).toMatchObject({ added: 0, updated: 1, problem: null });
    expect(read).toHaveBeenCalledTimes(1);
    expect((await docs(id)).find((d) => d.id === beta)).toMatchObject({ title: "Beta renamed", version: 2 });

    items.delete("b");
    expect(await sync(id)).toMatchObject({ removed: 1 });
    expect(await docs(id)).toHaveLength(1);
    // Out of time: says so, removes nothing, and carries on next time.
    set("d", "Delta", "1", "Delta text."); items.delete("a");
    expect(await sync(id, -1)).toMatchObject({ more: true, removed: 0, added: 0 });
    expect(await sync(id)).toMatchObject({ more: false, removed: 1, added: 1 });

    await expect(removeConnection(db, u("carol"), id, "delete")).rejects.toMatchObject({ status: 404 });
    await removeConnection(db, u("bob"), id, "keep");
    expect((await db.query("SELECT connection_id FROM documents WHERE title='Delta'")).rows).toEqual([{ connection_id: null }]);
  });
  it("runs once at a time, and only shares with groups the person is still in", async () => {
    items.clear(); set("g", "Grouped", "1", "Grouped text.");
    const id = await addConnection(db, u("carol"), { provider: "notion", secret: "s", name: "N", groupIds: [seed.groups["HR"]] });
    await expect(addConnection(db, u("bob"), { provider: "notion", secret: "s", name: "N", groupIds: [seed.groups["HR"]] })).rejects.toMatchObject({ status: 403 });
    await db.query("UPDATE connections SET syncing_until=now() + interval '1 minute' WHERE id=$1", [id]);
    expect(await sync(id)).toBeNull();
    await db.query("UPDATE connections SET syncing_until=NULL WHERE id=$1", [id]);
    await db.query("DELETE FROM group_members WHERE user_id=$1 AND group_id=$2", [u("carol").id, seed.groups["HR"]]);
    await sync(id);
    const [d] = await docs(id);
    expect((await db.query("SELECT 1 FROM doc_acl WHERE doc_id=$1", [d.id])).rows).toHaveLength(0);
  });
});

describe("keys", () => {
  it("are encrypted, and unreadable after a tamper or a new AUTH_SECRET", () => {
    const s = seal("ntn_secret");
    expect(s).not.toContain("ntn_"); expect(unseal(s)).toBe("ntn_secret");
    const b = Buffer.from(s, "base64"); b[b.length - 1] ^= 1;
    expect(() => unseal(b.toString("base64"))).toThrow(ConnectError);
    vi.stubEnv("AUTH_SECRET", "another");
    expect(() => unseal(s)).toThrow(/connect again/);
  });
  it("are tried before being saved", async () => {
    server([["https://api.notion.com", () => new Response("{}", { status: 401 })]]);
    await expect(connectWithToken(db, u("dave"), "notion", "ntn_" + "x".repeat(30), [])).rejects.toThrow(/didn't accept/);
    await expect(connectWithToken(db, u("dave"), "notion", "not a token!", [])).rejects.toThrow(/doesn't look like/);
    expect(await listConnections(db, u("dave"))).toEqual([]);
  });
});

describe("Notion", () => {
  it("imports shared pages, and checks before dropping one that search left out", async () => {
    let found = ["p1", "p2"];
    const page = (id: string) => ({ id, object: "page", last_edited_time: "2026-12-01", url: `https://notion.so/${id}`, properties: { Name: { type: "title", title: [{ plain_text: `Page ${id}` }] } } });
    const f = server([
      ["https://api.notion.com/v1/users/me", () => ({ bot: { workspace_name: "Acme" } })],
      ["https://api.notion.com/v1/search", (_, i) => { const c = JSON.parse(String(i.body)).start_cursor; return c ? { results: found.slice(1).map(page), has_more: false } : { results: found.slice(0, 1).map(page), has_more: found.length > 1, next_cursor: "n" }; }],
      ["https://api.notion.com/v1/pages/p1/markdown", () => ({ markdown: "<callout>Quoll limit is 12.</callout>\n<unknown url=\"x\"/>" })],
      ["https://api.notion.com/v1/pages/p2/markdown", () => ({ markdown: "Second page." })],
      ["https://api.notion.com/v1/pages/p2", () => page("p2")],
    ]);
    const id = await connectWithToken(db, u("dave"), "notion", "ntn_" + "x".repeat(30), []);
    expect((await listConnections(db, u("dave")))[0]).toMatchObject({ name: "Acme" });
    expect(await syncConnection(db, id)).toMatchObject({ added: 2, problem: null });
    expect((await db.query("SELECT content FROM chunks c JOIN documents d ON d.id=c.doc_id WHERE d.title='Page p1'")).rows[0].content).toBe("Quoll limit is 12.");
    expect((f.mock.calls[0][1]!.headers as any).authorization).toMatch(/^Bearer ntn_/);
    found = [];
    expect(await syncConnection(db, id)).toMatchObject({ removed: 1 }); // p1 is gone; p2 still opens
    expect((await docs(id)).map((d) => d.title)).toEqual(["Page p2"]);
  });
  it("tidies Notion's own tags but keeps the words", () => {
    expect(plainMarkdown('<page url="x">Plan</page>\n\t- a < b\n\n\n\nend')).toBe("Plan\n  - a < b\n\nend");
  });
});

describe("Slack", () => {
  it("makes a document per channel and month, with names and replies", async () => {
    const now = Date.now(), ts = String(Math.floor(now / 1000) - 1), start = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1) / 1000;
    server([
      ["https://slack.com/api/auth.test", () => ({ ok: true, team: "Acme" })],
      ["https://slack.com/api/users.conversations", (q) => { expect(q.searchParams.get("types")).toBe("public_channel"); return { ok: true, channels: [{ id: "C1", name: "ops" }] }; }],
      ["https://slack.com/api/users.list", () => ({ ok: true, members: [{ id: "U1", real_name: "Ana" }] })],
      ["https://slack.com/api/conversations.history", (q) => ({ ok: true, messages: Number(q.searchParams.get("oldest")) !== start ? [] : [
        { ts, user: "U1", text: "Deploys freeze on <https://x.test|Friday> &amp; Monday, <@U1>", reply_count: 1 }, { ts, subtype: "channel_join", text: "joined" }] })],
      ["https://slack.com/api/conversations.replies", () => ({ ok: true, messages: [{ ts, text: "parent" }, { ts: ts + ".5", user: "U1", text: "Noted" }] })],
    ]);
    const id = await connectWithToken(db, u("erin"), "slack", "xoxb-" + "1".repeat(30), []);
    expect(await syncConnection(db, id)).toMatchObject({ added: 1, failed: 0, problem: null });
    const [d] = await docs(id);
    expect(d.title).toMatch(/^Slack #ops \d{4}-\d\d$/);
    const text = (await db.query("SELECT markdown FROM doc_versions WHERE doc_id=$1", [d.id])).rows[0].markdown;
    expect(text).toMatch(/\*\*Ana\*\* \(\d\d:\d\d\): Deploys freeze on Friday \(https:\/\/x\.test\) & Monday, @Ana/);
    expect(text).toContain("> **Ana**"); expect(text).not.toContain("joined");
  });
});

describe("Google Drive", () => {
  it("imports a folder and its subfolders, and drops deleted files", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "i"); vi.stubEnv("GOOGLE_CLIENT_SECRET", "s");
    const folder = "application/vnd.google-apps.folder", api = "https://www.googleapis.com/drive/v3/files";
    let files: any[] = [{ id: "doc1", name: "Plan", mimeType: "application/vnd.google-apps.document", modifiedTime: "1" }, { id: "sub", name: "Sub", mimeType: folder }, { id: "pic", name: "a.png", mimeType: "image/png" }];
    server([
      ["https://oauth2.googleapis.com/token", () => ({ access_token: "at" })],
      [`${api}/rootfolder1?`, () => ({ id: "rootfolder1", mimeType: folder })],
      [`${api}/doc1/export`, (q) => { expect(q.searchParams.get("mimeType")).toBe("text/markdown"); return new Response("# Plan\n\nThe okapi goal is 40.\n\n![pic][image1]\n\n[image1]: <data:image/png;base64,AAAA>"); }],
      [`${api}/txt1?`, () => new Response("Notes on tapirs.")],
      [`${api}?`, (q) => ({ files: q.searchParams.get("q")!.includes("'sub'") ? [{ id: "txt1", name: "notes.txt", mimeType: "text/plain", modifiedTime: "1", size: "16" }] : files })],
    ]);
    const id = await addConnection(db, u("bob"), { provider: "drive", secret: "rt", name: "Google Drive folder", config: { folder: "rootfolder1" }, groupIds: [] });
    expect(await syncConnection(db, id)).toMatchObject({ added: 2, failed: 0, problem: null });
    const text = (await db.query("SELECT markdown FROM doc_versions v JOIN documents d ON d.id=v.doc_id WHERE d.external_id='doc1'")).rows[0].markdown;
    expect(text).toBe("# Plan\n\nThe okapi goal is 40.\n\npic");
    files = files.slice(1);
    expect(await syncConnection(db, id)).toMatchObject({ removed: 1 });
    server([["https://oauth2.googleapis.com/token", () => Response.json({ error: "invalid_grant" }, { status: 400 })]]);
    expect(await syncConnection(db, id)).toMatchObject({ removed: 0, problem: expect.stringContaining("connect again") });
    expect(await docs(id)).toHaveLength(1);
  });
  it("reads folder links", () => {
    expect(folderId("https://drive.google.com/drive/u/0/folders/1AbC_def-GHIjk?usp=sharing")).toBe("1AbC_def-GHIjk");
    expect(folderId("https://evil.test/")).toBeNull(); expect(folderId("x' or '1'='1")).toBeNull();
  });
});
