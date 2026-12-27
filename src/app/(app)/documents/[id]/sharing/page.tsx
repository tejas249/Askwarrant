import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Users } from "@/components/icons";
import { SharingForm } from "@/components/SharingForm";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/api";
import { getSharing } from "@/lib/sharing";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sharing" };

/** Owner only: anyone else, admins included, gets a 404. */
export default async function SharingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const sharing = isUuid(id) ? await getSharing(await getDb(), user, id) : null;
  if (!sharing) notFound();
  return (
    <div className="narrow">
      <div className="crumbs"><Link href="/documents">Documents</Link><ChevronRight size={13} /><span>{sharing.title}</span></div>
      <div className="page-head">
        <div className="eyebrow"><Users size={14} /> Sharing</div>
        <h1>Who can read this</h1>
        <p className="sub">Choose who can get answers from &ldquo;{sharing.title}&rdquo;. You can always read it. Changes apply to the next question anyone asks.</p>
      </div>
      <SharingForm id={id} groups={sharing.groups} people={sharing.people} />
    </div>
  );
}
