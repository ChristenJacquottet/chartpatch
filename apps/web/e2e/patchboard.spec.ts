import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";

const PATH = "/examples/patchboard";
const NA = JSON.stringify(["tenant-na", "retail:na"]);
const EMEA = JSON.stringify(["tenant-emea", "retail:emea"]);
const partition = (scopeKey: string) => JSON.stringify(["chartpatch-patchboard", scopeKey]);

const region = (page: Page) => page.getByTestId("chart-panel-region");
const channel = (page: Page) => page.getByTestId("chart-panel-channel");
const monthly = (page: Page) => page.getByTestId("chart-panel-monthly");
const revenue = (page: Page) => page.getByTestId("kpi-card-revenue");
const orders = (page: Page) => page.getByTestId("kpi-card-orders");
const item = (page: Page, name: string | RegExp) => page.getByRole("menuitem", { name });
/** Bars run top to bottom in data order: East, Central, West. */
const bar = (scope: Locator, index: number) => scope.locator(".recharts-bar-rectangle").nth(index);
const EAST = 0;
const CENTRAL = 1;
const WEST = 2;

async function settled(page: Page) {
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
}

async function open(page: Page, query = "") {
  await page.goto(`${PATH}${query}`);
  await expect(revenue(page)).toContainText("$4,406,860");
  await settled(page);
}

async function rightClick(page: Page, mark: Locator) {
  await mark.click({ button: "right" });
  return page.getByRole("menu").first();
}

async function drillInto(page: Page, mark: Locator, field: string) {
  await rightClick(page, mark);
  await item(page, "Drill down by").click();
  await page.getByRole("menuitem", { name: field, exact: true }).click();
}

async function tileMenu(page: Page, tile: Locator, name: string | RegExp) {
  const title = await tile.getByRole("heading").textContent();
  await tile.getByRole("button", { name: `Actions for ${title}`, exact: true }).click();
  await item(page, name).click();
}

async function switchWorkspace(page: Page, name: string) {
  await page.getByTestId("tenant-menu").click();
  await item(page, name).click();
}

async function pin(page: Page, tile: Locator) {
  await tile.hover();
  await tile.getByRole("button", { name: "Pin to board" }).click();
  await expect(page.getByTestId("toast")).toContainText("Pinned");
}

async function showPinned(page: Page, count: number) {
  await page.getByRole("tab", { name: `Pinned (${count})` }).click();
  await settled(page);
  // The view opens at its top, even from far down the other one. No tile starts under the bar.
  const bottom = (box: { y: number; height: number } | null) => (box?.y ?? 0) + (box?.height ?? 0);
  const bar = bottom(await page.getByTestId("workspace-bar").boundingBox());
  await expect
    .poll(async () => (await page.getByTestId("pinned-board").boundingBox())?.y ?? 0)
    .toBeGreaterThanOrEqual(Math.floor(bar));
}

/** Everything a pointer can press at rest, outside the plots themselves. */
function visibleControls(page: Page) {
  return page.evaluate(() => {
    const visible = (element: Element) => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        if (Number(getComputedStyle(node).opacity) < 0.05) return false;
      }
      const { width, height } = element.getBoundingClientRect();
      return element.checkVisibility({ visibilityProperty: true }) && width > 1 && height > 1;
    };
    return [...document.querySelectorAll("main :is(a[href], button, input, select, summary)")]
      .filter((element) => visible(element) && !element.closest(".recharts-wrapper"))
      .map((element) => {
        const { width, height } = element.getBoundingClientRect();
        const name = element.getAttribute("aria-label") ?? element.textContent ?? "";
        return { name, width: Math.round(width), height: Math.round(height) };
      });
  });
}

async function firstPlotTop(page: Page) {
  const box = await region(page).locator(".recharts-wrapper").boundingBox();
  return box?.y ?? Number.POSITIVE_INFINITY;
}

test.describe("Patchboard example", () => {
  test("the old address redirects for good", async ({ page, request }) => {
    const response = await request.get("/examples/liveboard", { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    expect(response.headers().location).toBe(PATH);
    await page.goto("/examples/liveboard");
    await expect(page).toHaveURL(new RegExp(`${PATH}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Patchboard" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/liveboard|thoughtspot/i);
    await expect(page.getByRole("link", { name: "View source" })).toHaveAttribute(
      "href",
      /registry\/chartpatch\/patchboard\/patchboard\.tsx$/,
    );
    await expect(page.locator("main")).not.toContainText("shadcn add");
  });

  for (const [name, width, height, limit] of [
    ["desktop", 1440, 900, 380],
    ["mobile", 390, 844, 420],
  ] as const) {
    test(`shows a chart first, with at most 12 controls, on ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      expect(await firstPlotTop(page)).toBeLessThanOrEqual(limit);
      const controls = await visibleControls(page);
      expect(controls.length, JSON.stringify(controls)).toBeLessThanOrEqual(12);
      const smallest = name === "mobile" ? 44 : 32;
      expect(controls.filter((c) => c.width < smallest || c.height < smallest)).toEqual([]);
      await expect(
        page.locator("main").getByText("Sample data").filter({ visible: true }),
      ).toHaveCount(1);
    });
  }

  test("a click filters the board and a second click takes it back", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("active-filter-bar")).toHaveCount(0);
    await bar(region(page), EAST).click();
    await expect(page.getByTestId("active-filter-bar")).toContainText("Region: East");
    await expect(revenue(page)).toContainText("$1,657,240");
    await expect(orders(page)).toContainText("15,945");
    await expect(monthly(page)).toContainText("Region: East");
    // The source chart keeps all of its marks, so a different one is still a click away.
    await expect(region(page).locator(".recharts-bar-rectangle")).toHaveCount(3);
    await bar(region(page), EAST).click();
    await expect(page.getByTestId("active-filter-bar")).toHaveCount(0);
    await expect(revenue(page)).toContainText("$4,406,860");

    await bar(region(page), WEST).click();
    await page.getByRole("button", { name: "Remove filter Region: West" }).click();
    await expect(orders(page)).toContainText("42,596");
  });

  test("right-click opens a mark menu that says only what is true", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("mark-hint")).toContainText("Try a right-click");
    const menu = await rightClick(page, bar(region(page), WEST));
    await expect(menu).toContainText("$1,335,627 · 30.3% of total");
    for (const name of [
      "Drill down by",
      'Keep only "West"',
      'Exclude "West"',
      "Show underlying data",
      "Ask Patch about West…",
      "Copy value",
      "Export slice",
    ]) {
      await expect(item(page, name)).toBeVisible();
    }
    // Using it once is enough: the pointer to it does not come back.
    await expect(page.getByTestId("mark-hint")).toHaveCount(0);
    await item(page, "Drill down by").click();
    await expect(page.getByRole("menuitem", { name: "Channel", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Month", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Region", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    // A month gets its change from the month before, not a share of the year.
    await monthly(page).scrollIntoViewIfNeeded();
    const plot = await monthly(page).locator(".recharts-wrapper").boundingBox();
    if (!plot) throw new Error("The monthly chart has no size.");
    const at = [plot.x + plot.width - 20, plot.y + 100] as const;
    await page.mouse.move(at[0] - 5, at[1]);
    await page.mouse.click(...at, { button: "right" });
    await expect(page.getByRole("menu").first()).toContainText("$406,212 · +10.3% vs Sep 2026");
    await expect(page.getByRole("menu").first()).not.toContainText("of total");
    await page.keyboard.press("Escape");

    // An average has no share of anything.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.getByTestId("kpi-card-aov").click({ button: "right" });
    await item(page, "Drill down by").click();
    await page.getByRole("menuitem", { name: "Region", exact: true }).click();
    const focus = page.getByTestId("focus-view");
    await expect(focus).toContainText("Average order by region");
    await rightClick(page, bar(focus, EAST));
    await expect(page.getByRole("menu").first()).toContainText("average order");
    await expect(page.getByRole("menu").first()).not.toContainText("%");
  });

  test("a menu button toggles its menu, and another mark takes the menu over", async ({ page }) => {
    await open(page);
    const button = region(page).getByRole("button", { name: "Actions for Revenue by region" });
    await button.click();
    await expect(page.getByRole("menu")).toBeVisible();
    await button.click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await button.click();
    await expect(page.getByRole("menu")).toBeVisible();
    await rightClick(page, bar(region(page), EAST));
    await expect(page.getByRole("menu").first()).toContainText("East");
    await region(page).getByText("Central").click({ button: "right" });
    await rightClick(page, bar(region(page), CENTRAL));
    await expect(page.getByRole("menu").first()).toContainText("Central");
    // Closing a menu moves focus. The very next click still has to land.
    await page.keyboard.press("Escape");
    await bar(region(page), EAST).click();
    await expect(revenue(page)).toContainText("$1,657,240");
    await rightClick(page, bar(region(page), WEST));
    await page.keyboard.press("Escape");
    await bar(region(page), WEST).click();
    await expect(revenue(page)).toContainText("$1,335,627");
  });

  test("drills region to channel to month, with a path back", async ({ page }) => {
    await open(page);
    await drillInto(page, bar(region(page), EAST), "Channel");
    await expect(region(page).getByRole("heading")).toHaveText("East revenue by channel");
    const path = page.getByTestId("drill-path");
    await expect(path).toContainText("All regions");
    await expect(path).toContainText("East by channel");
    // Drilling one chart is not a filter on the others.
    await expect(revenue(page)).toContainText("$4,406,860");

    await tileMenu(page, region(page), "View as table");
    await expect(region(page).getByRole("row", { name: /Online/ })).toContainText("$636,668");
    await tileMenu(page, region(page), "View as chart");

    await drillInto(page, bar(region(page), 0), "Month");
    await expect(region(page).getByRole("heading")).toHaveText("East, Online revenue by month");
    await path.getByRole("button", { name: "All regions" }).click();
    await expect(region(page).getByRole("heading")).toHaveText("Revenue by region");
    await expect(region(page).locator(".recharts-bar-rectangle")).toHaveCount(3);
  });

  test("Escape closes the panel before it steps back out of a drill", async ({ page }) => {
    await open(page);
    await drillInto(page, bar(region(page), EAST), "Channel");
    await expect(region(page)).toContainText("East revenue by channel");
    await tileMenu(page, region(page), "Show underlying data");
    const panel = page.getByTestId("inspector");
    await expect(panel.getByTestId("detail-summary")).toContainText("36 rows · Region: East");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(region(page)).toContainText("East revenue by channel");
    await page.keyboard.press("Escape");
    await expect(region(page)).toContainText("Revenue by region");
  });

  test("excluding leaves a ghost, and clicking the ghost restores it", async ({ page }) => {
    await open(page);
    await rightClick(page, bar(region(page), WEST));
    await item(page, 'Exclude "West"').click();
    const chip = page.getByRole("button", { name: "Remove filter Region: not West" });
    await expect(chip).toHaveAttribute("data-operator", "exclude");
    await expect(chip.locator(".line-through")).toHaveText("West");
    await expect(revenue(page)).toContainText("$3,071,233");
    await expect(orders(page)).toContainText("29,662");
    // Still three bars: the third is the dashed outline. It no longer counts toward the goal.
    await expect(region(page).locator(".recharts-bar-rectangle")).toHaveCount(3);
    await expect(region(page)).toContainText("2 of 2 at goal");
    await bar(region(page), WEST).click();
    await expect(chip).toHaveCount(0);
    await expect(revenue(page)).toContainText("$4,406,860");
    await expect(region(page)).toContainText("2 of 3 at goal");
  });

  test("the keyboard reaches every mark action on bars and slices", async ({ page }) => {
    await open(page);
    await region(page).locator(".recharts-surface").first().focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(region(page)).toContainText("West · $1,335,627");
    await page.keyboard.press("Enter");
    await expect(revenue(page)).toContainText("$1,335,627");
    await page.keyboard.press("Enter");
    await expect(revenue(page)).toContainText("$4,406,860");
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu").first()).toContainText("West");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    // Focus is back on the chart, still on the same mark.
    await page.keyboard.press("ContextMenu");
    await expect(page.getByRole("menu").first()).toContainText("West");
    await page.keyboard.press("Escape");

    await channel(page).locator(".recharts-surface").first().focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu").first()).toContainText("$1,582,511 · 35.9% of total");
  });

  test("the table view can do everything the chart can", async ({ page }) => {
    await open(page);
    const chartMenu = await rightClick(page, bar(region(page), WEST));
    const fromChart = await chartMenu.getByRole("menuitem").allInnerTexts();
    await page.keyboard.press("Escape");

    await tileMenu(page, region(page), "View as table");
    await region(page).getByRole("button", { name: "Actions for West" }).click();
    const fromTable = await page.getByRole("menu").first().getByRole("menuitem").allInnerTexts();
    expect(fromTable).toEqual(fromChart);
    await item(page, 'Exclude "West"').click();
    await expect(revenue(page)).toContainText("$3,071,233");
    await region(page).getByRole("button", { name: "Restore West" }).click();
    await region(page).getByRole("button", { name: "Filter to East" }).click();
    await expect(revenue(page)).toContainText("$1,657,240");
    await expect(region(page).getByRole("button", { name: "Filter to East" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("goals are drawn on the chart and never rescaled for another view", async ({ page }) => {
    await open(page);
    const line = region(page).locator(".recharts-reference-line");
    const label = region(page).locator(".recharts-wrapper");
    await expect(line).toHaveCount(1);
    await expect(label).toContainText("Goal $1.4M");
    await expect(line.locator("line")).toHaveAttribute("stroke-dasharray", /\d/);
    await expect(region(page)).toContainText("2 of 3 at goal");

    // The draft redraws as you type, and Escape throws it away.
    await tileMenu(page, region(page), "Goal line…");
    await page.getByLabel("Value").fill("1500000");
    await expect(label).toContainText("Goal $1.5M");
    await expect(region(page)).toContainText("1 of 3 at goal");
    await page.keyboard.press("Escape");
    await expect(label).toContainText("Goal $1.4M");

    await tileMenu(page, region(page), "Goal line…");
    await page.getByLabel("Value").fill("1600000");
    await page.getByRole("textbox", { name: "Label" }).fill("Stretch");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(label).toContainText("Stretch $1.6M");

    // Under a filter the goal is context: same number, muted, and no pass count.
    const donut = channel(page).locator(".recharts-pie");
    const ring = await donut.boundingBox();
    if (!ring) throw new Error("The donut has no size.");
    // The first slice, Online, runs over the top of the ring.
    await donut.click({ button: "right", position: { x: ring.width / 2, y: 14 } });
    await item(page, 'Keep only "Online"').click();
    await expect(label).toContainText("Goal is for all regions");
    await expect(region(page)).not.toContainText("at goal");
    await page.getByRole("button", { name: "Remove filter Channel: Online" }).click();
    await expect(label).toContainText("Stretch $1.6M");

    await tileMenu(page, region(page), "Goal line…");
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(line).toHaveCount(0);
  });

  test("the focus view keeps chips, mark menu, and neighbors, and gives focus back", async ({
    page,
  }) => {
    await open(page);
    await region(page).hover();
    const opener = region(page).getByRole("button", { name: "Open focus view" });
    await opener.click();
    const view = page.getByTestId("focus-view");
    await rightClick(page, bar(view, CENTRAL));
    await item(page, 'Exclude "Central"').click();
    await expect(view.getByTestId("active-filter-bar")).toContainText("not Central");
    await view.getByRole("button", { name: "Next tile" }).click();
    await expect(view.getByRole("heading")).toHaveText("Revenue by channel");
    await view.getByRole("button", { name: "Previous tile" }).click();
    await expect(view.getByRole("heading")).toHaveText("Revenue by region");
    await page.keyboard.press("Escape");
    await expect(view).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("underlying data opens on the mark, searches, and exports safely", async ({ page }) => {
    await open(page);
    await tileMenu(page, region(page), "Show underlying data");
    const panel = page.getByTestId("inspector");
    await expect(panel.getByTestId("detail-summary")).toContainText("108 rows");
    await expect(panel).toContainText("$50,784");
    await panel.getByRole("searchbox", { name: "Search rows" }).fill("Partner");
    await expect(panel.locator("tbody")).toContainText("$37,434");
    await expect(panel.locator("tbody")).not.toContainText("Online");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    await rightClick(page, bar(region(page), WEST));
    await item(page, "Show underlying data").click();
    await expect(panel.getByTestId("detail-summary")).toContainText("36 rows · Region: West");
    // The rail pushes the board. It does not cover it.
    const rail = await panel.boundingBox();
    const tile = await channel(page).boundingBox();
    expect(rail?.width).toBeCloseTo(380, 1);
    expect((tile?.x ?? 0) + (tile?.width ?? 0)).toBeLessThanOrEqual(Math.ceil(rail?.x ?? 0));
    await page.keyboard.press("Escape");

    await rightClick(page, bar(region(page), WEST));
    // Now the count is known, so the menu says it.
    await expect(item(page, "Show underlying data (36 rows)")).toBeVisible();
    await item(page, "Export slice").click();
    const downloading = page.waitForEvent("download");
    await item(page, "CSV").click();
    const csv = await readFile(await (await downloading).path(), "utf8");
    expect(csv.trim().split(/\r?\n/)).toHaveLength(37);
    expect(csv).toContain("'+Holiday promo");
    expect(csv).not.toMatch(/[,"]\+Holiday promo/);
    await expect(page.getByTestId("toast")).toContainText("Exported 36 rows");
  });

  test("asking about a mark sends nothing", async ({ page }) => {
    await open(page);
    // Let the site finish prefetching its own pages, so anything after this is the panel's.
    await page.waitForLoadState("networkidle");
    const requests: string[] = [];
    page.on("request", (request) => requests.push(`${request.method()} ${request.url()}`));
    await rightClick(page, bar(region(page), WEST));
    await item(page, "Ask Patch about West…").click();
    const panel = page.getByTestId("inspector");
    await expect(panel.getByRole("heading", { name: "Worked out in your browser" })).toBeVisible();
    await expect(panel.getByTestId("local-insights")).toContainText("$1,335,627 · 30.3%");
    await expect(panel.getByRole("textbox")).toHaveValue("What stands out about West?");
    await expect(panel).toContainText("Sends your question and the column names. No rows.");
    await expect(panel).toContainText("This hosted demo has no model key");
    await expect(panel.getByRole("button", { name: "Send" })).toBeDisabled();
    await panel.getByRole("textbox").press("Enter");
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);
  });

  test("Customize removes each feature completely and puts it back", async ({ page }) => {
    await open(page);
    await page.getByTestId("customize").click();
    const toggle = (key: string) => page.getByTestId(`feature-toggle-${key}`);
    const markItems = async () => {
      const menu = await rightClick(page, bar(region(page), WEST));
      await expect(menu).toBeVisible();
      const names = (await menu.getByRole("menuitem").allInnerTexts()).join("|");
      await page.keyboard.press("Escape");
      return names;
    };
    const everything = await markItems();

    for (const [key, name] of [
      ["drillDown", "Drill down by"],
      ["crossFilter", "Exclude"],
      ["underlyingData", "Show underlying data"],
      ["exportData", "Export slice"],
    ] as const) {
      expect(everything).toContain(name);
      await toggle(key).click();
      await expect(toggle(key)).not.toBeChecked();
      expect(await markItems()).not.toContain(name);
      await toggle(key).click();
      expect(await markItems()).toBe(everything);
    }

    // Switching a feature off also ends whatever it was doing.
    await bar(region(page), EAST).click();
    await expect(revenue(page)).toContainText("$1,657,240");
    await toggle("crossFilter").click();
    await expect(page.getByTestId("active-filter-bar")).toHaveCount(0);
    await expect(revenue(page)).toContainText("$4,406,860");
    await bar(region(page), EAST).click();
    await expect(revenue(page)).toContainText("$4,406,860");
    await toggle("crossFilter").click();

    const pinTab = page.getByRole("tab", { name: /Pinned/ });
    await pinTab.click();
    await expect(page.getByTestId("pinned-board")).toBeVisible();
    await toggle("pinToBoard").click();
    await expect(pinTab).toHaveCount(0);
    await expect(page.getByTestId("pinned-board")).toHaveCount(0);
    await expect(region(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Pin to board" })).toHaveCount(0);
    await toggle("pinToBoard").click();
    await expect(pinTab).toBeVisible();

    const goals = page.locator("main .recharts-reference-line");
    await toggle("referenceLines").click();
    await expect(goals).toHaveCount(0);
    await toggle("referenceLines").click();
    await expect(goals).toHaveCount(2);

    await toggle("cacheStatus").click();
    await expect(page.getByTestId("cache-pill")).toHaveCount(0);
    await toggle("cacheStatus").click();
    await expect(page.getByTestId("cache-pill")).toBeVisible();

    const panel = page.getByTestId("inspector");
    await panel.getByRole("button", { name: "Minimal" }).click();
    await expect(page.getByTestId("customize")).toContainText("0/7");
    await expect(panel.getByRole("switch", { checked: true })).toHaveCount(0);
    await panel.getByRole("button", { name: "Everything" }).click();
    await expect(page.getByTestId("customize")).toContainText("7/7");
    await expect(panel.getByRole("switch", { checked: false })).toHaveCount(0);
  });

  test("pins survive a reload and can be resized, renamed, moved, and unpinned", async ({
    page,
  }) => {
    await open(page);
    await pin(page, region(page));
    await pin(page, monthly(page));
    await showPinned(page, 2);
    const board = page.getByTestId("pinned-board");
    const tiles = board.locator('[data-testid^="pinned-item-"]');
    await expect(tiles).toHaveCount(2);
    await expect(tiles.first()).toHaveAttribute("data-size", "half");
    await tileMenu(page, tiles.first(), "Make full width");
    await expect(tiles.first()).toHaveAttribute("data-size", "full");
    await tileMenu(page, tiles.first(), "Rename");
    await page.getByRole("textbox", { name: "Title" }).fill("Regions for the board pack");
    await page.getByRole("button", { name: "Save" }).click();
    await tileMenu(page, tiles.first(), "Move down");
    await expect(tiles.nth(1)).toContainText("Regions for the board pack");

    await page.reload();
    await settled(page);
    await showPinned(page, 2);
    await expect(tiles.nth(1)).toContainText("Regions for the board pack");
    await expect(tiles.nth(1)).toHaveAttribute("data-size", "full");
    await expect(tiles.nth(1).locator(".recharts-bar-rectangle")).toHaveCount(3);
    await expect(page.locator("iframe")).toHaveCount(0);

    await tileMenu(page, tiles.nth(1), "Unpin");
    await expect(tiles).toHaveCount(1);
    await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
    await expect(tiles.nth(1)).toContainText("Regions for the board pack");
  });

  test("a starter pin of a drilled chart asks its own question again after a reload", async ({
    page,
  }) => {
    await open(page);
    await drillInto(page, bar(region(page), EAST), "Channel");
    await expect(region(page)).toContainText("East revenue by channel");
    await showPinned(page, 0);
    const board = page.getByTestId("pinned-board");
    await board.getByRole("button", { name: "Pin a starter chart" }).click();
    await expect(board).toContainText("East revenue by channel");

    await page.reload();
    await settled(page);
    await showPinned(page, 1);
    const tile = board.locator('[data-testid^="pinned-item-"]');
    await expect(tile.locator(".recharts-wrapper")).toBeVisible();
    await expect(tile).not.toContainText("unknown-field");
    await tileMenu(page, tile, "View as table");
    await expect(tile.getByRole("row", { name: /Online/ })).toContainText("$636,668");
  });

  test("switching tenants shows none of the last tenant's pins, rows, or labels", async ({
    page,
  }) => {
    await open(page);
    await pin(page, region(page));
    await showPinned(page, 1);
    await switchWorkspace(page, "EMEA Retail");
    await expect(page.getByRole("tab", { name: "Pinned (0)" })).toBeVisible();
    const board = page.getByTestId("pinned-board");
    await expect(board).toContainText("Nothing pinned yet");
    await expect(board).not.toContainText("$");

    await page.getByRole("tab", { name: "Explore" }).click();
    await settled(page);
    await expect(revenue(page)).toContainText("€");
    await expect(page.locator("[data-patchboard]")).not.toContainText("$");
    await expect(region(page)).toContainText("DACH");
    await expect(region(page)).not.toContainText("East");

    await switchWorkspace(page, "NA Retail");
    await showPinned(page, 1);
    await expect(board).toContainText("Revenue by region");
    await expect(board).not.toContainText("€");
  });

  test("a switch clears the old numbers at once and stops their requests", async ({ page }) => {
    await page.clock.install();
    await page.goto(PATH);
    await expect(async () => {
      await page.clock.runFor(100);
      await expect(revenue(page)).toContainText("$4,406,860", { timeout: 200 });
    }).toPass();
    // Time stands still from here, so nothing for the next tenant can arrive.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    // Playwright waits for animation frames before a click, and there are none now.
    await bar(region(page), EAST).dispatchEvent("click");
    await expect(page.getByTestId("active-filter-bar")).toContainText("East");
    await page.getByTestId("tenant-menu").dispatchEvent("click");
    await item(page, "EMEA Retail").dispatchEvent("click");
    await expect(page.getByTestId("tenant-menu")).toContainText("EMEA Retail");
    await expect(page.getByTestId("active-filter-bar")).toHaveCount(0);
    await expect(page.locator("[data-patchboard]")).not.toContainText(/\$|East|West/);
    await expect(page.locator("main .recharts-wrapper")).toHaveCount(0);
    await page.clock.runFor(1000);
    await expect(revenue(page)).toContainText("€");
    await expect(page.locator("[data-patchboard]")).not.toContainText(/\$|East|West/);
  });

  test("stores no rows, drops unscoped pins, and resets on a scope-only switch", async ({
    page,
  }) => {
    await open(page);
    await pin(page, region(page));
    const stored = await page.evaluate((key) => localStorage.getItem(key), partition(NA));
    expect(stored).not.toBeNull();
    expect(stored).not.toMatch(/"dataset"|"rows"|1657240|East/);

    await bar(region(page), EAST).click();
    await drillInto(page, bar(region(page), EAST), "Channel");
    await expect(region(page)).toContainText("East revenue by channel");
    await switchWorkspace(page, "NA Online");
    await expect(revenue(page)).toContainText("$1,665,749");
    await expect(page.getByTestId("active-filter-bar")).toHaveCount(0);
    await expect(region(page).getByRole("heading")).toHaveText("Revenue by region");
    await expect(page.getByRole("tab", { name: "Pinned (0)" })).toBeVisible();

    await page.evaluate((key) => {
      const title = "LEGACY_UNSCOPED_SECRET_CARD";
      const field = { nullable: false, label: "Region", id: "region" };
      const pinned = {
        id: "pin-legacy-leak",
        sourceId: "legacy-na-secret",
        title,
        datasetId: "legacy-ds",
        spec: {
          schemaVersion: "1",
          id: "legacy-spec",
          datasetId: "legacy-ds",
          title,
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
            { ...field, type: "string", role: "dimension" },
            { ...field, id: "revenue", label: "Revenue", type: "number", role: "measure" },
          ],
          rows: [{ region: "SECRET_LEGACY_REGION", revenue: 999999 }],
          grain: "aggregated",
          completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
          source: { provider: "custom", retrievedAt: "2026-10-31T12:00:00Z" },
          warnings: [],
        },
        size: "half",
        pinnedAt: "2026-10-31T12:00:00Z",
      };
      localStorage.setItem(key, JSON.stringify([pinned]));
    }, partition(EMEA));
    await switchWorkspace(page, "EMEA Retail");
    await showPinned(page, 0);
    await expect(page.getByTestId("pinned-board")).toContainText("Nothing pinned yet");
    await expect(page.locator("body")).not.toContainText(/LEGACY_UNSCOPED|SECRET_LEGACY/);
  });

  test("a pin someone tampered with is refused, not run", async ({ page }) => {
    await open(page);
    await pin(page, region(page));
    await page.evaluate((key) => {
      const [saved] = JSON.parse(localStorage.getItem(key) ?? "[]");
      saved.filters.include = JSON.stringify({ tenantId: "tenant-emea" });
      localStorage.setItem(key, JSON.stringify([saved]));
    }, partition(NA));
    await page.reload();
    await showPinned(page, 1);
    const board = page.getByTestId("pinned-board");
    await expect(board).toContainText("cannot be opened");
    await expect(board.locator(".recharts-wrapper")).toHaveCount(0);
  });

  test("the cache popover reports real hits, shares requests, and stays per tenant", async ({
    page,
  }) => {
    await open(page);
    const pill = page.getByTestId("cache-pill");
    // A first load has hit nothing, and "0% hit" would read like a fault.
    await expect(pill).toHaveText(/Live|Cached/);
    await pill.click();
    const read = async (name: string) =>
      Number((await page.getByTestId(`cache-${name}`).textContent())?.replace(/\D/g, ""));
    expect(await read("misses")).toBeGreaterThanOrEqual(6);
    await page.getByRole("button", { name: "Reload from cache" }).click();
    const notice = page.getByTestId("cache-notice");
    await expect(notice).toHaveText("Reloaded 6 queries through the cache.");
    expect(await read("hits")).toBeGreaterThanOrEqual(6);

    const [shared, fetched] = [await read("coalesced"), await read("source")];
    await page.getByRole("button", { name: "Run 5 at once" }).click();
    await expect(notice).toHaveText("5 requests at once ran 1 source fetch. 4 shared it.");
    expect(await read("coalesced")).toBe(shared + 4);
    expect(await read("source")).toBe(fetched + 1);

    await page.getByText("Key", { exact: true }).click();
    await expect(page.getByTestId("cache-key")).toContainText("tenant-na");
    await page.keyboard.press("Escape");

    await switchWorkspace(page, "EMEA Retail");
    await expect(revenue(page)).toContainText("€");
    await settled(page);
    await pill.click();
    await page.getByRole("button", { name: "Invalidate tenant" }).click();
    await expect(notice).toHaveText(/^Dropped \d+ cached entr(y|ies) for tenant-emea\.$/);
    const hits = await read("hits");
    await page.keyboard.press("Escape");
    // The other tenant's entries are untouched, so going back is all hits.
    await switchWorkspace(page, "NA Retail");
    await expect(revenue(page)).toContainText("$4,406,860");
    await settled(page);
    await pill.click();
    expect(await read("hits")).toBeGreaterThanOrEqual(hits + 6);
  });

  test("a failed request shows an error and a retry, never old numbers", async ({
    page,
    context,
  }) => {
    await open(page);
    await context.setOffline(true);
    await bar(region(page), EAST).click();
    await expect(revenue(page)).toContainText("Could not load");
    await expect(revenue(page)).not.toContainText("$");
    await expect(channel(page)).toContainText("The data could not be loaded");
    await context.setOffline(false);
    await revenue(page).getByRole("button", { name: /Retry/ }).click();
    await expect(revenue(page)).toContainText("$1,657,240");
  });

  test("touch gets an action bar, and every target is at least 44px", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    await open(page);
    await expect(page.getByTestId("mark-hint")).toContainText("Tap any bar");
    await bar(region(page), CENTRAL).tap();
    await expect(revenue(page)).toContainText("$1,413,993");
    const actions = page.getByTestId("touch-actions");
    await expect(actions).toContainText("Central");
    const tooSmall = (await visibleControls(page)).filter((c) => c.width < 44 || c.height < 44);
    expect(tooSmall).toEqual([]);
    await actions.getByRole("button", { name: "Actions" }).tap();
    const rows = page.getByRole("menu").first().getByRole("menuitem");
    for (const row of await rows.all()) {
      expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    await item(page, "Show underlying data").tap();
    await expect(page.getByTestId("inspector")).toContainText("36 rows");
    await context.close();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no axe violations in ${theme}`, async ({ page }) => {
      test.slow();
      await page.emulateMedia({ reducedMotion: "reduce" });
      const check = async (state: string, exempt: string[] = []) => {
        const { violations } = await new AxeBuilder({ page }).disableRules(exempt).analyze();
        const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`);
        expect(found, `${theme}, ${state}`).toEqual([]);
      };
      await open(page, `?theme=${theme}`);
      await check("at rest");
      await rightClick(page, bar(region(page), WEST));
      // The menu sits at the end of the body, outside every landmark, as open menus do.
      await check("mark menu", ["region"]);
      await item(page, 'Exclude "West"').click();
      await tileMenu(page, region(page), "View as table");
      await tileMenu(page, channel(page), "Show underlying data");
      await expect(page.getByTestId("detail-summary")).toContainText("72 rows");
      await check("filtered, with a table and the rail");
      await page.getByTestId("customize").click();
      await check("Customize");
      await page.keyboard.press("Escape");
      await page.getByTestId("cache-pill").click();
      await check("cache popover");
      await page.keyboard.press("Escape");
      await pin(page, monthly(page));
      await showPinned(page, 1);
      await settled(page);
      await check("pinned board");
    });
  }

  test("never scrolls sideways and has no iframes", async ({ page }) => {
    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      await bar(region(page), EAST).click();
      await expect(page.getByTestId("active-filter-bar")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${width}px`).toBe(0);
      await expect(page.locator("iframe")).toHaveCount(0);
    }
  });
});
