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

test.describe("Studio paste mode (browser only)", () => {
  test("opens chart above the fold with rich default types, instant mapping, and zero-network CSV paste", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/playground");
    await page.locator(".recharts-line").first().waitFor();

    // Rule 1: first plot starts <= 420px on desktop
    const desktopPlot = page.locator(".recharts-surface").first();
    const desktopBox = (await desktopPlot.boundingBox())!;
    expect(desktopBox.y).toBeLessThanOrEqual(420);

    // Rich default dataset enables the majority of chart types immediately
    for (const label of [
      "Bar",
      "Line",
      "Area",
      "Donut",
      "Scatter",
      "Combo",
      "Funnel",
      "Waterfall",
      "Heatmap",
      "Table",
    ]) {
      await expect(page.getByRole("button", { name: label, exact: true })).toBeEnabled();
    }

    // Instant field mapping applies immediately without an Apply button, and Undo restores it
    await expect(page.getByRole("button", { name: "Apply mapping" })).toHaveCount(0);
    await page.getByLabel("Measure").selectOption("orders");
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByLabel("Measure")).toHaveValue("revenue");

    const requests = countDataRequests(page);

    // Switch to Paste mode
    await page.getByRole("button", { name: "Paste your data (browser only)" }).click();
    await expect(
      page.getByText("Parsed locally in your browser. Nothing is uploaded or stored."),
    ).toBeVisible();

    // Paste custom CSV with 3 rows
    const customCsv = [
      "account,avg_order_value",
      "Alpine Co,412.5",
      "Beacon Labs,285",
      "Crestline,540.25",
    ].join("\n");

    const textarea = page.getByLabel("Paste CSV, TSV, or JSON");
    await textarea.fill(customCsv);

    // Native bar chart renders for the 3 pasted rows, zero iframes
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(3);
    await expect(page.locator("iframe")).toHaveCount(0);

    // Before declaring aggregation = avg, Donut is still allowed
    await expect(page.getByRole("button", { name: "Donut", exact: true })).toBeEnabled();

    // Declare aggregation = avg on avg_order_value
    await page.getByLabel("Aggregation for avg_order_value").selectOption("avg");

    // Donut is immediately refused and reported verbatim in the unified Doesn't fit disclosure
    const audit = page.getByTestId("validator-audit");
    await expect(audit.getByRole("button", { name: /^Donut Unavailable/ })).toBeDisabled();
    await expect(audit).toContainText("donut-not-additive");
    await expect(audit).toContainText(
      '"avg_order_value" is not additive, so it cannot be shown as parts of a whole.',
    );

    // Exact values are available in Table view and in exported ChartSpec / ChartDataset tabs
    await page.getByRole("button", { name: "Table", exact: true }).click();
    const table = page.locator("table");
    await expect(table).toContainText("Alpine Co");
    await expect(table).toContainText("412.5");
    await expect(table).toContainText("Beacon Labs");
    await expect(table).toContainText("285");
    await expect(table).toContainText("Crestline");
    await expect(table).toContainText("540.25");

    await page.getByRole("tab", { name: "ChartSpec" }).click();
    await expect(page.getByTestId("spec-json")).toContainText('"type": "table"');

    await page.getByRole("tab", { name: "ChartDataset" }).click();
    await expect(page.getByTestId("dataset-json")).toContainText('"aggregation": "avg"');
    await expect(page.getByTestId("dataset-json")).toContainText('"provider": "custom"');

    // Duplicate regions synthetic preset triggers duplicate-keys refusal
    await page.getByRole("button", { name: /Duplicate regions CSV/ }).click();
    await expect(audit).toContainText("duplicate-keys");

    // Dropping a CSV file anywhere on the page loads it locally with zero uploads
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(
        new File(["region,revenue\nNorth,42000\nSouth,38000\n"], "dropped.csv", {
          type: "text/csv",
        }),
      );
      window.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true }));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true }));
    });
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(2);

    // Strictly zero network requests fired during paste, edit, drop, or semantics changes
    expect(requests).toEqual([]);
  });

  test("passes axe accessibility in light and dark themes, chart-first on mobile, and zero overflow at 375px", async ({
    page,
  }) => {
    // Rule 1 on mobile (390x844): first plot starts <= 420px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/playground");
    await page.locator(".recharts-line").first().waitFor();
    const mobilePlot = page.locator(".recharts-surface").first();
    const mobileBox = (await mobilePlot.boundingBox())!;
    expect(mobileBox.y).toBeLessThanOrEqual(420);

    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/playground");
      await page.getByRole("button", { name: "Paste your data (browser only)" }).click();
      await expect(page.getByTestId("validator-audit")).toBeVisible();
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `paste mode at ${width}px`).toBe(0);
    }

    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/playground?theme=${theme}`);
      await page.getByRole("button", { name: "Paste your data (browser only)" }).click();
      await expect(page.getByTestId("validator-audit")).toBeVisible();
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page }).analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
        `paste mode ${theme}`,
      ).toEqual([]);
    }
  });

  test("exports React component, shadcn add CLI, and share links in Sample mode and restores state from #s=", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/playground");
    await page.locator(".recharts-line").first().waitFor();

    // Switch to a bar dataset and customize variant, palette, and size
    await page.getByLabel("Sample dataset").selectOption("fixture-revenue-by-region");
    await page.locator(".recharts-bar-rectangle").first().waitFor();
    await page.getByLabel("Variant").selectOption("hatched");
    await page.getByLabel("Palette").selectOption("categorical");
    await page.getByLabel(/^Size/).selectOption("lg");

    // 1. Copy shadcn add CLI pointing cleanly to https://chartpatch.dev/r/<block>.json
    await page.getByRole("tab", { name: "Install CLI" }).click();
    const expectedCli = "npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json";
    await expect(page.getByTestId("cli-install-command")).toHaveText(expectedCli);
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.getByRole("button", { name: "Copy shadcn add CLI" }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expectedCli);
    await expect(page.getByTestId("post-copy-star-nudge")).toBeVisible();

    // 2. Preview & Copy React Component
    await page.getByRole("tab", { name: "React (.tsx)" }).click();
    const preview = page.getByTestId("react-component-code");
    await expect(preview).toBeVisible();
    await expect(preview).toContainText(
      'import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic"',
    );
    await expect(preview).toContainText('<BarBasic dataset={dataset} spec={spec} size="lg" />');

    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.getByRole("button", { name: "Copy React Component" }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('<BarBasic dataset={dataset} spec={spec} size="lg" />');

    // 3. Copy Share Link and verify navigating to #s=... restores fixture, spec, variant, palette, and size
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.getByRole("button", { name: "Copy Share Link" }).click();
    await expect(page.getByText("Share link copied to clipboard.")).toBeVisible();

    const shareUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(shareUrl).toMatch(/\/playground#s=[A-Za-z0-9_-]+$/);

    // Reset by navigating to clean /playground first, then open the shared link
    await page.goto("/playground");
    await page.locator(".recharts-line").first().waitFor();

    await page.goto(shareUrl);
    await expect(page.getByLabel("Sample dataset")).toHaveValue("fixture-revenue-by-region");
    await expect(page.getByLabel("Variant")).toHaveValue("hatched");
    await expect(page.getByLabel("Palette")).toHaveValue("categorical");
    await expect(page.getByLabel(/^Size/)).toHaveValue("lg");
    await page.getByRole("tab", { name: "ChartSpec" }).click();
    await expect(page.getByTestId("spec-json")).toContainText('"variant": "hatched"');
    await expect(page.getByTestId("spec-json")).toContainText('"palette": "categorical"');
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(3);
  });

  test("guards pasted canary rows from share links by default and supports explicit opt-in", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/playground");
    await page.locator(".recharts-line").first().waitFor();

    const requests = countDataRequests(page);

    await page.getByRole("button", { name: "Paste your data (browser only)" }).click();

    const canaryCsv = [
      "account,avg_order_value",
      "canary-secret-client-7741,9812345",
      "canary-private-corp-8820,4421987.5",
    ].join("\n");
    await page.getByLabel("Paste CSV, TSV, or JSON").fill(canaryCsv);
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(2);
    await page.getByLabel("Variant").selectOption("gradient");

    // Opt-in checkboxes MUST both start unchecked with clear privacy badge
    const includeShareRowsCheckbox = page.getByRole("checkbox", {
      name: /Include pasted rows in share link/i,
    });
    const includeReactRowsCheckbox = page.getByRole("checkbox", {
      name: /Include pasted rows in React snippet/i,
    });
    await expect(includeShareRowsCheckbox).not.toBeChecked();
    await expect(includeReactRowsCheckbox).not.toBeChecked();
    await expect(page.getByTestId("share-privacy-badge")).toContainText(
      "Share link contains spec & structure only — 0 rows",
    );

    // CLI command still points cleanly to https://chartpatch.dev/r/bar-basic.json
    await page.getByRole("tab", { name: "Install CLI" }).click();
    await expect(page.getByTestId("cli-install-command")).toHaveText(
      "npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json",
    );

    // Copy React Component omits pasted canary rows by default
    await page.getByRole("tab", { name: "React (.tsx)" }).click();
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.getByRole("button", { name: "Copy React Component" }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain("BarBasic");
    const copiedTsx = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedTsx).toContain('"id": "avg_order_value"');
    expect(copiedTsx).not.toContain("canary-secret-client-7741");
    expect(copiedTsx).not.toContain("9812345");

    // Copy Share Link with default unchecked state MUST contain ZERO pasted canary values
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.getByRole("button", { name: "Copy Share Link" }).click();
    await expect(page.getByText("Share link copied to clipboard.")).toBeVisible();
    const defaultShareUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(defaultShareUrl).toMatch(/\/playground#s=[A-Za-z0-9_-]+$/);

    const token = defaultShareUrl.split("#s=")[1]!;
    const decodedJson = Buffer.from(token, "base64url").toString("utf-8");
    for (const canary of [
      "canary-secret-client-7741",
      "canary-private-corp-8820",
      "9812345",
      "4421987.5",
    ]) {
      expect(defaultShareUrl).not.toContain(canary);
      expect(decodedJson).not.toContain(canary);
    }
    expect(JSON.parse(decodedJson)).not.toHaveProperty("rows");

    // Checking "Include pasted rows in share link" MUST NOT leak pasted rows into "Copy React Component"
    await includeShareRowsCheckbox.check();
    await expect(includeReactRowsCheckbox).not.toBeChecked();
    await expect(page.getByTestId("share-privacy-badge")).toContainText(
      "Share link embeds 2 pasted rows in the URL",
    );
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.getByRole("button", { name: "Copy React Component" }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain("BarBasic");
    const shareOptInReactTsx = await page.evaluate(() => navigator.clipboard.readText());
    expect(shareOptInReactTsx).not.toContain("canary-secret-client-7741");
    expect(shareOptInReactTsx).not.toContain("9812345");

    // Replacing Paste A with Paste B synchronously resets BOTH consent checkboxes to unchecked
    await includeReactRowsCheckbox.check();
    await expect(includeShareRowsCheckbox).toBeChecked();
    await expect(includeReactRowsCheckbox).toBeChecked();

    const pasteBCsv = [
      "account,avg_order_value",
      "canary-paste-b-secret-5519,771234",
      "canary-paste-b-corp-6620,331987",
    ].join("\n");
    await page.getByLabel("Paste CSV, TSV, or JSON").fill(pasteBCsv);
    await expect(includeShareRowsCheckbox).not.toBeChecked();
    await expect(includeReactRowsCheckbox).not.toBeChecked();
    await expect(page.getByTestId("share-privacy-badge")).toContainText(
      "Share link contains spec & structure only — 0 rows",
    );

    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.getByRole("button", { name: "Copy Share Link" }).click();
    await expect(page.getByText("Share link copied to clipboard.")).toBeVisible();
    const pasteBShareUrl = await page.evaluate(() => navigator.clipboard.readText());
    const pasteBDecoded = Buffer.from(pasteBShareUrl.split("#s=")[1]!, "base64url").toString(
      "utf-8",
    );
    expect(pasteBDecoded).not.toContain("canary-paste-b-secret-5519");
    expect(pasteBDecoded).not.toContain("771234");
    expect(JSON.parse(pasteBDecoded)).not.toHaveProperty("rows");

    // Loading a local file also resets consent synchronously
    await includeShareRowsCheckbox.check();
    await includeReactRowsCheckbox.check();
    await page.getByLabel("Load local CSV, TSV, or JSON file").setInputFiles({
      name: "paste-c.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("account,avg_order_value\ncanary-file-c-1102,55100\n", "utf-8"),
    });
    await expect(includeShareRowsCheckbox).not.toBeChecked();
    await expect(includeReactRowsCheckbox).not.toBeChecked();
    await expect(page.getByTestId("share-privacy-badge")).toContainText(
      "Share link contains spec & structure only — 0 rows",
    );

    // Switching to a synthetic preset also resets consent synchronously
    await includeShareRowsCheckbox.check();
    await includeReactRowsCheckbox.check();
    await page.getByRole("button", { name: /Duplicate regions CSV/ }).click();
    await expect(includeShareRowsCheckbox).not.toBeChecked();
    await expect(includeReactRowsCheckbox).not.toBeChecked();

    // Navigating to the privacy-safe share link restores Paste mode & spec without any rows or errors
    await page.goto("/playground");
    await page.locator(".recharts-line").first().waitFor();
    await page.goto(defaultShareUrl);
    await expect(page.getByTestId("shared-schema-notice")).toBeVisible();
    await page.getByRole("tab", { name: "ChartSpec" }).click();
    await expect(page.getByTestId("spec-json")).toContainText('"variant": "gradient"');
    await expect(page.locator("body")).not.toContainText("canary-secret-client-7741");

    // Explicitly opting in embeds small pasted rows and round-trips them cleanly
    await page.getByLabel("Paste CSV, TSV, or JSON").fill(canaryCsv);
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(2);
    await page.getByRole("checkbox", { name: /Include pasted rows in share link/i }).check();
    await expect(page.getByTestId("share-privacy-badge")).toContainText(
      "Share link embeds 2 pasted rows in the URL",
    );

    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.getByRole("button", { name: "Copy Share Link" }).click();
    await expect(page.getByText("Share link copied to clipboard.")).toBeVisible();
    const optInShareUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(optInShareUrl).toMatch(/\/playground#s=[A-Za-z0-9_-]+$/);

    await page.goto("/playground");
    await page.locator(".recharts-line").first().waitFor();
    await page.goto(optInShareUrl);
    await expect(page.locator(".recharts-bar-rectangle")).toHaveCount(2);
    await page.getByRole("tab", { name: "ChartDataset" }).click();
    await expect(page.getByTestId("dataset-json")).toContainText("canary-secret-client-7741");
    await page.getByRole("tab", { name: "React (.tsx)" }).click();
    await expect(
      page.getByRole("checkbox", { name: /Include pasted rows in share link/i }),
    ).not.toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: /Include pasted rows in React snippet/i }),
    ).not.toBeChecked();

    expect(requests).toEqual([]);
  });
});
