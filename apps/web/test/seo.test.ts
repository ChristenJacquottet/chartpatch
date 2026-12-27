import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "../app/robots";
import sitemap from "../app/sitemap";
import { serializeJsonLd } from "../components/json-ld";
import { BLOG_SLUGS } from "../lib/blog";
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
      "https://chartpatch.dev/examples/workbench",
      "https://chartpatch.dev/examples/liveboard",
      "https://chartpatch.dev/examples/high-density",
      "https://chartpatch.dev/examples/chat",
      "https://chartpatch.dev/examples/dashboard",
      "https://chartpatch.dev/examples/ai-sdk-starter",
      "https://chartpatch.dev/docs",
      ...DOC_ORDER.filter(Boolean).map((slug) => `https://chartpatch.dev/docs/${slug}`),
      "https://chartpatch.dev/blog",
      ...BLOG_SLUGS.map((slug) => `https://chartpatch.dev/blog/${slug}`),
    ];

    expect(BLOCKS).toHaveLength(14);
    expect(BLOG_SLUGS).toHaveLength(4);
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
