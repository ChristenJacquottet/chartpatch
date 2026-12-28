import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";

function trackPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
  });
  return errors;
}

async function expectNonZeroCanvas(stage: Locator) {
  const canvas = stage.locator("canvas").first();
  await expect(canvas).toBeVisible();
  await expect
    .poll(async () => {
      const box = await canvas.boundingBox();
      return box ? Math.min(box.width, box.height) : 0;
    })
    .toBeGreaterThan(100);
  return canvas;
}

async function expectNonZeroChartSvg(stage: Locator) {
  await expect
    .poll(async () => {
      return stage.locator("svg").evaluateAll((nodes) => {
        return nodes.some((svg) => {
          const rect = svg.getBoundingClientRect();
          return rect.width > 100 && rect.height > 100;
        });
      });
    })
    .toBe(true);
}

test.describe("high-density ECharts Canvas showcase", () => {
  test("renders 50,000 points above the fold with one-line telemetry, compact chrome, and zero errors", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/examples/high-density");

    const stage = page.getByTestId("echarts-stage");
    const canvas = await expectNonZeroCanvas(stage);

    // Rule 1: first plot starts at or above 420px on desktop
    const desktopBox = (await canvas.boundingBox())!;
    expect(desktopBox.y).toBeLessThanOrEqual(420);

    // Rule 2: <= 12 visible controls in <main> at rest
    const visibleControls = await page
      .locator("main button, main input, main select, main a")
      .evaluateAll((els) => els.filter((el) => el.checkVisibility()).length);
    expect(visibleControls).toBeLessThanOrEqual(12);

    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.getByTestId("metric-points")).toHaveText("50,000");
    await expect(page.getByTestId("metric-renderer")).toHaveText("canvas");
    await expect(page.getByTestId("metric-instances")).toHaveText("1");
    await expect(page.getByTestId("metric-render-ms")).toHaveText(/^\d+\.\d ms$/);

    const card = page.getByTestId("high-density-card");
    await expect(card.getByText(/LTTB|downsampl/i).first()).toBeVisible();

    // Rule 1 on mobile (390x844): first plot still starts <= 420px
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileBox = (await canvas.boundingBox())!;
    expect(mobileBox.y).toBeLessThanOrEqual(420);

    expect(errors).toEqual([]);
  });

  test("switches point counts, More popover options, Canvas <-> SVG, and Compare with SVG cleanly", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/examples/high-density");

    const stage = page.getByTestId("echarts-stage");
    await expectNonZeroCanvas(stage);

    const rowsGroup = page.getByRole("group", { name: "Row count" });
    await rowsGroup.getByRole("button", { name: "5,000", exact: true }).click();
    await expect(page.getByTestId("metric-points")).toHaveText("5,000");

    await rowsGroup.getByRole("button", { name: "20,000", exact: true }).click();
    await expect(page.getByTestId("metric-points")).toHaveText("20,000");

    await rowsGroup.getByRole("button", { name: "50,000", exact: true }).click();
    await expect(page.getByTestId("metric-points")).toHaveText("50,000");

    // Open More popover to switch chart types
    await page.getByRole("button", { name: /^More/ }).click();
    const moreDialog = page.getByRole("dialog", { name: "More chart options" });
    await expect(moreDialog).toBeVisible();

    const chartTypeGroup = moreDialog.getByRole("group", { name: "Chart type" });
    await chartTypeGroup.getByRole("button", { name: "Area", exact: true }).click();
    await expectNonZeroCanvas(stage);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Edge throughput load envelope",
    );

    await chartTypeGroup.getByRole("button", { name: "Scatter", exact: true }).click();
    await expectNonZeroCanvas(stage);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Throughput vs. P99 latency by region",
    );

    // Compare with SVG caps 50,000 scatter honestly at 5,000 on the SVG side
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Compare with SVG", exact: true }).click();
    await expect(page.getByTestId("svg-compare-grid")).toBeVisible();
    await expectNonZeroCanvas(page.getByTestId("compare-canvas-pane"));
    await expectNonZeroChartSvg(page.getByTestId("compare-svg-pane"));
    await expect(page.getByTestId("compare-canvas-metrics")).toContainText("50,000 points");
    await expect(page.getByTestId("compare-svg-metrics")).toContainText("5,000 points");
    await expect(page.getByTestId("svg-compare-cap-disclosure")).toBeVisible();

    // Exit compare mode, switch back to Line at 20,000 rows, verify Canvas -> SVG -> Canvas
    await page.getByRole("button", { name: "Compare with SVG", exact: true }).click();
    await page.getByRole("button", { name: /^More/ }).click();
    await page
      .getByRole("dialog", { name: "More chart options" })
      .getByRole("button", { name: "Line", exact: true })
      .click();
    await page.keyboard.press("Escape");
    await rowsGroup.getByRole("button", { name: "20,000", exact: true }).click();
    await expect(page.getByTestId("metric-points")).toHaveText("20,000");

    const rendererGroup = page.getByRole("group", { name: "Rendering backend" });
    await rendererGroup.getByRole("button", { name: "SVG", exact: true }).click();
    await expectNonZeroChartSvg(stage);
    await expect(stage.locator("canvas")).toHaveCount(0);
    await expect(page.getByTestId("metric-renderer")).toHaveText("svg");

    await rendererGroup.getByRole("button", { name: "Canvas", exact: true }).click();
    await expectNonZeroCanvas(stage);
    await expect(page.getByTestId("metric-renderer")).toHaveText("canvas");

    expect(errors).toEqual([]);
  });

  test("toggling global Light / Dark theme updates in place with zero Canvas DOM remount", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.goto("/examples/high-density?theme=light");

    const stage = page.getByTestId("echarts-stage");
    const canvas = await expectNonZeroCanvas(stage);
    await expect(page.getByTestId("metric-points")).toHaveText("50,000");
    await expect(page.getByTestId("metric-instances")).toHaveText("1");
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    await canvas.evaluate((el) => {
      (el as HTMLCanvasElement & { __chartpatchIdentity?: string }).__chartpatchIdentity =
        "same-canvas";
    });

    const themeButton = page.getByRole("button", { name: "Toggle dark mode", exact: true });
    await themeButton.click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(200);

    const darkIdentity = await stage
      .locator("canvas")
      .first()
      .evaluate(
        (el) => (el as HTMLCanvasElement & { __chartpatchIdentity?: string }).__chartpatchIdentity,
      );
    expect(darkIdentity).toBe("same-canvas");
    await expect(page.getByTestId("metric-instances")).toHaveText("1");

    await themeButton.click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.waitForTimeout(200);

    const lightIdentity = await stage
      .locator("canvas")
      .first()
      .evaluate(
        (el) => (el as HTMLCanvasElement & { __chartpatchIdentity?: string }).__chartpatchIdentity,
      );
    expect(lightIdentity).toBe("same-canvas");
    await expect(page.getByTestId("metric-instances")).toHaveText("1");

    expect(errors).toEqual([]);
  });

  test("exact-value table shows 50 unrounded rows per page and exposes mark context actions", async ({
    page,
    context,
  }) => {
    const errors = trackPageErrors(page);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/examples/high-density");

    const stage = page.getByTestId("echarts-stage");
    await expectNonZeroCanvas(stage);

    // 1-click Exact table toggle on the card header
    await page.getByRole("button", { name: "Exact table", exact: true }).click();

    const tableView = page.getByTestId("exact-table-view");
    await expect(tableView).toBeVisible();
    await expect(tableView.locator("tbody tr")).toHaveCount(50);
    await expect(page.getByTestId("table-summary")).toHaveText("Showing rows 1–50 of 50,000");

    // Keyboard-accessible mark context menu from table row
    const row1Action = tableView.getByRole("button", { name: "Row 1 actions" });
    await row1Action.click();
    const menu = page.locator('[data-chart-context-menu="true"]');
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "Inspect point" }).click();
    await expect(page.getByTestId("selected-point")).toContainText("Row #1");

    // Re-open menu and copy value, then clear selection
    await row1Action.click();
    await menu.getByRole("menuitem", { name: "Copy value" }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toMatch(/2026.*:\s*[\d,.]+/);

    await row1Action.click();
    await menu.getByRole("menuitem", { name: "Clear selection" }).click();
    await expect(page.getByTestId("selected-point")).toHaveCount(0);

    await tableView.getByRole("button", { name: "Next", exact: true }).click();
    await expect(tableView.locator("tbody tr")).toHaveCount(50);
    await expect(page.getByTestId("table-summary")).toHaveText("Showing rows 51–100 of 50,000");

    await page.getByRole("button", { name: "Chart", exact: true }).click();
    await expectNonZeroCanvas(stage);

    expect(errors).toEqual([]);
  });

  test("axe and overflow at 375, 768, 1440px in light and dark mode (A15, A16)", async ({
    page,
  }) => {
    test.setTimeout(90_000);

    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/examples/high-density");
      await expectNonZeroCanvas(page.getByTestId("echarts-stage"));
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `/examples/high-density at ${width}px`).toBe(0);
    }

    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/examples/high-density?theme=${theme}`);
      await expectNonZeroCanvas(page.getByTestId("echarts-stage"));
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page }).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
        `/examples/high-density ${theme}`,
      ).toEqual([]);
    }
  });
});
