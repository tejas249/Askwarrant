import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { listGroups, listInvites, listMembers } from "@/lib/team";
import { enabledProviders } from "@/lib/oauth";
import { emailEnabled } from "@/lib/mail";
import { TeamView } from "@/components/TeamView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  const user = await requireUser();
  if (user.role !== "admin") notFound();
  const db = await getDb();
  const [members, groups, invites] = await Promise.all([
    listMembers(db, user.orgId), listGroups(db, user.orgId), listInvites(db, user.orgId),
  ]);
  return <TeamView me={user.id} members={members} groups={groups} invites={invites} sso={enabledProviders()} email={emailEnabled()} />;
}
