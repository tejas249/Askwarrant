import { describe, expect, it } from "vitest";
import { createMemoryDb } from "../src/lib/db";
import { login } from "../src/lib/auth";
import { profileFromClaims, safeNext, MS_CONSUMER_TENANT, type Profile } from "../src/lib/oauth";
import { signInWithProfile, SsoError } from "../src/lib/sso";
import { seededDb } from "./helpers";

const g = (over: Partial<Profile> = {}): Profile => ({
  provider: "google", subject: "g-1", email: "ana@acme.com", emailVerified: true, name: "Ana", tenant: "acme.com", ...over,
});

describe("SSO sign-in", () => {
  it("first person from a company creates its org as admin; colleagues join as members", async () => {
    const db = await createMemoryDb();
    const a = await signInWithProfile(db, g());
    expect(a.created).toBe(true);
    expect(a.user.role).toBe("admin");
    const org = (await db.query("SELECT name FROM orgs WHERE id=$1", [a.user.orgId])).rows[0];
    expect(org.name).toBe("Acme");

    const b = await signInWithProfile(db, g({ subject: "g-2", email: "ben@acme.com", name: "Ben" }));
    expect(b.user.orgId).toBe(a.user.orgId);
    expect(b.user.role).toBe("member");
  });

  it("returns the same user on the next sign-in", async () => {
    const db = await createMemoryDb();
    const first = await signInWithProfile(db, g());
    const again = await signInWithProfile(db, g());
    expect(again).toEqual({ user: first.user, created: false });
  });

  it("gives personal accounts a workspace of their own", async () => {
    const db = await createMemoryDb();
    const a = await signInWithProfile(db, g({ email: "ana@gmail.com", tenant: null }));
    const b = await signInWithProfile(db, g({ subject: "g-2", email: "ben@gmail.com", name: "Ben", tenant: null }));
    expect(a.user.orgId).not.toBe(b.user.orgId);
    expect(b.user.role).toBe("admin");
  });

  it("keeps Google and Microsoft tenants apart", async () => {
    const db = await createMemoryDb();
    const a = await signInWithProfile(db, g());
    const m = await signInWithProfile(db, { provider: "microsoft", subject: "t:o", email: "cy@acme.com", emailVerified: false, name: "Cy", tenant: "acme.com" });
    expect(m.user.orgId).not.toBe(a.user.orgId);
  });

  it("links a verified email to the existing account, which keeps its org and password", async () => {
    const { db, seed } = await seededDb();
    const r = await signInWithProfile(db, g({ email: "bob@acme.example", tenant: "acme.example" }));
    expect(r.created).toBe(false);
    expect(r.user.id).toBe(seed.users.bob.id);
    expect(await login(db, "bob@acme.example", "demo1234")).not.toBeNull();
  });

  it("refuses an unverified email that belongs to someone else", async () => {
    const { db } = await seededDb();
    await expect(signInWithProfile(db, { provider: "microsoft", subject: "evil:1", email: "bob@acme.example", emailVerified: false, name: "x", tenant: "evil" }))
      .rejects.toBeInstanceOf(SsoError);
  });

  it("never lets a verified sign-in take over an account made from an unverified email", async () => {
    const db = await createMemoryDb();
    await signInWithProfile(db, { provider: "microsoft", subject: "evil:1", email: "ana@acme.com", emailVerified: false, name: "x", tenant: "evil" });
    await expect(signInWithProfile(db, g())).rejects.toBeInstanceOf(SsoError);
  });

  it("SSO-only users can't sign in with a password", async () => {
    const db = await createMemoryDb();
    await signInWithProfile(db, g());
    expect(await login(db, "ana@acme.com", "")).toBeNull();
    expect(await login(db, "ana@acme.com", "anything")).toBeNull();
  });
});

describe("ID token claims", () => {
  const now = 1_800_000_000;
  const exp = { clientId: "client", nonce: "n", now };
  const google = { iss: "https://accounts.google.com", aud: "client", sub: "123", exp: now + 300, nonce: "n", email: "Ana@Acme.com", email_verified: true, hd: "acme.com", name: "Ana" };
  const tid = "11111111-2222-3333-4444-555555555555";
  const ms = { iss: `https://login.microsoftonline.com/${tid}/v2.0`, aud: "client", sub: "s", oid: "o", tid, exp: now + 300, nonce: "n", preferred_username: "cy@contoso.com", name: "Cy" };

  it("maps a Google Workspace account", () => {
    expect(profileFromClaims("google", google, exp)).toEqual({
      provider: "google", subject: "123", email: "ana@acme.com", emailVerified: true, name: "Ana", tenant: "acme.com",
    });
  });
  it("treats a Google account without hd, or with an unverified email, as personal", () => {
    expect(profileFromClaims("google", { ...google, hd: undefined }, exp).tenant).toBeNull();
    expect(profileFromClaims("google", { ...google, email_verified: false }, exp).tenant).toBeNull();
  });
  it("rejects a wrong audience, issuer, nonce or an expired token", () => {
    expect(() => profileFromClaims("google", { ...google, aud: "other" }, exp)).toThrow(/audience/);
    expect(() => profileFromClaims("google", { ...google, iss: "https://evil.example" }, exp)).toThrow(/issuer/);
    expect(() => profileFromClaims("google", { ...google, nonce: "x" }, exp)).toThrow(/nonce/);
    expect(() => profileFromClaims("google", { ...google, exp: now - 3600 }, exp)).toThrow(/expired/);
    expect(() => profileFromClaims("microsoft", { ...ms, iss: "https://login.microsoftonline.com/other/v2.0" }, exp)).toThrow(/issuer/);
  });
  it("maps a Microsoft work account, trusting its email only with xms_edov", () => {
    const p = profileFromClaims("microsoft", ms, exp);
    expect(p).toMatchObject({ subject: `${tid}:o`, email: "cy@contoso.com", emailVerified: false, tenant: tid });
    expect(profileFromClaims("microsoft", { ...ms, xms_edov: true }, exp).emailVerified).toBe(true);
  });
  it("treats personal Microsoft accounts as personal", () => {
    const t = MS_CONSUMER_TENANT;
    const p = profileFromClaims("microsoft", { ...ms, tid: t, iss: `https://login.microsoftonline.com/${t}/v2.0`, email: "cy@outlook.com" }, exp);
    expect(p).toMatchObject({ tenant: null, emailVerified: true });
  });
});

describe("post-login redirect", () => {
  it("only allows same-site paths", () => {
    expect(safeNext("/documents")).toBe("/documents");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "", null]) expect(safeNext(bad)).toBe("/ask");
  });
});
