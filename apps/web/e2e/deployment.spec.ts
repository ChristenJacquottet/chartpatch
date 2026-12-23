import { expect, test } from "@playwright/test";

test("deployed gallery, registry, and scripted chat work", async ({ page, request }) => {
  await page.goto("/charts");
  await expect(page.getByRole("heading", { name: "Gallery", exact: true })).toBeVisible();
  const registry = await request.get("/r/bar-basic.json");
  expect(registry.ok()).toBe(true);
  const item = await registry.json();
  expect(item.name).toBe("bar-basic");
  if (process.env.CHARTPATCH_TEST_URL) {
    for (const dep of item.registryDependencies ?? []) expect(dep).not.toContain("localhost");
  }
  await page.goto("/examples/chat");
  await page.getByRole("button", { name: "Show monthly revenue for the last 12 months" }).click();
  await expect(page.locator(".recharts-line")).toHaveCount(1);
  await page.getByRole("button", { name: "Show it as bars" }).click();
  await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(12);
});
