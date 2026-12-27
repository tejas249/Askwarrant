import { billingEnabled, handleEvent, verifyWebhook } from "@/lib/billing";
import { getDb } from "@/lib/db";

/** POST /api/billing/webhook — called by Stripe. A failure returns 500, so Stripe tries again. */
export async function POST(req: Request) {
  if (!billingEnabled()) return Response.json({ error: "not available" }, { status: 404 });
  const event = verifyWebhook(await req.text(), req.headers.get("stripe-signature"));
  if (!event) return Response.json({ error: "bad signature" }, { status: 400 });
  await handleEvent(await getDb(), event);
  return Response.json({ received: true });
}
