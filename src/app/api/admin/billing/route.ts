import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAdmin, handle } from "@/lib/api";
import { billingEnabled, checkoutUrl, portalUrl } from "@/lib/billing";

/** POST /api/admin/billing { go: "checkout" | "portal" } -> { url } on Stripe. */
export async function POST(req: Request) {
  const a = await apiAdmin();
  if ("error" in a) return a.error;
  const b = z.object({ go: z.enum(["checkout", "portal"]) }).safeParse(await req.json().catch(() => null));
  if (!billingEnabled() || !b.success) return NextResponse.json({ error: "not available" }, { status: 404 });
  return handle(async () => ({ url: await (b.data.go === "checkout" ? checkoutUrl : portalUrl)(a.db, a.user) }));
}
