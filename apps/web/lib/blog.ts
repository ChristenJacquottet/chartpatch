import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { type BlogVideo, getBlogVideos, WATCH_PATCH_VIDEOS_SLUG } from "@/lib/blog-videos";
import { PRODUCTION_ORIGIN, registryOrigin } from "@/lib/install";
import { siteUrl } from "@/lib/site-url";

export type { BlogVideo } from "@/lib/blog-videos";

const contentDir = path.resolve(process.cwd(), "content/blog");

export interface BlogPost {
  slug: string;
  title: string;
  description: string;
  publishedAt: string;
  author: string;
  readingTime: string;
  tags: string[];
  body: string;
  videos?: readonly BlogVideo[];
}

export const BLOG_SLUGS: readonly string[] = [
  WATCH_PATCH_VIDEOS_SLUG,
  "why-we-stopped-sending-database-rows-to-llms-for-charts",
  "chartpatch-vs-assistant-ui-evilcharts-json-render-gpt-vis",
  "seven-chart-crimes-llms-commit-and-how-to-catch-them",
  "postgres-drizzle-cube-metabase-to-ai-charts-in-3-lines",
];

function stripQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function parseTags(raw: string | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim().replace(/^\[/, "").replace(/\]$/, "");
  return trimmed
    .split(",")
    .map((tag) => stripQuotes(tag.trim()))
    .filter(Boolean);
}

function parse(slug: string, raw: string): BlogPost {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw);
  const meta: Record<string, string> = {};
  for (const line of (match?.[1] ?? "").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      meta[line.slice(0, colon).trim()] = stripQuotes(line.slice(colon + 1).trim());
    }
  }
  const videos = getBlogVideos(slug);
  return {
    slug,
    title: meta.title ?? slug,
    description: meta.description ?? "",
    publishedAt: meta.publishedAt ?? "",
    author: meta.author ?? "Chartpatch",
    readingTime: meta.readingTime ?? "",
    tags: parseTags(meta.tags),
    body: match ? raw.slice(match[0].length) : raw,
    ...(videos ? { videos } : {}),
  };
}

export function getBlogPost(slug: string): BlogPost | null {
  if (!BLOG_SLUGS.includes(slug)) return null;
  const file = path.join(contentDir, `${slug}.md`);
  if (!existsSync(file)) return null;
  // Checked-in Markdown keeps production install URLs for GitHub readers; rewrite to the active registry origin.
  const raw = readFileSync(file, "utf8")
    .replaceAll("https://chartpatch.dev/r/", () => `${registryOrigin()}/r/`)
    .replaceAll("https://chartpatch.vercel.app/r/", () => `${registryOrigin()}/r/`);
  return parse(slug, raw);
}

export function allBlogPosts(): BlogPost[] {
  return BLOG_SLUGS.map((slug) => getBlogPost(slug)).filter(
    (post): post is BlogPost => post !== null,
  );
}

export function blogHref(slug: string): string {
  return `/blog/${slug}`;
}

/** Public canonical origin for SEO metadata and JSON-LD, never emitting localhost. */
export function canonicalOrigin(): string {
  const configured = siteUrl();
  if (!configured || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured)) {
    return PRODUCTION_ORIGIN;
  }
  return configured;
}

/** Format an ISO YYYY-MM-DD publish date deterministically in UTC across SSR and client. */
export function formatPublishedDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}
