import { describe, expect, it } from "vitest";
import { applyChartEdit, formatValue, validateChart, validateDataset } from "../src/index.js";
import { revenueDataset, revenueSpec } from "./helpers.js";

describe("SPEC §7.3 executable fixture", () => {
  it("passes the dataset schema unchanged", () => {
    const input = revenueDataset();
    const result = validateDataset(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(input);
  });

  it("validates the matching spec with three bars of exact values", () => {
    const ds = validateDataset(revenueDataset());
    if (!ds.ok) throw new Error("dataset invalid");
    const spec = validateChart(ds.value, revenueSpec());
    expect(spec.ok).toBe(true);
    expect(ds.value.rows.map((r) => r.revenue)).toEqual([125000, 98000, 112000]);
  });

  it("formats labels as USD and keeps exact numbers", () => {
    const field = revenueDataset().fields[1]!;
    expect(formatValue(field, 125000)).toBe("$125,000");
    expect(formatValue(field, 98000)).toBe("$98,000");
    expect(formatValue(field, 112000.5)).toBe("$112,000.50");
    expect(formatValue(field, 0.125)).toBe("$0.125");
  });

  it("a palette edit changes no row", () => {
    const ds = revenueDataset();
    const before = JSON.stringify(ds.rows);
    const result = applyChartEdit(ds, revenueSpec(), { op: "setPalette", value: "categorical" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.presentation?.palette).toBe("categorical");
    expect(JSON.stringify(ds.rows)).toBe(before);
  });

  it("plotting a nonexistent field fails and keeps the previous chart", () => {
    const ds = revenueDataset();
    const current = revenueSpec();
    const snapshot = structuredClone(current);
    const result = applyChartEdit(ds, current, {
      op: "replaceSpec",
      value: { ...current, measures: ["profit"] },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.code).toBe("unknown-field");
    expect(current).toEqual(snapshot);
  });
});
