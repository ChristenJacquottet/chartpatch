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

async function waitForDashboardReady(page: Page, expectedOpenTickets = "342") {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByText(expectedOpenTickets).first()).toBeVisible();
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
}

test.describe("governed support dashboard", () => {
  test("uses compact header, renders Support Tickets KPI trends and charts, and obeys layout rules", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/examples/dashboard");
    await waitForDashboardReady(page, "342");

    // Compact 56px header with crisp copy and no cross-demo clutter.
    const compact = page.locator('[data-page-header="compact"]');
    await expect(compact).toBeVisible();
    expect((await compact.boundingBox())?.height).toBe(56);
    await expect(compact.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
    await expect(compact).toContainText("Switch viewer. The server decides what they see.");

    // Six support ticket panels: 3 kpi-trend cards + queue bar + region bar + weekly volume line.
    await expect(page.locator('main [role="figure"]')).toHaveCount(6);
    await expect(page.getByRole("figure", { name: "Open tickets" })).toContainText("342");
    await expect(page.getByRole("figure", { name: "Median first response" })).toContainText(
      "17m 12s",
    );
    await expect(page.getByRole("figure", { name: "CSAT score" })).toContainText("93.7%");
    await expect(
      page.getByRole("figure", { name: "Tickets by queue" }).locator(".recharts-bar-rectangle"),
    ).toHaveCount(3);
    await expect(
      page.getByRole("figure", { name: "Tickets by region" }).locator(".recharts-bar-rectangle"),
    ).toHaveCount(3);
    await expect(
      page.getByRole("figure", { name: "Weekly ticket volume" }).locator(".recharts-line"),
    ).toHaveCount(2);

    // Rule 1: First plot starts <= 420px on desktop.
    const desktopPlotTop = (await page.locator("main .recharts-surface").first().boundingBox())!.y;
    expect(desktopPlotTop, "desktop first plot top edge").toBeLessThanOrEqual(420);

    // Rule 2 & Rule 3 & Rule 12: <= 12 controls outside chart cards, zero nested cards, single Sample data.
    const audit = await page.evaluate(() => {
      const main = document.querySelector("main")!;
      const nestedCards = main.querySelectorAll('[data-slot="card"] [data-slot="card"]').length;
      const controlsOutsideCards = [...main.querySelectorAll("button, input, select, a")].filter(
        (el) => {
          if (el.closest('[data-slot="card"]')) return false;
          return el.checkVisibility();
        },
      ).length;
      const visibleSampleData = [...main.querySelectorAll("*")].filter((el) => {
        if (el.children.length > 0) return false;
        return el.textContent?.trim() === "Sample data" && el.checkVisibility();
      }).length;
      return { nestedCards, controlsOutsideCards, visibleSampleData };
    });
    expect(audit.nestedCards).toBe(0);
    expect(audit.controlsOutsideCards).toBeLessThanOrEqual(12);
    expect(audit.visibleSampleData).toBe(1);
    await expect(page.locator("iframe")).toHaveCount(0);

    // Rule 1: First plot starts <= 420px on mobile (390x844).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/examples/dashboard");
    await waitForDashboardReady(page, "342");
    const mobilePlotTop = (await page.locator("main .recharts-surface").first().boundingBox())!.y;
    expect(mobilePlotTop, "mobile first plot top edge").toBeLessThanOrEqual(420);
  });

  test("switches viewer in place without page reload and clears old rows before fetching (Rule 10)", async ({
    page,
  }) => {
    await page.goto("/examples/dashboard");
    await waitForDashboardReady(page, "342");

    // Plant a JS sentinel that dies if window.location.reload() ever runs.
    await page.evaluate(() => {
      (window as unknown as { __noReloadSentinel: string }).__noReloadSentinel = "alive";
    });

    // Delay the next batch of /api/chartpatch/query responses so we can observe immediate skeleton clearing.
    let delayQueries = false;
    await page.route("**/api/chartpatch/query", async (route) => {
      if (delayQueries) {
        await new Promise((resolve) => setTimeout(resolve, 260));
      }
      await route.continue();
    });

    delayQueries = true;
    await page.getByTestId("persona-trigger").click();
    await page.getByRole("menuitemradio", { name: /Sam/ }).click();

    // Immediately after click (while queries are still in flight): old Maya rows vanish and skeletons show.
    await expect(page.getByText("342")).toHaveCount(0);
    await expect(page.locator('[aria-label="Loading chart"]').first()).toBeVisible();

    // After queries settle: Sam's East-only support metrics load in place with zero page reload.
    await waitForDashboardReady(page, "138");
    expect(
      await page.evaluate(
        () => (window as unknown as { __noReloadSentinel?: string }).__noReloadSentinel,
      ),
    ).toBe("alive");

    await expect(page.getByTestId("overview-scope-notice")).toHaveText(
      "Filtered by the server to East",
    );
    await expect(page.getByRole("figure", { name: "Median first response" })).toContainText(
      "13m 22s",
    );
    await expect(page.getByRole("figure", { name: "CSAT score" })).toContainText("95.6%");
    await expect(
      page.getByRole("figure", { name: "Tickets by region" }).locator(".recharts-bar-rectangle"),
    ).toHaveCount(1);
    await expect(
      page.getByRole("figure", { name: "Tickets by region" }).getByText("Central"),
    ).toHaveCount(0);

    // Switch to Tenant B (Jordan): clears East rows immediately and renders 403 access denied.
    delayQueries = false;
    await page.getByTestId("persona-trigger").click();
    await page.getByRole("menuitemradio", { name: /Jordan/ }).click();
    await expect(page.getByText("You do not have access to this data.").first()).toBeVisible();
    await expect(page.getByText("138")).toHaveCount(0);
    await expect(page.getByText("342")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => (window as unknown as { __noReloadSentinel?: string }).__noReloadSentinel,
      ),
    ).toBe("alive");

    // Restore Maya (All regions) cleanly in place.
    await page.getByTestId("persona-trigger").click();
    await page.getByRole("menuitemradio", { name: /Maya/ }).click();
    await waitForDashboardReady(page, "342");
    await expect(page.getByTestId("overview-scope-notice")).toHaveCount(0);
  });

  test("governed Region filter queries the server and updates support metrics", async ({
    page,
  }) => {
    await page.goto("/examples/dashboard");
    await waitForDashboardReady(page, "342");

    const requests = countDataRequests(page);
    await page.getByRole("combobox", { name: "Region" }).selectOption("East");

    await waitForDashboardReady(page, "138");
    await expect(page.getByText("342")).toHaveCount(0);
    await expect(
      page.getByRole("figure", { name: "Tickets by region" }).locator(".recharts-bar-rectangle"),
    ).toHaveCount(1);
    expect(requests.filter((u) => u.endsWith("/api/chartpatch/query")).length).toBe(6);
  });

  test("axe accessibility (light & dark) and zero horizontal overflow at 375, 768, 1440px", async ({
    page,
  }) => {
    test.setTimeout(90_000);

    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/examples/dashboard");
      await waitForDashboardReady(page, "342");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `/examples/dashboard at ${width}px`).toBe(0);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.goto(`/examples/dashboard?theme=${theme}`);
      await waitForDashboardReady(page, "342");
      await page.waitForTimeout(250);
      const results = await new AxeBuilder({ page }).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
        `/examples/dashboard ${theme}`,
      ).toEqual([]);
    }
  });
});
