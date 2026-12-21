import { z } from "zod";
import { apiUser } from "@/lib/api";
import { ask } from "@/lib/ask";
import { hit, LIMITS, tooMany } from "@/lib/ratelimit";

export const maxDuration = 60;
const Body = z.object({ question: z.string().trim().min(3).max(1000) });

/** Streams newline-delimited JSON events: sources → token* → done. */
export async function POST(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const v = hit(`ask:${a.user.id}`, LIMITS.askPerUser);
  if (!v.ok) return tooMany(v, "questions");
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "question must be 3-1000 characters" }, { status: 400 });

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const ev of ask(a.db, a.user, parsed.data.question)) controller.enqueue(enc.encode(JSON.stringify(ev) + "\n"));
      } catch (e) {
        console.error("ask failed", e);
        controller.enqueue(enc.encode(JSON.stringify({ type: "error", message: "Something went wrong answering that." }) + "\n"));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
