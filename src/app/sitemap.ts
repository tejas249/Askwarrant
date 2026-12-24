import type { MetadataRoute } from "next";
import { GUIDES } from "@/content/guides";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL }, { url: `${SITE_URL}/try` }, { url: `${SITE_URL}/guides` },
    ...GUIDES.map((g) => ({ url: `${SITE_URL}/guides/${g.slug}`, lastModified: g.updated })),
    { url: `${SITE_URL}/privacy` },
  ];
}
