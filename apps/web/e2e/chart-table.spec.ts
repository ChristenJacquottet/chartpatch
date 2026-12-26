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
  for (const block of BLOCKS) {
    test(`${block} keeps its height`, async ({ page }) => {
      for (const size of ["sm", "md"] as const) {
        await page.goto(`/preview/${block}?size=${size}&width=520`);
        const card = page.locator('[data-slot="card"]');
        const chart = await height(card);
        await card.getByRole("button", { name: "Show table" }).click();
        await expect(card.getByRole("table")).toBeVisible();
        expect(await height(card), size).toBe(chart);
        await card.getByRole("button", { name: "Show chart" }).click();
        await expect(card.getByRole("table")).toHaveCount(0);
        expect(await height(card), size).toBe(chart);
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
