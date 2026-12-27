import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, test } from "@playwright/test";

/** Every block with a chart/table switch. The data table is a table already. */
const BLOCKS = [
  "bar-basic",
  "bar-grouped",
  "bar-stacked",
  "line-time-series",
  "area-time-series",
  "donut-share",
  "scatter-correlation",
  "combo-bar-line",
  "funnel-conversion",
  "waterfall-variance",
  "heatmap-matrix",
  "kpi-single",
  "kpi-trend",
];

const height = (card: Locator) => card.evaluate((el) => el.getBoundingClientRect().height);

/** Where the table header sits below the top of its scroll area. */
const headerOffset = (rows: Locator) =>
  rows.evaluate(
    (el) => el.querySelector("th")!.getBoundingClientRect().top - el.getBoundingClientRect().top,
  );

test.describe("switching between chart and table", () => {
  test("describes keyboard controls and keeps focus on the selected view", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("[data-waiting]")).toHaveCount(0);
    const card = page.locator('#chat [data-slot="card"]');
    const chart = card.getByRole("button", { name: "Show chart" });
    const table = card.getByRole("button", { name: "Show table" });
    const initialHeight = await height(card);

    await chart.focus();
    for (const [key, activate, target, previous] of [
      ["Tab", "Enter", table, chart],
      ["Shift+Tab", "Space", chart, table],
    ] as const) {
      await page.keyboard.press(key);
      await expect(target).toBeFocused();
      await page.keyboard.press(activate);
      await expect(target).toHaveAttribute("aria-pressed", "true");
      await expect(previous).toHaveAttribute("aria-pressed", "false");
      await expect(target).toBeFocused();
      await expect(card.getByRole("table")).toHaveCount(target === table ? 1 : 0);
      expect(await height(card)).toBe(initialHeight);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
    }
  });

  for (const block of BLOCKS) {
    test(`${block} describes the controls and keeps its height`, async ({ page }) => {
      for (const size of ["sm", "md"] as const) {
        await page.goto(`/preview/${block}?size=${size}&width=520`);
        const card = page.locator('[data-slot="card"]');
        const initialHeight = await height(card);
        const chart = card.getByRole("button", { name: "Show chart" });
        const table = card.getByRole("button", { name: "Show table" });
        // The heatmap itself is also a table, without the data view's caption.
        const dataTable = card.getByRole("table", { name: / data$/ });
        const hint = /Tab.*Shift\+Tab.*Enter or Space/;
        await expect(chart).toHaveAccessibleDescription(hint);
        await expect(table).toHaveAccessibleDescription(hint);
        await table.click();
        await expect(dataTable).toBeVisible();
        expect(await height(card), size).toBe(initialHeight);
        await chart.click();
        await expect(dataTable).toHaveCount(0);
        expect(await height(card), size).toBe(initialHeight);
      }
    });
  }

  test("a long table scrolls inside the card under its own header", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("[data-waiting]")).toHaveCount(0);
    const card = page.locator('#chat [data-slot="card"]');
    const chart = await height(card);
    await card.getByRole("button", { name: "Show table" }).click();
    expect(await height(card)).toBe(chart);

    const rows = card.getByRole("region", { name: "Monthly revenue by region data" });
    expect(await headerOffset(rows)).toBeLessThan(3);
    await expect(rows.getByRole("row").last()).not.toBeInViewport();
    await rows.focus();
    await page.keyboard.press("End");
    await expect(rows.getByRole("row").last()).toBeInViewport({ ratio: 0.9 });
    expect(await headerOffset(rows)).toBeLessThan(3);
  });
});
