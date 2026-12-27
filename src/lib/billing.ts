import crypto from "node:crypto";
import type { Db } from "./db";
import type { User } from "./auth";
import { audit } from "./audit";
import { SITE_URL } from "./site";
import { TeamError } from "./team";

/** Paid plans through Stripe. Without its keys there are no plans and no limits. */
export const billingEnabled = () => !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID && process.env.STRIPE_WEBHOOK_SECRET);
export const freeLimits = () => ({ people: Number(process.env.FREE_MAX_PEOPLE ?? 5), documents: Number(process.env.FREE_MAX_DOCUMENTS ?? 50) });

const USED = {
  people: "(SELECT count(*) FROM users WHERE org_id=$1 AND deactivated_at IS NULL) + (SELECT count(*) FROM invites WHERE org_id=$1 AND accepted_at IS NULL AND expires_at > now())",
  documents: "(SELECT count(*) FROM documents WHERE org_id=$1)",
};
export interface Billing { plan: "free" | "paid"; used: { people: number; documents: number }; limits: { people: number; documents: number } }
export async function getBilling(db: Db, orgId: string): Promise<Billing> {
  const r = (await db.query(`SELECT plan, (${USED.people})::int AS people, ${USED.documents}::int AS documents FROM orgs WHERE id=$1`, [orgId])).rows[0];
  return { plan: r.plan === "paid" ? "paid" : "free", used: { people: r.people, documents: r.documents }, limits: freeLimits() };
}

/** Throws when a free workspace has no room left. What's already there always stays usable. */
export async function requireRoom(db: Db, orgId: string, what: "people" | "documents"): Promise<void> {
  if (!billingEnabled()) return;
  const b = await getBilling(db, orgId);
  if (b.plan === "free" && b.used[what] >= b.limits[what]) {
    throw new TeamError(`The free plan covers ${b.limits[what]} ${what}. An admin can upgrade in Settings.`, 402);
  }
}

async function stripe(method: "GET" | "POST" | "DELETE", path: string, params: Record<string, string> = {}): Promise<any> {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method, signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
    body: method === "POST" ? new URLSearchParams(params) : undefined,
  });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`stripe ${path.split("/")[1]} ${res.status}: ${r.error?.code ?? ""}`), { code: r.error?.code });
  return r;
}
const friendly = <T>(p: Promise<T>): Promise<T> => p.catch((e) => { console.error("[billing]", e.message); throw new TeamError("Couldn't reach the payment service. Please try again.", 502); });
const orgRow = async (db: Db, id: string) => (await db.query<{ plan: string; stripe_customer: string | null; stripe_subscription: string | null }>("SELECT plan, stripe_customer, stripe_subscription FROM orgs WHERE id=$1", [id])).rows[0];

/** Where to pay. Card details are only ever entered on Stripe's own page. */
export async function checkoutUrl(db: Db, admin: User): Promise<string> {
  const o = await orgRow(db, admin.orgId);
  if (o.plan === "paid") throw new TeamError("This workspace is already on the paid plan.", 409);
  return (await friendly(stripe("POST", "/checkout/sessions", {
    mode: "subscription", "line_items[0][price]": process.env.STRIPE_PRICE_ID!, "line_items[0][quantity]": "1",
    ...(o.stripe_customer ? { customer: o.stripe_customer } : { customer_email: admin.email }),
    "subscription_data[metadata][org_id]": admin.orgId, success_url: `${SITE_URL}/settings?upgraded=1`, cancel_url: `${SITE_URL}/settings`,
  }))).url;
}
/** Stripe's page for invoices, cards and cancelling. */
export async function portalUrl(db: Db, admin: User): Promise<string> {
  const o = await orgRow(db, admin.orgId);
  if (!o.stripe_customer) throw new TeamError("There's nothing to manage yet.", 409);
  return (await friendly(stripe("POST", "/billing_portal/sessions", { customer: o.stripe_customer, return_url: `${SITE_URL}/settings` }))).url;
}

/** Checks a webhook really came from Stripe, recently. */
export function verifyWebhook(body: string, header: string | null, now = Date.now()): any | null {
  const parts = (header ?? "").split(",").map((p) => p.split("=", 2)), t = Number(parts.find(([k]) => k === "t")?.[1]);
  if (!t || Math.abs(now / 1000 - t) > 300) return null;
  const want = crypto.createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET!).update(`${t}.${body}`).digest();
  const ok = parts.some(([k, v]) => { if (k !== "v1" || !v) return false; const got = Buffer.from(v, "hex"); return got.length === want.length && crypto.timingSafeEqual(got, want); });
  try { return ok ? JSON.parse(body) : null; } catch { return null; }
}

/** Events can arrive twice or out of order, so each one only prompts a look at how the subscription stands now. */
export async function handleEvent(db: Db, event: any): Promise<void> {
  const o = event.data?.object ?? {};
  const id = event.type === "checkout.session.completed" ? o.subscription : String(event.type).startsWith("customer.subscription.") ? o.id : null;
  if (typeof id !== "string") return;
  const s = await stripe("GET", `/subscriptions/${encodeURIComponent(id)}`);
  const orgId = s.metadata?.org_id;
  if (typeof orgId !== "string" || !/^[0-9a-f-]{36}$/i.test(orgId)) return;
  const org = await orgRow(db, orgId);
  if (!org) return;
  // past_due: Stripe is still retrying the card, so don't cut anyone off yet.
  const paid = ["active", "trialing", "past_due"].includes(s.status);
  if (!paid && org.stripe_subscription !== id) return;
  await db.tx(async (t) => {
    await t.query("UPDATE orgs SET plan=$2, stripe_customer=$3, stripe_subscription=$4 WHERE id=$1", [orgId, paid ? "paid" : "free", s.customer, paid ? id : null]);
    if ((org.plan === "paid") !== paid) await audit(t, { orgId, name: "Stripe" }, "billing.changed", paid ? "Paid plan" : "Free plan");
  });
}

/** Before a workspace is deleted, so nobody keeps paying for it. */
export async function cancelSubscription(db: Db, orgId: string): Promise<void> {
  const o = await orgRow(db, orgId);
  if (!o?.stripe_subscription) return;
  if (!process.env.STRIPE_SECRET_KEY) throw new TeamError("This workspace has a paid plan that can't be cancelled from here. Ask whoever runs this server.", 409);
  try { await stripe("DELETE", `/subscriptions/${o.stripe_subscription}`); } catch (e) {
    if ((e as { code?: string }).code !== "resource_missing") { console.error("[billing]", e); throw new TeamError("Couldn't cancel the paid plan, so nothing was deleted. Please try again.", 502); }
  }
}
