import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { AskView } from "./AskView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ask" };

export default async function AskPage() {
  return <AskView user={await requireUser()} />;
}
