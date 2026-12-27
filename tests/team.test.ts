import { describe, expect, it } from "vitest";
import { login, loadUser } from "../src/lib/auth";
import {
  acceptInviteWithPassword, createGroup, createInvites, deleteGroup, inviteByToken, listGroups, listInvites,
  deleteMember, listMembers, renameGroup, revokeInvite, TeamError, updateMember,
} from "../src/lib/team";
import { signInWithProfile, SsoError } from "../src/lib/sso";
import type { Profile } from "../src/lib/oauth";
import { ingestDocument } from "../src/lib/ingest";
import { seededDb } from "./helpers";

const google = (email: string, over: Partial<Profile> = {}): Profile => ({
  provider: "google", subject: `g-${email}`, email, emailVerified: true, name: email.split("@")[0], tenant: null, ...over,
});

describe("invites", () => {
  it("reports each email's outcome and refreshes a pending invite instead of duplicating it", async () => {
    const { db, seed } = await seededDb();
    const alice = seed.users.alice;
    const r = await createInvites(db, alice, ["New@Company.com", "bob@acme.example", "nope", "new@company.com"], "member", []);
    expect(r).toEqual([
      { email: "new@company.com", status: "invited" },
      { email: "bob@acme.example", status: "already_member" },
      { email: "nope", status: "invalid" },
    ]);
    const [first] = await listInvites(db, alice.orgId);
    await createInvites(db, alice, ["new@company.com"], "admin", [seed.groups.HR]);
    const all = await listInvites(db, alice.orgId);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ token: first.token, role: "admin", groupIds: [seed.groups.HR] });
  });

  it("rejects groups from another org", async () => {
    const { db, seed } = await seededDb();
    await expect(createInvites(db, seed.users.alice, ["x@y.com"], "member", ["00000000-0000-0000-0000-000000000000"]))
      .rejects.toBeInstanceOf(TeamError);
  });

  it("an invited person who signs in with Google joins with the invite's role and groups", async () => {
    const { db, seed } = await seededDb();
    await createInvites(db, seed.users.alice, ["ana@gmail.com"], "member", [seed.groups.HR]);
    const { user } = await signInWithProfile(db, google("ana@gmail.com"));
    expect(user.orgId).toBe(seed.orgId);
    expect(user.role).toBe("member");
    const me = (await listMembers(db, seed.orgId)).find((m) => m.id === user.id)!;
    expect(me.groupIds).toEqual([seed.groups.HR]);
    expect(me.signIn).toEqual(["google"]);
    expect(await listInvites(db, seed.orgId)).toHaveLength(0);
  });

  it("an unverified email can't claim an invite", async () => {
    const { db, seed } = await seededDb();
    await createInvites(db, seed.users.alice, ["ana@contoso.com"], "admin", []);
    const { user } = await signInWithProfile(db, { provider: "microsoft", subject: "t:o", email: "ana@contoso.com", emailVerified: false, name: "x", tenant: "t" });
    expect(user.orgId).not.toBe(seed.orgId);
  });

  it("the invite link sets a password, works once, and can be revoked", async () => {
    const { db, seed } = await seededDb();
    await createInvites(db, seed.users.alice, ["ben@company.com", "cy@company.com"], "member", []);
    const invites = await listInvites(db, seed.orgId);
    const ben = invites.find((i) => i.email === "ben@company.com")!, cy = invites.find((i) => i.email === "cy@company.com")!;
    await expect(acceptInviteWithPassword(db, ben.token, "Ben", "short")).rejects.toThrow(/at least/);
    const user = await acceptInviteWithPassword(db, ben.token, " Ben ", "a-long-password");
    expect(user).toMatchObject({ orgId: seed.orgId, name: "Ben", role: "member" });
    expect(await login(db, "ben@company.com", "a-long-password")).not.toBeNull();
    await expect(acceptInviteWithPassword(db, ben.token, "Ben", "a-long-password")).rejects.toThrow(/expired or was already used/);
    // A password-invite email is unverified, so a Google account can't later take it over.
    await expect(signInWithProfile(db, google("ben@company.com"))).rejects.toBeInstanceOf(SsoError);

    expect(await revokeInvite(db, seed.users.alice, cy.id)).toBe(true);
    expect(await inviteByToken(db, cy.token)).toBeNull();
  });

  it("expired invites don't work", async () => {
    const { db, seed } = await seededDb();
    await createInvites(db, seed.users.alice, ["old@company.com"], "member", []);
    await db.query("UPDATE invites SET expires_at = now() - interval '1 day'");
    const [inv] = await listInvites(db, seed.orgId);
    expect(await inviteByToken(db, inv.token)).toBeNull();
    const { user } = await signInWithProfile(db, google("old@company.com"));
    expect(user.orgId).not.toBe(seed.orgId);
  });
});

describe("members", () => {
  it("keeps at least one admin", async () => {
    const { db, seed } = await seededDb();
    const alice = seed.users.alice;
    await expect(updateMember(db, alice, alice.id, { role: "member" })).rejects.toThrow(/at least one admin/);
    await updateMember(db, alice, seed.users.bob.id, { role: "admin" });
    await updateMember(db, alice, alice.id, { role: "member" });
    expect((await loadUser(db, alice.id))!.role).toBe("member");
  });

  it("deactivated members can't sign in by password or SSO, and can be restored", async () => {
    const { db, seed } = await seededDb();
    const alice = seed.users.alice, bob = seed.users.bob;
    await expect(updateMember(db, alice, alice.id, { active: false })).rejects.toThrow(/yourself/);
    await signInWithProfile(db, google("bob@acme.example"));
    await updateMember(db, alice, bob.id, { active: false });
    expect(await loadUser(db, bob.id)).toBeNull();
    expect(await login(db, "bob@acme.example", "demo1234")).toBeNull();
    await expect(signInWithProfile(db, google("bob@acme.example"))).rejects.toMatchObject({ code: "deactivated" });
    await updateMember(db, alice, bob.id, { active: true });
    expect(await login(db, "bob@acme.example", "demo1234")).not.toBeNull();
  });

  it("sets a member's groups exactly", async () => {
    const { db, seed } = await seededDb();
    const g = seed.groups;
    await updateMember(db, seed.users.alice, seed.users.bob.id, { groupIds: [g.HR, g.Sales] });
    let bob = (await listMembers(db, seed.orgId)).find((m) => m.id === seed.users.bob.id)!;
    expect(bob.groupIds.sort()).toEqual([g.HR, g.Sales].sort());
    await updateMember(db, seed.users.alice, seed.users.bob.id, { groupIds: [] });
    bob = (await listMembers(db, seed.orgId)).find((m) => m.id === seed.users.bob.id)!;
    expect(bob.groupIds).toEqual([]);
  });

  it("deletes only deactivated members, with the documents they own", async () => {
    const { db, seed } = await seededDb();
    const alice = seed.users.alice;
    const owner = (await listMembers(db, seed.orgId)).find((m) => m.id !== alice.id && m.docs > 0)!;
    expect(owner).toBeDefined();
    await expect(deleteMember(db, alice, alice.id)).rejects.toThrow(/yourself/);
    await expect(deleteMember(db, alice, owner.id)).rejects.toThrow(/Deactivate/);
    await updateMember(db, alice, owner.id, { active: false });
    await expect(deleteMember(db, alice, owner.id)).rejects.toThrow(/what happens/);
    await deleteMember(db, alice, owner.id, { documents: "delete" });
    expect((await listMembers(db, seed.orgId)).some((m) => m.id === owner.id)).toBe(false);
    expect((await db.query("SELECT count(*)::int n FROM documents WHERE owner_id=$1", [owner.id])).rows[0].n).toBe(0);
    await expect(deleteMember(db, alice, owner.id)).rejects.toThrow(/not found/);
  });

  describe("handing over documents", () => {
    async function leaver() {
      const { db, seed } = await seededDb();
      const { alice, bob, carol } = seed.users;
      const { docId: privateId } = await ingestDocument(db, {
        orgId: seed.orgId, actor: carol, title: "carol-private", type: "markdown", markdown: "# Mine\n\nThe zebra budget is 42.", groupIds: [] });
      await updateMember(db, alice, carol.id, { active: false });
      const ownerOf = async (id: string) => (await db.query("SELECT owner_id FROM documents WHERE id=$1", [id])).rows[0]?.owner_id;
      return { db, seed, alice, bob, carol, privateId, sharedId: seed.docs["hr-compensation"], ownerOf };
    }

    it("tells the admin shared titles, but only the number of private ones", async () => {
      const { db, seed, carol } = await leaver();
      const m = (await listMembers(db, seed.orgId)).find((x) => x.id === carol.id)!;
      expect(m).toMatchObject({ docs: 3, privateDocs: 1, sharedDocs: ["company-handbook", "hr-compensation"] });
    });

    it("moves shared documents with their text and sharing, and deletes private ones by default", async () => {
      const { db, alice, bob, carol, privateId, sharedId, ownerOf } = await leaver();
      const state = async () => (await db.query(
        `SELECT (SELECT count(*)::int FROM chunks WHERE doc_id=$1) chunks, (SELECT array_agg(group_id) FROM doc_acl WHERE doc_id=$1) acl`, [sharedId])).rows[0];
      const before = await state();
      await deleteMember(db, alice, carol.id, { documents: "transfer", transferTo: bob.id });
      expect(await ownerOf(sharedId)).toBe(bob.id);
      expect(await state()).toEqual(before);
      expect(await ownerOf(privateId)).toBeUndefined();
    });

    it("moves private documents only when asked to", async () => {
      const { db, alice, bob, carol, privateId, ownerOf } = await leaver();
      await deleteMember(db, alice, carol.id, { documents: "transfer", transferTo: bob.id, includePrivate: true });
      expect(await ownerOf(privateId)).toBe(bob.id);
      expect((await db.query("SELECT 1 FROM doc_acl WHERE doc_id=$1", [privateId])).rows).toHaveLength(0);
    });

    it("refuses a deactivated, unknown or outside new owner, and changes nothing", async () => {
      const { db, seed, alice, bob, carol, sharedId, ownerOf } = await leaver();
      const { user: outsider } = await signInWithProfile(db, google("zed@gmail.com"));
      await updateMember(db, alice, bob.id, { active: false });
      for (const transferTo of [bob.id, carol.id, outsider.id, "00000000-0000-4000-8000-000000000000"]) {
        await expect(deleteMember(db, alice, carol.id, { documents: "transfer", transferTo })).rejects.toThrow(/active member/);
      }
      expect(await ownerOf(sharedId)).toBe(carol.id);
      expect((await listMembers(db, seed.orgId)).some((m) => m.id === carol.id)).toBe(true);
    });
  });

  it("can't touch members of another org", async () => {
    const { db, seed } = await seededDb();
    const { user: outsider } = await signInWithProfile(db, google("zed@gmail.com"));
    await expect(updateMember(db, outsider, seed.users.bob.id, { active: false })).rejects.toThrow(/not found/);
    await expect(deleteMember(db, outsider, seed.users.bob.id)).rejects.toThrow(/not found/);
  });
});

describe("groups", () => {
  it("creates, renames, refuses duplicates, and deletes", async () => {
    const { db, seed } = await seededDb();
    const id = await createGroup(db, seed.users.alice, "  Finance  team ");
    expect((await listGroups(db, seed.orgId)).find((g) => g.id === id)?.name).toBe("Finance team");
    await expect(createGroup(db, seed.users.alice, "Finance team")).rejects.toThrow(/already a group/);
    await expect(renameGroup(db, seed.users.alice, id, "HR")).rejects.toThrow(/already a group/);
    await renameGroup(db, seed.users.alice, id, "Finance");
    await expect(createGroup(db, seed.users.alice, "   ")).rejects.toThrow(/name/);
    await deleteGroup(db, seed.users.alice, id);
    expect((await listGroups(db, seed.orgId)).some((g) => g.id === id)).toBe(false);
  });

  it("counts members and shared documents", async () => {
    const { db, seed } = await seededDb();
    const hr = (await listGroups(db, seed.orgId)).find((g) => g.name === "HR")!;
    expect(hr.members).toBeGreaterThan(0);
    expect(hr.docs).toBeGreaterThan(0);
  });
});
