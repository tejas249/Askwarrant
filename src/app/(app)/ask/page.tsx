import type { Metadata } from "next";
import { Chat } from "@/components/Chat";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { READABLE_DOCS_SQL } from "@/lib/retrieve";
import { getPrivacy } from "@/lib/privacy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ask" };

export default async function AskPage() {
  const user = await requireUser();
  const { n, demo } = (await (await getDb()).query<{ n: number; demo: boolean }>(
    `SELECT count(*)::int AS n, coalesce(bool_or(d.title='company-handbook'), false) AS demo FROM documents d WHERE d.id IN (${READABLE_DOCS_SQL})`, [user.orgId, user.id])).rows[0];
  const { reviewSince } = await getPrivacy(await getDb(), user.orgId);
  return <div className="chat-page"><Chat reviewed={!!reviewSince} docCount={n} suggest={demo} firstName={user.name.split(" ")[0]} /></div>;
}
