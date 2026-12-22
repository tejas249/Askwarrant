import Link from "next/link";
import { LandingNav } from "@/components/landing/Motion";
import { SiteFooter } from "@/components/SiteFooter";
import { GUIDES } from "@/content/guides";
import { pageMeta } from "@/lib/site";
import { currentUser } from "@/lib/session";

export const metadata = pageMeta({
  title: "Guides to private AI search over company documents", path: "/guides",
  description: "Practical guides to AI answers from company documents: access rules, HR policy questions, runbooks and choosing a tool.",
});

export default async function Guides() {
  const user = await currentUser();
  return (
    <>
      <LandingNav signedIn={!!user} />
      <main className="trust-main">
        <h1>Guides</h1>
        <p className="sub">Getting useful AI answers from company documents, without showing people things they shouldn&apos;t see.</p>
        <div className="guide-list">
          {GUIDES.map((g) => <Link key={g.slug} href={`/guides/${g.slug}`} className="card"><h2>{g.heading}</h2><p>{g.description}</p></Link>)}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
