import type { Metadata } from "next";

/** The public address used in canonical links, the sitemap and share cards. */
export const SITE_URL = (process.env.APP_URL
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")).replace(/\/$/, "");
export const SITE_NAME = "Askwarrant";

// Set on every page: a page's own openGraph object replaces the layout's, image included.
const IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: "Askwarrant: ask your company documents, get answers you can check" };

/** Title, description, canonical link and share card for a public page. */
export function pageMeta(o: { title: string; description: string; path: string; article?: { published: string; updated: string } }): Metadata {
  return {
    title: o.title, description: o.description, alternates: { canonical: o.path },
    openGraph: {
      title: o.title, description: o.description, url: o.path, siteName: SITE_NAME, locale: "en_US", images: [IMAGE],
      ...(o.article ? { type: "article" as const, publishedTime: o.article.published, modifiedTime: o.article.updated } : { type: "website" as const }),
    },
    twitter: { card: "summary_large_image", title: o.title, description: o.description, images: [IMAGE] },
  };
}

/** Pages behind sign-in, and one-time links: never in search results. */
export const PRIVATE: Metadata = { robots: { index: false, follow: false } };

export const jsonLd = (data: object) => ({ __html: JSON.stringify(data).replace(/</g, "\\u003c") });
