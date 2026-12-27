import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("starter renders a repaired AnswerCard, restores history and falls back to exact values", async ({
  page,
}) => {
  await page.goto("/examples/ai-sdk-starter");
  await expect(page.getByText(/Scripted model · sample data/)).toBeVisible();
  await page.getByRole("button", { name: "Try a donut of averages" }).click();
  const bars = page.locator(".recharts-bar-rectangle");
  await expect(bars).toHaveCount(3);
  await expect(page.getByText("Refused · attempt 1")).toBeVisible();
  await page.getByText("3. chart request").click();
  await expect(page.getByRole("complementary").locator("pre").nth(2)).toContainText(
    "donut-not-additive",
  );
  await expect(page.getByRole("complementary").locator("pre").nth(2)).not.toContainText(
    "Kestrel Studio",
  );
  await page.getByText("Server summary", { exact: false }).first().click();
  await expect(page.getByText("Highest account average: $254.06")).toBeVisible();
  await page.reload();
  await expect(bars).toHaveCount(3);
  await page.getByRole("button", { name: "Repeat the mistake" }).click();
  await expect(page.getByText("Refused · attempt 2")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Kestrel Studio" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "$254.06" })).toBeVisible();
  await page.getByRole("button", { name: "Ask for bars" }).click();
  await expect(bars).toHaveCount(3);
  await page.getByRole("button", { name: "Retry last turn" }).click();
  await expect(bars).toHaveCount(3);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByText("1. chart request").click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

// Each theme needs a fresh thread so the starter still offers its first prompt.
for (const theme of ["light", "dark"] as const) {
  test(`starter passes axe in the ${theme} theme`, async ({ page }) => {
    await page.goto(`/examples/ai-sdk-starter?theme=${theme}`);
    await page.getByRole("button", { name: "Try a donut of averages" }).click();
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(3);
    await page.waitForTimeout(300);
    const results = await new AxeBuilder({ page }).analyze();
    expect(
      results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
      `/examples/ai-sdk-starter ${theme}`,
    ).toEqual([]);
  });
}
