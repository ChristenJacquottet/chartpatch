import { describe, expect, it } from "vitest";
import {
  buildChartToolResult,
  ChartToolResultSchema,
  summarizeChartToolResult,
} from "../src/index.js";
import { loadDataset } from "./helpers.js";

const revenue = () => loadDataset("retail-monthly-revenue");

const lineSpec = {
  schemaVersion: "1",
  id: "revenue-line",
  datasetId: "retail-monthly-revenue",
  title: "Revenue by month",
  type: "line",
  x: "month",
  measures: ["revenue"],
} as const;

function expectValid(result: unknown) {
  expect(ChartToolResultSchema.safeParse(result).success).toBe(true);
}

describe("buildChartToolResult", () => {
  it("suggests a line for monthly revenue and returns a complete result", () => {
    const result = buildChartToolResult(revenue(), { resultId: "r1" });
    expectValid(result);
    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.spec.type).toBe("line");
    expect(result.suggestions?.[0]?.spec).toEqual(result.spec);
    expect(result.dataset.rows).toHaveLength(revenue().rows.length);
  });

  it("honors preferredType when a valid candidate of that type exists", () => {
    const result = buildChartToolResult(revenue(), { resultId: "r1", preferredType: "area" });
    expect(result.status === "complete" && result.spec.type).toBe("area");
  });

  it("validates a supplied spec and returns it as complete", () => {
    const result = buildChartToolResult(revenue(), { resultId: "r2", spec: lineSpec });
    expectValid(result);
    expect(result.status).toBe("complete");
    if (result.status === "complete") expect(result.spec).toEqual(lineSpec);
  });

  it("returns CHART_INVALID with repairable issues for a bad spec", () => {
    const result = buildChartToolResult(revenue(), {
      resultId: "r3",
      spec: { ...lineSpec, measures: ["profit"] },
    });
    expectValid(result);
    expect(result.status).toBe("error");
    if (result.status !== "error") return;
    expect(result.error.code).toBe("CHART_INVALID");
    expect(result.error.retryable).toBe(false);
    expect(result.error.issues?.length).toBeGreaterThan(0);
    expect(result.error.issues?.some((i) => i.message.includes("profit"))).toBe(true);
    expect(result).not.toHaveProperty("dataset");
    expect(result).not.toHaveProperty("spec");
  });

  it("rejects unknown keys and unsupported variants in a supplied spec", () => {
    const extra = buildChartToolResult(revenue(), {
      resultId: "r4",
      spec: { ...lineSpec, render: "() => alert(1)" },
    });
    expect(extra.status === "error" && extra.error.issues?.[0]?.code).toBe("unknown-key");
    const variant = buildChartToolResult(revenue(), {
      resultId: "r5",
      spec: { ...lineSpec, presentation: { variant: "hatched" } },
    });
    expect(variant.status === "error" && variant.error.code).toBe("CHART_INVALID");
  });

  it("rejects a spec aimed at another dataset", () => {
    const result = buildChartToolResult(revenue(), {
      resultId: "r6",
      spec: { ...lineSpec, datasetId: "other" },
    });
    expect(result.status === "error" && result.error.issues?.[0]?.code).toBe("dataset-mismatch");
  });

  it("returns DATA_INVALID for an invalid dataset", () => {
    const bad = { ...revenue(), rows: [{ month: "2026-01-01", revenue: "lots" }] };
    const result = buildChartToolResult(bad, { resultId: "r7" });
    expectValid(result);
    expect(result.status === "error" && result.error.code).toBe("DATA_INVALID");
  });

  it("returns needs-mapping when field roles are ambiguous", () => {
    const result = buildChartToolResult(loadDataset("ambiguous-export"), { resultId: "r8" });
    expectValid(result);
    expect(result.status).toBe("needs-mapping");
    if (result.status === "needs-mapping") {
      expect(result.suggestions[0]?.spec.type).toBe("table");
      expect(result.suggestions.some((s) => s.requiresConfirmation)).toBe(true);
    }
  });

  it("does not mutate its input", () => {
    const input = revenue();
    const before = JSON.stringify(input);
    buildChartToolResult(input, { resultId: "r9", spec: lineSpec });
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("summarizeChartToolResult", () => {
  it("never includes row values", () => {
    const result = buildChartToolResult(revenue(), { resultId: "s1" });
    const summary = summarizeChartToolResult(result);
    const text = JSON.stringify(summary);
    expect(text).not.toContain('"rows"');
    expect(text).not.toContain(String(revenue().rows[0]?.revenue));
    expect(summary.dataset?.rowCount).toBe(revenue().rows.length);
    expect(summary.dataset?.fields.map((f) => f.id)).toEqual(["month", "revenue"]);
  });

  it("passes error results through", () => {
    const result = buildChartToolResult({}, { resultId: "s2" });
    expect(summarizeChartToolResult(result)).toEqual(result);
  });
});
