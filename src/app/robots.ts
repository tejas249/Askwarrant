import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Private pages aren't listed here: they carry noindex, which a crawler can only see if it may fetch them.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: "/api/" }, sitemap: `${SITE_URL}/sitemap.xml` };
}
