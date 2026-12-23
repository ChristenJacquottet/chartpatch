/**
 * Generate 1280×640 Open Graph images (SPEC.md §16.2) from the real blocks, via the /og/<slug>
 * frames of a running production build. Output: apps/web/public/og/<slug>.png (each < 1 MB).
 */
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const base = process.env.CHARTPATCH_BENCH_URL ?? "http://localhost:3000";
const out = path.resolve(import.meta.dirname, "../apps/web/public/og");
const SLUGS = [
  "home",
  "bar-basic",
  "bar-grouped",
  "bar-stacked",
  "line-time-series",
  "area-time-series",
  "donut-share",
  "scatter-correlation",
  "kpi-single",
  "kpi-trend",
  "data-table",
];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1280, height: 640 },
  deviceScaleFactor: 1,
  reducedMotion: "reduce",
  colorScheme: "light",
});
for (const slug of SLUGS) {
  await page.goto(`${base}/og/${slug}?theme=light`, { waitUntil: "load" });
  await page
    .locator(
      "[data-og-frame] .recharts-surface, [data-og-frame] table, [data-og-frame] p.tabular-nums",
    )
    .first()
    .waitFor();
  await page.evaluate(() => document.fonts.ready);
  const file = path.join(out, `${slug}.png`);
  await page.locator("[data-og-frame]").screenshot({ path: file });
  const size = statSync(file).size;
  if (size > 1024 * 1024) throw new Error(`${slug}.png is ${size} bytes; the limit is 1 MB.`);
  console.log(`${slug}.png ${(size / 1024).toFixed(0)} KiB`);
}
await browser.close();
