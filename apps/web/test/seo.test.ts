import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "../app/robots";
import sitemap from "../app/sitemap";
import { serializeJsonLd } from "../components/json-ld";
import { BLOG_SLUGS, getBlogPost } from "../lib/blog";
import {
  buildVideoObjectSchema,
  getBlogVideos,
  postText,
  shareHref,
  WATCH_PATCH_VIDEOS_SLUG,
} from "../lib/blog-videos";
import { DOC_ORDER } from "../lib/docs";
import { BLOCKS } from "../lib/examples";

const SITE_ENV_KEYS = [
  "CHARTPATCH_SITE_URL",
  "NEXT_PUBLIC_CHARTPATCH_SITE_URL",
  "VERCEL_ENV",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "VERCEL_URL",
  "RAILWAY_PUBLIC_DOMAIN",
] as const;

const VALID_CHANGE_FREQUENCIES = new Set([
  "always",
  "hourly",
  "daily",
  "weekly",
  "monthly",
  "yearly",
  "never",
]);

function stubSiteEnv(overrides: Partial<Record<(typeof SITE_ENV_KEYS)[number], string>> = {}) {
  for (const key of SITE_ENV_KEYS) {
    vi.stubEnv(key, overrides[key] ?? "");
  }
}

afterEach(() => vi.unstubAllEnvs());

describe("sitemap", () => {
  it.each([
    ["explicit CHARTPATCH_SITE_URL", { CHARTPATCH_SITE_URL: "https://chartpatch.dev" }],
    [
      "inlined NEXT_PUBLIC_CHARTPATCH_SITE_URL",
      { NEXT_PUBLIC_CHARTPATCH_SITE_URL: "https://chartpatch.dev" },
    ],
    ["unset environment", {}],
    ["local dev origin", { CHARTPATCH_SITE_URL: "http://localhost:3000" }],
    [
      "Vercel production deployment",
      {
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "chartpatch.dev",
        VERCEL_URL: "chartpatch-abc.vercel.app",
      },
    ],
  ])("emits canonical production URLs under %s", (_label, env) => {
    stubSiteEnv(env);
    const entries = sitemap();
    expect(entries.length).toBeGreaterThan(0);

    for (const entry of entries) {
      expect(entry.url.startsWith("https://chartpatch.dev")).toBe(true);
      expect(entry.url).not.toContain("localhost");
      expect(entry.url).not.toContain("vercel.app");
      expect(VALID_CHANGE_FREQUENCIES.has(entry.changeFrequency ?? "")).toBe(true);
      expect(typeof entry.priority).toBe("number");
      expect(entry.priority!).toBeGreaterThanOrEqual(0);
      expect(entry.priority!).toBeLessThanOrEqual(1);
    }
  });

  it("includes every public chart, example, docs, and blog route without duplicates", () => {
    stubSiteEnv({ CHARTPATCH_SITE_URL: "https://chartpatch.dev" });
    const entries = sitemap();
    const urls = entries.map((entry) => entry.url);
    expect(new Set(urls).size).toBe(urls.length);

    const expectedUrls = [
      "https://chartpatch.dev/",
      "https://chartpatch.dev/charts",
      ...BLOCKS.map((slug) => `https://chartpatch.dev/charts/${slug}`),
      "https://chartpatch.dev/blocks",
      "https://chartpatch.dev/playground",
      "https://chartpatch.dev/examples",
      "https://chartpatch.dev/examples/workbench",
      "https://chartpatch.dev/examples/patchboard",
      "https://chartpatch.dev/examples/high-density",
      "https://chartpatch.dev/examples/chat",
      "https://chartpatch.dev/examples/dashboard",
      "https://chartpatch.dev/examples/ai-sdk-starter",
      "https://chartpatch.dev/docs",
      ...DOC_ORDER.filter(Boolean).map((slug) => `https://chartpatch.dev/docs/${slug}`),
      "https://chartpatch.dev/cloud",
      "https://chartpatch.dev/blog",
      ...BLOG_SLUGS.map((slug) => `https://chartpatch.dev/blog/${slug}`),
    ];

    expect(BLOCKS).toHaveLength(14);
    expect(BLOG_SLUGS).toHaveLength(5);
    expect(BLOG_SLUGS).toContain(WATCH_PATCH_VIDEOS_SLUG);
    expect(DOC_ORDER).toContain("privacy");
    expect(urls).toContain("https://chartpatch.dev/docs/privacy");
    for (const expected of expectedUrls) {
      expect(urls).toContain(expected);
    }

    for (const slug of BLOG_SLUGS) {
      const postEntry = entries.find((e) => e.url === `https://chartpatch.dev/blog/${slug}`);
      expect(postEntry?.lastModified).toBeInstanceOf(Date);
      const modified = postEntry?.lastModified;
      expect(modified instanceof Date && !Number.isNaN(modified.getTime())).toBe(true);
    }
  });
});

describe("robots", () => {
  it.each([
    ["explicit CHARTPATCH_SITE_URL", { CHARTPATCH_SITE_URL: "https://chartpatch.dev" }],
    ["unset environment", {}],
    ["local dev origin", { CHARTPATCH_SITE_URL: "http://localhost:3000" }],
    [
      "Vercel production deployment",
      {
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "chartpatch.dev",
        VERCEL_URL: "chartpatch-abc.vercel.app",
      },
    ],
  ])("emits canonical sitemap and disallow rules under %s", (_label, env) => {
    stubSiteEnv(env);
    const result = robots();
    expect(result.sitemap).toBe("https://chartpatch.dev/sitemap.xml");
    expect(result.sitemap).not.toContain("localhost");
    expect(result.sitemap).not.toContain("vercel.app");

    const rules = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rules).toEqual({
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/preview/", "/bench/"],
    });
  });
});

describe("serializeJsonLd", () => {
  it("escapes <, U+2028, and U+2029 while preserving valid JSON", () => {
    const payload = {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: "</script><script>alert(1)</script>",
      description: "Line\u2028separator\u2029and <b>tag</b>",
      keywords: ["chart", "a<b"],
    };

    const serialized = serializeJsonLd(payload);
    expect(serialized).not.toContain("<");
    expect(serialized).not.toContain("</script>");
    expect(serialized).not.toContain("\u2028");
    expect(serialized).not.toContain("\u2029");
    expect(serialized).toContain("\\u003c/script>");
    expect(serialized).toContain("\\u2028");
    expect(serialized).toContain("\\u2029");
    expect(JSON.parse(serialized)).toEqual(payload);
  });

  it("serializes arrays of schemas cleanly", () => {
    const schemas = [
      { "@context": "https://schema.org", "@type": "WebSite", name: "Chartpatch" },
      { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Chartpatch" },
    ];
    const serialized = serializeJsonLd(schemas);
    expect(JSON.parse(serialized)).toEqual(schemas);
  });
});

describe("blog video showcase", () => {
  const publicDir = path.resolve(import.meta.dirname, "../public");

  it("attaches all four launch videos with existing MP4 and poster assets", () => {
    const post = getBlogPost(WATCH_PATCH_VIDEOS_SLUG);
    expect(post).not.toBeNull();
    expect(post?.publishedAt).toBe("2026-12-27");

    const videos = post?.videos ?? [];
    expect(videos).toEqual(getBlogVideos(WATCH_PATCH_VIDEOS_SLUG));
    expect(videos).toHaveLength(4);
    expect(videos.map((v) => v.aspect)).toEqual(["16/9", "1/1", "9/16", "9/16"]);

    for (const video of videos) {
      expect(video.src).toMatch(/^\/videos\/.+\.mp4$/);
      expect(video.poster).toMatch(/^\/videos\/posters\/.+\.png$/);
      const mp4Path = path.join(publicDir, video.src);
      const posterPath = path.join(publicDir, video.poster);
      expect(existsSync(mp4Path), video.src).toBe(true);
      expect(existsSync(posterPath), video.poster).toBe(true);
      expect(statSync(mp4Path).size, video.src).toBeGreaterThan(0);
      expect(statSync(posterPath).size, video.poster).toBeGreaterThan(0);
    }
  });

  it("captions every video with what Patch says, inside the length it advertises", () => {
    for (const video of getBlogVideos(WATCH_PATCH_VIDEOS_SLUG) ?? []) {
      const vtt = readFileSync(path.join(publicDir, video.captions), "utf8");
      expect(vtt.startsWith("WEBVTT\n\n"), video.captions).toBe(true);
      expect(vtt, video.captions).toContain("chartpatch.dev");
      const ends = [...vtt.matchAll(/--> 00:(\d\d\.\d{3})/g)].map(([, at]) => Number(at));
      expect(ends.length, video.captions).toBeGreaterThan(4);
      expect(Math.max(...ends), video.captions).toBeLessThanOrEqual(
        Number.parseFloat(video.duration),
      );
    }
  });

  it("gives each platform one post that fits and one honest way to share it", () => {
    const videos = getBlogVideos(WATCH_PATCH_VIDEOS_SLUG) ?? [];
    expect(videos.map((v) => v.platform)).toEqual(["demo", "x", "shorts", "linkedin"]);
    const pageUrl = `https://chartpatch.dev/blog/${WATCH_PATCH_VIDEOS_SLUG}`;

    for (const video of videos) {
      const post = postText(video);
      expect(post.startsWith(`${video.title}\n\n`), video.id).toBe(true);
      expect(post.endsWith("\n\nchartpatch.dev"), video.id).toBe(true);
      // docs/brand.md: Patch never quotes a value, and nothing claims what we cannot show.
      expect(post, video.id).not.toMatch(/[$€£]\d|\b100%|\bfirst\b|\bofficial\b/i);

      const share = shareHref(video, pageUrl);
      if (video.platform === "x") {
        // X counts every address as 23 characters.
        expect(post.replace("chartpatch.dev", "x".repeat(23)).length).toBeLessThanOrEqual(280);
        expect(new URL(share!).searchParams.get("text")).toBe(post);
      } else if (video.platform === "linkedin") {
        expect(new URL(share!).searchParams.get("url")).toBe(pageUrl);
      } else {
        expect(share, video.id).toBeNull();
      }
    }
  });

  it("states the size of the file people download", () => {
    for (const video of getBlogVideos(WATCH_PATCH_VIDEOS_SLUG) ?? []) {
      const { size } = statSync(path.join(publicDir, video.src));
      expect(video.fileSize, video.src).toBe(`${(size / 1e6).toFixed(1)} MB`);
    }
  });

  it("builds valid escaped VideoObject JSON-LD with canonical HTTPS URLs", () => {
    const videos = getBlogVideos(WATCH_PATCH_VIDEOS_SLUG) ?? [];
    expect(videos).toHaveLength(4);

    const schemas = videos.map((video) =>
      buildVideoObjectSchema(video, {
        origin: "https://chartpatch.dev",
        pageUrl: `https://chartpatch.dev/blog/${WATCH_PATCH_VIDEOS_SLUG}`,
        uploadDate: "2026-12-27",
      }),
    );

    const serialized = serializeJsonLd(schemas);
    expect(serialized).not.toContain("<");
    expect(serialized).not.toMatch(/localhost|127\.0\.0\.1/i);

    const parsed = JSON.parse(serialized) as Record<string, unknown>[];
    expect(parsed).toHaveLength(4);
    for (const item of parsed) {
      expect(item["@context"]).toBe("https://schema.org");
      expect(item["@type"]).toBe("VideoObject");
      expect(item.encodingFormat).toBe("video/mp4");
      expect(item.uploadDate).toBe("2026-12-27T00:00:00Z");
      expect(String(item.contentUrl)).toMatch(/^https:\/\/chartpatch\.dev\/videos\/.+\.mp4$/);
      expect(Array.isArray(item.thumbnailUrl)).toBe(true);
      expect(String((item.thumbnailUrl as string[])[0])).toMatch(
        /^https:\/\/chartpatch\.dev\/videos\/posters\/.+\.png$/,
      );
      expect(String(item.embedUrl)).toMatch(
        /^https:\/\/chartpatch\.dev\/blog\/watch-patch-catch-chart-crimes#.+$/,
      );
      expect(String(item.duration)).toMatch(/^PT\d+S$/);
    }
  });
});
