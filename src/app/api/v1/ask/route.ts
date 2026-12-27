import { z } from "zod";
import { keyUser } from "@/lib/api-keys";
import { ask, type AskEvent } from "@/lib/ask";
import { recentTurns } from "@/lib/conversations";
import { hit, LIMITS, tooMany } from "@/lib/ratelimit";
import { SITE_URL } from "@/lib/site";

export const maxDuration = 60;
const Body = z.object({ question: z.string().trim().min(3).max(1000), conversation_id: z.string().uuid().optional() });

/** POST /api/v1/ask { question, conversation_id? } -> { answer, refused, sources, conversation_id } */
export async function POST(req: Request) {
  const a = await keyUser(req);
  if ("error" in a) return a.error;
  const v = await hit(a.db, `ask:${a.user.id}`, LIMITS.askPerUser);
  if (!v.ok) return tooMany(v, "questions");
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return Response.json({ error: "Send JSON with a question of 3 to 1000 characters, and optionally a conversation_id." }, { status: 400 });
  const { question, conversation_id: id } = b.data;
  const past = id ? await recentTurns(a.db, a.user, id) : null;
  if (id && !past) return Response.json({ error: "Conversation not found" }, { status: 404 });

  let sources: Extract<AskEvent, { type: "sources" }>["sources"] = [], done: Extract<AskEvent, { type: "done" }> | undefined;
  try {
    for await (const ev of ask(a.db, a.user, question, { conversation: id ? { id, past: past! } : "new" })) {
      if (ev.type === "sources") sources = ev.sources;
      if (ev.type === "done") done = ev;
    }
  } catch (e) {
    console.error("[api] ask failed", e);
    return Response.json({ error: "Something went wrong answering that." }, { status: 500 });
  }
  if (!done) return Response.json({ error: "Something went wrong answering that." }, { status: 500 });
  // Only the passages the answer cites, numbered as they are in its text.
  const cited = new Set([...done.answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
  return Response.json({
    answer: done.answer, refused: done.refused, conversation_id: done.conversationId,
    sources: sources.filter((s) => cited.has(s.n)).map((s) => ({ n: s.n, title: s.docTitle, section: s.heading, document_id: s.docId, url: `${SITE_URL}/sources/${s.chunkId}` })),
  });
}
