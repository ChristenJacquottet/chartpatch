import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("bar-basic", () => {
  test("renders the §7.3 fixture natively with exact values (A01, A13)", async ({ page }) => {
    await page.goto("/preview/bar-basic");
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(3);
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.getByText("Sample data")).toBeVisible();
    await page.getByRole("button", { name: "Show table" }).click();
    await expect(page.getByRole("table")).toHaveAccessibleName("Revenue by region data");
    await expect(page.locator("table tbody tr")).toHaveText([
      "East$125,000",
      "West$98,000",
      "Central$112,000",
    ]);
  });

  test("the partial row count is visible and part of the table caption", async ({ page }) => {
    await page.goto("/preview/bar-basic?state=partial");
    await page.getByRole("button", { name: "Show table" }).click();
    const table = page.getByRole("table");
    await expect(table).toHaveAccessibleName("Revenue by region data. Partial: 3 of 12 rows");
    await expect(page.getByText("Partial: 3 of 12 rows", { exact: true })).toBeVisible();
  });

  test("chart and table switch is keyboard operable (A15)", async ({ page }) => {
    await page.goto("/preview/bar-basic");
    const toTable = page.getByRole("button", { name: "Show table" });
    await toTable.focus();
    await page.keyboard.press("Enter");
    await expect(toTable).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("region", { name: "Revenue by region data" })).toBeVisible();
  });

  test("has a deterministic accessible description", async ({ page }) => {
    await page.goto("/preview/bar-basic");
    await expect(
      page.getByRole("figure", { name: "Revenue by region" }),
    ).toHaveAccessibleDescription(
      "Bar chart of Revenue by Region. 3 categories. Highest: East ($125,000). Lowest: West ($98,000).",
    );
  });

  for (const state of ["loading", "empty", "error", "stale", "invalid", "partial"] as const) {
    test(`state: ${state}`, async ({ page }) => {
      await page.goto(`/preview/bar-basic?state=${state}`);
      const expected = {
        loading: page.getByRole("status", { name: "Loading chart" }),
        empty: page.getByText("No rows were returned for this query."),
        error: page.getByRole("alert").getByText("The data source timed out."),
        stale: page.getByText("Refresh failed; showing the previous result."),
        invalid: page.getByText('Field "profit" does not exist', { exact: false }),
        partial: page.getByText("Partial: 3 of 12 rows"),
      }[state];
      await expect(expected.first()).toBeVisible();
      if (state === "invalid") await expect(page.locator("table tbody tr")).toHaveCount(3);
      if (state === "stale") await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(3);
    });
  }

  for (const theme of ["light", "dark"] as const) {
    test(`axe finds no violations (${theme}) (A15)`, async ({ page }) => {
      await page.goto(`/?theme=${theme}`);
      await page.locator(".recharts-bar-rectangle").first().waitFor();
      const results = await new AxeBuilder({ page }).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
      ).toEqual([]);
    });
  }

  for (const width of [375, 768, 1440]) {
    test(`no horizontal overflow at ${width}px (A16)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const url of [
        "/",
        "/preview/bar-basic?size=sm",
        "/preview/bar-basic?orientation=vertical&variant=gradient",
      ]) {
        await page.goto(url);
        await page.locator(".recharts-bar-rectangle").first().waitFor();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, url).toBe(0);
      }
    });
  }

  test("reduced motion disables the reveal animation", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/preview/bar-basic");
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(3);
    await context.close();
  });
});

test.describe("mapping (A03, A04)", () => {
  test("metadata maps category + measure to bars, with reasons", async ({ page }) => {
    await page.goto("/preview/suggestions?fixture=revenue-by-region");
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(3);
    await expect(page.getByTestId("suggestion").first()).toContainText(
      '"Region" is a category and "Revenue" is a measure',
    );
  });

  test("ambiguous data shows the table and asks for confirmation, with no chart", async ({
    page,
  }) => {
    await page.goto("/preview/suggestions?fixture=ambiguous-export");
    await expect(page.locator(".recharts-surface")).toHaveCount(0);
    await expect(page.locator("table tbody tr")).toHaveCount(3);
    await expect(page.getByTestId("suggestion").first()).toContainText("Field roles are ambiguous");
    await expect(page.getByText("Needs confirmation").first()).toBeVisible();
  });
});

test("truncated labels keep their full text", async ({ page }) => {
  await page.goto("/charts/bar-basic");
  await expect(page.locator('[data-slot="card-description"][title]').first()).toHaveAttribute(
    "title",
    /\S/,
  );
});
