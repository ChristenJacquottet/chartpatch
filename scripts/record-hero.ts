// Run from the workspace root against a local, production fixture server.
// Raw captures and drafts stay out of the public site. See docs/launch/hero-recording.md.
import { mkdir, mkdtemp } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const port = process.argv[2] ?? "3000";
if (!/^\d{1,5}$/.test(port)) throw new Error("Expected a local port.");
const origin = `http://localhost:${port}`;
const pack = path.resolve(".release/launch-pack");
await mkdir(pack, { recursive: true });
const dir = await mkdtemp(path.join(pack, "capture-"));
const browser = await chromium.launch();
try {
  const size = { width: 1440, height: 900 };
  const context = await browser.newContext({
    viewport: size,
    recordVideo: { dir, size },
    colorScheme: "light",
    reducedMotion: "no-preference",
    permissions: ["clipboard-write"],
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  const page = await context.newPage();
  const hold = (ms: number) => page.waitForTimeout(ms);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto(`${origin}/examples/chat`);
  const badge = page.getByText("Scripted demo · sample data", { exact: true });
  await badge.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await badge.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 106));
  const revenue = button("Show monthly revenue for the last 12 months");
  await revenue.hover();
  await hold(1100);
  await revenue.click();
  await page.locator(".recharts-line").first().waitFor();
  await hold(1700);
  await button("Show it as bars").click();
  await page.locator(".recharts-bar-rectangle").first().waitFor();
  await hold(2000);
  const box = await badge.boundingBox();
  if (!box || box.y < 61 || box.y + box.height > size.height)
    throw new Error("Scripted label clipped.");
  await page.goto(`${origin}/charts/bar-stacked`);
  await page.locator(".recharts-bar-rectangle").first().waitFor();
  await page.evaluate(() => window.scrollTo(0, 183));
  await hold(2300);
  await page
    .locator("#install")
    .evaluate((el) =>
      window.scrollBy({ top: el.getBoundingClientRect().top - 220, behavior: "smooth" }),
    );
  await hold(1200);
  await button("Copy install command").click();
  await button("Copied").waitFor();
  await hold(1300);
  await context.close();
  console.log("Raw capture:", await page.video()?.path());
} finally {
  await browser.close();
}
