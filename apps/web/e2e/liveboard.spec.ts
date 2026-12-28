import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

async function waitForLiveboardReady(page: Page) {
  await page.waitForLoadState("load");
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByTestId("kpi-card-revenue")).toContainText("$4,406,860");
}

async function readCounter(page: Page, testId: string): Promise<number> {
  const raw = (await page.getByTestId(testId).textContent()) ?? "";
  const parsed = Number.parseInt(raw.replace(/[^0-9-]/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

test.describe("BI Liveboard showcase (/examples/liveboard)", () => {
  test("feature toggle switchboard enables and disables every BI capability live", async ({
    page,
  }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);

    const switchboard = page.getByTestId("bi-feature-switchboard");
    const regionPanel = page.getByTestId("chart-panel-region");

    const toggleIds = [
      "drillDown",
      "pinToBoard",
      "crossFilter",
      "underlyingData",
      "exportData",
      "referenceLines",
      "cacheStatus",
    ] as const;

    for (const id of toggleIds) {
      await expect(switchboard.getByTestId(`feature-toggle-${id}`)).toBeChecked();
    }

    // 1. Toggle Drill-Down off & back on.
    await switchboard.getByTestId("feature-toggle-drillDown").uncheck();
    await expect(page.getByTestId("region-drill-breadcrumb")).toHaveCount(0);
    await expect(page.getByTestId("region-drill-actions")).toHaveCount(0);
    await switchboard.getByTestId("feature-toggle-drillDown").check();
    await expect(page.getByTestId("region-drill-breadcrumb")).toBeVisible();
    await expect(page.getByTestId("region-drill-actions")).toBeVisible();

    // 2. Toggle Pin to Liveboard off & back on.
    await switchboard.getByTestId("feature-toggle-pinToBoard").uncheck();
    await expect(regionPanel.getByRole("button", { name: /pin/i })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /Pinned Liveboard/ })).toBeDisabled();
    await switchboard.getByTestId("feature-toggle-pinToBoard").check();
    await expect(regionPanel.getByRole("button", { name: /pin/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Pinned Liveboard/ })).toBeEnabled();

    // 3. Toggle Cross-Filtering off & back on.
    await switchboard.getByTestId("feature-toggle-crossFilter").uncheck();
    await expect(page.getByTestId("region-filter-actions")).toHaveCount(0);
    await expect(page.getByTestId("channel-filter-actions")).toHaveCount(0);
    await switchboard.getByTestId("feature-toggle-crossFilter").check();
    await expect(page.getByTestId("region-filter-actions")).toBeVisible();
    await expect(page.getByTestId("channel-filter-actions")).toBeVisible();

    // 4. Toggle Underlying Data Drawer off & back on.
    await switchboard.getByTestId("feature-toggle-underlyingData").uncheck();
    await expect(page.getByRole("button", { name: /Inspect rows/i })).toHaveCount(0);
    await switchboard.getByTestId("feature-toggle-underlyingData").check();
    await expect(page.getByRole("button", { name: /Inspect rows/i }).first()).toBeVisible();

    // 5. Toggle Export off & back on.
    await switchboard.getByTestId("feature-toggle-exportData").uncheck();
    await expect(page.getByRole("button", { name: /Export CSV/i })).toHaveCount(0);
    await switchboard.getByTestId("feature-toggle-exportData").check();
    await expect(page.getByRole("button", { name: /Export CSV/i }).first()).toBeVisible();

    // 6. Toggle Goal Reference Lines off & back on.
    await switchboard.getByTestId("feature-toggle-referenceLines").uncheck();
    await expect(page.getByTestId("region-reference-line")).toHaveCount(0);
    await expect(page.getByTestId("monthly-reference-line")).toHaveCount(0);
    await switchboard.getByTestId("feature-toggle-referenceLines").check();
    await expect(page.getByTestId("region-reference-line")).toBeVisible();
    await expect(page.getByTestId("monthly-reference-line")).toBeVisible();

    // 7. Toggle Cache Telemetry off & back on.
    await switchboard.getByTestId("feature-toggle-cacheStatus").uncheck();
    await expect(page.getByTestId("cache-telemetry")).toHaveCount(0);
    await expect(page.getByTestId("cache-status-disabled")).toBeVisible();
    await switchboard.getByTestId("feature-toggle-cacheStatus").check();
    await expect(page.getByTestId("cache-telemetry")).toBeVisible();

    // Presets toggle all 7 flags together.
    await page.getByRole("button", { name: "Minimal dashboard" }).click();
    for (const id of toggleIds) {
      await expect(switchboard.getByTestId(`feature-toggle-${id}`)).not.toBeChecked();
    }
    await page.getByRole("button", { name: "All BI features" }).click();
    for (const id of toggleIds) {
      await expect(switchboard.getByTestId(`feature-toggle-${id}`)).toBeChecked();
    }
  });

  test("drill-down transitions Region to Channel and breadcrumb rolls back cleanly", async ({
    page,
  }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);

    const regionPanel = page.getByTestId("chart-panel-region");
    const breadcrumb = page.getByTestId("region-drill-breadcrumb");

    await expect(regionPanel).toContainText("Revenue by region");
    await expect(regionPanel.getByRole("button", { name: "Drill into East" })).toBeVisible();
    await expect(regionPanel.getByRole("button", { name: "Drill into West" })).toBeVisible();
    await expect(regionPanel.getByRole("button", { name: "Drill into Central" })).toBeVisible();

    // Drill down from Region -> Channel for East.
    await regionPanel.getByRole("button", { name: "Drill into East" }).click();

    await expect(regionPanel).toContainText("Channel revenue in East");
    await expect(breadcrumb).toContainText("All regions");
    await expect(breadcrumb).toContainText("East");

    // Verify exact channel rows via the card's accessible table view.
    await regionPanel.getByRole("button", { name: "Show table" }).click();
    const table = regionPanel.locator("table");
    await expect(table).toContainText("Online");
    await expect(table).toContainText("$636,668");
    await expect(table).toContainText("Retail");
    await expect(table).toContainText("Partner");
    await regionPanel.getByRole("button", { name: "Show chart" }).click();

    // Click breadcrumb root to roll back to all 3 regions.
    await breadcrumb.getByRole("button", { name: "All regions" }).click();
    await expect(regionPanel).toContainText("Revenue by region");
    await expect(regionPanel.getByRole("button", { name: "Drill into East" })).toBeVisible();
    await expect(regionPanel.getByRole("button", { name: "Drill into West" })).toBeVisible();
    await expect(regionPanel.getByRole("button", { name: "Drill into Central" })).toBeVisible();
  });

  test("Escape closes the drawer before stepping back from a drilled region", async ({ page }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);
    const panel = page.getByTestId("chart-panel-region");
    const east = panel.getByRole("button", { name: "Drill into East" });
    await east.press("Enter");
    await expect(panel).toContainText("Channel revenue in East");

    await panel.getByRole("button", { name: /Inspect rows/i }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(panel).toContainText("Channel revenue in East");

    await page.keyboard.press("Escape");
    await expect(east).toBeVisible();
    await expect(panel).toContainText("Revenue by region");
  });

  test("cross-filtering updates sibling charts and KPIs, then clears cleanly", async ({ page }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);

    await expect(page.getByTestId("active-filter-bar")).toHaveCount(0);
    await expect(page.getByTestId("kpi-card-revenue")).toContainText("$4,406,860");
    await expect(page.getByTestId("kpi-card-orders")).toContainText("42,596");

    // Cross-filter to East.
    await page.getByRole("button", { name: "Filter East" }).click();

    const filterBar = page.getByTestId("active-filter-bar");
    await expect(filterBar).toBeVisible();
    await expect(filterBar).toContainText("Region");
    await expect(filterBar).toContainText("East");

    // KPIs and sibling monthly trend reflect East-only totals.
    await expect(page.getByTestId("kpi-card-revenue")).toContainText("$1,657,240");
    await expect(page.getByTestId("kpi-card-orders")).toContainText("15,945");
    await expect(page.getByTestId("chart-panel-monthly")).toContainText("region: East");

    // Clear all cross-filters and confirm full totals return.
    await filterBar.getByRole("button", { name: /clear/i }).click();
    await expect(page.getByTestId("active-filter-bar")).toHaveCount(0);
    await expect(page.getByTestId("kpi-card-revenue")).toContainText("$4,406,860");
    await expect(page.getByTestId("kpi-card-orders")).toContainText("42,596");
  });

  test("pin to Liveboard persists across reload and supports resize, rename, and unpin", async ({
    page,
  }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);

    // Pin two charts from the Explore board.
    await page.getByTestId("chart-panel-region").getByRole("button", { name: /pin/i }).click();
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (1)" })).toBeVisible();

    await page.getByTestId("chart-panel-monthly").getByRole("button", { name: /pin/i }).click();
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (2)" })).toBeVisible();

    // Switch to the Pinned Liveboard tab.
    await page.getByRole("tab", { name: "Pinned Liveboard (2)" }).click();
    const pinnedPanel = page.getByTestId("pinned-liveboard-panel");
    await expect(pinnedPanel).toBeVisible();

    // Native charts only — zero iframes.
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(pinnedPanel.locator(".recharts-wrapper").first()).toBeVisible();

    const firstTile = pinnedPanel.locator('[data-testid^="pinned-item-"]').first();
    await expect(firstTile).toHaveAttribute("data-size", "half");

    // Resize to full width and back to half width.
    await firstTile.getByRole("button", { name: "Full width" }).click();
    await expect(firstTile).toHaveAttribute("data-size", "full");
    await firstTile.getByRole("button", { name: "Half width" }).click();
    await expect(firstTile).toHaveAttribute("data-size", "half");

    // Rename the first pinned chart.
    await firstTile.getByRole("button", { name: "Rename" }).click();
    const titleInput = firstTile.getByRole("textbox", { name: "Pinned chart title" });
    await titleInput.fill("Executive Regional Revenue");
    await firstTile.getByRole("button", { name: "Save" }).click();
    await expect(firstTile).toContainText("Executive Regional Revenue");

    // Reload page and verify localStorage persistence.
    await page.reload();
    await waitForLiveboardReady(page);
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (2)" })).toBeVisible();
    await page.getByRole("tab", { name: "Pinned Liveboard (2)" }).click();
    await expect(page.getByTestId("pinned-liveboard-panel")).toContainText(
      "Executive Regional Revenue",
    );

    // Unpin the renamed chart.
    const persistedTile = page
      .getByTestId("pinned-liveboard-panel")
      .locator('[data-testid^="pinned-item-"]')
      .filter({ hasText: "Executive Regional Revenue" });
    await persistedTile.getByRole("button", { name: "Unpin" }).click();
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (1)" })).toBeVisible();
    await expect(page.getByTestId("pinned-liveboard-panel")).not.toContainText(
      "Executive Regional Revenue",
    );
  });

  test("Pin starter chart preserves active drilled region filter so reload re-resolves without unknown-field", async ({
    page,
  }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);

    // Drill into East on the Explore board (chart spec now targets category="channel").
    const regionPanel = page.getByTestId("chart-panel-region");
    await regionPanel.getByRole("button", { name: "Drill into East" }).click();
    await expect(regionPanel).toContainText("Channel revenue in East");

    // Switch to the empty Pinned Liveboard tab and click "Pin starter chart".
    await page.getByRole("tab", { name: "Pinned Liveboard (0)" }).click();
    const pinnedPanel = page.getByTestId("pinned-liveboard-panel");
    await pinnedPanel.getByRole("button", { name: "Pin starter chart" }).click();
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (1)" })).toBeVisible();
    await expect(pinnedPanel).toContainText("Channel revenue in East");

    // Reload so the pinned tile must re-resolve from the saved filters (row-free storage).
    await page.reload();
    await waitForLiveboardReady(page);
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (1)" })).toBeVisible();
    await page.getByRole("tab", { name: "Pinned Liveboard (1)" }).click();

    const tile = pinnedPanel.locator('[data-testid^="pinned-item-"]').first();
    await expect(tile).toContainText("Channel revenue in East");
    await expect(tile).not.toContainText("unknown-field");
    await expect(tile.locator(".recharts-wrapper")).toBeVisible();
    await tile.getByRole("button", { name: "Show table" }).click();
    await expect(tile.locator("table")).toContainText("Online");
    await expect(tile.locator("table")).toContainText("$636,668");
  });

  test("switching tenants isolates pinned Liveboard items and ready slots with zero cross-tenant bleed", async ({
    page,
  }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);

    // Pin a North America chart (USD) and verify it appears on North America's Pinned Liveboard.
    await page.getByTestId("chart-panel-region").getByRole("button", { name: /pin/i }).click();
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (1)" })).toBeVisible();
    await page.getByRole("tab", { name: "Pinned Liveboard (1)" }).click();

    const pinnedPanel = page.getByTestId("pinned-liveboard-panel");
    await expect(pinnedPanel).toBeVisible();
    await expect(pinnedPanel.locator('[data-testid^="pinned-item-"]')).toHaveCount(1);
    await expect(pinnedPanel).toContainText("USD total by region");

    // Switch to EMEA while viewing the Pinned Liveboard: ZERO North America pinned cards or USD rows!
    await page.getByTestId("tenant-select").selectOption("tenant-emea");
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (0)" })).toBeVisible();
    await expect(pinnedPanel.locator('[data-testid^="pinned-item-"]')).toHaveCount(0);
    await expect(pinnedPanel).toContainText("Your pinned Liveboard is empty");
    await expect(pinnedPanel).not.toContainText("USD");
    await expect(pinnedPanel).not.toContainText("$");

    // Check Explore board for EMEA: zero USD rows or North America regions visible.
    await page.getByRole("tab", { name: "Explore board" }).click();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByTestId("kpi-card-revenue")).toContainText("€");
    await expect(page.getByTestId("kpi-card-revenue")).not.toContainText("$");
    await expect(page.getByTestId("chart-panel-region")).toContainText("Drill into DACH");
    await expect(
      page.getByTestId("chart-panel-region").getByRole("button", { name: "Drill into East" }),
    ).toHaveCount(0);

    // Switch back to North America: North America's pinned card is cleanly restored.
    await page.getByTestId("tenant-select").selectOption("tenant-na");
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (1)" })).toBeVisible();
    await page.getByRole("tab", { name: "Pinned Liveboard (1)" }).click();
    await expect(pinnedPanel.locator('[data-testid^="pinned-item-"]')).toHaveCount(1);
    await expect(pinnedPanel).toContainText("USD total by region");
    await expect(pinnedPanel).not.toContainText("EUR");
  });

  test("persists row-free tuple-partitioned pins, quarantines legacy unscoped pins, and resets filters/drill on scope-only change", async ({
    page,
  }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);

    // 1. Pin a chart and verify localStorage uses unambiguous JSON tuple keys with ZERO raw dataset rows.
    await page.getByTestId("chart-panel-region").getByRole("button", { name: /pin/i }).click();
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (1)" })).toBeVisible();

    const expectedPartitionKey = JSON.stringify([
      "chartpatch-liveboard",
      JSON.stringify(["tenant-na", "retail:na"]),
    ]);
    const rawPersisted = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      expectedPartitionKey,
    );
    expect(rawPersisted).not.toBeNull();
    expect(rawPersisted).not.toContain('"dataset"');
    expect(rawPersisted).not.toContain('"rows"');

    // 2. Apply BOTH a cross-filter AND a drill-down under tenant-na / retail:na.
    await page.getByRole("button", { name: "Filter East" }).click();
    await expect(page.getByTestId("active-filter-bar")).toBeVisible();
    await expect(page.getByTestId("active-filter-bar")).toContainText("East");

    const regionPanel = page.getByTestId("chart-panel-region");
    await regionPanel.getByRole("button", { name: "Drill into East" }).click();
    await expect(regionPanel).toContainText("Channel revenue in East");

    // 3. Switch ONLY scope (same tenantId: "tenant-na", scope: "retail:na" -> "retail:na:online")!
    //    All prior cross-filters, drill path, and pinned items MUST reset immediately!
    const onlineScopeOptionValue = JSON.stringify(["tenant-na", "retail:na:online"]);
    await page.getByTestId("tenant-select").selectOption(onlineScopeOptionValue);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

    await expect(page.getByTestId("active-filter-bar")).toHaveCount(0);
    await expect(regionPanel).toContainText("Revenue by region");
    await expect(regionPanel).not.toContainText("Channel revenue in East");
    await expect(page.getByTestId("cache-telemetry")).toContainText("tenant-na");
    await expect(page.getByTestId("cache-telemetry")).toContainText("retail:na:online");
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (0)" })).toBeVisible();
    // Online-only scope revenue is strictly less than full NA total ($4,406,860) and East-only ($1,657,240)
    // does NOT carry over stale region: East filter.
    await expect(page.getByTestId("kpi-card-revenue")).not.toContainText("$4,406,860");
    await expect(page.getByTestId("chart-panel-monthly")).not.toContainText("region: East");

    // 4. Plant a legacy unscoped pin (missing scopeKey, with embedded dataset) directly into
    //    EMEA's partition key -> reloading under EMEA MUST quarantine/drop it completely!
    const emeaPartitionKey = JSON.stringify([
      "chartpatch-liveboard",
      JSON.stringify(["tenant-emea", "retail:emea"]),
    ]);
    await page.evaluate((key) => {
      window.localStorage.setItem(
        key,
        JSON.stringify([
          {
            id: "pin-legacy-leak",
            sourceId: "legacy-na-secret",
            title: "LEGACY_UNSCOPED_SECRET_CARD",
            datasetId: "legacy-ds",
            spec: {
              schemaVersion: "1",
              id: "legacy-spec",
              datasetId: "legacy-ds",
              title: "LEGACY_UNSCOPED_SECRET_CARD",
              type: "bar",
              category: "region",
              measures: ["revenue"],
              orientation: "horizontal",
              stacking: "none",
            },
            dataset: {
              schemaVersion: "1",
              id: "legacy-ds",
              fields: [
                {
                  id: "region",
                  label: "Region",
                  type: "string",
                  role: "dimension",
                  nullable: false,
                },
                {
                  id: "revenue",
                  label: "Revenue",
                  type: "number",
                  role: "measure",
                  nullable: false,
                },
              ],
              rows: [{ region: "SECRET_LEGACY_REGION", revenue: 999999 }],
              grain: "aggregated",
              completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
              source: { provider: "custom", retrievedAt: "2026-10-31T12:00:00Z" },
              warnings: [],
            },
            size: "half",
            pinnedAt: "2026-10-31T12:00:00Z",
          },
        ]),
      );
    }, emeaPartitionKey);

    await page.getByTestId("tenant-select").selectOption("tenant-emea");
    await expect(page.getByRole("tab", { name: "Pinned Liveboard (0)" })).toBeVisible();
    await page.getByRole("tab", { name: "Pinned Liveboard (0)" }).click();
    await expect(page.getByTestId("pinned-liveboard-panel")).not.toContainText(
      "LEGACY_UNSCOPED_SECRET_CARD",
    );
    await expect(page.getByTestId("pinned-liveboard-panel")).not.toContainText(
      "SECRET_LEGACY_REGION",
    );
  });

  test("underlying data drawer inspects rows, filters, exports CSV, and closes on Escape", async ({
    page,
  }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);

    const regionPanel = page.getByTestId("chart-panel-region");

    // Trigger card CSV export and verify formula-safe confirmation banner.
    await regionPanel.getByRole("button", { name: /Export CSV/i }).click();
    await expect(page.getByTestId("export-status")).toContainText(
      "Exported 3 rows from Revenue by region as formula-safe CSV.",
    );

    // Open Underlying Data Drawer.
    await regionPanel.getByRole("button", { name: /Inspect rows/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("108");
    await expect(dialog).toContainText("$50,784");

    // Filter rows via the search input inside the drawer.
    const searchInput = dialog.locator('input[type="search"], input[type="text"]').first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill("Partner");
    await expect(dialog.locator("table tbody")).toContainText("Partner");
    await expect(dialog.locator("table tbody")).toContainText("$37,434");
    await expect(dialog.locator("table tbody")).not.toContainText("Online");

    // Trigger drawer CSV export and confirm status notification updates.
    const drawerCsvButton = dialog.getByRole("button", { name: "Export CSV" });
    await expect(drawerCsvButton).toBeVisible();
    await drawerCsvButton.click();
    await expect(page.getByTestId("export-status")).toContainText("Exported underlying rows");

    // Close dialog via Escape.
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("tenant-safe cache records hits, coalescing, and isolates tenants cleanly", async ({
    page,
  }) => {
    await page.goto("/examples/liveboard");
    await waitForLiveboardReady(page);

    const telemetry = page.getByTestId("cache-telemetry");
    await expect(telemetry).toBeVisible();
    await expect(telemetry).toContainText("tenant-na");
    await expect(telemetry).toContainText("retail:na");

    // Initial load records misses.
    const initialMisses = await readCounter(page, "telemetry-misses");
    expect(initialMisses).toBeGreaterThanOrEqual(6);

    // Reload through cache turns entries into hits with positive hit rate.
    await page.getByRole("button", { name: "Reload (use cache)" }).click();
    await expect(page.getByTestId("cache-notice")).toContainText(
      "Reloaded all 6 workspace queries",
    );
    const hitsAfterReload = await readCounter(page, "telemetry-hits");
    expect(hitsAfterReload).toBeGreaterThanOrEqual(6);
    await expect(page.getByTestId("telemetry-hit-rate")).toHaveText(/^[1-9]\d*%$/);

    // Singleflight burst: 5 concurrent requests -> 1 origin fetch, 4 coalesced.
    const coalescedBefore = await readCounter(page, "telemetry-coalesced");
    const originBefore = await readCounter(page, "telemetry-origin-fetches");
    await page.getByRole("button", { name: "Coalesce 5×" }).click();
    await expect(page.getByTestId("cache-notice")).toContainText(
      "Singleflight burst: 5 concurrent requests ran 1 origin fetch (4 coalesced).",
    );
    expect(await readCounter(page, "telemetry-coalesced")).toBe(coalescedBefore + 4);
    expect(await readCounter(page, "telemetry-origin-fetches")).toBe(originBefore + 1);

    // Switch tenant from North America (USD) to EMEA (EUR): zero cross-tenant bleed.
    await page.getByTestId("tenant-select").selectOption("tenant-emea");
    await expect(page.getByTestId("chart-panel-region")).toContainText("Drill into DACH");
    await expect(
      page.getByTestId("chart-panel-region").getByRole("button", { name: "Drill into East" }),
    ).toHaveCount(0);
    await expect(page.getByTestId("kpi-card-revenue")).toContainText("€");
    await expect(page.getByTestId("kpi-card-revenue")).not.toContainText("$4,406,860");
    await expect(telemetry).toContainText("tenant-emea");
    await expect(telemetry).toContainText("retail:emea");

    // Invalidate EMEA tenant entries without disturbing North America cache.
    await page.getByRole("button", { name: "Invalidate tenant" }).click();
    await expect(page.getByTestId("cache-notice")).toContainText(
      /Invalidated \d+ cached entr(y|ies) for tenant-emea\./,
    );

    // Switch back to North America and confirm clean isolated data returns.
    const hitsBeforeReturn =
      (await readCounter(page, "telemetry-hits")) + (await readCounter(page, "telemetry-stale"));
    await page.getByTestId("tenant-select").selectOption("tenant-na");
    await expect(page.getByTestId("kpi-card-revenue")).toContainText("$4,406,860");
    await expect(page.getByTestId("chart-panel-region")).toContainText("Drill into East");
    const hitsAfterReturn =
      (await readCounter(page, "telemetry-hits")) + (await readCounter(page, "telemetry-stale"));
    expect(hitsAfterReturn).toBeGreaterThan(hitsBeforeReturn);
  });

  test("accessibility (axe light/dark), responsive overflow, and zero iframes (A15, A16)", async ({
    page,
  }) => {
    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/examples/liveboard");
      await waitForLiveboardReady(page);
      await expect(page.locator("iframe")).toHaveCount(0);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `/examples/liveboard at ${width}px`).toBe(0);
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.goto(`/examples/liveboard?theme=${theme}`);
      await waitForLiveboardReady(page);
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page }).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
        `/examples/liveboard ${theme}`,
      ).toEqual([]);
    }
  });
});
