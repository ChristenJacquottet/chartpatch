import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { buildChartModel, chartTypeOptions } from "../src/index.js";
import { ChartRenderer } from "../src/renderer/index.js";

const load = <T>(p: string) =>
  JSON.parse(readFileSync(resolve(__dirname, "../../../fixtures", p), "utf8")) as T;

const comboDs = () => load<ChartDataset>("datasets/retail-combo-revenue-margin.json");
const comboSpec = () => load<ChartSpec>("specs/combo-revenue-margin.json");
const funnelDs = () => load<ChartDataset>("datasets/retail-conversion-funnel.json");
const funnelSpec = () => load<ChartSpec>("specs/funnel-conversion.json");
const waterfallDs = () => load<ChartDataset>("datasets/retail-profit-bridge.json");
const waterfallSpec = () => load<ChartSpec>("specs/waterfall-profit-bridge.json");
const heatmapDs = () => load<ChartDataset>("datasets/retail-region-quarter-heatmap.json");
const heatmapSpec = () => load<ChartSpec>("specs/heatmap-region-quarter.json");

describe("buildChartModel — BI chart types", () => {
  it("compiles a dual-axis combo model with distinct bar/line keys and formatters", () => {
    const m = buildChartModel(comboDs(), comboSpec());
    expect(m.status).toBe("ready");
    expect(m.type).toBe("combo");
    expect(m.temporal).toBe(true);
    expect(m.combo).toBeDefined();
    expect(m.combo?.dualAxis).toBe(true);
    expect(m.combo?.barKeys).toEqual(["s0"]);
    expect(m.combo?.lineKeys).toEqual(["s1"]);
    expect(m.combo?.barAxisLabel).toBe("Revenue (USD)");
    expect(m.combo?.lineAxisLabel).toBe("Gross margin (%)");
    expect(m.formatValue("s0", 359707)).toBe("$359,707");
    expect(m.formatValue("s1", 0.392)).toBe("39.2%");
    expect(m.formatAxis(400000)).toBe("$400K");
    expect(m.combo?.formatLineAxis(0.4)).toBe("40%");
    expect(m.data).toHaveLength(12);
    expect(m.toSelection(m.data[0]!, "s0")).toEqual({ fieldId: "month", value: "2025-11-01" });
  });

  it("compiles a funnel model with cumulative and step-to-step conversion rates", () => {
    const m = buildChartModel(funnelDs(), funnelSpec());
    expect(m.status).toBe("ready");
    expect(m.type).toBe("funnel");
    expect(m.funnel?.showConversion).toBe(true);
    expect(m.funnel?.stages).toHaveLength(5);
    const first = m.funnel!.stages[0]!;
    const second = m.funnel!.stages[1]!;
    const last = m.funnel!.stages[4]!;
    expect(first.pctOfFirst).toBe(100);
    expect(first.pctOfPrev).toBeNull();
    expect(second.pctOfFirst).toBeCloseTo((26510 / 48200) * 100, 4);
    expect(second.pctOfPrev).toBeCloseTo((26510 / 48200) * 100, 4);
    expect(last.pctOfFirst).toBeCloseTo((2940 / 48200) * 100, 4);
    expect(last.pctOfPrev).toBeCloseTo((2940 / 4620) * 100, 4);
    expect(m.toSelection(m.data[2]!)).toEqual({ fieldId: "stage", value: "Added to cart" });
  });

  it("compiles a waterfall model where subtotals/totals anchor at 0 without double-counting", () => {
    const m = buildChartModel(waterfallDs(), waterfallSpec());
    expect(m.status).toBe("ready");
    expect(m.type).toBe("waterfall");
    const steps = m.waterfall!.steps;
    expect(steps).toHaveLength(8);
    // Gross revenue (start)
    expect(steps[0]).toMatchObject({ role: "start", start: 0, end: 4200000, range: [0, 4200000] });
    // Discounts & returns (-380k delta)
    expect(steps[1]).toMatchObject({
      role: "delta",
      start: 4200000,
      end: 3820000,
      range: [3820000, 4200000],
    });
    // Net revenue (subtotal anchors at 0, does not add to running)
    expect(steps[2]).toMatchObject({
      role: "subtotal",
      start: 0,
      end: 3820000,
      range: [0, 3820000],
    });
    // Cost of goods starts from 3,820,000, NOT 7,640,000!
    expect(steps[3]).toMatchObject({
      role: "delta",
      start: 3820000,
      end: 1910000,
      range: [1910000, 3820000],
    });
    // Partner rebates (+160k positive delta)
    expect(steps[5]).toMatchObject({
      role: "delta",
      start: 1490000,
      end: 1650000,
      range: [1490000, 1650000],
    });
    // Operating profit (total)
    expect(steps[7]).toMatchObject({
      role: "total",
      start: 0,
      end: 870000,
      range: [0, 870000],
    });
    expect(m.series.map((s) => s.label)).toEqual(["Increase", "Decrease", "Total"]);
  });

  it("handles zero-crossing waterfall bridges accurately", () => {
    const ds: ChartDataset = {
      schemaVersion: "1",
      id: "wf-zero-cross",
      fields: [
        { id: "s", label: "Step", type: "string", role: "dimension", nullable: false },
        { id: "v", label: "Cash", type: "number", role: "measure", nullable: false },
        { id: "r", label: "Role", type: "string", role: "dimension", nullable: false },
      ],
      rows: [
        { s: "Opening", v: 50, r: "start" },
        { s: "CapEx", v: -80, r: "delta" },
        { s: "Funding", v: 45, r: "delta" },
        { s: "Closing", v: 15, r: "total" },
      ],
      grain: "aggregated",
      completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
      source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
      warnings: [],
    };
    const m = buildChartModel(ds, {
      schemaVersion: "1",
      id: "wf-zc",
      datasetId: ds.id,
      title: "Cash bridge",
      type: "waterfall",
      category: "s",
      value: "v",
      roleField: "r",
    });
    expect(m.status).toBe("ready");
    expect(m.waterfall?.steps.map((s) => s.range)).toEqual([
      [0, 50],
      [-30, 50],
      [-30, 15],
      [0, 15],
    ]);
  });

  it("refuses retail-profit-bridge without roleField instead of double-counting totals", () => {
    const spec = waterfallSpec();
    if (spec.type !== "waterfall") throw new Error("expected waterfall");
    const { roleField: _omitted, ...withoutRole } = spec;
    const m = buildChartModel(waterfallDs(), withoutRole);
    expect(m.status).toBe("invalid");
    expect(m.issues.map((i) => i.code)).toContain("waterfall-role-required");
    expect(m.waterfall).toBeUndefined();
    expect(m.data).toEqual([]);
  });

  it("compiles pure delta waterfall bridges without roleField cleanly", () => {
    const ds: ChartDataset = {
      schemaVersion: "1",
      id: "wf-deltas",
      fields: [
        { id: "q", label: "Quarter", type: "string", role: "dimension", nullable: false },
        { id: "v", label: "Change", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { q: "Q1", v: 100 },
        { q: "Q2", v: -30 },
        { q: "Q3", v: 50 },
      ],
      grain: "aggregated",
      completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
      source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
      warnings: [],
    };
    const m = buildChartModel(ds, {
      schemaVersion: "1",
      id: "wf-d",
      datasetId: ds.id,
      title: "Quarterly changes",
      type: "waterfall",
      category: "q",
      value: "v",
    });
    expect(m.status).toBe("ready");
    expect(m.waterfall?.steps.map((s) => [s.role, s.start, s.end])).toEqual([
      ["delta", 0, 100],
      ["delta", 100, 70],
      ["delta", 70, 120],
    ]);
  });

  it("compiles a diverging heatmap model anchored at zero and preserves missing cells as null", () => {
    const base = heatmapDs();
    // Remove one cell to verify missing coordinates stay null rather than becoming 0
    const sparse: ChartDataset = {
      ...base,
      rows: base.rows.slice(0, 15),
      completeness: { status: "complete", returnedRows: 15, totalRows: 15 },
    };
    const m = buildChartModel(sparse, heatmapSpec());
    expect(m.status).toBe("ready");
    expect(m.type).toBe("heatmap");
    expect(m.heatmap?.scale).toBe("diverging");
    expect(m.heatmap?.xLabels).toEqual(["2025 Q4", "2026 Q1", "2026 Q2", "2026 Q3"]);
    expect(m.heatmap?.yLabels).toEqual(["East", "West", "Central", "South"]);
    expect(m.heatmap?.cells).toHaveLength(16);
    const missing = m.heatmap!.cells.find((c) => c.yLabel === "South" && c.xLabel === "2026 Q3");
    expect(missing?.value).toBeNull();
    expect(missing?.text).toBe("—");
    const negCell = m.heatmap!.cells.find((c) => c.yLabel === "South" && c.xLabel === "2026 Q1");
    expect(negCell?.intensity).toBeLessThan(0);
    const posCell = m.heatmap!.cells.find((c) => c.yLabel === "East" && c.xLabel === "2026 Q3");
    expect(posCell?.intensity).toBeCloseTo(1, 5);
    expect(m.toSelection(m.data[0]!)).toEqual({
      fieldId: "quarter",
      value: "2025 Q4",
      seriesFieldId: "region",
      seriesValue: "East",
    });
  });
});

describe("chartTypeOptions — BI chart reasons", () => {
  it("reports helpful unavailableReason strings for combo, funnel, waterfall, and heatmap", () => {
    const singleRow: ChartDataset = {
      schemaVersion: "1",
      id: "one",
      fields: [
        {
          id: "orders",
          label: "Orders",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "count",
        },
      ],
      rows: [{ orders: 42 }],
      grain: "aggregated",
      completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
      source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
      warnings: [],
    };
    const opts = chartTypeOptions(singleRow, {
      schemaVersion: "1",
      id: "k",
      datasetId: "one",
      title: "Orders",
      type: "kpi",
      value: "orders",
    });
    const byType = Object.fromEntries(opts.map((o) => [o.type, o]));
    expect(byType.combo?.reason).toContain("two measures");
    expect(byType.funnel?.reason).toContain("2–12");
    expect(byType.waterfall?.reason).toContain("30 steps");
    expect(byType.heatmap?.reason).toContain("400 cells");
  });
});

describe("ChartRenderer — BI chart rendering", () => {
  it("renders combo, funnel, waterfall, and heatmap with accessible names and selection callbacks", () => {
    const { unmount: u1 } = render(
      React.createElement(ChartRenderer, { dataset: comboDs(), spec: comboSpec() }),
    );
    expect(screen.getByRole("figure", { name: "Monthly revenue and gross margin" })).toBeTruthy();
    u1();

    const onFunnelSelect = vi.fn();
    const { unmount: u2 } = render(
      React.createElement(ChartRenderer, {
        dataset: funnelDs(),
        spec: funnelSpec(),
        onSelect: onFunnelSelect,
      }),
    );
    expect(screen.getByRole("figure", { name: "Checkout conversion funnel" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Added to cart/ }));
    expect(onFunnelSelect).toHaveBeenCalledWith({ fieldId: "stage", value: "Added to cart" });
    u2();

    const { unmount: u3 } = render(
      React.createElement(ChartRenderer, { dataset: waterfallDs(), spec: waterfallSpec() }),
    );
    expect(screen.getByRole("figure", { name: "Operating profit bridge" })).toBeTruthy();
    u3();

    const onHeatmapSelect = vi.fn();
    render(
      React.createElement(ChartRenderer, {
        dataset: heatmapDs(),
        spec: heatmapSpec(),
        onSelect: onHeatmapSelect,
      }),
    );
    expect(
      screen.getByRole("figure", { name: "YoY revenue growth by region and quarter" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("table", { name: "YoY revenue growth by region and quarter" }),
    ).toBeTruthy();
    const cell = screen.getByRole("button", { name: /East, 2025 Q4/ });
    fireEvent.click(cell);
    expect(onHeatmapSelect).toHaveBeenCalledWith({
      fieldId: "quarter",
      value: "2025 Q4",
      seriesFieldId: "region",
      seriesValue: "East",
    });
    // ArrowRight moves focus to the adjacent quarter in the same row
    fireEvent.keyDown(cell, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /East, 2026 Q1/ }));
  });
});
