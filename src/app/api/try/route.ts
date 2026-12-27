import { z } from "zod";
import { ask } from "@/lib/ask";
import { getDb } from "@/lib/db";
import { demoUser, withinDemoBudget } from "@/lib/demo";
import { clientIp, hit, LIMITS, tooMany } from "@/lib/ratelimit";
import { DEMO_KEYS } from "@/content/demo";

export const maxDuration = 60;
const Body = z.object({ question: z.string().trim().min(3).max(300), as: z.enum(DEMO_KEYS) });

/** The public demo's version of /api/ask: no sign-in, sample documents only, and nothing is saved. */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Questions here can be 3 to 300 characters." }, { status: 400 });
  const v = await hit(await getDb(), `try:${clientIp(req)}`, LIMITS.tryPerIp);
  if (!v.ok) return tooMany(v, "questions");

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (ev: object) => controller.enqueue(enc.encode(JSON.stringify(ev) + "\n"));
      try {
        const db = await getDb();
        const user = await demoUser(db, parsed.data.as);
        const basic = !(await withinDemoBudget(db));
        if (basic) send({ type: "basic" });
        for await (const ev of ask(db, user, parsed.data.question, { publicDemo: true, aiPolicy: basic ? "local" : undefined })) send(ev);
      } catch (e) {
        console.error("demo ask failed", e);
        send({ type: "error", message: "Something went wrong answering that." });
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
