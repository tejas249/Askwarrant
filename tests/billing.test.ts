import crypto from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Db } from "../src/lib/db";
import type { SeedResult } from "../src/lib/seed";
import { deleteWorkspace } from "../src/lib/account";
import { checkoutUrl, getBilling, handleEvent, verifyWebhook } from "../src/lib/billing";
import { ingestDocument } from "../src/lib/ingest";
import { createInvites } from "../src/lib/team";
import { seededDb } from "./helpers";

let db: Db, seed: SeedResult;
beforeAll(async () => { ({ db, seed } = await seededDb()); });
afterAll(() => db.close());
beforeEach(() => { vi.stubEnv("STRIPE_SECRET_KEY", "sk"); vi.stubEnv("STRIPE_PRICE_ID", "price"); vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec"); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const add = (title: string) => ingestDocument(db, { orgId: seed.orgId, actor: seed.users.bob, title, type: "text", markdown: `Text of ${title}.` });

it("accepts only recent events signed with our secret", () => {
  const t = 1_800_000_000, body = '{"type":"x"}', sign = (s: string, at = t) => `t=${at},v0=zz,v1=${crypto.createHmac("sha256", s).update(`${at}.${body}`).digest("hex")}`;
  expect(verifyWebhook(body, sign("whsec"), t * 1000)).toEqual({ type: "x" });
  expect(verifyWebhook(body, sign("other"), t * 1000)).toBeNull();
  expect(verifyWebhook(body + " ", sign("whsec"), t * 1000)).toBeNull();
  expect(verifyWebhook(body, sign("whsec"), (t + 301) * 1000)).toBeNull();
  expect(verifyWebhook(body, null)).toBeNull();
});

it("limits a free workspace, and follows the subscription's current state", async () => {
  const used = (await getBilling(db, seed.orgId)).used;
  vi.stubEnv("FREE_MAX_DOCUMENTS", String(used.documents)); vi.stubEnv("FREE_MAX_PEOPLE", String(used.people));
  await expect(add("one more")).rejects.toMatchObject({ status: 402 });
  await expect(createInvites(db, seed.users.alice, ["new@x.test"], "member", [])).rejects.toMatchObject({ status: 402 });
  // With billing off there are no limits.
  vi.stubEnv("STRIPE_SECRET_KEY", ""); expect((await add("no billing")).status).toBe("created"); vi.stubEnv("STRIPE_SECRET_KEY", "sk");

  let status = "active";
  const f = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/checkout/sessions")) return Response.json({ url: "https://checkout.stripe.com/x" });
    if (init.method === "DELETE") return Response.json({ id: "sub_1", status: "canceled" });
    return Response.json({ id: url.split("/").at(-1), customer: "cus_1", status, metadata: { org_id: seed.orgId } });
  });
  vi.stubGlobal("fetch", f);
  expect(await checkoutUrl(db, seed.users.alice)).toBe("https://checkout.stripe.com/x");
  expect(String(f.mock.calls[0][1].body)).toContain(`subscription_data%5Bmetadata%5D%5Borg_id%5D=${seed.orgId}`);
  await handleEvent(db, { type: "checkout.session.completed", data: { object: { subscription: "sub_1" } } });
  expect((await getBilling(db, seed.orgId)).plan).toBe("paid");
  expect((await add("one more")).status).toBe("created");
  await expect(checkoutUrl(db, seed.users.alice)).rejects.toMatchObject({ status: 409 });
  // An old subscription ending doesn't touch the current one.
  status = "canceled";
  await handleEvent(db, { type: "customer.subscription.deleted", data: { object: { id: "sub_0" } } });
  expect((await getBilling(db, seed.orgId)).plan).toBe("paid");
  await handleEvent(db, { type: "customer.subscription.deleted", data: { object: { id: "sub_1" } } });
  expect((await getBilling(db, seed.orgId)).plan).toBe("free");

  // Deleting a workspace cancels its plan first, and stops if that fails.
  status = "active"; await handleEvent(db, { type: "customer.subscription.updated", data: { object: { id: "sub_1" } } });
  const name = (await db.query("SELECT name FROM orgs WHERE id=$1", [seed.orgId])).rows[0].name, quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async () => Response.json({ error: { code: "x" } }, { status: 500 }));
  await expect(deleteWorkspace(db, seed.users.alice, name, { password: "demo1234" })).rejects.toThrow(/nothing was deleted/);
  vi.stubGlobal("fetch", f); quiet.mockRestore();
  await deleteWorkspace(db, seed.users.alice, name, { password: "demo1234" });
  expect(f.mock.calls.at(-1)).toMatchObject(["https://api.stripe.com/v1/subscriptions/sub_1", { method: "DELETE" }]);
  expect((await db.query("SELECT 1 FROM documents")).rows).toHaveLength(0);
});
