import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.CHARTPATCH_TEST_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
  },
  // threshold 0.1 (Playwright default 0.2): the default let a gradient variant pass as the plain one.
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, threshold: 0.1, animations: "disabled" } },
  projects: [
    { name: "chromium", testIgnore: /visual\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
    {
      name: "visual",
      testMatch: /visual\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], reducedMotion: "reduce", deviceScaleFactor: 1 },
    },
  ],
  webServer: process.env.CHARTPATCH_TEST_URL
    ? undefined
    : {
        command: "pnpm start",
        url: "http://localhost:3000",
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
