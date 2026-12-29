import type { MetadataRoute } from "next";
import { allBlogPosts } from "@/lib/blog";
import { DOC_ORDER } from "@/lib/docs";
import { BLOCKS } from "@/lib/examples";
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

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = canonicalOrigin();
  const posts = allBlogPosts();

  return [
    {
      url: `${origin}/`,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: `${origin}/charts`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    ...BLOCKS.map((slug) => ({
      url: `${origin}/charts/${slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    {
      url: `${origin}/blocks`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${origin}/playground`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${origin}/examples`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${origin}/examples/workbench`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${origin}/examples/patchboard`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/examples/high-density`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/examples/chat`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/examples/dashboard`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${origin}/examples/ai-sdk-starter`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    {
      url: `${origin}/docs`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${origin}/cloud`,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    ...DOC_ORDER.filter(Boolean).map((slug) => ({
      url: `${origin}/docs/${slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    {
      url: `${origin}/blog`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    ...posts.map((post) => ({
      url: `${origin}/blog/${post.slug}`,
      lastModified: new Date(`${post.publishedAt}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.85,
    })),
  ];
}
