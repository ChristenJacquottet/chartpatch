// Run from the workspace root against a local, production fixture server.
// Raw captures and encoded reels stay under .release/launch-pack/reels/ (out of the public site).
// Usage: pnpm exec tsx scripts/record-reels.ts <port> [all|1|2|3|4]
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { chromium, type Locator, type Page } from "@playwright/test";

const SIZE = { width: 540, height: 960 } as const;
const REEL_IDS = ["1", "2", "3", "4"] as const;
type ReelId = (typeof REEL_IDS)[number];

interface ReelSpec {
  id: ReelId;
  slug: string;
  run: (page: Page, origin: string) => Promise<void>;
}

const port = process.argv[2] ?? "3000";
if (!/^\d{1,5}$/.test(port)) throw new Error("Expected a local port.");

const selection = process.argv[3] ?? "all";
if (selection !== "all" && !REEL_IDS.includes(selection as ReelId)) {
  throw new Error("Expected reel selector: all, 1, 2, 3, or 4.");
}

const origin = `http://localhost:${port}`;
const reelsDir = path.resolve(".release/launch-pack/reels");

const hold = (page: Page, ms: number) => page.waitForTimeout(ms);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function scrollBelowHeader(locator: Locator, offset = 76) {
  await locator.evaluate((el, topOffset) => {
    window.scrollBy(0, el.getBoundingClientRect().top - topOffset);
  }, offset);
}

async function assertVisibleInFrame(locator: Locator, label: string) {
  const box = await locator.boundingBox();
  if (!box || box.y < 52 || box.y + box.height > SIZE.height) {
    throw new Error(`${label} clipped or out of frame (box=${JSON.stringify(box)}).`);
  }
}

async function dragHorizontally(
  page: Page,
  startX: number,
  endX: number,
  y: number,
  steps = 32,
  stepMs = 35,
) {
  for (let i = 1; i <= steps; i++) {
    const x = startX + ((endX - startX) * i) / steps;
    await page.mouse.move(x, y);
    await hold(page, stepMs);
  }
}

async function recordReel1(page: Page, baseOrigin: string) {
  // Part 1: Home page #how split view — drag divider from revenue to metadata.
  await page.goto(`${baseOrigin}/`);
  await page.evaluate(() => document.fonts.ready);
  const how = page.locator("#how");
  await how.waitFor();
  await scrollBelowHeader(how, 64);
  await hold(page, 600);

  const howBox = await how.boundingBox();
  const grip = page.locator('#how [role="slider"]');
  await grip.waitFor();
  const initialGripBox = await grip.boundingBox();
  if (!howBox || !initialGripBox) throw new Error("Split view (#how) geometry unavailable.");

  const y = initialGripBox.y + initialGripBox.height / 2;
  const revenueX = howBox.x + howBox.width * 0.86;
  const metadataX = howBox.x + howBox.width * 0.12;

  await page.mouse.move(revenueX, y);
  await hold(page, 1600);

  const positionedGripBox = await grip.boundingBox();
  const startX = positionedGripBox ? positionedGripBox.x + positionedGripBox.width / 2 : revenueX;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await dragHorizontally(page, startX, metadataX, y, 36, 35);
  await page.mouse.up();
  await hold(page, 2000);

  // Part 2: Cut to /examples/ai-sdk-starter, inspect 2. chart request vs Chart tool result.
  await page.goto(`${baseOrigin}/examples/ai-sdk-starter`);
  const badge = page.getByText("Scripted model · sample data · no API key", { exact: true });
  await badge.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await scrollBelowHeader(badge, 76);
  await assertVisibleInFrame(badge, "Starter fixture badge");
  await hold(page, 900);

  await button(page, "Try a donut of averages").click();
  await page.locator(".recharts-bar-rectangle").first().waitFor();
  await hold(page, 1000);

  const req2Summary = page.locator("details > summary", { hasText: "2. chart request" }).first();
  await req2Summary.waitFor();
  await scrollBelowHeader(req2Summary, 84);
  await req2Summary.click();
  await hold(page, 2200);

  const toolResultSummary = page
    .locator("details > summary", { hasText: "Chart tool result" })
    .first();
  await toolResultSummary.waitFor();
  await scrollBelowHeader(toolResultSummary, 84);
  await toolResultSummary.click();
  await hold(page, 2200);

  // Part 3: Reload and ask for bars to confirm zero rows across reload.
  await page.reload();
  await badge.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const askBars = button(page, "Ask for bars");
  await askBars.waitFor();
  await scrollBelowHeader(badge, 76);
  await assertVisibleInFrame(badge, "Starter fixture badge after reload");
  await hold(page, 900);

  await askBars.click();
  await page.locator(".recharts-bar-rectangle").first().waitFor();

  const nextReqSummary = page.locator("details > summary", { hasText: "1. chart request" }).first();
  await nextReqSummary.waitFor();
  await scrollBelowHeader(nextReqSummary, 84);
  await nextReqSummary.click();

  const nextReqPayload = ((await nextReqSummary.locator("..").textContent()) ?? "").trim();
  if (!nextReqPayload.includes("datasetId")) {
    throw new Error("Expected datasetId in post-reload chart request.");
  }
  for (const sampleAccount of ["Kestrel Studio", "Juniper Works", "Oriole Press"]) {
    if (nextReqPayload.includes(sampleAccount)) {
      throw new Error(`Unexpected row value "${sampleAccount}" in post-reload model request.`);
    }
  }
  await hold(page, 2400);
}

async function recordReel2(page: Page, baseOrigin: string) {
  await page.goto(`${baseOrigin}/examples/ai-sdk-starter`);
  const badge = page.getByText("Scripted model · sample data · no API key", { exact: true });
  await badge.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await scrollBelowHeader(badge, 76);
  await assertVisibleInFrame(badge, "Starter fixture badge");

  const donutButton = button(page, "Try a donut of averages");
  await donutButton.hover();
  await hold(page, 1200);
  await donutButton.click();

  await page.getByText("Refused · attempt 1", { exact: true }).waitFor();
  await page.locator(".recharts-bar-rectangle").first().waitFor();
  await scrollBelowHeader(badge, 76);
  await assertVisibleInFrame(badge, "Starter fixture badge after repair");
  await hold(page, 3000);

  await button(page, "Repeat the mistake").click();
  await page.getByText("Refused · attempt 2", { exact: true }).waitFor();
  await page.locator("table").first().waitFor();
  await page.getByRole("cell", { name: "Kestrel Studio" }).waitFor();
  await scrollBelowHeader(badge, 76);
  await assertVisibleInFrame(badge, "Starter fixture badge on fallback table");
  await hold(page, 3500);
}

async function recordReel3(page: Page, baseOrigin: string) {
  await page.goto(`${baseOrigin}/`);
  await page.evaluate(() => document.fonts.ready);

  const heading = page.locator("#line-up h2");
  await heading.waitFor();
  await scrollBelowHeader(heading, 76);
  await hold(page, 900);

  const wall = page.locator('#line-up section[aria-label="A police line-up of six bad charts"]');
  const misterProfit = page
    .locator("#line-up")
    .getByRole("button", { name: "Mister Profit", exact: true });
  await wall.waitFor();
  await misterProfit.waitFor();

  await misterProfit.evaluate((el) => {
    const scroller = el.closest("section");
    if (!scroller) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const targetLeft =
      elRect.left -
      scrollerRect.left +
      scroller.scrollLeft -
      (scroller.clientWidth - elRect.width) / 2;
    scroller.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  });
  await hold(page, 700);

  await misterProfit.click();
  await page.locator("#line-up h3", { hasText: "Mister Profit" }).waitFor();
  const errorCode = page.locator("#line-up code").first();
  await errorCode.waitFor();
  const stamp = page.locator("#line-up").getByText("Refused", { exact: true });
  await stamp.waitFor();

  const codeText = ((await errorCode.textContent()) ?? "").trim();
  if (!codeText) throw new Error("Missing validator error code for Mister Profit.");

  const stampBox = await stamp.boundingBox();
  if (stampBox && stampBox.y + stampBox.height > SIZE.height - 16) {
    await page.evaluate(
      (delta) => window.scrollBy(0, delta),
      stampBox.y + stampBox.height - (SIZE.height - 24),
    );
  }
  await hold(page, 3500);
}

async function recordReel4(page: Page, baseOrigin: string) {
  let fetchXhrCount = 0;
  let chartpatchApiCount = 0;

  page.on("request", (req) => {
    const type = req.resourceType();
    if (type !== "fetch" && type !== "xhr") return;
    fetchXhrCount += 1;
    if (new URL(req.url()).pathname.startsWith("/api/chartpatch")) {
      chartpatchApiCount += 1;
    }
  });

  await page.goto(`${baseOrigin}/examples/chat`);
  const badge = page.getByText("Scripted demo · sample data", { exact: true });
  await badge.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await scrollBelowHeader(badge, 76);
  await assertVisibleInFrame(badge, "Chat fixture badge");

  const revenueButton = button(page, "Show monthly revenue for the last 12 months");
  await revenueButton.hover();
  await hold(page, 1000);
  await revenueButton.click();

  await page.locator(".recharts-line").first().waitFor();
  await button(page, "Send").waitFor();
  await hold(page, 1800);

  const fetchBeforeBars = fetchXhrCount;
  await button(page, "Show it as bars").click();
  await page.locator(".recharts-bar-rectangle").first().waitFor();
  await button(page, "Send").waitFor();
  await hold(page, 1800);

  if (fetchXhrCount !== fetchBeforeBars) {
    throw new Error(
      `Expected zero fetch/xhr requests during "Show it as bars", saw ${fetchXhrCount - fetchBeforeBars}.`,
    );
  }
  await assertVisibleInFrame(badge, "Chat fixture badge after bars edit");

  const apiBeforeWest = chartpatchApiCount;
  await button(page, "Only the West region").click();
  const westTitle = page.getByText("Monthly revenue, West region", { exact: true });
  await westTitle.waitFor();
  await button(page, "Send").waitFor();

  if (chartpatchApiCount <= apiBeforeWest) {
    throw new Error(
      'Expected a new /api/chartpatch fetch request for "Only the West region" (run local HTTP fixture server without VERCEL=1).',
    );
  }

  const westBox = await westTitle.boundingBox();
  if (westBox && westBox.y + 320 > SIZE.height) {
    await scrollBelowHeader(westTitle, 110);
  }
  await hold(page, 2200);
}

const REELS: readonly ReelSpec[] = [
  { id: "1", slug: "what-model-saw", run: recordReel1 },
  { id: "2", slug: "donut-of-averages", run: recordReel2 },
  { id: "3", slug: "mister-profit", run: recordReel3 },
  { id: "4", slug: "zero-refetch", run: recordReel4 },
];

function hasFfmpeg(): boolean {
  return spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
}

function buildFfmpegArgs(rawPath: string, outPath: string): string[] {
  return [
    "-y",
    "-i",
    rawPath,
    "-an",
    "-vf",
    "fps=30,scale=1080:1920:flags=lanczos",
    "-c:v",
    "libx264",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    outPath,
  ];
}

function formatFfmpegCommand(args: readonly string[]): string {
  return `ffmpeg ${args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(" ")}`;
}

const selected = selection === "all" ? REELS : REELS.filter((reel) => reel.id === selection);

await mkdir(reelsDir, { recursive: true });
const captureDir = await mkdtemp(path.join(reelsDir, "capture-"));
const ffmpegAvailable = hasFfmpeg();
let allEncoded = ffmpegAvailable;

const browser = await chromium.launch();
try {
  for (const reel of selected) {
    const context = await browser.newContext({
      viewport: SIZE,
      recordVideo: { dir: captureDir, size: SIZE },
      colorScheme: "light",
      reducedMotion: "no-preference",
    });
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );

    const page = await context.newPage();
    try {
      await reel.run(page, origin);
    } finally {
      await context.close();
    }

    const rawPath = await page.video()?.path();
    if (!rawPath) throw new Error(`No video recorded for reel ${reel.id} (${reel.slug}).`);

    const outPath = path.join(reelsDir, `reel-${reel.id}-${reel.slug}.mp4`);
    const args = buildFfmpegArgs(rawPath, outPath);
    console.log(`\n[Reel ${reel.id} · ${reel.slug}]`);
    console.log("Raw capture:", rawPath);
    console.log("FFmpeg cmd:", formatFfmpegCommand(args));

    if (ffmpegAvailable) {
      const encoded = spawnSync("ffmpeg", args, { stdio: "inherit" });
      if (encoded.status === 0) {
        console.log("Encoded MP4:", outPath);
      } else {
        allEncoded = false;
        console.error(`FFmpeg failed for reel ${reel.id} (exit ${encoded.status ?? "unknown"}).`);
      }
    }
  }
} finally {
  await browser.close();
}

if (allEncoded) {
  await rm(captureDir, { recursive: true, force: true });
  console.log("\nCleaned up raw capture directory:", captureDir);
} else if (!ffmpegAvailable) {
  console.log("\nffmpeg not found on PATH; raw WebM captures were kept in:", captureDir);
}
