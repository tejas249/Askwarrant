import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ChevronRight } from "@/components/icons";
import { LandingNav } from "@/components/landing/Motion";
import { SiteFooter } from "@/components/SiteFooter";
import { GUIDES, guide, type Block } from "@/content/guides";
import { jsonLd, pageMeta, SITE_NAME, SITE_URL } from "@/lib/site";
import { currentUser } from "@/lib/session";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = guide((await params).slug);
  return g ? pageMeta({ title: g.title, description: g.description, path: `/guides/${g.slug}`, article: g }) : {};
}

function Part({ b }: { b: Block }) {
  if (typeof b === "string") return <p>{b}</p>;
  if ("list" in b) return <ul>{b.list.map((x) => <li key={x}>{x}</li>)}</ul>;
  return (
    <div className="card table-card">
      <table className="stack">
        <thead><tr>{b.table.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>{b.table.rows.map((r) => (
          <tr key={r[0]}>{r.map((c, i) => i === 0 ? <td key={i} className="lead">{c}</td> : <td key={i} data-label={b.table.head[i]}>{c}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default async function GuidePage({ params }: Props) {
  const g = guide((await params).slug);
  if (!g) notFound();
  const user = await currentUser();
  const url = `${SITE_URL}/guides/${g.slug}`;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "Article", headline: g.heading, description: g.description, datePublished: g.published, dateModified: g.updated, mainEntityOfPage: url,
            image: `${SITE_URL}/opengraph-image`, author: { "@type": "Organization", name: SITE_NAME, url: SITE_URL }, publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL } },
          { "@type": "BreadcrumbList", itemListElement: [
            { "@type": "ListItem", position: 1, name: "Guides", item: `${SITE_URL}/guides` },
            { "@type": "ListItem", position: 2, name: g.heading, item: url } ] },
        ],
      })} />
      <LandingNav signedIn={!!user} />
      <main className="trust-main prose">
        <nav className="crumbs" aria-label="Breadcrumb"><Link href="/guides">Guides</Link><ChevronRight size={13} /><span>{g.heading}</span></nav>
        <article>
          <h1>{g.heading}</h1>
          <p className="mute small">Updated <time dateTime={g.updated}>{new Date(g.updated).toLocaleDateString("en", { dateStyle: "long", timeZone: "UTC" })}</time></p>
          <p className="guide-intro">{g.intro}</p>
          {g.sections.map((s) => <section key={s.heading}><h2>{s.heading}</h2>{s.body.map((b, i) => <Part key={i} b={b} />)}</section>)}
          {g.links && <section><h2>Sources</h2><ul>{g.links.map((l) => <li key={l.href}><a className="link" href={l.href}>{l.label}</a></li>)}</ul></section>}
        </article>
        <div className="card guide-cta"><p><b>Askwarrant</b> answers questions from your documents, shows its sources, and only uses what each person may read.</p><Link href="/#product" className="btn primary">See how it works <ArrowRight size={15} /></Link></div>
        <h2>More guides</h2>
        <ul>{GUIDES.filter((x) => x !== g).map((x) => <li key={x.slug}><Link className="link" href={`/guides/${x.slug}`}>{x.heading}</Link></li>)}</ul>
      </main>
      <SiteFooter />
    </>
  );
}
