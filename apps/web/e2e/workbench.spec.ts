import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

function countDataRequests(page: Page) {
  const urls: string[] = [];
  page.on("request", (r) => {
    if (["fetch", "xhr"].includes(r.resourceType()) && !r.url().includes("_rsc=")) {
      urls.push(r.url());
    }
  });
  return urls;
}

async function waitForWorkbenchReady(page: Page) {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByText("$4,406,860").first()).toBeVisible();
  await expect(page.locator('[data-panel-id="regions"] .recharts-bar-rectangle')).toHaveCount(3);
  await expect(page.locator('[data-panel-id="channels"] .recharts-pie-sector')).toHaveCount(3);
  await expect(page.locator('[data-panel-id="trend"] .recharts-line')).toHaveCount(1);
}

test.describe("analytics workbench", () => {
  test("renders dashboard cards, deterministic insight pills, and zero iframes", async ({
    page,
  }) => {
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    await expect(page.locator("[data-panel-id]")).toHaveCount(6);
    await expect(page.getByTestId("focused-card-title")).toHaveText("Revenue by region");
    await expect(page.locator('ul[aria-label="Chart insights"] li').first()).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
  });

  test("focusing a card, presentation edits, refusals, and Undo make zero query requests", async ({
    page,
  }) => {
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    const requests = countDataRequests(page);

    // Switch focus to Monthly revenue, then back to Revenue by region.
    await page.getByRole("button", { name: /Focus Monthly revenue in assistant/ }).click();
    await expect(page.getByTestId("focused-card-title")).toHaveText("Monthly revenue");
    await page.getByRole("button", { name: /Focus Revenue by region in assistant/ }).click();
    await expect(page.getByTestId("focused-card-title")).toHaveText("Revenue by region");

    const assistant = page.getByRole("complementary", { name: "Zero-row chart assistant" });

    // Apply horizontal bars + gradient locally.
    await assistant.getByRole("button", { name: "Switch to horizontal bars", exact: true }).click();
    await expect(assistant).toContainText("type: bar (horizontal)");
    await expect(page.locator('[data-panel-id="regions"] .recharts-bar-rectangle')).toHaveCount(3);

    await assistant.getByRole("button", { name: "Toggle gradient", exact: true }).click();
    await expect(assistant).toContainText("variant: gradient");

    // Attempt an invalid presentation edit (multi-row KPI) and verify refusal keeps the valid chart.
    await assistant.getByRole("button", { name: "Switch to KPI", exact: true }).click();
    await expect(page.getByTestId("assistant-log")).toContainText("kpi-needs-one-row");
    await expect(page.getByTestId("assistant-log")).toContainText("Kept the last valid chart.");
    await expect(page.locator('[data-panel-id="regions"] .recharts-bar-rectangle')).toHaveCount(3);

    // Undo both local edits back to the starting state.
    await assistant.getByRole("button", { name: /^Undo/ }).click();
    await expect(assistant).toContainText("variant: default");
    await assistant.getByRole("button", { name: /^Undo/ }).click();
    await expect(assistant).toContainText("type: bar (vertical)");
    await expect(assistant.getByRole("button", { name: /^Undo/ })).toBeDisabled();

    expect(requests.filter((u) => u.endsWith("/api/chartpatch/query"))).toEqual([]);
    await expect(page.getByTestId("local-edit-count")).toContainText("Local edits (0 refetch): 4");
  });

  test("changing the governed Region filter queries /api/chartpatch/query and reconciles cards", async ({
    page,
  }) => {
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    const requests = countDataRequests(page);
    await page.getByRole("combobox", { name: "Region" }).selectOption("East");

    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByText("$4,406,860")).toHaveCount(0);
    await expect(page.locator('[data-panel-id="regions"] .recharts-bar-rectangle')).toHaveCount(1);
    await expect(page.locator('ul[aria-label="Chart insights"] li').first()).toBeVisible();
    expect(requests.filter((u) => u.endsWith("/api/chartpatch/query")).length).toBe(6);
  });

  test("Prompt Inspector shows rows sent to model: 0 and zero cell values", async ({ page }) => {
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    const toggle = page.getByRole("button", { name: /Prompt Inspector/ });
    await expect(toggle).toContainText("rows sent to model: 0");
    await toggle.click();

    const inspector = page.getByTestId("prompt-inspector");
    await expect(inspector).toBeVisible();
    const rawJson = (await page.getByTestId("prompt-inspector-json").textContent()) ?? "";
    const payload = JSON.parse(rawJson) as {
      rowsSentToModel: number;
      dataset: Record<string, unknown> & { rowCount: number; fields: unknown[] };
      currentSpec: { type: string };
      insights: { modelDescriptors: string[] };
    };

    expect(payload.rowsSentToModel).toBe(0);
    expect(payload.dataset.rowCount).toBe(3);
    expect(payload.dataset.fields.length).toBe(2);
    expect("rows" in payload.dataset).toBe(false);
    expect(payload.currentSpec.type).toBe("bar");
    expect(payload.insights.modelDescriptors).toContain("has-leader");
    for (const leakedValue of [
      "East",
      "West",
      "Central",
      "Online",
      "Retail",
      "Partner",
      "4406860",
      "1657240",
      "1335627",
    ]) {
      expect(rawJson).not.toContain(leakedValue);
    }
  });

  test("Try 5 Chart Crimes shows real validateChart rejections and keeps valid charts rendered", async ({
    page,
  }) => {
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    const requests = countDataRequests(page);
    const sandbox = page.getByTestId("chart-crimes-sandbox");

    const crimes = [
      ["Stack percentages / averages", "stack-not-additive"],
      ["Partial donut", "donut-incomplete"],
      ["Multi-row KPI", "kpi-needs-one-row"],
      ["Unlabeled dual-axis combo", "combo-dual-axis-unlabeled"],
      ["Unmarked waterfall total", "waterfall-role-required"],
    ] as const;

    for (const [label, expectedCode] of crimes) {
      await sandbox.getByRole("button", { name: new RegExp(label) }).click();
      await expect(sandbox.getByTestId("crime-verdict")).toContainText("CHART_INVALID");
      await expect(sandbox.getByTestId("crime-issue-code")).toHaveText(expectedCode);
      await expect(sandbox.getByTestId("crime-issue-message")).toBeVisible();
      // Executive dashboard stays intact above the sandbox.
      await expect(page.locator('[data-panel-id="regions"] .recharts-bar-rectangle')).toHaveCount(
        3,
      );
    }

    // Apply safe fix on Partial donut and verify CHART_VALID + repaired chart renders.
    await sandbox.getByRole("button", { name: /Partial donut/ }).click();
    await sandbox.getByRole("button", { name: "Apply safe fix" }).click();
    await expect(sandbox.getByTestId("crime-verdict")).toContainText("CHART_VALID");
    await expect(sandbox.locator(".recharts-bar-rectangle")).toHaveCount(3);
    expect(requests).toEqual([]);
  });

  test("axe accessibility (light & dark) and zero horizontal overflow at 375, 768, 1440px", async ({
    page,
  }) => {
    test.setTimeout(90_000);

    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/examples/workbench");
      await waitForWorkbenchReady(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `/examples/workbench at ${width}px`).toBe(0);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.goto(`/examples/workbench?theme=${theme}`);
      await waitForWorkbenchReady(page);
      await page.getByRole("button", { name: /Prompt Inspector/ }).click();
      await expect(page.getByTestId("prompt-inspector")).toBeVisible();
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page }).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
        `/examples/workbench ${theme}`,
      ).toEqual([]);
    }
  });
});
