import type { MetadataRoute } from "next";
import { PRODUCTION_ORIGIN } from "@/lib/install";
import { siteUrl } from "@/lib/site-url";

export const dynamic = "force-static";

function canonicalOrigin(): string {
  const configured = siteUrl();
  if (!configured) return PRODUCTION_ORIGIN;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured)) {
    return PRODUCTION_ORIGIN;
  }
  return configured;
}

export default function robots(): MetadataRoute.Robots {
  const origin = canonicalOrigin();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/preview/", "/bench/"],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
