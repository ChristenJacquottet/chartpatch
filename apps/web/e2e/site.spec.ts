import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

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
  "data-table",
];

function countDataRequests(page: Page) {
  const urls: string[] = [];
  page.on("request", (r) => {
    if (["fetch", "xhr"].includes(r.resourceType()) && !r.url().includes("_rsc="))
      urls.push(r.url());
  });
  return urls;
}

test.describe("A10 presentation edits", () => {
  test("answer card edits and Undo make no data request", async ({ page }) => {
    await page.goto("/blocks");
    // /blocks previews three blocks; the answer card is one of them.
    const card = page.getByRole("region", { name: /^Answer card/ });
    await card.locator(".recharts-line").first().waitFor();
    const requests = countDataRequests(page);
    await card.getByRole("button", { name: "Customize chart" }).click();
    await card.getByLabel("Palette").selectOption("categorical");
    await card.getByLabel("Variant").selectOption("dashed");
    await expect(card.locator(".recharts-line-curve").first()).toHaveAttribute(
      "stroke-dasharray",
      "6 4",
    );
    await card.getByRole("button", { name: "Table", exact: true }).click();
    await expect(card.locator("table tbody tr").first()).toBeVisible();
    await card.getByRole("button", { name: "Undo" }).click();
    await expect(card.locator(".recharts-line").first()).toBeVisible();
    expect(requests).toEqual([]);
  });

  test("Studio type switch and invalid edits keep data and the previous chart", async ({
    page,
  }) => {
    await page.goto("/playground");
    await page.locator(".recharts-line").first().waitFor();
    const requests = countDataRequests(page);
    await expect(page.getByRole("button", { name: /^Bar Unavailable/ })).toBeDisabled();
    await page.getByLabel("Sample dataset").selectOption("fixture-revenue-by-region");
    await page.locator(".recharts-bar-rectangle").first().waitFor();
    await page.getByRole("button", { name: "Donut", exact: true }).click();
    await expect(page.locator(".recharts-pie-sector")).toHaveCount(3);
    await expect(page.getByTestId("spec-json")).toContainText('"type": "donut"');
    expect(requests).toEqual([]);
  });

  test("a server filter is a governed query", async ({ page }) => {
    await page.goto("/examples/dashboard");
    await expect(page.getByText("$4,406,860").first()).toBeVisible();
    const requests = countDataRequests(page);
    await page.getByRole("combobox", { name: "Region" }).selectOption("East");
    await expect(page.getByText("$4,406,860")).toHaveCount(0);
    expect(requests.filter((u) => u.endsWith("/api/chartpatch/query")).length).toBe(6);
  });
});

test.describe("gateway", () => {
  test("rejects unknown resources, filters, and fields", async ({ request }) => {
    const bad = [
      [{ resource: "nope" }, 404],
      [{ resource: "overview-orders", filters: { region: "Mars" } }, 422],
      [{ resource: "overview-orders", filters: { user: "admin" } }, 422],
      [{ resource: "overview-orders", host: "https://evil.test" }, 400],
    ] as const;
    for (const [body, status] of bad) {
      const r = await request.post("/api/chartpatch/query", { data: body });
      expect(r.status(), JSON.stringify(body)).toBe(status);
      expect(r.headers()["cache-control"]).toBe("private, no-store");
    }
    const ok = await request.post("/api/chartpatch/query", {
      data: { resource: "overview-orders", filters: { region: "East" } },
    });
    expect(ok.status()).toBe(200);
    expect((await ok.json()).dataset.source.provider).toBe("fixture");
  });
});

test.describe("blocks page", () => {
  test("section links leave the target heading below the sticky header", async ({ page }) => {
    await page.goto("/blocks");
    await page.getByRole("link", { name: "Answer card", exact: true }).click();
    const heading = page.locator("h2#block-answer");
    await expect(heading).toBeInViewport();
    const header = await page.locator("header").first().boundingBox();
    expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
  });

  test("all three product blocks render live with no data request", async ({ page }) => {
    const requests = countDataRequests(page);
    await page.goto("/blocks");

    const overview = page.getByRole("region", { name: /^Analytics overview/ });
    await expect(overview.getByText("$4,406,860").first()).toBeVisible();
    await expect(overview.locator(".recharts-line").first()).toBeVisible();
    await expect(overview.locator(".recharts-bar-rectangle")).toHaveCount(3);
    // The region filter is a new query, answered here in the browser.
    await overview.getByRole("combobox", { name: "Region" }).selectOption("East");
    await expect(overview.getByText("$4,406,860")).toHaveCount(0);
    await expect(overview.locator(".recharts-bar-rectangle")).toHaveCount(1);

    const chat = page.getByRole("region", { name: /^Analytics chat/ });
    await chat.getByRole("button", { name: "Show monthly revenue for the last 12 months" }).click();
    await expect(chat.locator(".recharts-line")).toHaveCount(1);
    await chat.getByRole("button", { name: "Show it as bars" }).click();
    await expect(chat.locator(".recharts-bar-rectangle")).toHaveCount(12);

    await expect(page.locator("iframe")).toHaveCount(0);
    expect(requests).toEqual([]);
  });

  test("each block offers a direct URL install and the namespace alternative", async ({ page }) => {
    await page.goto("/blocks");
    for (const item of ["analytics-overview", "answer-card", "analytics-chat"]) {
      const install = page.locator(`[data-install="${item}"]`);
      await expect(install).toContainText("stops at the package install");
      const url = install.getByRole("tab", { name: "Direct URL" });
      const namespace = install.getByRole("tab", { name: "@chartpatch namespace" });
      await expect(url, item).toHaveAttribute("aria-selected", "true");
      // One command, and it names the item's registry URL rather than a namespace.
      const command = install.getByRole("tabpanel").locator("pre");
      await expect(command, item).toHaveCount(1);
      await expect(command).toHaveText(
        new RegExp(`^npx shadcn@[\\d.]+ add https?://\\S+/r/${item}\\.json$`),
      );
      await install.getByRole("button", { name: "pnpm", exact: true }).click();
      await expect(command).toHaveText(/^pnpm dlx shadcn@[\d.]+ add https?:\/\//);

      await url.focus();
      await page.keyboard.press("ArrowRight");
      await expect(namespace, item).toHaveAttribute("aria-selected", "true");
      const steps = install.getByRole("tabpanel").locator("pre");
      await expect(steps, item).toHaveCount(2);
      const entry = JSON.parse((await steps.nth(0).textContent()) ?? "");
      expect(entry.registries["@chartpatch"], item).toMatch(/\/r\/\{name\}\.json$/);
      await expect(steps.nth(1)).toHaveText(
        new RegExp(`^pnpm dlx shadcn@[\\d.]+ add @chartpatch/${item}$`),
      );
      await expect(install.getByRole("button", { name: "Copy registry entry" })).toBeVisible();
    }
  });
});

test.describe("site header", () => {
  test("links to the chat and dashboard demos", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Chat", exact: true })).toHaveAttribute(
      "href",
      "/examples/chat",
    );
    await nav.getByRole("link", { name: "Dashboard", exact: true }).click();
    await expect(page).toHaveURL(/\/examples\/dashboard$/);
    await expect(page.getByText("$4,406,860").first()).toBeVisible();
  });

  // The inline nav appears at 768 px. Every width must fit on one row with nothing cut off.
  for (const width of [320, 375, 639, 640, 767, 768, 820, 1024, 1280]) {
    test(`fits without overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/examples/chat");
      const header = page.locator("header").first();
      const fit = await header.evaluate((el) => {
        const row = el.firstElementChild!;
        const links = [...el.querySelectorAll("a, button")].filter(
          (node) => (node as HTMLElement).offsetParent !== null,
        );
        const boxes = links.map((node) => node.getBoundingClientRect());
        return {
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          rowOverflow: row.scrollWidth - row.clientWidth,
          cutOff: boxes.filter((b) => b.left < 0 || b.right > window.innerWidth).length,
          rows: new Set(boxes.map((b) => Math.round(b.top + b.height / 2))).size,
          height: el.getBoundingClientRect().height,
        };
      });
      expect(fit.pageOverflow, "page overflow").toBe(0);
      expect(fit.rowOverflow, "header row overflow").toBe(0);
      expect(fit.cutOff, "links outside the viewport").toBe(0);
      expect(fit.rows, "rows of header links").toBe(1);
      expect(fit.height, "header height").toBeLessThan(64);

      const inline = page.locator("header nav.hidden");
      const menu = page.getByRole("button", { name: "Open menu" });
      if (width >= 768) {
        await expect(inline.getByRole("link", { name: "Chat", exact: true })).toBeVisible();
        await expect(inline.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
        await expect(menu).toBeHidden();
      } else {
        await expect(inline).toBeHidden();
        await menu.click();
        const open = page.getByRole("navigation", { name: "Main" });
        await expect(open.getByRole("link", { name: "Chat", exact: true })).toBeVisible();
        await expect(open.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, "page overflow with the menu open").toBe(0);
      }
    });
  }
});

test.describe("site", () => {
  for (const path of [
    "/",
    "/charts",
    "/charts/donut-share",
    "/blocks",
    "/playground",
    "/examples/dashboard",
    "/examples/chat",
    "/docs",
    "/docs/data-contracts",
    "/docs/thoughtspot",
  ]) {
    test(`axe and overflow: ${path} (A15, A16)`, async ({ page }) => {
      for (const width of [375, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await page.waitForLoadState("load");
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${path} at ${width}px`).toBe(0);
      }
      for (const theme of ["light", "dark"]) {
        await page.goto(`${path}?theme=${theme}`);
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        await page.waitForTimeout(300);
        const results = await new AxeBuilder({ page }).analyze();
        expect(
          results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
          `${path} ${theme}`,
        ).toEqual([]);
      }
    });
  }

  test("every gallery block renders a native chart or table", async ({ page }) => {
    for (const block of BLOCKS) {
      await page.goto(`/preview/${block}`);
      await expect(
        page.locator(".recharts-surface, table, [data-slot=card] p.tabular-nums").first(),
        block,
      ).toBeVisible();
      await expect(page.locator("iframe")).toHaveCount(0);
    }
  });

  test("the front door leads with the general product, not one data source", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Anti-hallucination chart blocks for AI chat and dashboards.",
    );
    const main = page.getByRole("main");
    for (const name of ["shadcn/ui", "Recharts", "Vercel AI SDK", "assistant-ui"])
      await expect(main.getByText(name, { exact: true }).first(), name).toBeVisible();
    await expect(main).toContainText("Markdown versions of the docs and chart detail pages");
    await expect(main.getByText(/fixture-only|live validation pending/i)).toHaveCount(0);
    // The adapter is one optional link at the end, not part of the pitch.
    await expect(main.getByText(/ThoughtSpot/)).toHaveCount(1);
    await expect(main.getByRole("link", { name: "Read the adapter notes" })).toHaveAttribute(
      "href",
      "/docs/thoughtspot",
    );
    await expect(page.getByRole("contentinfo")).not.toContainText("ThoughtSpot");
    await expect(page.getByRole("contentinfo")).toContainText("not affiliated with or endorsed by");
    const install = page.locator('[data-install="bar-basic"]');
    await expect(install.getByRole("tabpanel").locator("pre")).toHaveText(
      /^npx shadcn@[\d.]+ add https?:\/\/\S+\/r\/bar-basic\.json$/,
    );
    await main.getByRole("link", { name: "Try the chat demo" }).click();
    await expect(page).toHaveURL(/\/examples\/chat$/);
  });

  test("the adapter docs page keeps the trademark notice and its fixture-only status", async ({
    page,
  }) => {
    await page.goto("/docs/thoughtspot");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toContainText("ThoughtSpot®");
    await expect(main.getByText(/fixture-only, live validation pending/).first()).toBeVisible();
    await expect(
      main.getByText(/Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc\./),
    ).toBeVisible();
  });

  test("llms.txt, Markdown twins, and JSON Schemas are served", async ({ request }) => {
    const llms = await request.get("/llms.txt");
    const text = await llms.text();
    expect(text).toMatch(/^# Chartpatch\n\n> /);
    // General value first; the adapter doc is listed once, under Optional.
    expect(text.split("\n")[2]).toMatch(/chart blocks for AI chat and dashboards/);
    expect(text.split("\n")[2]).not.toMatch(/ThoughtSpot/);
    const optional = text.slice(text.indexOf("## Optional"));
    expect(text.indexOf("## Optional")).toBeGreaterThan(text.indexOf("## Examples"));
    expect(optional).toContain("/docs/thoughtspot.md");
    expect(text.slice(0, text.indexOf("## Optional"))).not.toContain("/docs/thoughtspot");
    expect(text).toContain("/examples/chat");
    expect(text).toContain("/schema/v1/chart-spec.json");
    const md = await request.get("/charts/bar-basic.md");
    expect(md.headers()["content-type"]).toContain("text/markdown");
    const twin = await md.text();
    expect(twin).toContain("# Bar chart (`bar-basic`)");
    expect(twin).toMatch(/shadcn@[\d.]+ add https?:\/\/\S+\/r\/bar-basic\.json/);
    expect((await request.get("/docs/index.md")).status()).toBe(200);
    const schema = await (await request.get("/schema/v1/chart-spec.json")).json();
    expect(schema.$schema).toContain("json-schema.org");
    expect((await request.get("/r/bar-basic.json")).status()).toBe(200);
  });
});

test("legend entries toggle series from the keyboard", async ({ page }) => {
  await page.goto("/preview/bar-grouped?variant=hatched");
  await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(9);
  const online = page.getByRole("button", { name: /^Online/ });
  await online.focus();
  await page.keyboard.press("Enter");
  await expect(online).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(6);
  await page.keyboard.press("Space");
  await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(9);
});

test("server-side isolation between demo personas (A07, fixture evidence)", async ({ page }) => {
  await page.goto("/examples/dashboard");
  await expect(page.getByText("$4,406,860").first()).toBeVisible();
  await page.getByLabel("Signed in as (demo)").selectOption("analyst-b");
  await page.waitForLoadState("load");
  await expect(page.getByText("You do not have access to this data.").first()).toBeVisible();
  await expect(page.getByText("$4,406,860")).toHaveCount(0);
  await page.getByLabel("Signed in as (demo)").selectOption("analyst-east");
  await page.waitForLoadState("load");
  const regions = page.getByRole("figure", { name: "Revenue by region" }).getByText("Central");
  await expect(
    page.getByRole("figure", { name: "Revenue by region" }).locator(".recharts-bar-rectangle"),
  ).toHaveCount(1);
  await expect(regions).toHaveCount(0);
});

test("session switching requires same origin", async ({ request }) => {
  const r = await request.post("/api/chartpatch/session", {
    data: { persona: "analyst-b" },
    headers: { origin: "https://evil.test" },
  });
  expect(r.status()).toBe(403);
});
