import { describe, expect, it } from "vitest";
import { login, loadUser } from "../src/lib/auth";
import {
  acceptInviteWithPassword, createGroup, createInvites, deleteGroup, inviteByToken, listGroups, listInvites,
  deleteMember, listMembers, renameGroup, revokeInvite, TeamError, updateMember,
} from "../src/lib/team";
import { signInWithProfile, SsoError } from "../src/lib/sso";
import type { Profile } from "../src/lib/oauth";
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

    expect(await revokeInvite(db, seed.orgId, cy.id)).toBe(true);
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
    await deleteMember(db, alice, owner.id);
    expect((await listMembers(db, seed.orgId)).some((m) => m.id === owner.id)).toBe(false);
    expect((await db.query("SELECT count(*)::int n FROM documents WHERE owner_id=$1", [owner.id])).rows[0].n).toBe(0);
    await expect(deleteMember(db, alice, owner.id)).rejects.toThrow(/not found/);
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
    const id = await createGroup(db, seed.orgId, "  Finance  team ");
    expect((await listGroups(db, seed.orgId)).find((g) => g.id === id)?.name).toBe("Finance team");
    await expect(createGroup(db, seed.orgId, "Finance team")).rejects.toThrow(/already a group/);
    await expect(renameGroup(db, seed.orgId, id, "HR")).rejects.toThrow(/already a group/);
    await renameGroup(db, seed.orgId, id, "Finance");
    await expect(createGroup(db, seed.orgId, "   ")).rejects.toThrow(/name/);
    await deleteGroup(db, seed.orgId, id);
    expect((await listGroups(db, seed.orgId)).some((g) => g.id === id)).toBe(false);
  });

  it("counts members and shared documents", async () => {
    const { db, seed } = await seededDb();
    const hr = (await listGroups(db, seed.orgId)).find((g) => g.name === "HR")!;
    expect(hr.members).toBeGreaterThan(0);
    expect(hr.docs).toBeGreaterThan(0);
  });
});
