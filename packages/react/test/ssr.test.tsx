// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("server rendering", () => {
  it("imports and renders without DOM globals", async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined");
    const { ChartRenderer } = await import("../src/renderer/index.js");
    await import("../src/index.js");
    const load = <T,>(p: string) =>
      JSON.parse(readFileSync(resolve(__dirname, "../../../fixtures", p), "utf8")) as T;
    const html = renderToString(
      <ChartRenderer
        dataset={load<ChartDataset>("datasets/revenue-by-region.json")}
        spec={load<ChartSpec>("specs/revenue-by-region-bar.json")}
      />,
    );
    expect(html).toContain("Revenue by region");
    expect(html).toContain("height:320px");
  });
});
