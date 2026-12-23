import { describe, expect, it } from "vitest";
import { resolveSiteUrl } from "../lib/site-url";

const production = {
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "chartpatch.vercel.app",
  VERCEL_URL: "chartpatch-preview-123.vercel.app",
};

describe("resolveSiteUrl", () => {
  it("uses the production domain, not the deployment URL, on a Vercel production deployment", () => {
    expect(resolveSiteUrl(production)).toBe("https://chartpatch.vercel.app");
  });

  it("keeps a preview on its own deployment URL", () => {
    expect(resolveSiteUrl({ ...production, VERCEL_ENV: "preview" })).toBe(
      "https://chartpatch-preview-123.vercel.app",
    );
  });

  it("prefers the origin inlined at build time over the host variables", () => {
    expect(
      resolveSiteUrl({
        ...production,
        VERCEL_ENV: "preview",
        NEXT_PUBLIC_CHARTPATCH_SITE_URL: "https://chartpatch.vercel.app",
      }),
    ).toBe("https://chartpatch.vercel.app");
  });

  it("lets an explicit runtime value win, without its trailing slash", () => {
    expect(
      resolveSiteUrl({
        ...production,
        NEXT_PUBLIC_CHARTPATCH_SITE_URL: "https://built.example.com",
        CHARTPATCH_SITE_URL: "https://docs.example.com/",
      }),
    ).toBe("https://docs.example.com");
  });

  it("falls back to the Railway domain", () => {
    expect(resolveSiteUrl({ RAILWAY_PUBLIC_DOMAIN: "demo.example.com" })).toBe(
      "https://demo.example.com",
    );
  });

  it("returns nothing when no origin is configured, so callers choose the local default", () => {
    expect(resolveSiteUrl({})).toBeUndefined();
    expect(resolveSiteUrl({ CHARTPATCH_SITE_URL: "", VERCEL_URL: "" })).toBeUndefined();
  });
});
