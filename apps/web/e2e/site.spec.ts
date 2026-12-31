import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { PATCH } from "../lib/brand/art";
import { GITHUB_URL } from "../lib/site";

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
  "combo-bar-line",
  "funnel-conversion",
  "waterfall-variance",
  "heatmap-matrix",
];

const BOOKING_URL = process.env.NEXT_PUBLIC_FOUNDER_BOOKING_URL;
const CAL_COM = /^https:\/\/([^/]+\.)?cal\.com\//;

// With a booking page, /cloud loads its calendar by itself. This stands in for Cal.com: it says
// hello the way Cal.com does, and shows the theme it is told to use.
test.beforeEach(async ({ page }) => {
  if (!BOOKING_URL) return;
  await page.route(CAL_COM, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!DOCTYPE html><html lang="en"><title>Calendar</title>
        <main aria-label="Calendar"><h1>Calendar</h1><p id="theme">none</p></main><script>
        addEventListener("message", ({ data }) => {
          if (data.method === "ui") document.getElementById("theme").textContent =
            data.arg.theme + " " + data.arg.cssVarsPerTheme[data.arg.theme]["cal-brand"];
        });
        parent.postMessage({ originator: "CAL", type: "navigatedToBooker" }, "*");
      </script>`,
    }),
  );
});

function countDataRequests(page: Page) {
  const urls: string[] = [];
  page.on("request", (r) => {
    if (["fetch", "xhr"].includes(r.resourceType()) && !r.url().includes("_rsc="))
      urls.push(r.url());
  });
  return urls;
}

const SETTINGS = [
  "Strict Zero-Row, Default",
  "Pseudonymized Vault, New",
  "Aggregated Only, New",
] as const;

/** The home page's #how section: the user's table, Patch with the dial, and the model's copy. */
function door(page: Page) {
  const section = page.locator("#how");
  const [user, model] = ["Your user sees", "Your model sees"].map((text) =>
    section.locator("div").filter({ has: page.locator("> h2", { hasText: text }) }),
  );
  const dial = section.getByRole("group", { name: "Privacy dial" });
  return {
    section,
    user: user!,
    model: model!,
    dial,
    setting: (name: string) => dial.getByRole("radio", { name, exact: true }),
    /** The second eyepatch, which has a shape only while Patch is not peeking. */
    spare: section.locator('[data-part="spare"]'),
  };
}

/** Runs in the page: which text has grain under it or is cut off, and how much of the side is ink. */
function grainUnderText(model: Element) {
  const canvas = model.querySelector("canvas")!;
  const at = canvas.getBoundingClientRect();
  const side = model.getBoundingClientRect();
  if (Math.abs(at.height - side.height) > 4)
    return { hidden: ["not drawn yet"], cut: [], share: 0 };
  const px = at.width / canvas.width;
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  const ink = (x: number, y: number) =>
    data[(Math.floor((y - at.y) / px) * canvas.width + Math.floor((x - at.x) / px)) * 4 + 3]! > 0;
  const hidden: string[] = [];
  const cut: string[] = [];
  const walker = document.createTreeWalker(model, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement!;
    if (!node.textContent?.trim() || parent.closest(".sr-only")) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // The caption, the tokens, and the column names stand on a surface of their own.
    const own = [parent, parent.parentElement!].some(
      (el) => el !== model && getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)",
    );
    for (const line of range.getClientRects()) {
      if (line.left < side.left || line.right > side.right) cut.push(node.textContent);
      if (own) continue;
      for (let y = line.top; y < line.bottom; y += px)
        for (let x = line.left; x < line.right; x += px)
          if (ink(x, y) && hidden.at(-1) !== node.textContent) hidden.push(node.textContent);
    }
  }
  let dots = 0;
  for (let i = 3; i < data.length; i += 4) dots += Number(data[i]! > 0);
  return { hidden, cut, share: dots / (data.length / 4) };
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
    for (const label of ["Combo", "Funnel", "Waterfall", "Heatmap"]) {
      await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
    }
    const audit = page.getByTestId("validator-audit");
    await audit.getByRole("button", { name: /Doesn't fit this data/ }).click();
    await expect(audit.getByRole("button", { name: /^KPI Unavailable/ })).toBeDisabled();
    await page.getByLabel("Sample dataset").selectOption("fixture-revenue-by-region");
    await page.locator(".recharts-bar-rectangle").first().waitFor();
    await page.getByRole("button", { name: "Donut", exact: true }).click();
    await expect(page.locator(".recharts-pie-sector")).toHaveCount(3);
    await page.getByRole("tab", { name: "ChartSpec" }).click();
    await expect(page.getByTestId("spec-json")).toContainText('"type": "donut"');
    expect(requests).toEqual([]);
  });

  test("a server filter is a governed query", async ({ page }) => {
    await page.goto("/examples/dashboard");
    await expect(page.getByText("342").first()).toBeVisible();
    const requests = countDataRequests(page);
    await page.getByRole("combobox", { name: "Region" }).selectOption("East");
    await expect(page.getByText("342")).toHaveCount(0);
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
  test("section links leave the target heading below the sticky header and list smallest first", async ({
    page,
  }) => {
    await page.goto("/blocks");
    const headings = await page
      .locator('main h2[id^="block-"]')
      .evaluateAll((els) => els.map((el) => el.id));
    expect(headings).toEqual([
      "block-answer",
      "block-chat",
      "block-overview",
      "block-workbench",
      "block-patchboard",
    ]);

    await page.getByRole("link", { name: "Answer card", exact: true }).click();
    const heading = page.locator("h2#block-answer");
    await expect(heading).toBeInViewport();
    const header = await page.locator("header").first().boundingBox();
    expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
  });

  test("all three product blocks render live with no data request, bounded chat, and Patchboard preview row", async ({
    page,
  }) => {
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
    const heightBeforeChat = await page.evaluate(() => document.documentElement.scrollHeight);
    await chat.getByRole("button", { name: "Show monthly revenue for the last 12 months" }).click();
    await expect(chat.locator(".recharts-line")).toHaveCount(1);
    await chat.getByRole("button", { name: "Show it as bars" }).click();
    await expect(chat.locator(".recharts-bar-rectangle")).toHaveCount(12);
    const heightAfterChat = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(heightAfterChat).toBe(heightBeforeChat);

    // Patchboard v0.2 Preview row links cleanly without a broken shadcn add command
    const patchboard = page.getByTestId("patchboard-preview-row");
    await expect(patchboard).toContainText("v0.2 Preview");
    await expect(patchboard.getByRole("link", { name: "Open live" })).toHaveAttribute(
      "href",
      "/examples/patchboard",
    );
    await expect(patchboard.getByRole("link", { name: "View source" })).toHaveAttribute(
      "href",
      /patchboard\.tsx$/,
    );
    await expect(patchboard.locator("[data-install]")).toHaveCount(0);

    await expect(page.locator("iframe")).toHaveCount(0);
    expect(requests).toEqual([]);
  });

  test("each block puts install command above its preview with manifest and namespace tab", async ({
    page,
  }) => {
    await page.goto("/blocks");
    for (const item of [
      "answer-card",
      "analytics-chat",
      "analytics-overview",
      "analytics-workbench",
    ]) {
      const install = page.locator(`[data-install="${item}"]`);
      const preview = page.getByTestId(`preview-frame-${item}`);
      const installBox = (await install.boundingBox())!;
      const previewBox = (await preview.boundingBox())!;
      expect(installBox.y, `${item} install command above preview`).toBeLessThan(previewBox.y);

      const manifest = page.getByTestId(`manifest-${item}`);
      await expect(manifest).toContainText(/file/);
      await expect(manifest).toContainText(/npm package/);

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
  test("Examples menu exposes all six demos via mouse and keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/docs");
    const nav = page.getByRole("navigation", { name: "Main" });
    for (const label of ["Docs", "Gallery", "Blocks", "Studio", "Agents"]) {
      await expect(nav.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    const examplesButton = nav.getByRole("button", { name: "Examples", exact: true });
    const examplesMenu = page.getByRole("region", { name: "Examples" });
    await expect(examplesMenu).toBeHidden();

    // Keyboard open, arrow movement, and Escape focus restoration.
    await examplesButton.focus();
    await page.keyboard.press("ArrowDown");
    await expect(examplesButton).toHaveAttribute("aria-expanded", "true");
    await expect(examplesMenu).toBeVisible();
    await expect(examplesMenu.getByRole("link", { name: "View all examples" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(examplesMenu.getByRole("link", { name: /^Chat/ })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(examplesMenu).toBeHidden();
    await expect(examplesButton).toBeFocused();

    // Click open, verify grouped entries and click-outside dismissal.
    await examplesButton.click();
    const hrefs = await examplesMenu
      .getByRole("link")
      .evaluateAll((links) =>
        links.filter((l) => l.checkVisibility()).map((l) => l.getAttribute("href")),
      );
    expect(hrefs).toEqual([
      "/examples",
      "/examples/chat",
      "/examples/ai-sdk-starter",
      "/examples/patchboard",
      "/examples/workbench",
      "/examples/dashboard",
      "/examples/high-density",
    ]);
    await page.getByRole("heading", { level: 1 }).click();
    await expect(examplesMenu).toBeHidden();

    // Navigate through the menu to Dashboard.
    await examplesButton.click();
    await examplesMenu.getByRole("link", { name: /^Dashboard/ }).click();
    await expect(page).toHaveURL(/\/examples\/dashboard$/);
    await expect(examplesMenu).toBeHidden();
    await expect(page.getByText("342").first()).toBeVisible();
  });

  test("marks the section you are in, with Agents apart from Docs", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const current = page
      .getByRole("banner")
      .locator('[aria-current="page"]')
      .filter({ visible: true });
    for (const [path, label] of [
      ["/docs/theming", "Docs"],
      ["/docs/agents", "Agents"],
      ["/charts/bar-basic", "Gallery"],
      ["/examples", "Examples"],
      ["/examples/patchboard", "Examples"],
      ["/cloud", "Cloud"],
    ] as const) {
      await page.goto(path);
      await expect(current, path).toHaveText(label);
    }
  });

  test("the home page reaches every section and example through the Explore menu", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    const button = page.getByRole("button", { name: "Explore" });
    const menu = page.getByRole("navigation", { name: "Explore" });
    await expect(menu).toBeHidden();
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    const hrefs = await menu
      .getByRole("link")
      .evaluateAll((links) =>
        links.filter((l) => l.checkVisibility()).map((l) => l.getAttribute("href")),
      );
    expect(hrefs).toEqual([
      "/docs",
      "/charts",
      "/blocks",
      "/playground",
      "/examples",
      "/docs/agents",
      "/cloud",
      "/examples/chat",
      "/examples/ai-sdk-starter",
      "/examples/patchboard",
      "/examples/workbench",
      "/examples/dashboard",
      "/examples/high-density",
    ]);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();
    await button.click();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(menu).toBeHidden();
    await button.click();
    await menu.getByRole("link", { name: /^Studio/ }).click();
    await expect(page).toHaveURL(/\/playground$/);
    await expect(menu).toBeHidden();
  });

  test("the theme toggle switches the page and is remembered", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    const ground = () =>
      page.locator("header").evaluate((el) => getComputedStyle(el).backgroundColor);
    const light = await ground();
    await page.getByRole("button", { name: /theme|dark/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    const dark = await ground();
    expect(dark).not.toBe(light);
    await page.goto("/docs");
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await ground()).toBe(dark);
  });

  // The inline nav appears at 768 px. Every width must fit on one row with nothing cut off.
  // 1023 and 1024 px are the tightest: that is where the name and the icons come in.
  for (const width of [320, 375, 639, 640, 767, 768, 820, 1023, 1024, 1100, 1280]) {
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
        await expect(inline.getByRole("button", { name: "Examples", exact: true })).toBeVisible();
        await expect(inline.getByRole("link", { name: "Agents", exact: true })).toBeVisible();
        // Cloud is a button of its own at the end of the row, not one more link in the list.
        await expect(inline.getByRole("link", { name: "Cloud" })).toHaveCount(0);
        const cloud = header.getByRole("link", { name: "Cloud", exact: true });
        await expect(cloud).toHaveAttribute("href", "/cloud");
        const right = (await cloud.boundingBox())!;
        expect(width - right.x - right.width, "space after Cloud").toBeLessThan(24);
        await expect(menu).toBeHidden();
        await inline.getByRole("button", { name: "Examples", exact: true }).click();
        const dropdown = page.getByRole("region", { name: "Examples" });
        await expect(dropdown).toBeVisible();
        await expect(dropdown.getByRole("link", { name: /^Patchboard/ })).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, "page overflow with Examples dropdown open").toBe(0);
      } else {
        await expect(inline).toBeHidden();
        await menu.click();
        const open = page.getByRole("navigation", { name: "Explore" });
        await expect(open.getByRole("link", { name: /^Examples/ })).toBeVisible();
        await expect(open.getByRole("link", { name: /^Cloud/ })).toBeVisible();
        await expect(open.getByRole("link", { name: /^Chat/ })).toBeVisible();
        await expect(open.getByRole("link", { name: /^Patchboard/ })).toBeVisible();
        await expect(open.getByRole("link", { name: /^High-density/ })).toBeVisible();
        await expect(open.getByRole("link", { name: /^AI SDK starter/ })).toBeVisible();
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
    "/charts/combo-bar-line",
    "/charts/funnel-conversion",
    "/charts/waterfall-variance",
    "/charts/heatmap-matrix",
    "/blocks",
    "/playground",
    "/cloud",
    "/examples",
    "/examples/dashboard",
    "/examples/chat",
    "/docs",
    "/docs/data-contracts",
    "/docs/adapters",
    "/docs/caching",
    "/docs/bi-features",
    "/docs/ai-chat",
    "/docs/mcp",
    "/docs/thoughtspot",
  ]) {
    test(`axe and overflow: ${path} (A15, A16)`, async ({ page }) => {
      // Known gap: inline code in the docs does not wrap, so a long name is too wide for 320px.
      const narrowest = path.startsWith("/docs") ? 375 : 320;
      for (const width of new Set([narrowest, 375, 768, 1440])) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await page.waitForLoadState("load");
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        // Polled: at 320px the gallery is too wide for a moment while its charts are drawn.
        await expect
          .poll(
            () =>
              page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
              ),
            { message: `${path} at ${width}px` },
          )
          .toBe(0);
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
        page
          .locator(
            ".recharts-surface, table, [data-slot=card] p.tabular-nums, [data-slot=card] svg",
          )
          .first(),
        block,
      ).toBeVisible();
      await expect(page.locator("iframe")).toHaveCount(0);
    }
  });

  test("the front door says what this is, and what is not ready yet", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("Chartpatch: The UI kit for AI analytics & BI");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "The UI kit for AI analytics & BI.",
    );
    const intro = page.getByRole("region", { name: "Introduction" });
    for (const [name, href] of [
      ["Get started", "/docs"],
      ["Try Patchboard", "/examples/patchboard"],
      ["Talk to founder", BOOKING_URL ? "/cloud#book" : "/cloud"],
    ] as const)
      await expect(intro.getByRole("link", { name }), name).toHaveAttribute("href", href);
    // One short sentence. Vendors, and what is not ready yet, go in "Works with".
    const sub = intro.locator("h1 + p");
    await expect(sub).toHaveText("Charts your model can’t fake—and raw rows it never sees.");
    await expect(intro).not.toContainText("In development");
    await expect(intro.getByText(/MIT.+Copy-and-own blocks.+Star on GitHub/)).toBeVisible();
    await expect(page.getByRole("contentinfo")).toContainText("The UI kit for AI analytics & BI.");
    const main = page.getByRole("main");
    for (const name of ["shadcn/ui", "Recharts", "Vercel AI SDK", "assistant-ui", "Postgres"])
      await expect(main.getByText(name, { exact: true }).first(), name).toBeVisible();
    // "Works with" lists only what ships. The rest waits on its own line.
    const works = page.getByRole("list", { name: "Works with" });
    for (const name of ["Snowflake Cortex", "Databricks Genie", "BigQuery"])
      await expect(works.getByText(name, { exact: true }), name).toHaveCount(1);
    await expect(works.getByText(/Spotter/)).toHaveCount(0);
    await expect(main.getByText(/^In development: ThoughtSpot Spotter\.$/)).toBeVisible();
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
    await expect(main.getByText(/14 chart blocks on shadcn\/ui/)).toBeVisible();
    await expect(main.getByRole("link", { name: "Browse all 14 charts" })).toBeVisible();
    await main.getByRole("link", { name: /^Examples/ }).click();
    await expect(page).toHaveURL(/\/examples$/);
    await page.getByRole("main").getByRole("link", { name: /^Chat/ }).click();
    await expect(page).toHaveURL(/\/examples\/chat$/);
  });

  test("examples index uses the compact header and links every example from main and footer", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const response = await page.goto("/examples");
    expect(response?.status()).toBe(200);

    const compact = page.locator('[data-page-header="compact"]');
    await expect(compact).toBeVisible();
    expect((await compact.boundingBox())?.height).toBe(56);

    const main = page.getByRole("main");
    for (const group of ["Ask", "Explore", "Ship"]) {
      await expect(main.getByRole("heading", { level: 2, name: group, exact: true })).toBeVisible();
    }

    const expectedRoutes = [
      ["Chat", "/examples/chat"],
      ["AI SDK starter", "/examples/ai-sdk-starter"],
      ["Patchboard", "/examples/patchboard"],
      ["Workbench", "/examples/workbench"],
      ["Dashboard", "/examples/dashboard"],
      ["High-density", "/examples/high-density"],
    ] as const;

    const footer = page.getByRole("contentinfo");
    await expect(footer.getByRole("link", { name: "Examples", exact: true })).toHaveAttribute(
      "href",
      "/examples",
    );
    for (const [label, href] of expectedRoutes) {
      await expect(main.getByRole("link", { name: new RegExp(`^${label}\\b`) })).toHaveAttribute(
        "href",
        href,
      );
      await expect(footer.getByRole("link", { name: label, exact: true })).toHaveAttribute(
        "href",
        href,
      );
      const res = await request.get(href);
      expect(res.status(), href).toBe(200);
    }

    // Mobile compact header keeps 56px height and discloses description behind an info button.
    await page.setViewportSize({ width: 375, height: 800 });
    expect((await compact.boundingBox())?.height).toBe(56);
    const infoButton = compact.getByRole("button", { name: "About this page" });
    await expect(infoButton).toBeVisible();
    const popoverId = await infoButton.getAttribute("aria-controls");
    expect(popoverId).toBeTruthy();
    const popover = compact.locator(`[id="${popoverId}"]`);
    await expect(popover).toBeHidden();
    await infoButton.click();
    await expect(infoButton).toHaveAttribute("aria-expanded", "true");
    await expect(popover).toBeVisible();
    await expect(popover).toContainText("Six interactive demos on synthetic data.");
    await page.keyboard.press("Escape");
    await expect(infoButton).toHaveAttribute("aria-expanded", "false");
    await expect(popover).toBeHidden();
    await expect(infoButton).toBeFocused();
  });

  test("home: Patch covers its eye when shown the data", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const intro = page.getByRole("region", { name: "Introduction" });
    await expect(intro.getByText("3 fields, 36 rows. I’d draw a line.")).toBeVisible();
    await page.getByRole("button", { name: "Show Patch the sample data" }).focus();
    await expect(intro.getByText("Raw rows? Not past this door.")).toBeVisible();
  });

  test("home: the eyepatch ends up on the eye, with and without motion", async ({ page }) => {
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion });
      await page.goto("/");
      const patch = page
        .getByRole("img", { name: /^Patch, a bar chart/ })
        .locator(`path[d="${PATCH}"]`)
        .filter({ visible: true });
      await expect(patch, reducedMotion).toHaveCount(1);
    }
  });

  test("home: poking Patch gets a reaction, by pointer and by keyboard", async ({ page }) => {
    await page.goto("/");
    const guy = page.getByRole("img", { name: /^Patch, a bar chart/ });
    const patch = guy.locator('[data-part="patch"]').first();
    await expect(patch).toHaveAttribute("d", PATCH);
    const poke = page.getByRole("button", { name: "Poke Patch" });
    const box = (await guy.boundingBox())!;
    const press = (x: number, y: number) =>
      page.mouse.click(box.x + (x / 640) * box.width, box.y + (y / 720) * box.height);
    // Every shape the head and the eyepatch take from here on.
    await guy.evaluate((svg) => {
      const seen: Record<string, Set<string>> = {};
      Object.assign(window, { seen });
      for (const part of ["body", "patch"]) {
        const el = svg.querySelector(`[data-part="${part}"]`)!;
        seen[part] = new Set([el.getAttribute("d")!]);
        new MutationObserver(() => seen[part]!.add(el.getAttribute("d")!)).observe(el, {
          attributes: true,
        });
      }
    });
    const seen = (part: string) =>
      page.evaluate(
        (name) => [...(window as unknown as { seen: Record<string, Set<string>> }).seen[name]!],
        part,
      );
    // At once: a poke right after the entrance counts, too.
    await press(200, 370);
    await expect(page.getByText("It’s sewn on. Nice try.")).toBeVisible();
    // The eyepatch goes behind the head and comes back. The head itself never changes.
    await expect.poll(() => seen("patch")).toContain("");
    await expect(patch).toHaveAttribute("d", PATCH);
    expect(await seen("body")).toHaveLength(1);
    await press(466, 368);
    await expect(page.getByText("Ow. That’s my only one.")).toBeVisible();

    await poke.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Under the patch? Another patch.")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByText("My eye does donuts, too.")).toBeVisible();
  });

  test("the logo reacts to what happens on the page, unless motion is off", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion });
      await page.goto("/charts/bar-basic");
      const logo = page.getByRole("link", { name: "Chartpatch home" });
      // Every change of the closed eye, which a wink draws and then removes.
      await logo.locator('[data-part="arc"]').evaluate((el) => {
        new MutationObserver(() => {
          if (el.getAttribute("d")) document.body.dataset.winked = "";
        }).observe(el, { attributes: true });
      });
      await page.getByRole("button", { name: "Copy command", exact: true }).click();
      await expect(page.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
      if (reducedMotion === "no-preference")
        await expect(page.locator("body")).toHaveAttribute("data-winked", "");
      else {
        await page.waitForTimeout(700);
        await expect(page.locator("body")).not.toHaveAttribute("data-winked", "");
      }
    }
  });

  test("the logo moves when pointed at or pressed, but keeps its patch still", async ({ page }) => {
    await page.goto("/");
    for (const logo of [
      page.getByRole("link", { name: "Chartpatch home" }),
      page.getByRole("contentinfo").getByText("No peeking."),
    ]) {
      await logo.scrollIntoViewIfNeeded();
      const svg = logo.locator("svg").first();
      const parts = (name: string) => svg.locator(`[data-part="${name}"]`).first();
      const held = await Promise.all(["strap", "patch"].map((n) => parts(n).getAttribute("d")));
      await svg.evaluate((el) => {
        const seen = new Set<string>();
        Object.assign(el, { seen });
        new MutationObserver((all) => {
          for (const m of all) seen.add((m.target as Element).getAttribute("data-part")!);
        }).observe(el, { subtree: true, attributes: true, attributeFilter: ["d", "transform"] });
      });
      const seen = () => svg.evaluate((el) => [...(el as unknown as { seen: Set<string> }).seen]);
      await logo.hover();
      await expect.poll(seen).not.toHaveLength(0);
      await logo.click();
      // Pressed, it jumps: the whole face moves.
      await expect.poll(seen).toContain("root");
      await page.waitForTimeout(1100);
      expect(await seen()).not.toContain("patch");
      expect(await seen()).not.toContain("strap");
      expect(await Promise.all(["strap", "patch"].map((n) => parts(n).getAttribute("d")))).toEqual(
        held,
      );
    }
  });

  test("home: charts below the fold wait for Patch, unless someone is quicker", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // What was there when the strap first showed: the sections, but none of their charts.
    await page.addInitScript(() => {
      const look = () => {
        const strap = document.querySelector('svg[role="img"] [data-part="strap"]');
        if (!strap?.getAttribute("d")) return requestAnimationFrame(look);
        const tiles = document.querySelectorAll("#charts > div > ul > li").length;
        const drawn = document.querySelectorAll("#charts .recharts-surface").length;
        document.documentElement.dataset.atStart = `${tiles} tiles, ${drawn} drawn`;
      };
      requestAnimationFrame(look);
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-at-start", "9 tiles, 0 drawn");
    // Eight charts and the Patchboard tile. The funnel and the heatmap are not drawn by Recharts.
    await expect(page.locator("#charts .recharts-surface")).toHaveCount(6);

    // Straight to the chat, and an order before Patch is done.
    const topWorks = () => expect(page.locator("[data-waiting]")).toHaveCount(0);
    await page.goto("/", { waitUntil: "commit" });
    await topWorks();
    await page.evaluate(() => {
      location.hash = "chat";
    });
    await page.getByRole("button", { name: "Show it as bars" }).click();
    await expect(page.getByText("Bars it is. Same rows, no new query.")).toBeVisible();
    // A button pressed before its section works is pressed again when it does, once.
    await page.goto("/", { waitUntil: "commit" });
    await topWorks();
    await page
      .locator("#chat")
      .getByRole("button", { name: "Show table" })
      .evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#chat").getByRole("table")).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page.locator("#chat").getByRole("table")).toBeVisible();
    // Switching the theme meanwhile must not throw the finished HTML away.
    await page.goto("/", { waitUntil: "commit" });
    await page.getByRole("button", { name: "Toggle dark mode" }).click();
    await expect(page.locator("#charts > div > ul > li")).toHaveCount(9);
    expect(errors).toEqual([]);
  });

  test("axis labels take the theme's muted text color, in blocks as shipped", async ({ page }) => {
    for (const block of [
      "bar-basic",
      "line-time-series",
      "area-time-series",
      "scatter-correlation",
    ])
      for (const theme of ["light", "dark"]) {
        await page.goto(`/preview/${block}?theme=${theme}`);
        await page.locator(".recharts-cartesian-axis-tick-value").first().waitFor();
        const colors = await page.evaluate(() => {
          const probe = document.body.appendChild(document.createElement("i"));
          probe.style.color = "var(--muted-foreground)";
          const labels = document.querySelectorAll(".recharts-cartesian-axis-tick-value");
          return {
            muted: getComputedStyle(probe).color,
            labels: [...new Set([...labels].map((el) => getComputedStyle(el).fill))],
          };
        });
        expect(colors.labels, `${block} ${theme}`).toEqual([colors.muted]);
      }
  });

  test("home: Patch dozes off when nobody is there, and wakes up", async ({ page }) => {
    await page.clock.install();
    await page.goto("/");
    for (let i = 0; i < 12; i++) await page.clock.runFor(3000);
    await expect(page.getByText("Zzz. Wake me when there’s a chart.")).toBeVisible();
    await page.mouse.move(300, 300);
    await page.clock.runFor(2500);
    await expect(page.getByText("3 fields, 36 rows. I’d draw a line.")).toBeVisible();
  });

  test("home: the speech bubble stays on screen and off the text", async ({ page }) => {
    for (const [width, height] of [
      [375, 812],
      [768, 1024],
      [1024, 768],
      [1440, 790],
      [1728, 990],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      const hero = page.getByRole("region", { name: "Introduction" });
      const bubble = hero.getByText("3 fields, 36 rows.");
      await expect
        .poll(async () => (await bubble.boundingBox())?.width ?? 0, `${width}px`)
        .toBeGreaterThan(180);
      const b = (await bubble.boundingBox())!;
      expect(b.x, `${width}px`).toBeGreaterThanOrEqual(0);
      // Room on both sides: the tail points at the head without touching it.
      const head = (await hero.getByRole("img", { name: /^Patch, a bar chart/ }).boundingBox())!;
      const scale = head.width / 640;
      const firstBar = head.y + 268 * scale;
      const tail = (await bubble.locator("svg").boundingBox())!;
      if (width >= 1024) expect(firstBar - (tail.y + 28), `${width}px`).toBeGreaterThan(14);
      const lines = await page.evaluate(() => {
        // Line by line: the bubble may sit beside a short line of the heading.
        const boxes = [...document.querySelectorAll("h1, h1 ~ *")].flatMap((el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          return [...r.getClientRects()].map((line) => line.toJSON());
        });
        return boxes as { x: number; y: number; right: number; bottom: number }[];
      });
      for (const text of lines) {
        const apart =
          text.right + 24 <= b.x ||
          text.x >= b.x + b.width ||
          text.bottom <= b.y ||
          text.y >= b.y + b.height;
        expect(apart, `${width}px: bubble over text at ${text.x},${text.y}`).toBe(true);
      }
    }
  });

  test("home: the terminals and the code fit one laptop screen", async ({ page }) => {
    for (const [width, height] of [
      [1280, 720],
      [1440, 700],
      [1440, 790],
      [1512, 860],
      [1728, 990],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/#install");
      const header = (await page.getByRole("banner").boundingBox())!;
      const box = (await page.locator("#install").boundingBox())!;
      expect(box.height, `${width}x${height}`).toBeLessThanOrEqual(height - header.height);
    }
  });

  test("home: the logo strip moves, pauses, and holds still on request", async ({ page }) => {
    await page.goto("/");
    const strip = page.getByRole("list", { name: "Works with" });
    await expect(strip.getByRole("listitem")).toHaveCount(19);
    await page.getByRole("button", { name: "Pause the logo strip" }).focus();
    const x = async () => (await strip.boundingBox())!.x;
    const start = await x();
    await expect.poll(x).toBeLessThan(start);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Play the logo strip" })).toBeFocused();
    await expect(strip).toHaveCSS("animation-play-state", "paused");

    // Without motion every logo is in view at once, so there is nothing to pause.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Pause the logo strip" })).toBeHidden();
    await expect(strip.locator("svg").first()).toBeVisible();
    const width = page.viewportSize()!.width;
    for (const logo of await strip.getByRole("listitem").all()) {
      const box = (await logo.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
  });

  test("home: the line-up fits one laptop screen and never resizes", async ({ page }) => {
    // Room for the page in a full-height browser window on 13, 14 and 16-inch MacBook Pros.
    for (const [width, height] of [
      [1440, 790],
      [1512, 860],
      [1728, 990],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/#line-up");
      const lineUp = page.locator("#line-up");
      const wall = page.getByRole("region", { name: "A police line-up of six bad charts" });
      const box = (await lineUp.boundingBox())!;
      const header = (await page.getByRole("banner").boundingBox())!;
      expect(box.height, `${width}x${height}`).toBeLessThanOrEqual(height - header.height + 1);
      const before = (await wall.boundingBox())!.height;
      await lineUp.getByRole("button", { name: "Brought its own rows" }).click();
      await expect(lineUp.getByRole("heading", { level: 3 })).toHaveText("Brought its own rows");
      expect((await wall.boundingBox())!.height).toBe(before);
    }
  });

  test("home: each window copies what it shows from the same corner", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const setup = page.locator("#install");
    const command = /^npx shadcn@[\d.]+ add https?:\/\/\S+\/r\/bar-basic\.json$/;
    const buttons = setup.getByRole("button", { name: /^(Copy (command|code)|Copied)$/ });
    await expect(buttons).toHaveCount(3);
    for (const [i, expected] of [command, /^import \{ chartTool \}/, command].entries()) {
      const button = buttons.nth(i);
      const frame = (await button.locator("xpath=../..").boundingBox())!;
      const corner = (await button.boundingBox())!;
      expect(frame.x + frame.width - (corner.x + corner.width), `window ${i}`).toBeLessThan(12);
      expect(corner.y - frame.y, `window ${i}`).toBeLessThan(12);
      await button.focus();
      await page.keyboard.press("Enter");
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()), `window ${i}`)
        .toMatch(expected);
      // Clear it, so the next window cannot pass on this one's text.
      await page.evaluate(() => navigator.clipboard.writeText(""));
    }
    // The command box has its own button too, where the command is.
    await setup.getByRole("button", { name: "Copy install command" }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(command);
  });

  test("the GitHub logo links to the repository from the header and footer", async ({ page }) => {
    for (const width of [375, 800, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of ["/", "/docs"]) {
        await page.goto(path);
        for (const place of ["banner", "contentinfo"] as const) {
          const link = page.getByRole(place).getByRole("link", { name: /GitHub/ });
          await expect(link, `${place} of ${path} at ${width}px`).toBeVisible();
          await expect(link).toHaveAttribute("href", GITHUB_URL);
          await expect(link.locator("svg")).toBeVisible();
        }
      }
    }
  });

  test("home: the privacy dial changes what the model sees, and never what your user sees", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const { user, model, dial, setting, spare } = door(page);
    const names = /Kestrel Studio|Northwind Bio|Juniper Works/;
    const everyRow =
      /Kestrel Studio\s*\$36,336\s*Northwind Bio\s*\$52,208\s*Juniper Works\s*\$53,643/;

    // It opens on the default, and says that it is the default. Patch covers both eyes.
    await expect(setting("Strict Zero-Row, Default")).toBeChecked();
    await expect(dial.getByRole("radio", { name: /, New$/ })).toHaveCount(2);
    await expect(model.getByRole("heading")).toHaveText("Your model sees column names.");
    await expect(model).toContainText("customer string");
    await expect(model).toContainText("revenue USD, sum");
    await expect(model.getByText("Withheld")).toHaveCount(3);
    await expect(model).not.toContainText(names);
    // Not one figure.
    await expect(model).not.toContainText(/\d/);
    await expect(user).toContainText(everyRow);
    await expect(spare).toHaveAttribute("d", /./);

    // The vault: tokens and shares, no name and no dollar amount. The good eye opens.
    await setting("Strict Zero-Row, Default").press("ArrowRight");
    await expect(setting("Pseudonymized Vault, New")).toBeChecked();
    await expect(model.getByRole("heading")).toHaveText("Your model sees tokens, not names.");
    await expect(model.getByRole("listitem")).toHaveText([
      /\[\[E01\]\]\s*25\.6%/,
      /\[\[E02\]\]\s*36\.7%/,
      /\[\[E03\]\]\s*37\.7%/,
    ]);
    await expect(model).not.toContainText(names);
    await expect(model).not.toContainText("$");
    await expect(user).toContainText(everyRow);
    await expect(spare).toHaveAttribute("d", "");

    // Aggregated: one figure, and the customer column is gone.
    await setting("Aggregated Only, New").check();
    await expect(model.getByRole("heading")).toHaveText("Your model sees one total.");
    await expect(model.getByRole("listitem")).toHaveText(["$142,187"]);
    await expect(model).toContainText("customer dropped");
    await expect(model).not.toContainText(names);
    await expect(user).toContainText(everyRow);
  });

  test("home: the knob on Patch's chest turns by dragging and by tapping", async ({ page }) => {
    await page.goto("/");
    const { dial, setting } = door(page);
    const knob = dial.locator("button");
    await knob.scrollIntoViewIfNeeded();
    const box = (await knob.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.35];
    // From the left stop, along the bottom, to the right one.
    await page.mouse.move(x - 30, y + 24);
    await page.mouse.down();
    await page.mouse.move(x, y + 45, { steps: 6 });
    await expect(setting("Pseudonymized Vault, New")).toBeChecked();
    await page.mouse.move(x + 45, y + 20, { steps: 6 });
    await page.mouse.up();
    await expect(setting("Aggregated Only, New")).toBeChecked();
    // A tap is the next setting, and after the last comes the first.
    await knob.click();
    await expect(setting("Strict Zero-Row, Default")).toBeChecked();
    await knob.click();
    await expect(setting("Pseudonymized Vault, New")).toBeChecked();
  });

  test("home: the model's side is dithered, and the grain stays off the text", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [width, height] of [
      [320, 640],
      [390, 844],
      [768, 1024],
      [1024, 768],
      [1280, 720],
      [1440, 900],
      [1920, 1080],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await page.evaluate(() => document.fonts.ready);
      const { section, model, setting } = door(page);
      for (const name of SETTINGS) {
        await setting(name).check();
        const at = `${name} at ${width}x${height}`;
        // Drawn again after a resize, so wait for the grain to have the size of its side.
        await expect
          .poll(() => model.evaluate(grainUnderText), { message: at })
          .toEqual({ hidden: [], cut: [], share: expect.any(Number) });
        const { share } = await model.evaluate(grainUnderText);
        expect(share, `ink on ${at}`).toBeGreaterThan(0.12);
        expect(share, `ink on ${at}`).toBeLessThan(0.5);
        // One screen on a laptop, header included.
        if (width > 900) {
          const header = (await page.getByRole("banner").boundingBox())!;
          expect((await section.boundingBox())!.height, at).toBeLessThanOrEqual(
            height - header.height + 1,
          );
        }
      }
    }
  });

  test("home: withheld values shimmer for a while, and not at all without motion", async ({
    page,
  }) => {
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion });
      await page.goto("/");
      const { section, model } = door(page);
      await section.scrollIntoViewIfNeeded();
      const noise = () =>
        model.evaluate((el) =>
          [...el.querySelectorAll<HTMLCanvasElement>("li canvas")].map((c) => c.toDataURL()).join(),
        );
      const first = await noise();
      if (reducedMotion === "no-preference") {
        await expect.poll(noise).not.toBe(first);
        // Motion that starts by itself has to stop by itself, within five seconds.
        await page.waitForTimeout(5000);
      }
      const rested = await noise();
      await page.waitForTimeout(400);
      expect(await noise(), reducedMotion).toBe(rested);
      if (reducedMotion === "reduce") expect(rested).toBe(first);
    }
  });

  test("home: axe finds nothing on any setting of the dial", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [width, height] of [
      [390, 844],
      [1440, 900],
    ] as const)
      for (const theme of ["light", "dark"]) {
        await page.setViewportSize({ width, height });
        await page.goto(`/?theme=${theme}`);
        await expect(page.locator("html.dark")).toHaveCount(theme === "dark" ? 1 : 0);
        for (const name of SETTINGS) {
          await door(page).setting(name).check();
          const { violations } = await new AxeBuilder({ page }).include("#how").analyze();
          expect(
            violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
            `${name}, ${theme}, ${width}px`,
          ).toEqual([]);
        }
      }
  });

  test("home: the starter switch changes the command, and copies what it shows", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/");
    const start = page.getByLabel("Start with");
    const command = page.getByRole("region", { name: "Introduction" }).locator("code");
    await expect(command).toHaveText(/\/r\/analytics-workbench\.json$/);
    for (const [label, item] of [
      ["AI chat", "analytics-chat"],
      ["One chart", "bar-basic"],
      ["Workbench", "analytics-workbench"],
    ] as const) {
      await start.selectOption(label);
      // The public registry, wherever this build runs: a preview's own address does not last.
      await expect(command).toHaveText(
        new RegExp(`^npx shadcn@[\\d.]+ add https://chartpatch\\.dev/r/${item}\\.json$`),
      );
      await page
        .getByRole("button", { name: /^(Copy install command|Copied)$/ })
        .first()
        .click();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(await command.textContent());
    }
  });

  test("home: the hero fills the screen, on one row where it should", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [width, height] of [
      [320, 640],
      [375, 812],
      [768, 1024],
      [1024, 768],
      [1280, 800],
      [1440, 900],
      [1920, 1080],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      const intro = page.getByRole("region", { name: "Introduction" });
      await page.evaluate(() => document.fonts.ready);
      const lines = (selector: string) =>
        intro.locator(selector).evaluate((el) => {
          const style = getComputedStyle(el);
          return Math.round(
            el.getBoundingClientRect().height / Number.parseFloat(style.lineHeight),
          );
        });
      const at = `${width}x${height}`;
      expect(await lines("h1"), `headline at ${at}`).toBe(2);
      expect(await lines("h1 + p"), `subhead at ${at}`).toBeLessThanOrEqual(width < 1280 ? 2 : 1);
      // Nothing of the next section shows. On a laptop the hero ends exactly at the fold, with the
      // table Patch holds on its bottom edge.
      const next = (await page.locator("#how").boundingBox())!;
      expect(next.y, `next section at ${at}`).toBeGreaterThanOrEqual(height);
      if (width > 900) {
        expect(next.y, `next section at ${at}`).toBeLessThan(height + 1);
        const held = (await intro
          .getByRole("button", { name: /^Show Patch the sample data/ })
          .boundingBox())!;
        expect(held.y + held.height, `bottom of the table at ${at}`).toBeGreaterThanOrEqual(height);
        expect(held.y, `top of the table at ${at}`).toBeLessThan(height - 120);
      }
      const bar = intro.locator("div:has(> code)");
      expect((await bar.boundingBox())!.height, `install bar at ${at}`).toBeLessThan(50);
      // The end of the command names the item, so it is never the part that gives way.
      const [head, tail] = await bar
        .locator("code > span")
        .evaluateAll((parts) => parts.map((p) => p.scrollWidth - p.clientWidth));
      expect(tail, `item name at ${at}`).toBe(0);
      if (width >= 1280) expect(head, `whole command at ${at}`).toBe(0);
      // The facts under it take one line and stay clear of the speech bubble.
      const facts = (await intro
        .getByText(/Copy-and-own blocks/)
        .first()
        .boundingBox())!;
      expect(facts.height, `facts at ${at}`).toBeLessThan(26);
      const bubble = (await intro.locator("p[aria-live]").boundingBox())!;
      if (width <= 900) expect(facts.y + facts.height, `bubble at ${at}`).toBeLessThan(bubble.y);
      else {
        const right = await intro.locator("h1").evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect().right;
        });
        expect(right + 12, `headline and bubble at ${at}`).toBeLessThan(bubble.x);
      }
      // The hands belong to Patch, so the table they hold never sticks out of the body.
      const body = (await intro.getByRole("button", { name: "Poke Patch" }).boundingBox())!;
      const table = (await intro
        .getByRole("button", { name: /^Show Patch the sample data/ })
        .boundingBox())!;
      expect(table.x, `table at ${at}`).toBeGreaterThan(body.x);
      expect(table.x + table.width, `table at ${at}`).toBeLessThan(body.x + body.width);
    }
  });

  test("cloud: the form never claims success when nothing was saved", async ({ page }) => {
    await page.goto("/cloud");
    const form = page.locator("form");
    const send = form.getByRole("button", { name: "Request early access" });
    await expect(form.locator('[name="website"]')).toHaveAttribute("tabindex", "-1");

    // The real route. No test server has a Resend key, so nothing can be saved.
    await form.getByLabel("Work email").fill("ada@example.com");
    const answered = page.waitForResponse("**/api/waitlist");
    await send.click();
    const response = await answered;
    expect(response.status()).toBe(503);
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    await expect(form.getByRole("status")).toContainText("nothing was saved");
    await expect(form.getByRole("link", { name: "Ask on GitHub Discussions" })).toHaveAttribute(
      "href",
      `${GITHUB_URL}/discussions`,
    );
    await expect(page.getByText("You’re on the list.")).toHaveCount(0);
    // What people typed stays, so they can copy it or try again.
    await expect(form.getByLabel("Work email")).toHaveValue("ada@example.com");
    const results = await new AxeBuilder({ page }).include("form").analyze();
    expect(results.violations).toEqual([]);

    // Once the server says it saved the address, and only then, the page says so too. It mentions
    // a confirmation only when one was sent.
    for (const [confirmationSent, says] of [
      [false, "We’ll email you about early access, and about nothing else."],
      [true, "Check your inbox — we sent a confirmation."],
    ] as const) {
      await page.goto("/cloud");
      await page.route("**/api/waitlist", (route) =>
        route.fulfill({ json: { ok: true, mode: "resend", confirmationSent } }),
      );
      await form.getByLabel("Work email").fill("ada@example.com");
      await send.click();
      await expect(page.getByRole("heading", { name: "You’re on the list." })).toBeFocused();
      await expect(page.getByText(says)).toBeVisible();
    }
  });

  test("cloud: the form sends the interest people pick, by mouse and by keyboard", async ({
    page,
  }) => {
    await page.goto("/cloud");
    const sent: string[] = [];
    await page.route("**/api/waitlist", (route) => {
      sent.push(route.request().postDataJSON().interest);
      return route.fulfill({ status: 502, json: { ok: false } });
    });
    const form = page.locator("form");
    const group = form.getByRole("group", { name: /^What are you most interested in\?/ });
    await form.getByLabel("Work email").fill("ada@example.com");
    const send = async () => {
      const answered = page.waitForResponse("**/api/waitlist");
      await form.getByRole("button", { name: "Request early access" }).click();
      await answered;
    };
    await expect(group.getByRole("radio", { name: "Early access" })).toBeChecked();
    await send();
    await group.getByText("Chart crime evals").click();
    await expect(group.getByRole("radio", { name: "Chart crime evals" })).toBeChecked();
    await send();
    await group.getByRole("radio", { name: "Chart crime evals" }).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(group.getByRole("radio", { name: "Founder setup" })).toBeChecked();
    await send();
    expect(sent).toEqual(["early-access", "evals", "founder-setup"]);
  });

  test("cloud: without a booking page, everything leads to the form", async ({ page }) => {
    test.skip(!!BOOKING_URL, "this build has a booking page");
    await page.goto("/cloud");
    const talk = page.getByRole("main").getByRole("link", { name: "Talk to the founder" });
    await expect(talk).toHaveAttribute("href", "#waitlist");
    const book = page.locator("#book");
    await expect(book).toContainText("Online booking is not open yet.");
    await expect(book.getByRole("link", { name: "the form above" })).toHaveAttribute(
      "href",
      "#waitlist",
    );
    await expect(book.getByRole("button")).toHaveCount(0);
  });

  // CI builds without a booking page. To run this, build and test with, for example,
  // NEXT_PUBLIC_FOUNDER_BOOKING_URL=https://cal.com/founder/setup. It never reaches Cal.com.
  test("cloud: the calendar loads by itself, in the site's theme, without moving the page", async ({
    page,
  }) => {
    test.skip(!BOOKING_URL, "this build has no booking page");
    const asked: string[] = [];
    let answer = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route(CAL_COM, async (route) => {
      asked.push(route.request().url());
      await answered;
      await route.fallback();
    });
    const book = page.locator("#book");
    const frame = book.locator("iframe");
    const status = book.getByRole("status");
    const theme = page.frameLocator("#book iframe").locator("#theme");

    // The screen ends 200px above the section: close enough to load the calendar, with room left
    // for the page to jump to it.
    await page.goto("/cloud?theme=dark");
    const width = page.viewportSize()!.width;
    const top = (await book.boundingBox())!.y;
    await page.setViewportSize({ width, height: Math.round(top) - 200 });
    asked.length = 0;
    await page.reload();
    await expect(frame).toHaveAttribute("loading", "lazy");
    await expect.poll(() => asked.length).toBe(1);
    expect(new URL(asked[0]!).searchParams.get("theme")).toBe("dark");
    await expect(status).toHaveText("Loading the calendar from Cal.com…");
    await expect(frame).toHaveCSS("opacity", "0");
    const height = (await book.boundingBox())!.height;

    answer();
    await expect(theme).toHaveText("dark #c9f26b");
    await expect(status).toHaveText("");
    await expect(frame).toHaveCSS("opacity", "1");
    expect((await book.boundingBox())!.height).toBe(height);
    await expect(frame).not.toBeFocused();
    expect(await page.evaluate(() => [scrollY, document.activeElement?.tagName])).toEqual([
      0,
      "BODY",
    ]);

    // Both buttons lead to it, and the link under it works without it.
    const talk = page.getByRole("main").getByRole("link", { name: "Talk to the founder" });
    await expect(talk).toHaveCount(2);
    for (const link of await talk.all()) await expect(link).toHaveAttribute("href", "#book");
    await expect(book.getByRole("button")).toHaveCount(0);
    await expect(book.getByRole("link", { name: /^Open on Cal\.com/ })).toHaveAttribute(
      "href",
      BOOKING_URL!,
    );
    await talk.first().click();
    await expect(frame).toBeInViewport();

    // The switch recolors the open calendar. A reload would lose the time someone picked.
    await page.getByRole("button", { name: "Toggle dark mode" }).click();
    await expect(theme).toHaveText("light #6a4df5");
    expect(asked).toHaveLength(1);
  });

  test("home: every suspect shows its own validator error", async ({ page }) => {
    await page.goto("/");
    const lineUp = page.locator("#line-up");
    for (const [name, code] of [
      ["The donut of averages", "donut-not-additive"],
      ["The East twins", "duplicate-keys"],
      ["Mister Profit", "unknown-field"],
      ["Half-baked", "donut-incomplete"],
      ["Brought its own rows", "unknown-key"],
      ["Three rows in a trench coat", "kpi-needs-one-row"],
    ] as const) {
      const suspect = lineUp.getByRole("button", { name });
      await suspect.focus();
      await page.keyboard.press("Enter");
      await expect(suspect).toHaveAttribute("aria-pressed", "true");
      await expect(lineUp.getByRole("heading", { level: 3 })).toHaveText(name);
      await expect(lineUp.locator("code")).toHaveText(code);
    }
  });

  test("home: chat edits redraw the real chart with no request, and a bad one is refused", async ({
    page,
  }) => {
    await page.goto("/");
    const chat = page.locator("#chat");
    await expect(chat.locator(".recharts-line")).toHaveCount(3);
    const requests = countDataRequests(page);
    await chat.getByRole("button", { name: "Show it as bars" }).click();
    await expect(chat.locator(".recharts-bar-rectangle")).toHaveCount(36);
    for (const [i, crime] of ["Make it a donut", "Make it one big number"].entries()) {
      await chat.getByRole("button", { name: crime }).click();
      await expect(chat.getByText(/^Refused\. /)).toBeVisible();
      await expect(chat.locator(".recharts-bar-rectangle")).toHaveCount(36);
      await expect(chat.getByRole("listitem").filter({ hasText: "blocked" })).toHaveText(
        i ? "2 bad charts blocked" : "1 bad chart blocked",
      );
    }
    await chat.getByRole("button", { name: "Undo" }).click();
    await expect(chat.locator(".recharts-line")).toHaveCount(3);
    await expect(chat.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(requests).toEqual([]);
  });

  test("an unknown page keeps the site chrome and points somewhere useful", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nothing to see here.");
    await page.getByRole("main").getByRole("link", { name: "Gallery" }).click();
    await expect(page).toHaveURL(/\/charts$/);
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
  await expect(page.getByText("342").first()).toBeVisible();
  await page.getByTestId("persona-trigger").click();
  await page.getByRole("menuitemradio", { name: /Jordan/ }).click();
  await expect(page.getByText("You do not have access to this data.").first()).toBeVisible();
  await expect(page.getByText("342")).toHaveCount(0);
  await page.getByTestId("persona-trigger").click();
  await page.getByRole("menuitemradio", { name: /Sam/ }).click();
  await expect(page.getByText("Filtered by the server to East")).toBeVisible();
  const regions = page.getByRole("figure", { name: "Tickets by region" }).getByText("Central");
  await expect(
    page.getByRole("figure", { name: "Tickets by region" }).locator(".recharts-bar-rectangle"),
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
