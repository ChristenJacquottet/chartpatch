import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * Visual regression (SPEC.md §10.5, §19.2): every block × supported variant × light/dark ×
 * sm/md. Fixture data and fonts are pinned; reduced motion disables the reveal animation.
 *
 * Baselines are rendered inside the pinned Playwright image (`mcr.microsoft.com/playwright`,
 * same version as `@playwright/test`) by the `visual-baselines` workflow, never by a PR run.
 * Renders from other machines differ in font rasterization and do not match.
 */

/**
 * Wait until the element renders identically twice in a row. Compare mode in toHaveScreenshot
 * accepts the first frame that matches the baseline, so without this a transient frame (before
 * chart sizing and variant paint settle after hydration) could match a stale baseline.
 */
async function settled(target: Locator) {
  let previous: Buffer | null = null;
  for (let i = 0; i < 30; i++) {
    const shot = await target.screenshot({ animations: "disabled" });
    if (previous?.equals(shot)) return;
    previous = shot;
    await target.page().waitForTimeout(100);
  }
  throw new Error("The element did not reach a stable rendering within 3 seconds.");
}

/** Fail unless the card's text renders in the self-hosted Geist face, not a system fallback. */
async function expectGeistLoaded(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const font = await page.evaluate(() => {
    const el = document.querySelector('[data-slot="card"]') ?? document.body;
    const family = getComputedStyle(el)
      .fontFamily.split(",")[0]
      ?.trim()
      .replace(/^["']|["']$/g, "");
    const faces = [...document.fonts].filter(
      (f) => f.family.replace(/^["']|["']$/g, "") === family,
    );
    return {
      family,
      check: document.fonts.check(`16px "${family}"`),
      loaded: faces.filter((f) => f.status === "loaded").length,
    };
  });
  expect(font.family, "primary font family").toMatch(/geist/i);
  expect(font.loaded, `loaded faces for ${font.family}`).toBeGreaterThan(0);
  expect(font.check, `document.fonts.check for ${font.family}`).toBe(true);
}
const VARIANTS: Record<string, string[]> = {
  "bar-basic": ["default", "gradient", "dotted", "hatched", "glow"],
  "bar-grouped": ["default", "gradient", "dotted", "hatched", "glow"],
  "bar-stacked": ["default", "gradient", "dotted", "hatched", "glow"],
  "line-time-series": ["default", "dashed", "glow"],
  "area-time-series": ["default", "gradient", "dotted", "hatched", "dashed", "glow"],
  "donut-share": ["default", "gradient"],
  "scatter-correlation": ["default", "glow"],
  "kpi-single": ["default", "gradient"],
  "kpi-trend": ["default", "gradient"],
  "data-table": ["default"],
};

for (const [block, variants] of Object.entries(VARIANTS)) {
  for (const variant of variants) {
    for (const theme of ["light", "dark"] as const) {
      test(`${block} ${variant} ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width: 1100, height: 900 });
        for (const size of ["sm", "md"] as const) {
          await page.goto(
            `/preview/${block}?variant=${variant}&size=${size}&width=520&theme=${theme}`,
          );
          const card = page.locator('[data-slot="card"]').first();
          await card.waitFor();
          await expectGeistLoaded(page);
          await settled(card);
          // Soft, so one run reports (and CI uploads) every size that differs, not just the first.
          await expect.soft(card).toHaveScreenshot(`${block}-${variant}-${theme}-${size}.png`);
        }
      });
    }
  }
}

// A variant that renders exactly like another one is a silent fallback (SPEC.md §8): an
// unsupported variant must fail validation instead. Byte-identical baselines expose it.
test("every variant baseline differs from the other variants of its block", () => {
  // While baselines are being regenerated the files are in flux; the visual-baselines workflow
  // runs this check as its own step after generation.
  test.skip(test.info().config.updateSnapshots === "all", "baselines are being regenerated");
  const dir = path.dirname(test.info().snapshotPath("probe.png"));
  const suffix = path.basename(test.info().snapshotPath("probe.png")).replace(/^probe/, "");
  const duplicates: string[] = [];
  for (const [block, variants] of Object.entries(VARIANTS)) {
    for (const theme of ["light", "dark"]) {
      for (const size of ["sm", "md"]) {
        const seen = new Map<string, string>();
        for (const variant of variants) {
          const file = path.join(dir, `${block}-${variant}-${theme}-${size}${suffix}`);
          if (!existsSync(file)) continue;
          const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
          const twin = seen.get(hash);
          if (twin) duplicates.push(`${block} ${theme} ${size}: ${variant} = ${twin}`);
          else seen.set(hash, variant);
        }
      }
    }
  }
  expect(duplicates).toEqual([]);
});

// Narrow phones: the `sm` size at 375 px must keep every tick inside the card (review feedback).
for (const block of [
  "bar-basic",
  "bar-grouped",
  "line-time-series",
  "area-time-series",
  "scatter-correlation",
]) {
  for (const theme of ["light", "dark"] as const) {
    test(`${block} sm 375px ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(`/preview/${block}?size=sm&theme=${theme}`);
      const card = page.locator('[data-slot="card"]').first();
      await card.waitFor();
      await expectGeistLoaded(page);
      await settled(card);
      const clipped = await page.evaluate(() => {
        const box = document.querySelector('[data-slot="card"]')!.getBoundingClientRect();
        return [...document.querySelectorAll(".recharts-cartesian-axis-tick-value")]
          .map((t) => t.getBoundingClientRect())
          .filter((r) => r.right > box.right - 4 || r.left < box.left + 4).length;
      });
      expect(clipped).toBe(0);
      await expect(card).toHaveScreenshot(`${block}-sm-375-${theme}.png`);
    });
  }
}

test("site header at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto("/examples/dashboard?theme=light");
  const header = page.locator("header").first();
  // The site itself uses the brand fonts (docs/brand.md); only block previews are in Geist.
  await page.evaluate(() => document.fonts.ready);
  await settled(header);
  await expect(header).toHaveScreenshot("header-375-closed.png");
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("navigation", { name: "Explore" })).toBeVisible();
  const hidden = await page.evaluate(() => {
    const nav = document.querySelector("header nav:not(.hidden)")!;
    return [...nav.querySelectorAll("a")].filter(
      (a) => a.getBoundingClientRect().right > window.innerWidth,
    ).length;
  });
  expect(hidden).toBe(0);
});
