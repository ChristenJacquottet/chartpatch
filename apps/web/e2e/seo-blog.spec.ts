import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const VIDEO_SHOWCASE_SLUG = "watch-patch-catch-chart-crimes";

const BLOG_SLUGS = [
  VIDEO_SHOWCASE_SLUG,
  "why-we-stopped-sending-database-rows-to-llms-for-charts",
  "chartpatch-vs-assistant-ui-evilcharts-json-render-gpt-vis",
  "seven-chart-crimes-llms-commit-and-how-to-catch-them",
  "postgres-drizzle-cube-metabase-to-ai-charts-in-3-lines",
] as const;

async function readJsonLd(page: Page): Promise<Record<string, unknown>[]> {
  const rawBlocks = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((nodes) => nodes.map((n) => n.textContent ?? ""));
  const items: Record<string, unknown>[] = [];
  for (const raw of rawBlocks) {
    const parsed = JSON.parse(raw) as Record<string, unknown> | Record<string, unknown>[];
    if (Array.isArray(parsed)) {
      items.push(...parsed);
    } else {
      items.push(parsed);
    }
  }
  return items;
}

test.describe("technical SEO & blog", () => {
  test("serves /sitemap.xml with core routes, blog posts, and no localhost URLs", async ({
    request,
  }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("xml");
    const xml = await res.text();
    expect(xml).toContain("<urlset");
    expect(xml).toContain("/charts/bar-basic");
    expect(xml).toContain("/docs/mcp");
    expect(xml).toContain("/docs/privacy");
    expect(xml).toContain("/blog");
    for (const slug of BLOG_SLUGS) {
      expect(xml, slug).toContain(`/blog/${slug}`);
    }
    expect(xml).not.toMatch(/localhost|127\.0\.0\.1/i);
  });

  test("serves /robots.txt with disallow rules and canonical sitemap", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    const text = await res.text();
    expect(text).toContain("Disallow: /api/");
    expect(text).toContain("Disallow: /preview/");
    expect(text).toContain("Disallow: /bench/");
    expect(text).toMatch(/^Sitemap:\s+https?:\/\/\S+\/sitemap\.xml$/m);
    expect(text).not.toMatch(/localhost|127\.0\.0\.1/i);
  });

  test("home page exposes WebSite and SoftwareApplication JSON-LD and blog links", async ({
    page,
  }) => {
    await page.goto("/");
    const schemas = await readJsonLd(page);
    const website = schemas.find((s) => s["@type"] === "WebSite");
    const app = schemas.find((s) => s["@type"] === "SoftwareApplication");
    expect(website).toBeDefined();
    expect(website?.name).toBe("Chartpatch");
    expect(String(website?.url ?? "")).not.toMatch(/localhost|127\.0\.0\.1/i);
    expect(app).toBeDefined();
    expect(app?.name).toBe("Chartpatch");
    expect(app?.softwareVersion).toBe("0.1.0-preview.2");

    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonical).toBeTruthy();
    expect(canonical).not.toMatch(/localhost|127\.0\.0\.1/i);

    const footerBlog = page.getByRole("contentinfo").getByRole("link", { name: "Blog" });
    await expect(footerBlog).toHaveAttribute("href", "/blog");
    const footerPrivacy = page.getByRole("contentinfo").getByRole("link", { name: "Privacy" });
    await expect(footerPrivacy).toHaveAttribute("href", "/docs/privacy");
    const deeperBlog = page.locator("#explore").getByRole("link", { name: /Chartpatch Blog/i });
    await expect(deeperBlog).toHaveAttribute("href", "/blog");
  });

  test("/llms.txt lists all blog posts and each /blog/<slug>.md serves markdown", async ({
    request,
  }) => {
    const llms = await request.get("/llms.txt");
    expect(llms.status()).toBe(200);
    const text = await llms.text();
    expect(text).toContain("## Blog");
    expect(text.indexOf("## Blog")).toBeGreaterThan(text.indexOf("## Examples"));
    expect(text.indexOf("## Optional")).toBeGreaterThan(text.indexOf("## Blog"));
    expect(text.slice(0, text.indexOf("## Optional"))).toContain("/docs/privacy.md");

    const privacyMd = await request.get("/docs/privacy.md");
    expect(privacyMd.status()).toBe(200);
    expect(privacyMd.headers()["content-type"]).toContain("text/markdown");
    expect(await privacyMd.text()).toContain("apps/web/lib/analytics.ts");

    for (const slug of BLOG_SLUGS) {
      expect(text, slug).toContain(`/blog/${slug}.md`);
      const md = await request.get(`/blog/${slug}.md`);
      expect(md.status(), slug).toBe(200);
      expect(md.headers()["content-type"], slug).toContain("text/markdown");
      const body = await md.text();
      expect(body, slug).toMatch(/^#\s+\S+/m);
    }
  });

  for (const path of ["/blog", ...BLOG_SLUGS.map((slug) => `/blog/${slug}`)]) {
    test(`metadata, overflow, and axe: ${path}`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);

      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(canonical, `${path} canonical`).toBeTruthy();
      expect(canonical, `${path} canonical`).not.toMatch(/localhost|127\.0\.0\.1/i);
      const ogTitle = await page.locator('meta[property="og:title"]').getAttribute("content");
      const ogDescription = await page
        .locator('meta[property="og:description"]')
        .getAttribute("content");
      expect(ogTitle, `${path} og:title`).toBeTruthy();
      expect(ogDescription, `${path} og:description`).toBeTruthy();

      if (path !== "/blog") {
        const schemas = await readJsonLd(page);
        const posting = schemas.find((s) => s["@type"] === "BlogPosting");
        expect(posting, `${path} BlogPosting JSON-LD`).toBeDefined();
        expect(posting?.headline).toBeTruthy();
        expect(posting?.datePublished).toBeTruthy();
      }

      for (const width of [375, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await page.waitForLoadState("load");
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${path} at ${width}px`).toBe(0);
      }

      for (const theme of ["light", "dark"]) {
        await page.goto(`${path}?theme=${theme}`);
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        await page.waitForTimeout(300);
        const results = await new AxeBuilder({ page }).analyze();
        expect(
          results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
          `${path} ${theme}`,
        ).toEqual([]);
      }
    });
  }

  test("video showcase post renders 4 MP4 videos, posters, players, downloads, VideoObject JSON-LD, and /md route", async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));

    const path = `/blog/${VIDEO_SHOWCASE_SLUG}`;
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await page.waitForLoadState("load");

    const mdRoute = await request.get(`/md/blog/${VIDEO_SHOWCASE_SLUG}`);
    expect(mdRoute.status()).toBe(200);
    expect(mdRoute.headers()["content-type"]).toContain("text/markdown");
    expect(await mdRoute.text()).toContain("Watch Patch Catch Chart Crimes");

    const schemas = await readJsonLd(page);
    const posting = schemas.find((s) => s["@type"] === "BlogPosting");
    const videoObjects = schemas.filter((s) => s["@type"] === "VideoObject");
    expect(posting, "BlogPosting JSON-LD").toBeDefined();
    expect(videoObjects, "VideoObject JSON-LD count").toHaveLength(4);
    for (const item of videoObjects) {
      expect(item.name).toBeTruthy();
      expect(item.description).toBeTruthy();
      expect(String(item.contentUrl)).toMatch(/^https?:\/\/.+\/videos\/.+\.mp4$/);
      expect(String(item.contentUrl)).not.toMatch(/localhost|127\.0\.0\.1/i);
      const thumbs = item.thumbnailUrl as string[];
      expect(Array.isArray(thumbs) && thumbs.length > 0).toBe(true);
      expect(String(thumbs[0])).toMatch(/^https?:\/\/.+\/videos\/posters\/.+\.png$/);
      expect(String(thumbs[0])).not.toMatch(/localhost|127\.0\.0\.1/i);
      expect(item.uploadDate).toBe("2026-12-27T00:00:00Z");
      expect(String(item.duration)).toMatch(/^PT\d+S$/);
    }

    const videos = page.locator("video");
    await expect(videos).toHaveCount(4);

    // Check rendered box proportions at desktop width (16:9 hero, 1:1 square, two 9:16 vertical).
    await page.setViewportSize({ width: 1440, height: 900 });
    const expectedRatios = [16 / 9, 1, 9 / 16, 9 / 16];
    for (let i = 0; i < expectedRatios.length; i++) {
      const box = await videos.nth(i).boundingBox();
      expect(box, `video ${i} bounding box`).not.toBeNull();
      const actualRatio = box!.width / box!.height;
      expect(Math.abs(actualRatio - expectedRatios[i]!), `video ${i} aspect ratio`).toBeLessThan(
        0.05,
      );
    }

    const videoMeta = await videos.evaluateAll((nodes) =>
      nodes.map((node) => {
        const video = node as HTMLVideoElement;
        const source = video.querySelector("source");
        return {
          muted: video.muted,
          captions: video.querySelector("track[kind=captions]")?.getAttribute("src"),
          playsInline: video.playsInline,
          preload: video.getAttribute("preload"),
          ariaLabel: video.getAttribute("aria-label"),
          poster: video.getAttribute("poster"),
          src: source?.getAttribute("src") ?? video.getAttribute("src"),
          type: source?.getAttribute("type"),
          canPlayMp4: video.canPlayType('video/mp4; codecs="avc1.640028"'),
        };
      }),
    );

    for (const meta of videoMeta) {
      expect(meta.muted, "Play must be heard").toBe(false);
      expect(meta.playsInline).toBe(true);
      expect(meta.preload).toBe("metadata");
      expect(meta.ariaLabel).toBeTruthy();
      expect(meta.poster).toMatch(/^\/videos\/posters\/.+\.png$/);
      expect(meta.src).toMatch(/^\/videos\/.+\.mp4$/);
      expect(meta.type).toBe("video/mp4");

      const posterRes = await request.get(meta.poster!);
      expect(posterRes.status(), meta.poster!).toBe(200);
      expect(posterRes.headers()["content-type"], meta.poster!).toContain("image/png");
      expect((await posterRes.body()).byteLength, meta.poster!).toBeGreaterThan(10_000);

      expect(meta.captions).toMatch(/^\/videos\/captions\/.+\.vtt$/);
      const captionsRes = await request.get(meta.captions!);
      expect(captionsRes.status(), meta.captions!).toBe(200);
      expect(captionsRes.headers()["content-type"], meta.captions!).toContain("text/vtt");
      expect(await captionsRes.text()).toMatch(/^WEBVTT/);

      const mp4Res = await request.get(meta.src!);
      expect(mp4Res.status(), meta.src!).toBe(200);
      expect(mp4Res.headers()["content-type"], meta.src!).toContain("video/mp4");
      expect((await mp4Res.body()).byteLength, meta.src!).toBeGreaterThan(100_000);
    }

    // When the browser includes H.264 decoding, wait for metadata and assert dimensions loaded.
    if (videoMeta.every((m) => m.canPlayMp4 !== "")) {
      await expect
        .poll(async () =>
          videos.evaluateAll((nodes) =>
            nodes.every((n) => {
              const v = n as HTMLVideoElement;
              return v.readyState >= 1 && v.videoWidth > 0 && v.videoHeight > 0;
            }),
          ),
        )
        .toBe(true);
    }

    // The browser's own controls are off, so every clip needs a deck that does their job.
    const players = page.getByRole("group", { name: /^Player:/ });
    await expect(players).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const deck = players.nth(i);
      for (const name of ["Play", "Captions", "Mute", "Full screen"]) {
        await expect(deck.getByRole("button", { name, exact: true })).toBeVisible();
      }
      await expect(deck.getByRole("slider", { name: "Seek" })).toBeVisible();
    }
    const deck = players.first();
    await deck.getByRole("button", { name: "Mute" }).click();
    await expect(deck.getByRole("button", { name: "Mute" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await videos.first().evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    await deck.getByRole("button", { name: "Captions" }).click();
    expect(await videos.first().evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode)).toBe(
      "showing",
    );

    // They all talk, so starting one stops the one before it. Chromium without H.264 says so.
    await deck.getByRole("button", { name: "Play" }).click();
    if (videoMeta.every((m) => m.canPlayMp4 !== "")) {
      await expect(deck.getByRole("button", { name: "Pause" })).toBeVisible();
      await players.nth(1).getByRole("button", { name: "Play" }).click();
      await expect(players.nth(1).getByRole("button", { name: "Pause" })).toBeVisible();
      await expect(deck.getByRole("button", { name: "Play" })).toBeVisible();
      await players.nth(1).getByRole("button", { name: "Pause" }).click();
    } else {
      await expect(deck.getByRole("alert")).toContainText("Download the MP4 instead");
    }

    const downloadLinks = page.getByRole("link", { name: /^Download MP4:/ });
    await expect(downloadLinks).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const link = downloadLinks.nth(i);
      await expect(link).toHaveAttribute("href", /^\/videos\/.+\.mp4$/);
      await expect(link).toHaveAttribute("download", /\.mp4$/);
    }

    expect(consoleErrors, "console errors").toEqual([]);
    expect(pageErrors, "page errors").toEqual([]);
  });

  test("each video card copies the post it shows and opens the right composer", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      navigator.clipboard.writeText = async (text) => {
        document.documentElement.dataset.copied = text;
      };
    });
    await page.goto(`/blog/${VIDEO_SHOWCASE_SLUG}`);
    const copied = () => page.evaluate(() => document.documentElement.dataset.copied ?? "");
    const cards = page.locator("article[id]");
    await expect(cards).toHaveCount(4);

    for (const [i, platform] of [
      "Product demo · 16:9",
      "X / Twitter · 1:1",
      "Shorts / Reels · 9:16",
      "LinkedIn · 9:16",
    ].entries()) {
      const card = cards.nth(i);
      await expect(card.locator("header")).toContainText(platform);
      await card.getByRole("button", { name: "Copy post" }).click();
      await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
      const post = await copied();
      expect(post.endsWith("chartpatch.dev")).toBe(true);
      const shown = ((await card.textContent()) ?? "").replace(/\s+/g, " ");
      for (const line of post.split("\n").filter(Boolean)) expect(shown).toContain(line);
    }

    await cards.first().getByRole("button", { name: "Copy link" }).click();
    await expect.poll(copied).toMatch(/\/blog\/watch-patch-catch-chart-crimes#launch-hero-16x9$/);

    await expect(page.getByRole("link", { name: /Share on X/ })).toHaveAttribute(
      "href",
      /^https:\/\/x\.com\/intent\/post\?text=/,
    );
    await expect(page.getByRole("link", { name: /Share on LinkedIn/ })).toHaveAttribute(
      "href",
      /^https:\/\/www\.linkedin\.com\/sharing\/share-offsite\/\?url=https/,
    );
  });

  test("privacy doc renders transparently with 0 overflow, axe clean in light/dark, and 0 PostHog requests", async ({
    page,
  }) => {
    const analyticsRequests: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (/posthog\.com|\/capture\/?/i.test(url)) analyticsRequests.push(url);
    });

    const response = await page.goto("/docs/privacy");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "apps/web/lib/analytics.ts on GitHub" }),
    ).toHaveAttribute(
      "href",
      "https://github.com/ChristenJacquottet/chartpatch/blob/main/apps/web/lib/analytics.ts",
    );

    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/docs/privacy");
      await page.waitForLoadState("load");
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `/docs/privacy at ${width}px`).toBe(0);
    }

    for (const theme of ["light", "dark"]) {
      await page.goto(`/docs/privacy?theme=${theme}`);
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page }).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
        `/docs/privacy ${theme}`,
      ).toEqual([]);
    }

    expect(analyticsRequests, "no PostHog requests without key").toEqual([]);
  });
});
