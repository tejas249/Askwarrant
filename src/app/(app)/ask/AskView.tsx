import { Chat, type Turn } from "@/components/Chat";
import { getDb } from "@/lib/db";
import type { User } from "@/lib/auth";
import { listConversations, type SavedTurn } from "@/lib/conversations";
import { READABLE_DOCS_SQL } from "@/lib/retrieve";
import { getPrivacy } from "@/lib/privacy";

const toTurn = (t: SavedTurn): Turn => ({
  question: t.question, searched: t.searchQuery ?? undefined, answer: t.answer, sources: t.sources, done: true, refused: t.refused,
  messageId: t.messageId, latencyMs: t.latencyMs ?? undefined, costUsd: t.costUsd, verification: t.verification, rating: t.rating ?? undefined,
});

export async function AskView({ user, chat }: { user: User; chat?: { id: string; turns: SavedTurn[] } }) {
  const db = await getDb();
  const [counts, { reviewSince }, chats] = await Promise.all([
    db.query<{ n: number; demo: boolean }>(
      `SELECT count(*)::int AS n, coalesce(bool_or(d.title='company-handbook'), false) AS demo FROM documents d WHERE d.id IN (${READABLE_DOCS_SQL})`, [user.orgId, user.id]),
    getPrivacy(db, user.orgId), listConversations(db, user),
  ]);
  const { n, demo } = counts.rows[0];
  return <div className="chat-page"><Chat key={chat?.id ?? "new"} chatId={chat?.id ?? null} initial={chat?.turns.map(toTurn) ?? []} chats={chats}
    reviewed={!!reviewSince} docCount={n} suggest={demo} firstName={user.name.split(" ")[0]} /></div>;
}
