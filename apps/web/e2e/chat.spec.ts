import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const REVENUE = "Show monthly revenue for the last 12 months";

function countDataRequests(page: Page) {
  const urls: string[] = [];
  page.on("request", (r) => {
    if (["fetch", "xhr"].includes(r.resourceType()) && !r.url().includes("_rsc="))
      urls.push(r.url());
  });
  return urls;
}

async function askRevenue(page: Page) {
  await page.getByRole("button", { name: REVENUE }).click();
  await expect(page.locator(".recharts-line")).toHaveCount(1);
}

async function expectComposerInViewportAndHeightUnchanged(
  page: Page,
  initialScrollHeight: number,
  viewportHeight: number,
  label: string,
) {
  const currentScrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(currentScrollHeight, `${label}: page scrollHeight`).toBe(initialScrollHeight);

  const composer = page.getByRole("textbox", { name: "Message" });
  await expect(composer, `${label}: composer visible`).toBeVisible();
  const box = await composer.boundingBox();
  expect(box, `${label}: composer bounding box`).not.toBeNull();
  expect(box!.y, `${label}: composer top inside viewport`).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${label}: composer bottom inside viewport`).toBeLessThanOrEqual(
    viewportHeight,
  );
}

test.describe("analytics chat (scripted)", () => {
  test("a question streams status and text, then one chart after its skeleton", async ({
    page,
  }) => {
    await page.goto("/examples/chat");
    await expect(page.getByText("Scripted demo · sample data")).toBeVisible();
    await expect(page.getByText(/no model or API key/)).toBeVisible();
    // Cold-start empty state shows only the 3 prompts that work cold.
    await expect(page.getByRole("button", { name: "Show it as bars" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Only the West region" })).toHaveCount(0);
    await expect(
      page.getByRole("list", { name: "Suggested questions" }).getByRole("button"),
    ).toHaveCount(3);

    const requests = countDataRequests(page);
    await page.getByRole("button", { name: REVENUE }).click();
    await expect(page.getByText(/^Monthly revenue went from/)).toBeVisible();
    await expect(page.getByRole("status", { name: "Loading chart" })).toBeVisible();
    await expect(page.locator(".recharts-line")).toHaveCount(1);
    await expect(page.getByRole("status", { name: "Loading chart" })).toHaveCount(0);
    await expect(page.getByRole("article", { name: "Answer", exact: true })).toHaveCount(1);
    await expect(page.locator("[role=status][aria-live=polite]")).toHaveText(
      "Answer ready with a chart.",
    );
    // Contextual follow-ups appear once a chart exists, capped at 3 on one row.
    await expect(page.getByRole("button", { name: "Show it as bars" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Only the West region" })).toBeVisible();
    // A13: the conversational chart is native SVG, never an embedded frame.
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.locator("article .recharts-surface")).toHaveCount(1);
    // Fixture mode only talks to the same-origin gateway, which replays the script; never upstream.
    expect(requests.map((u) => new URL(u).pathname.replace(/[0-9a-f-]{36}/, ":id"))).toEqual([
      "/api/chartpatch/conversations",
      "/api/chartpatch/conversations/:id/messages",
    ]);
  });

  test("“Show it as bars” edits the card in place with zero requests; a filter is a new question", async ({
    page,
  }) => {
    await page.goto("/examples/chat");
    await askRevenue(page);
    const requests = countDataRequests(page);
    await page.getByRole("button", { name: "Show it as bars" }).click();
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(12);
    await expect(page.locator(".recharts-line")).toHaveCount(0);
    await expect(page.getByText(/presentation change, so no new query ran/)).toBeVisible();
    await expect(page.getByRole("article", { name: "Answer", exact: true })).toHaveCount(1);
    expect(requests).toEqual([]);

    await page.getByRole("button", { name: "Only the West region" }).click();
    await expect(page.getByText(/^West region revenue went from/)).toBeVisible();
    await expect(page.getByRole("article", { name: "Answer", exact: true })).toHaveCount(2);
    await expect(page.getByText("Monthly revenue, West region", { exact: true })).toBeVisible();
  });

  test("Stop leaves a stopped message and no success completion", async ({ page }) => {
    await page.goto("/examples/chat");
    await page.getByRole("button", { name: "Break down revenue by region and channel" }).click();
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByText("Stopped. This answer was not completed.")).toBeVisible();
    await expect(page.locator("[role=status][aria-live=polite]")).toHaveText("Stopped.");
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    // The scripted chart would have arrived by now; a stopped request never completes.
    await page.waitForTimeout(6500);
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(0);
    await expect(page.getByText(/Answer ready/)).toHaveCount(0);
  });

  test("an error keeps the streamed text and offers Retry", async ({ page }) => {
    await page.goto("/examples/chat");
    await page.getByRole("button", { name: "Which stores grew fastest?" }).click();
    await expect(page.getByText("Looking up store-level revenue…")).toBeVisible();
    await expect(
      page.getByText("The data source took too long to respond. (Scripted failure.)", {
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("Looking up store-level revenue…")).toHaveCount(2);
  });

  test("contained viewport keeps page height constant and composer in view across 3+ answers (Rule 8)", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/examples/chat");

      const initialScrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      await expectComposerInViewportAndHeightUnchanged(
        page,
        initialScrollHeight,
        viewport.height,
        `${label} empty`,
      );

      if (viewport.width < 640) {
        const fontSize = await page
          .getByRole("textbox", { name: "Message" })
          .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
        expect(
          fontSize,
          `${label} mobile input font-size prevents iOS zoom`,
        ).toBeGreaterThanOrEqual(16);
      }

      // Answer 1: monthly revenue line chart.
      await askRevenue(page);
      await expectComposerInViewportAndHeightUnchanged(
        page,
        initialScrollHeight,
        viewport.height,
        `${label} answer 1`,
      );

      // Answer 2: West region line chart.
      await page.getByRole("button", { name: "Only the West region" }).click();
      await expect(page.getByText("Monthly revenue, West region", { exact: true })).toBeVisible();
      await expect(page.getByRole("article", { name: "Answer", exact: true })).toHaveCount(2);
      await expectComposerInViewportAndHeightUnchanged(
        page,
        initialScrollHeight,
        viewport.height,
        `${label} answer 2`,
      );

      // Answer 3: grouped bar chart by region and channel.
      await page.getByRole("button", { name: "Break down revenue by region and channel" }).click();
      await expect(page.getByRole("article", { name: "Answer", exact: true })).toHaveCount(3, {
        timeout: 15_000,
      });
      await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible({
        timeout: 15_000,
      });
      await expectComposerInViewportAndHeightUnchanged(
        page,
        initialScrollHeight,
        viewport.height,
        `${label} answer 3`,
      );

      // Scrolling up inside the thread reveals Jump to latest, and clicking it scrolls down.
      const threadViewport = page.locator("[data-chat-viewport]");
      await threadViewport.evaluate((el) => {
        el.scrollTop = 0;
        el.dispatchEvent(new Event("scroll"));
      });
      const jumpButton = page.getByRole("button", { name: "Jump to latest" });
      await expect(jumpButton, `${label}: Jump to latest appears when scrolled up`).toBeVisible();
      await jumpButton.click();
      await expect(jumpButton, `${label}: Jump to latest hides at bottom`).toBeHidden();
      await expectComposerInViewportAndHeightUnchanged(
        page,
        initialScrollHeight,
        viewport.height,
        `${label} after jump to latest`,
      );
    }
  });

  test("axe and overflow with an answer on screen (A15, A16)", async ({ page }) => {
    test.setTimeout(90_000);
    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/examples/chat");
      await askRevenue(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `/examples/chat at ${width}px`).toBe(0);
    }
    for (const theme of ["light", "dark"]) {
      await page.goto(`/examples/chat?theme=${theme}`);
      await askRevenue(page);
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page }).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
        `/examples/chat ${theme}`,
      ).toEqual([]);
    }
  });
});
