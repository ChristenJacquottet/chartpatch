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
  await expect(page.getByText("$1,428,000").first()).toBeVisible();
  await expect(page.locator('[data-panel-id="funnel"] ol li')).toHaveCount(5);
  await expect(page.locator('[data-panel-id="combo"] .recharts-bar-rectangle')).toHaveCount(6);
  await expect(page.locator('[data-panel-id="waterfall"] .recharts-bar-rectangle')).toHaveCount(6);
  await expect(page.locator('[data-panel-id="heatmap"] table tbody td button')).toHaveCount(16);
}

test.describe("analytics workbench", () => {
  test("renders B2B marketing funnel, combo, waterfall, heatmap, KPI trends, and layout budgets", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    // Compact 56px header.
    const compact = page.locator('[data-page-header="compact"]');
    await expect(compact).toBeVisible();
    expect((await compact.boundingBox())?.height).toBe(56);
    await expect(compact.getByRole("heading", { level: 1 })).toHaveText("Workbench");

    await expect(page.locator("[data-panel-id]")).toHaveCount(6);
    await expect(page.getByTestId("focused-card-title")).toHaveText("Acquisition funnel");
    await expect(page.getByTestId("governed-query-count")).toHaveText("0 data requests");
    await expect(page.getByTestId("local-edit-count")).toHaveText("0 edits");
    await expect(page.locator('ul[aria-label="Chart insights"] li').first()).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);

    // Rule 1: First plot starts <= 420px on desktop.
    const desktopPlotTop = (await page.locator("main .recharts-surface").first().boundingBox())!.y;
    expect(desktopPlotTop, "desktop first plot top edge").toBeLessThanOrEqual(420);

    // Rule 2, 3, 12: no nested cards, <= 12 controls outside chart cards, single rows-sent badge, 2-line KPI titles.
    const audit = await page.evaluate(() => {
      const main = document.querySelector("main")!;
      const nestedCards = main.querySelectorAll('[data-slot="card"] [data-slot="card"]').length;
      const controlsOutsideCards = [...main.querySelectorAll("button, input, select, a")].filter(
        (el) => {
          if (el.closest('[data-slot="card"]')) return false;
          return el.checkVisibility();
        },
      ).length;
      const rowsSentMatches = (main.textContent?.match(/rows sent to model: 0/g) ?? []).length;
      const visibleSampleData = [...main.querySelectorAll("*")].filter((el) => {
        if (el.children.length > 0) return false;
        return el.textContent?.trim() === "Sample data" && el.checkVisibility();
      }).length;
      const kpiTitle = main.querySelector(
        '[data-panel-id="conversion-kpi"] [data-slot="card-title"]',
      )!;
      const kpiWhiteSpace = getComputedStyle(kpiTitle).whiteSpace;
      return {
        nestedCards,
        controlsOutsideCards,
        rowsSentMatches,
        visibleSampleData,
        kpiWhiteSpace,
      };
    });
    expect(audit.nestedCards).toBe(0);
    expect(audit.controlsOutsideCards).toBeLessThanOrEqual(12);
    expect(audit.rowsSentMatches).toBe(1);
    expect(audit.visibleSampleData).toBe(1);
    expect(audit.kpiWhiteSpace).not.toBe("nowrap");

    // Rule 1: First plot starts <= 420px on mobile (390x844).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);
    const mobilePlotTop = (await page.locator("main .recharts-surface").first().boundingBox())!.y;
    expect(mobilePlotTop, "mobile first plot top edge").toBeLessThanOrEqual(420);
  });

  test("clicking cards selects them, edits and Undo run with zero refetch, and page height stays steady", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    const requests = countDataRequests(page);
    const initialDocHeight = await page.evaluate(() => document.documentElement.scrollHeight);

    // Click directly on Pipeline & win rate card (no Focus wrapper bar) to select it.
    await page.locator('[data-panel-id="combo"]').click();
    await expect(page.locator('[data-panel-id="combo"]')).toHaveAttribute("data-focused", "true");
    await expect(page.getByTestId("focused-card-title")).toHaveText("Pipeline & win rate");

    const assistant = page.getByRole("complementary", { name: "Zero-row chart assistant" });
    // At most 3 contextual chips matching the selected card.
    await expect(assistant.locator('[aria-label="Contextual quick edits"] button')).toHaveCount(3);
    await expect(
      assistant.getByRole("button", { name: "Show as line", exact: true }),
    ).toBeVisible();

    // Select Acquisition funnel back by clicking the card.
    await page.locator('[data-panel-id="funnel"]').click();
    await expect(page.getByTestId("focused-card-title")).toHaveText("Acquisition funnel");

    // Apply horizontal bars + gradient locally via contextual chips.
    await assistant.getByRole("button", { name: "Switch to horizontal bars", exact: true }).click();
    await expect(page.getByTestId("focused-card-meta")).toContainText("type: bar (horizontal)");
    await expect(page.locator('[data-panel-id="funnel"] .recharts-bar-rectangle')).toHaveCount(5);

    await assistant.getByRole("button", { name: "Toggle gradient", exact: true }).click();
    await expect(page.getByTestId("focused-card-meta")).toContainText("variant: gradient");

    // Attempt explicitly signposted refusal chip ("Try invalid: Switch to KPI").
    await assistant
      .getByRole("button", { name: "Try invalid: Switch to KPI", exact: true })
      .click();
    await expect(page.getByTestId("assistant-log")).toContainText("kpi-needs-one-row");
    await expect(page.getByTestId("assistant-log")).toContainText("Kept the last valid chart.");
    await expect(page.locator('[data-panel-id="funnel"] .recharts-bar-rectangle')).toHaveCount(5);

    // Type a freeform prompt into the pinned composer.
    const input = assistant.getByRole("textbox", { name: "Presentation edit prompt" });
    await expect(input).toHaveAttribute("placeholder", 'Try "make it a line"');
    await input.fill("make it a line");
    await assistant.getByRole("button", { name: "Apply edit" }).click();
    await expect(page.getByTestId("focused-card-meta")).toContainText("type: line");

    // Undo all 3 local edits from the compact counter strip back to the starting funnel.
    const counters = page.getByTestId("workbench-counters");
    await counters.getByRole("button", { name: /^Undo/ }).click();
    await expect(page.getByTestId("focused-card-meta")).toContainText("type: bar (horizontal)");
    await counters.getByRole("button", { name: /^Undo/ }).click();
    await expect(page.getByTestId("focused-card-meta")).toContainText("variant: default");
    await counters.getByRole("button", { name: /^Undo/ }).click();
    await expect(page.getByTestId("focused-card-meta")).toContainText("type: funnel");
    await expect(counters.getByRole("button", { name: /^Undo/ })).toBeDisabled();

    // Zero /api/chartpatch/query requests and page height stays steady (contained rail).
    expect(requests.filter((u) => u.endsWith("/api/chartpatch/query"))).toEqual([]);
    await expect(page.getByTestId("governed-query-count")).toHaveText("0 data requests");
    await expect(page.getByTestId("local-edit-count")).toHaveText("6 edits");
    const afterDocHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(afterDocHeight).toBe(initialDocHeight);
  });

  test("changing the governed Region filter queries /api/chartpatch/query and updates all 6 panels", async ({
    page,
  }) => {
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    const requests = countDataRequests(page);
    await page.getByRole("combobox", { name: "Region" }).selectOption("East");

    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByText("$1,428,000")).toHaveCount(0);
    await expect(page.getByText("$592,000").first()).toBeVisible();
    await expect(page.locator('[data-panel-id="funnel"]')).toContainText("18,400");
    await expect(page.getByTestId("governed-query-count")).toHaveText("6 data requests");
    expect(requests.filter((u) => u.endsWith("/api/chartpatch/query")).length).toBe(6);
  });

  test("Prompt Inspector shows zero rows and zero leaked cell values", async ({ page }) => {
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    await expect(page.getByTestId("rows-sent-badge")).toHaveText("rows sent to model: 0");
    await page.getByRole("button", { name: "Prompt Inspector" }).click();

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
    expect(payload.dataset.rowCount).toBe(5);
    expect(payload.dataset.fields.length).toBe(2);
    expect("rows" in payload.dataset).toBe(false);
    expect(payload.currentSpec.type).toBe("funnel");
    for (const leakedValue of [
      "Site visits",
      "Closed won",
      "45200",
      "12792",
      "1428000",
      "East",
      "Organic",
    ]) {
      expect(rawJson).not.toContain(leakedValue);
    }
  });

  test("Try to break it tab runs all 5 Chart Crimes in the rail with zero network calls", async ({
    page,
  }) => {
    await page.goto("/examples/workbench");
    await waitForWorkbenchReady(page);

    const requests = countDataRequests(page);
    const assistant = page.getByRole("complementary", { name: "Zero-row chart assistant" });

    await assistant.getByRole("tab", { name: "Try to break it" }).click();
    const sandbox = assistant.getByTestId("chart-crimes-sandbox");
    await expect(sandbox).toBeVisible();
    await expect(sandbox.getByRole("link", { name: "Open AI SDK starter" })).toHaveAttribute(
      "href",
      "/examples/ai-sdk-starter",
    );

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
      // Left dashboard remains untouched.
      await expect(page.locator('[data-panel-id="funnel"] ol li')).toHaveCount(5);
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
      await page.getByRole("button", { name: "Prompt Inspector" }).click();
      await expect(page.getByTestId("prompt-inspector")).toBeVisible();
      await page.waitForTimeout(250);
      const results = await new AxeBuilder({ page }).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
        `/examples/workbench ${theme}`,
      ).toEqual([]);
    }
  });
});
