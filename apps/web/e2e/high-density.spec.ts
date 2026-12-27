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
  test("renders 50,000 points on Canvas with live telemetry, sampling disclosure, and zero errors", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.goto("/examples/high-density");

    const stage = page.getByTestId("echarts-stage");
    await expectNonZeroCanvas(stage);

    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.getByTestId("metric-points")).toHaveText("50,000");
    await expect(page.getByTestId("metric-renderer")).toHaveText("Canvas");
    await expect(page.getByTestId("metric-instances")).toHaveText("1");
    await expect(page.getByTestId("metric-render-ms")).toHaveText(/^\d+\.\d ms$/);

    const card = page.getByTestId("high-density-card");
    await expect(card.getByText(/LTTB|downsampl/i).first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("switches row counts, chart types, and Canvas <-> SVG cleanly", async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.goto("/examples/high-density");

    const stage = page.getByTestId("echarts-stage");
    await expectNonZeroCanvas(stage);

    const rowsGroup = page.getByRole("group", { name: "Row count" });
    await rowsGroup.getByRole("button", { name: "1,000", exact: true }).click();
    await expect(page.getByTestId("metric-points")).toHaveText("1,000");

    await rowsGroup.getByRole("button", { name: "10,000", exact: true }).click();
    await expect(page.getByTestId("metric-points")).toHaveText("10,000");

    await rowsGroup.getByRole("button", { name: "50,000", exact: true }).click();
    await expect(page.getByTestId("metric-points")).toHaveText("50,000");

    const chartTypeGroup = page.getByRole("group", { name: "Chart type" });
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

    // Switch back to Line at 10,000 rows to verify Canvas -> SVG -> Canvas cleanly.
    await chartTypeGroup.getByRole("button", { name: "Line", exact: true }).click();
    await rowsGroup.getByRole("button", { name: "10,000", exact: true }).click();
    await expect(page.getByTestId("metric-points")).toHaveText("10,000");

    const rendererGroup = page.getByRole("group", { name: "Rendering backend" });
    await rendererGroup.getByRole("button", { name: "SVG", exact: true }).click();
    await expectNonZeroChartSvg(stage);
    await expect(stage.locator("canvas")).toHaveCount(0);
    await expect(page.getByTestId("metric-renderer")).toHaveText("SVG");

    await rendererGroup.getByRole("button", { name: "Canvas", exact: true }).click();
    await expectNonZeroCanvas(stage);
    await expect(page.getByTestId("metric-renderer")).toHaveText("Canvas");

    expect(errors).toEqual([]);
  });

  test("toggling Light / Dark theme updates in place with zero Canvas DOM remount", async ({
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

    const themeButton = page.getByRole("button", { name: "Light / Dark", exact: true });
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

  test("paginated exact-value table shows 50 unrounded rows per page and flips back to chart", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.goto("/examples/high-density");

    const stage = page.getByTestId("echarts-stage");
    await expectNonZeroCanvas(stage);

    const viewGroup = page.getByRole("group", { name: "Display mode" });
    await viewGroup.getByRole("button", { name: "Exact-value table", exact: true }).click();

    const tableView = page.getByTestId("exact-table-view");
    await expect(tableView).toBeVisible();
    await expect(tableView.locator("tbody tr")).toHaveCount(50);
    await expect(page.getByTestId("table-summary")).toHaveText("Showing rows 1–50 of 50,000");

    await tableView.getByRole("button", { name: "Next", exact: true }).click();
    await expect(tableView.locator("tbody tr")).toHaveCount(50);
    await expect(page.getByTestId("table-summary")).toHaveText("Showing rows 51–100 of 50,000");

    await viewGroup.getByRole("button", { name: "Chart", exact: true }).click();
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
