import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/api";
import { getConversation } from "@/lib/conversations";
import { AskView } from "../AskView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ask" };

/** A saved chat. Only the person who asked can open it. */
export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const chat = isUuid(id) ? await getConversation(await getDb(), user, id) : null;
  if (!chat) notFound();
  return <AskView user={user} chat={chat} />;
}
