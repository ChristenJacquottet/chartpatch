import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const url = "/examples/ai-sdk-starter";
const REFUSAL = 'Field "average" is not additive, so it cannot be shown as parts of a whole.';
const ACCOUNTS = ["Kestrel Studio", "Juniper Works", "Oriole Press"];

const scenario = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const wire = (page: Page) => page.getByRole("complementary");
const step = (page: Page, kind: string) => page.locator(`[data-step="${kind}"]`);
const bars = (page: Page) => page.locator(".recharts-bar-rectangle");
const badge = (page: Page) => page.locator("[data-shield]").filter({ visible: true });
// Next.js keeps an empty alert of its own outside main.
const problem = (page: Page) => page.getByRole("main").getByRole("alert");
const pageHeight = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight);
const pageWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

// Reduced motion shows every step at once. One test below covers the slowed-down steps.
test.use({ contextOptions: { reducedMotion: "reduce" } });

test("a donut of averages is refused and repaired, and each step opens its own request", async ({
  page,
}) => {
  await page.goto(url);
  await expect(page.getByText("Scripted model · sample data")).toBeVisible();
  await expect(badge(page)).toContainText("Nothing to check yet");
  await scenario(page, "Try a donut of averages").click();
  await expect(bars(page)).toHaveCount(3);
  await expect(page.getByRole("list", { name: "Steps" }).getByRole("button")).toHaveCount(4);
  await expect(step(page, "query")).toContainText("ID + columns only");
  await expect(step(page, "proposed")).toContainText("Donut");
  // The validator's own words, never rewritten.
  await expect(step(page, "refused")).toContainText(REFUSAL);
  await expect(step(page, "refused")).toContainText("donut-not-additive");
  await expect(step(page, "repaired")).toContainText("Bar chart");
  await expect(badge(page)).toContainText("0 data rows sent to the model · 3 requests checked");
  await expect(page.getByText("Server summary · outside model history")).toBeVisible();
  await expect(page.getByText("Highest account average: $254.06")).toBeVisible();

  const payload = wire(page).locator("pre");
  for (const [kind, title, marked] of [
    ["query", "Request 1 of 3 · query", "Show average order value"],
    ["proposed", "Request 2 of 3 · chart", '"completeness"'],
    ["refused", "Request 3 of 3 · chart", "donut-not-additive"],
    ["repaired", "Request 3 of 3 · chart", "donut-not-additive"],
  ] as const) {
    await step(page, kind).click();
    await expect(step(page, kind)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-step][aria-pressed="true"]')).toHaveCount(1);
    await expect(wire(page).getByRole("heading", { name: title })).toBeVisible();
    await expect(payload.locator("mark")).toContainText(marked);
    for (const account of ACCOUNTS) await expect(payload).not.toContainText(account);
  }

  await page.getByRole("tab", { name: "Browser got" }).click();
  await expect(
    wire(page).getByText("These rows went to your browser, not to the model"),
  ).toBeVisible();
  for (const account of ACCOUNTS) await expect(payload.locator("mark")).toContainText(account);
  await page.getByRole("tab", { name: "Trace" }).click();
  await expect(payload).toContainText('"kind": "refused"');
  for (const account of ACCOUNTS) await expect(payload).not.toContainText(account);
  await expect(wire(page).getByRole("link", { name: "View source" })).toHaveAttribute(
    "href",
    /packages\/ai-sdk\/examples\/starter\.ts$/,
  );
  // Catch the text on its way out: the Windows clipboard rewrites line endings.
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (text) => {
      document.documentElement.dataset.copied = text;
    };
  });
  await wire(page).getByRole("button", { name: "Copy" }).click();
  await expect(wire(page).getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => document.documentElement.dataset.copied ?? "");
  expect(copied).toBe(await payload.textContent());
  expect(JSON.parse(copied).steps).toHaveLength(4);
  // A step always leads back to what the model saw.
  await step(page, "query").click();
  await expect(wire(page).getByRole("heading", { name: "Request 1 of 3 · query" })).toBeVisible();
});

test("turns stay in the thread, fold to a line, and survive a reload", async ({ page }) => {
  await page.goto(url);
  await scenario(page, "Try a donut of averages").click();
  await expect(bars(page)).toHaveCount(3);
  await scenario(page, "Force two refusals").click();
  await expect(page.getByRole("cell", { name: "Kestrel Studio" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "$254.06" })).toBeVisible();
  await expect(step(page, "refused")).toHaveCount(2);
  await expect(step(page, "fallback")).toContainText("Showing the exact values instead.");
  await step(page, "refused").last().click();
  await expect(wire(page).getByText(/the model never got it back/)).toBeVisible();

  await page.reload();
  await expect(page.getByRole("cell", { name: "Kestrel Studio" })).toBeVisible();
  await expect(badge(page)).toContainText("0 data rows sent to the model · 2 requests checked");
  const folded = page.getByRole("button", { name: "Donut refused → bar chart" });
  await expect(folded).toHaveAttribute("aria-expanded", "false");
  await expect(bars(page)).toHaveCount(0);
  await folded.click();
  await expect(folded).toHaveAttribute("aria-expanded", "true");
  await expect(bars(page)).toHaveCount(3);
  await step(page, "repaired").click();
  await expect(wire(page).getByRole("heading", { name: "Request 3 of 3 · chart" })).toBeVisible();
  await expect(badge(page)).toContainText("3 requests checked");

  await page.getByRole("button", { name: "Retry" }).click();
  await expect(
    page.getByRole("button", { name: "Donut refused twice → exact table" }),
  ).toBeVisible();
  await expect(step(page, "fallback")).toHaveCount(1);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByText("Averages can’t be slices. Watch what happens.")).toBeVisible();
  await page.reload();
  await expect(scenario(page, "Try a donut of averages")).toBeEnabled();
  await expect(page.getByRole("list", { name: "Turns" })).toHaveCount(0);
});

for (const [name, kinds] of [
  ["Ask for bars", ["query", "proposed", "accepted"]],
  ["Force two refusals", ["query", "proposed", "refused", "proposed", "refused", "fallback"]],
] as const) {
  test(`“${name}” works as the first click`, async ({ page }) => {
    await page.goto(url);
    await scenario(page, name).click();
    await expect(page.locator("[data-step]")).toHaveCount(kinds.length);
    expect(
      await page
        .locator("[data-step]")
        .evaluateAll((els) => els.map((el) => el.getAttribute("data-step"))),
    ).toEqual(kinds);
    await expect(badge(page)).toContainText("0 data rows sent to the model");
    await expect(problem(page)).toHaveCount(0);
  });
}

test("a lost session starts a new one with a notice and keeps the turns on screen", async ({
  page,
  context,
}) => {
  await page.goto(url);
  await scenario(page, "Try a donut of averages").click();
  await expect(bars(page)).toHaveCount(3);
  await context.clearCookies();
  await scenario(page, "Ask for bars").click();
  await expect(page.getByText(/no longer has the earlier session/)).toBeVisible();
  await expect(step(page, "accepted")).toBeVisible();
  await expect(page.getByRole("button", { name: "Donut refused → bar chart" })).toBeVisible();
  await expect(problem(page)).toHaveCount(0);
});

test("a slow or failed turn answers at once and never claims a check", async ({ page }) => {
  await page.goto(url);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/ai-sdk-starter?action=donut", async (route) => {
    await held;
    await route.fulfill({ status: 502, json: { error: "No answer. Retry the turn." } });
  });
  await scenario(page, "Try a donut of averages").click();
  await expect(page.getByText(/^Show average order value by account as a donut/)).toBeVisible();
  await expect(page.getByText("Running the tools…")).toBeVisible();
  await expect(badge(page)).toContainText("Checking this turn");
  release();
  await expect(problem(page)).toContainText("No answer. Retry the turn.");
  await expect(badge(page)).toContainText("Not checked");
  await expect(page.getByText("0 data rows sent to the model")).toHaveCount(0);
  await page.unroute("**/api/ai-sdk-starter?action=donut");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(bars(page)).toHaveCount(3);
});

for (const size of [
  { width: 1440, height: 900 },
  { width: 375, height: 812 },
]) {
  test(`the page keeps its height through every scenario at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(url);
    await expect(scenario(page, "Try a donut of averages")).toBeEnabled();
    const before = await pageHeight(page);
    for (const name of [
      "Try a donut of averages",
      "Ask for bars",
      "Force two refusals",
      "Try a donut of averages",
      "Force two refusals",
    ]) {
      const turn = page.waitForResponse(/api\/ai-sdk-starter\?action=/);
      await scenario(page, name).click();
      expect(await pageHeight(page), `running ${name}`).toBe(before);
      await turn;
      await expect(page.getByText("Running the tools…")).toHaveCount(0);
      expect(await pageHeight(page), `after ${name}`).toBe(before);
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await pageWidth(page)).toBeLessThanOrEqual(size.width);
    // The newest question is in view, and the pills never left.
    await expect(
      page
        .getByRole("list", { name: "Turns" })
        .getByText("Make it a donut, even if it gets refused."),
    ).toBeInViewport();
    await expect(scenario(page, "Ask for bars")).toBeInViewport();
  });
}

test("below 1024 px the wire is one tap away and the badge stays above it", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(url);
  await scenario(page, "Try a donut of averages").click();
  await expect(bars(page)).toHaveCount(3);
  await expect(wire(page)).toBeHidden();
  await expect(badge(page)).toContainText("0 data rows sent to the model · 3 requests checked");
  await step(page, "refused").click();
  await expect(wire(page)).toBeVisible();
  await expect(step(page, "refused")).toBeHidden();
  await expect(badge(page)).toHaveCount(1);
  // Opens at the refusal, not at the top of the payload.
  await expect(wire(page).locator("mark")).toBeInViewport();
  expect(await pageWidth(page)).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Conversation" }).click();
  await expect(step(page, "refused")).toHaveAttribute("aria-pressed", "true");
});

test("steps play one at a time, say so, and stop following once someone picks one", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, reducedMotion: "no-preference" });
  const page = await context.newPage();
  await page.goto(url);
  await expect(
    page.getByText("Scripted model · steps slowed down so you can read them"),
  ).toBeVisible();
  // Count the steps on screen each time the list changes.
  await page.evaluate(() => {
    const seen: number[] = [];
    (window as unknown as { seen: number[] }).seen = seen;
    new MutationObserver(() => {
      const count = document.querySelectorAll("[data-step]").length;
      if (count !== (seen.at(-1) ?? 0)) seen.push(count);
    }).observe(document.body, { childList: true, subtree: true });
  });
  await scenario(page, "Try a donut of averages").click();
  await step(page, "query").click();
  await expect(bars(page)).toHaveCount(3);
  expect(await page.evaluate(() => (window as unknown as { seen: number[] }).seen)).toEqual([
    1, 2, 3, 4,
  ]);
  await expect(step(page, "query")).toHaveAttribute("aria-pressed", "true");
  await context.close();
});

for (const theme of ["light", "dark"] as const) {
  test(`starter passes axe in the ${theme} theme`, async ({ page }) => {
    // Two full scans of a page with long payloads can outlast the default on a busy machine.
    test.slow();
    const scan = async (label: string) => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
        `${url} ${theme}, ${label}`,
      ).toEqual([]);
    };
    await page.goto(`${url}?theme=${theme}`);
    await expect(scenario(page, "Try a donut of averages")).toBeEnabled();
    await scan("before the first turn");
    await scenario(page, "Try a donut of averages").click();
    await expect(bars(page)).toHaveCount(3);
    await scenario(page, "Force two refusals").click();
    await expect(page.getByRole("cell", { name: "Kestrel Studio" })).toBeVisible();
    await page.getByRole("button", { name: "Donut refused → bar chart" }).click();
    await expect(bars(page)).toHaveCount(3);
    await scan("with two turns open");
  });
}
