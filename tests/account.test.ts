import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { changePassword, deleteAccount, deleteWorkspace, leaving, renameSelf, renameWorkspace } from "../src/lib/account";
import { login, readSession, signSession } from "../src/lib/auth";
import { inviteMail, mailInvites } from "../src/lib/invite-mail";
import type { Mail } from "../src/lib/mail";
import { updatePrivacy } from "../src/lib/privacy";
import { complaints, unanswered } from "../src/lib/review";
import { createInvites, listInvites } from "../src/lib/team";
import { seededDb } from "./helpers";

let db: Db, seed: SeedResult;
beforeEach(async () => { ({ db, seed } = await seededDb()); });
afterEach(async () => { vi.unstubAllEnvs(); await db.close(); });
const u = (n: string) => seed.users[n];
const pw = { password: "demo1234" };
const n = async (sql: string) => (await db.query<{ n: number }>(`SELECT count(*)::int n FROM ${sql}`)).rows[0].n;

describe("your own account", () => {
  it("renames people and workspaces, and changes a password only with the old one", async () => {
    await renameSelf(db, u("bob"), "  Robert   B ");
    expect((await db.query("SELECT name FROM users WHERE id=$1", [u("bob").id])).rows[0].name).toBe("Robert B");
    await expect(renameWorkspace(db, u("alice"), "  ")).rejects.toThrow(/name your workspace/);
    const old = signSession(u("bob").id, "password");
    await expect(changePassword(db, u("bob"), "wrong", "a-long-new-one")).rejects.toMatchObject({ status: 403 });
    await expect(changePassword(db, u("bob"), pw.password, "short")).rejects.toThrow(/10 characters/);
    await changePassword(db, u("bob"), pw.password, "a-long-new-one", Date.now() + 5);
    expect(await readSession(db, old)).toBeNull();
    expect(await login(db, u("bob").email, "a-long-new-one")).not.toBeNull();
  });
  it("deletes an account, handing over only what was shared", async () => {
    const carol = u("carol"), before = await leaving(db, carol);
    expect(before.shared).toBeGreaterThan(0);
    await expect(deleteAccount(db, carol, { password: "nope" })).rejects.toMatchObject({ status: 403 });
    await expect(deleteAccount(db, carol, { email: carol.email })).rejects.toMatchObject({ status: 403 });
    const mine = await n(`documents WHERE owner_id='${u("dave").id}'`);
    await deleteAccount(db, carol, pw, u("dave").id);
    expect(await n(`users WHERE id='${carol.id}'`)).toBe(0);
    expect(await n(`documents WHERE owner_id='${u("dave").id}'`)).toBe(mine + before.shared);
  });
  it("never leaves a workspace without an admin", async () => {
    await expect(deleteAccount(db, u("alice"), pw)).rejects.toThrow(/only admin/);
  });
  it("asks for the typed email where there's no password", async () => {
    await db.query("UPDATE users SET password_hash=NULL WHERE id=$1", [u("bob").id]);
    await expect(deleteAccount(db, u("bob"), { password: "" })).rejects.toMatchObject({ status: 403 });
    await deleteAccount(db, u("bob"), { email: u("bob").email.toUpperCase() });
    expect(await n(`users WHERE id='${u("bob").id}'`)).toBe(0);
  });
  it("deletes a workspace, and nothing of anyone else's", async () => {
    const other = (await db.query("INSERT INTO orgs (name) VALUES ('Other') RETURNING id")).rows[0].id;
    await db.query("INSERT INTO users (org_id,email,name) VALUES ($1,'z@other.test','Z')", [other]);
    const name = (await db.query("SELECT name FROM orgs WHERE id=$1", [seed.orgId])).rows[0].name;
    await expect(deleteWorkspace(db, u("alice"), "wrong", pw)).rejects.toThrow(/name exactly/);
    await expect(deleteWorkspace(db, u("alice"), name, { password: "x" })).rejects.toMatchObject({ status: 403 });
    await deleteWorkspace(db, u("alice"), name, pw);
    for (const t of ["documents", "chunks", "groups", "doc_versions", "messages"]) expect(await n(t)).toBe(0);
    expect(await n("users")).toBe(1);
  });
});

describe("invite emails", () => {
  it("emails the link, and says when it couldn't", async () => {
    const sent: Mail[] = [], send = async (m: Mail) => { if (m.to.startsWith("bad")) throw new Error("no"); sent.push(m); };
    const invite = async (...e: string[]) => mailInvites(db, u("alice"), await createInvites(db, u("alice"), e, "member", []), send);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await invite("new@x.test", "bad@x.test", u("bob").email)).map((r) => r.emailed)).toEqual([true, false, undefined]);
    const list = await listInvites(db, seed.orgId), i = list.find((x) => x.email === "new@x.test")!;
    expect(sent[0].text).toContain(`/invite/${i.token}`);
    expect(i.emailedAt).not.toBeNull();
    expect(list.find((x) => x.email === "bad@x.test")!.emailedAt).toBeNull();
    // A third email in an hour isn't sent, so invites can't flood an inbox.
    expect((await invite("new@x.test"))[0].emailed).toBe(true);
    expect((await invite("new@x.test"))[0].emailed).toBe(false);
  });
  it("can't be used to send a link or markup of someone's choosing", () => {
    expect(inviteMail("a@b.test", "Win at evil.example", "t").text).toContain("join a workspace on");
    const m = inviteMail("a@b.test", "A&B <b>Co", "t");
    expect(m.html).toContain("A&#38;B &#60;b&#62;Co");
    expect(inviteMail("a@b.test", "$& Co", "t").text).toContain('"$& Co"');
  });
});

describe("what admins see about answers", () => {
  it("covers only questions asked since review was turned on", async () => {
    const add = async (who: string, q: string, refused: boolean, ago: string) => (await db.query(
      `INSERT INTO messages (org_id,user_id,question,answer,refused,trace_id,created_at) VALUES ($1,$2,$3,'a',$4,'t',now() - $5::interval) RETURNING id`,
      [seed.orgId, u(who).id, q, refused, ago])).rows[0].id;
    const early = await add("bob", "Secret early question?", true, "1 day");
    await db.query("INSERT INTO feedback (message_id,user_id,value,comment) VALUES ($1,$2,-1,'early comment')", [early, u("bob").id]);
    expect(await unanswered(db, u("alice"))).toEqual([]);
    await updatePrivacy(db, u("alice"), "password", { questionReview: true });
    await db.query("UPDATE orgs SET question_review_since=now() - interval '1 hour'");
    await add("bob", "Is there parking?", true, "10 minutes"); await add("carol", "is there parking", true, "5 minutes");
    const bad = await add("bob", "What is the stipend?", false, "1 minute");
    await db.query("INSERT INTO feedback (message_id,user_id,value,comment) VALUES ($1,$2,-1,'out of date')", [bad, u("bob").id]);
    expect(await unanswered(db, u("alice"))).toMatchObject([{ question: "is there parking", times: 2, people: 2 }]);
    expect(await complaints(db, u("alice"))).toMatchObject([{ question: "What is the stipend?", comment: "out of date" }]);
  });
});
