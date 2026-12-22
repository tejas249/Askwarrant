import { describe, expect, it, vi } from "vitest";
import { login, readSession, signSession, signToken } from "../src/lib/auth";
import { completeReset, completeSignup, linkEmail, MAILS_PER_HOUR, offeredInvite, requestReset, requestSignup } from "../src/lib/signup";
import { createInvites, listMembers, updateMember } from "../src/lib/team";
import { signInWithProfile } from "../src/lib/sso";
import { purgeExpired } from "../src/lib/privacy";
import type { Mail } from "../src/lib/mail";
import { seededDb } from "./helpers";

const PW = "a long password";
async function setup() {
  const s = await seededDb();
  const sent: Mail[] = [];
  const send = async (m: Mail) => { sent.push(m); };
  const token = () => /\/(?:signup|reset)\/([\w-]+)/.exec(sent.at(-1)!.text)?.[1] ?? "";
  return { ...s, sent, send, token, admin: s.seed.users.alice };
}
const mine = { name: "Nia", password: PW, workspace: "Nia Co" };

describe("email sign-up", () => {
  it("creates nothing until the link is opened, then an admin of a new, empty workspace", async () => {
    const { db, send, token, seed } = await setup();
    await requestSignup(db, " Nia@New.example ", send);
    expect((await db.query("SELECT 1 FROM users WHERE email='nia@new.example'")).rows).toHaveLength(0);
    expect(await linkEmail(db, "signup", token())).toBe("nia@new.example");
    const user = await completeSignup(db, token(), mine);
    expect(user).toMatchObject({ email: "nia@new.example", role: "admin" });
    expect(user.orgId).not.toBe(seed.orgId);
    expect(await listMembers(db, user.orgId)).toHaveLength(1);
    expect((await login(db, "nia@new.example", PW))?.id).toBe(user.id);
  });

  it("a link works once, retires older ones, expires, and isn't stored readable", async () => {
    const { db, send, token } = await setup();
    await requestSignup(db, "nia@new.example", send); const first = token();
    await requestSignup(db, "nia@new.example", send); const second = token();
    expect(JSON.stringify((await db.query("SELECT * FROM email_links")).rows)).not.toContain(second);
    await completeSignup(db, second, mine);
    for (const t of [first, second]) await expect(completeSignup(db, t, mine)).rejects.toThrow(/expired or was already used/);
    await requestSignup(db, "zed@new.example", send);
    await db.query("UPDATE email_links SET expires_at = now() - interval '1 minute' WHERE email='zed@new.example'");
    await expect(completeSignup(db, token(), mine)).rejects.toThrow(/expired/);
    await purgeExpired(db);
    expect((await db.query("SELECT 1 FROM email_links WHERE email='zed@new.example'")).rows).toHaveLength(0);
  });

  it("a mistake in the form doesn't use up the link", async () => {
    const { db, send, token } = await setup();
    await requestSignup(db, "nia@new.example", send);
    await expect(completeSignup(db, token(), { ...mine, password: "short" })).rejects.toThrow(/at least 10/);
    await expect(completeSignup(db, token(), { ...mine, inviteId: "00000000-0000-0000-0000-000000000000" })).rejects.toThrow(/no longer valid/);
    expect((await completeSignup(db, token(), mine)).role).toBe("admin");
  });

  it("an address with an account gets the same reply, and an email without a link to make another", async () => {
    const { db, send, sent, token } = await setup();
    const known = await requestSignup(db, "bob@acme.example", send);
    expect(token()).toBe("");
    expect(sent[0].subject).toContain("already have");
    expect(known).toEqual(await requestSignup(db, "new@new.example", send));
    expect(sent).toHaveLength(2);
  });

  it("limits emails to one address", async () => {
    const { db, send, sent } = await setup();
    for (let i = 0; i < MAILS_PER_HOUR; i++) await requestSignup(db, "bob@acme.example", send);
    await expect(requestReset(db, "BOB@acme.example", send)).rejects.toMatchObject({ status: 429 });
    expect(sent).toHaveLength(MAILS_PER_HOUR);
  });

  it("an invited person can join that workspace or make their own, but can't use someone else's invite", async () => {
    const { db, send, token, seed, admin } = await setup();
    await createInvites(db, admin, ["ana@new.example", "own@new.example"], "member", [seed.groups.HR]);
    const invite = (await offeredInvite(db, "ana@new.example"))!;
    await requestSignup(db, "own@new.example", send);
    await expect(completeSignup(db, token(), { ...mine, inviteId: invite.id })).rejects.toThrow(/no longer valid/);
    expect((await completeSignup(db, token(), mine)).orgId).not.toBe(seed.orgId);
    await requestSignup(db, "ana@new.example", send);
    const ana = await completeSignup(db, token(), { name: "Ana", password: PW, inviteId: invite.id });
    expect(ana).toMatchObject({ orgId: seed.orgId, role: "member" });
    expect((await listMembers(db, seed.orgId)).find((m) => m.id === ana.id)!.groupIds).toEqual([seed.groups.HR]);
  });

  it("reports a failed send", async () => {
    const { db } = await setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(requestSignup(db, "x@new.example", async () => { throw new Error("smtp down"); })).rejects.toMatchObject({ status: 502 });
    log.mockRestore();
  });
});

describe("password reset", () => {
  it("changes the password and ends older sessions, including those from before this feature", async () => {
    const { db, send, token, seed } = await setup();
    const bob = seed.users.bob;
    const old = signSession(bob.id, "password"), legacy = signToken({ uid: bob.id, via: "password" }, 3600);
    expect(await readSession(db, old)).toMatchObject({ user: { id: bob.id } });
    expect(await readSession(db, legacy)).toMatchObject({ user: { id: bob.id } });
    await requestReset(db, "bob@acme.example", send);
    await completeReset(db, token(), PW, Date.now() + 5);
    expect(await login(db, "bob@acme.example", "demo1234")).toBeNull();
    expect((await login(db, "bob@acme.example", PW))?.id).toBe(bob.id);
    expect(await readSession(db, old)).toBeNull();
    expect(await readSession(db, legacy)).toBeNull();
    await new Promise((r) => setTimeout(r, 10));
    expect(await readSession(db, signSession(bob.id, "password"))).toMatchObject({ user: { id: bob.id } });
    await expect(completeReset(db, token(), PW)).rejects.toThrow(/already used/);
  });

  it("a session begun in the same millisecond as the reset stays valid", async () => {
    const { db, send, token, seed } = await setup();
    const now = Date.now();
    await requestReset(db, "bob@acme.example", send);
    await completeReset(db, token(), PW, now);
    expect(await readSession(db, signToken({ uid: seed.users.bob.id, via: "password", iat: now }, 60))).not.toBeNull();
  });

  it("sends no link to unknown, deactivated or Google-only accounts", async () => {
    const { db, send, sent, token, seed, admin } = await setup();
    await updateMember(db, admin, seed.users.dave.id, { active: false });
    await signInWithProfile(db, { provider: "google", subject: "g1", email: "gia@gmail.com", emailVerified: true, name: "Gia", tenant: null });
    for (const e of ["nobody@new.example", "dave@acme.example", "gia@gmail.com"]) { await requestReset(db, e, send); expect(token(), e).toBe(""); }
    expect(sent.map((m) => m.subject)).toEqual(["No Askwarrant account for this email", "Your Askwarrant account", "How to sign in to Askwarrant"]);
  });

  it("a sign-up link can't reset a password, or the reverse", async () => {
    const { db, send, token } = await setup();
    await requestSignup(db, "nia@new.example", send);
    await expect(completeReset(db, token(), PW)).rejects.toThrow();
    await requestReset(db, "bob@acme.example", send);
    await expect(completeSignup(db, token(), mine)).rejects.toThrow();
  });
});
