import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { beforeAll, describe, expect, it } from "vitest";
import { compileEChartsOption, escapeHtml, escapeTooltipText } from "../src/compiler/index.js";
import { DEFAULT_DARK_THEME_TOKENS, DEFAULT_LIGHT_THEME_TOKENS } from "../src/theme-defaults.js";

function makeBarDataset(rows?: ChartDataset["rows"]): ChartDataset {
  const actualRows = rows ?? [
    { region: "North", segment: "Enterprise", revenue: 120000, cost: 70000 },
    { region: "South", segment: "Enterprise", revenue: 95000, cost: 52000 },
    { region: "West", segment: "Enterprise", revenue: 165000, cost: 88000 },
  ];
  return {
    schemaVersion: "1",
    id: "ds-sales",
    grain: "aggregated",
    warnings: [],
    source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z", resourceLabel: "Sales" },
    completeness: { status: "complete", returnedRows: actualRows.length },
    fields: [
      { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
      { id: "segment", label: "Segment", type: "string", role: "dimension", nullable: false },
      {
        id: "revenue",
        label: "Revenue",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "currency",
        currency: "USD",
        aggregation: "sum",
      },
      {
        id: "cost",
        label: "Cost",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "currency",
        currency: "USD",
        aggregation: "sum",
      },
    ],
    rows: actualRows,
  };
}

function makeTimeSeriesDataset(
  count: number,
  completeness: "complete" | "partial" = "complete",
): ChartDataset {
  const startMs = Date.UTC(2025, 0, 1, 0, 0, 0);
  const rows: ChartDataset["rows"] = new Array(count);
  for (let i = 0; i < count; i++) {
    const iso = new Date(startMs + i * 60_000).toISOString();
    rows[i] = {
      ts: iso,
      metric: Math.round((Math.sin(i / 200) * 500 + 1000) * 100) / 100,
      baseline: 900 + (i % 100),
    };
  }
  return {
    schemaVersion: "1",
    id: "ds-ts",
    grain: "raw",
    warnings: [],
    source: {
      provider: "fixture",
      retrievedAt: "2026-10-31T12:00:00Z",
      resourceLabel: "Telemetry",
    },
    completeness:
      completeness === "partial"
        ? { status: "partial", reason: "limit", returnedRows: count }
        : { status: "complete", returnedRows: count },
    fields: [
      {
        id: "ts",
        label: "Timestamp",
        type: "datetime",
        role: "dimension",
        nullable: false,
        timeZone: "UTC",
      },
      {
        id: "metric",
        label: "Latency",
        type: "number",
        role: "measure",
        nullable: true,
        aggregation: "avg",
      },
      {
        id: "baseline",
        label: "Baseline",
        type: "number",
        role: "measure",
        nullable: false,
        aggregation: "avg",
      },
    ],
    rows,
  };
}

function makeScatterDataset(count: number, withGroups = true): ChartDataset {
  const groups = ["Alpha", "Beta", "Gamma"];
  const rows: ChartDataset["rows"] = new Array(count);
  for (let i = 0; i < count; i++) {
    rows[i] = {
      account: `Account-${i}`,
      tier: groups[i % groups.length]!,
      spend: (i * 17) % 10_000,
      roi: ((i * 31) % 500) / 10,
    };
  }
  return {
    schemaVersion: "1",
    id: "ds-scatter",
    grain: "raw",
    warnings: [],
    source: {
      provider: "fixture",
      retrievedAt: "2026-10-31T12:00:00Z",
      resourceLabel: "Accounts",
    },
    completeness: { status: "complete", returnedRows: count },
    fields: [
      { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
      ...(withGroups
        ? [
            {
              id: "tier",
              label: "Tier",
              type: "string" as const,
              role: "dimension" as const,
              nullable: false,
            },
          ]
        : []),
      {
        id: "spend",
        label: "Spend",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "currency",
        currency: "USD",
        aggregation: "sum",
      },
      {
        id: "roi",
        label: "ROI",
        type: "number",
        role: "measure",
        nullable: false,
        aggregation: "avg",
      },
    ],
    rows,
  };
}

function invokeTooltipFormatter(option: Record<string, unknown>, params: unknown): string {
  const tooltip = option.tooltip as { formatter?: (p: unknown) => string } | undefined;
  expect(typeof tooltip?.formatter).toBe("function");
  return tooltip!.formatter!(params);
}

describe("escape helpers", () => {
  it("escapes all HTML special characters including backticks", () => {
    expect(escapeHtml(`<script>alert("x" & 'y' \`z\`)</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39; &#96;z&#96;)&lt;/script&gt;",
    );
  });

  it("safely stringifies and escapes arbitrary scalar/unknown values", () => {
    expect(escapeTooltipText(null)).toBe("—");
    expect(escapeTooltipText(undefined)).toBe("—");
    expect(escapeTooltipText(42)).toBe("42");
    expect(escapeTooltipText(false)).toBe("false");
    expect(escapeTooltipText(`<img src=x onerror=alert(1)>`)).toBe(
      "&lt;img src=x onerror=alert(1)&gt;",
    );
  });
});

describe("compileEChartsOption — chart types & variants", () => {
  it("compiles basic, grouped, stacked, sorted, horizontal, and variant bar charts", () => {
    const ds = makeBarDataset();
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "bar-1",
      datasetId: ds.id,
      type: "bar",
      title: "Revenue vs Cost by Region",
      category: "region",
      measures: ["revenue", "cost"],
      orientation: "horizontal",
      stacking: "normal",
      presentation: {
        variant: "gradient",
        sort: { by: "value", direction: "desc" },
        showLabels: true,
      },
    };
    const res = compileEChartsOption(ds, spec, DEFAULT_LIGHT_THEME_TOKENS);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.status).toBe("ready");
    expect(res.series).toHaveLength(2);
    expect(res.sampling.active).toBe(false);
    expect(res.plottedPoints).toBe(6);

    const yAxis = res.option.yAxis as {
      type: string;
      data: string[];
      inverse: boolean;
      axisLabel?: { alignMinLabel?: string; alignMaxLabel?: string };
    };
    const xAxis = res.option.xAxis as { type: string };
    expect(yAxis.type).toBe("category");
    expect(yAxis.inverse).toBe(true);
    expect(yAxis.data).toEqual(["West", "North", "South"]);
    expect(yAxis.axisLabel?.alignMinLabel).toBeUndefined();
    expect(yAxis.axisLabel?.alignMaxLabel).toBeUndefined();
    expect(xAxis.type).toBe("value");

    const series = res.option.series as { stack?: string; itemStyle?: { color?: unknown } }[];
    expect(series[0]?.stack).toBe("total");
    expect(series[1]?.stack).toBe("total");
    expect(series[0]?.itemStyle?.color).toMatchObject({ type: "linear" });

    // Verify other bar variants compile cleanly
    for (const variant of ["default", "dotted", "hatched", "glow"] as const) {
      const vRes = compileEChartsOption(ds, {
        ...spec,
        orientation: "vertical",
        stacking: "none",
        presentation: { variant },
      });
      expect(vRes.ok).toBe(true);
    }
  });

  it("compiles series-grouped bar charts and truncates >30 categories honestly", () => {
    const groupedRows: ChartDataset["rows"] = [
      { region: "North", segment: "Enterprise", revenue: 120000, cost: 70000 },
      { region: "North", segment: "SMB", revenue: 50000, cost: 25000 },
      { region: "South", segment: "Enterprise", revenue: 95000, cost: 52000 },
      { region: "South", segment: "SMB", revenue: 42000, cost: 20000 },
    ];
    const groupedDs = makeBarDataset(groupedRows);
    const groupedRes = compileEChartsOption(groupedDs, {
      schemaVersion: "1",
      id: "bar-series",
      datasetId: groupedDs.id,
      type: "bar",
      title: "Revenue by Region and Segment",
      category: "region",
      measures: ["revenue"],
      series: "segment",
      orientation: "vertical",
      stacking: "none",
    });
    expect(groupedRes.ok).toBe(true);
    if (!groupedRes.ok) return;
    expect(groupedRes.series.map((s) => s.label)).toEqual(["Enterprise", "SMB"]);
    expect(groupedRes.resolveSelection({ seriesIndex: 1, dataIndex: 0 })).toEqual({
      fieldId: "region",
      value: "North",
      seriesFieldId: "segment",
      seriesValue: "SMB",
    });

    // >30 categories truncation
    const manyRows: ChartDataset["rows"] = Array.from({ length: 42 }, (_, i) => ({
      region: `Region-${String(i + 1).padStart(2, "0")}`,
      segment: "All",
      revenue: (42 - i) * 1000,
      cost: 500,
    }));
    const manyDs = makeBarDataset(manyRows);
    const truncRes = compileEChartsOption(manyDs, {
      schemaVersion: "1",
      id: "bar-trunc",
      datasetId: manyDs.id,
      type: "bar",
      title: "All Regions",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(truncRes.ok).toBe(true);
    if (!truncRes.ok) return;
    expect(truncRes.truncation).toEqual({ shown: 30, total: 42 });
    const xAxis = truncRes.option.xAxis as { data: string[] };
    expect(xAxis.data).toHaveLength(30);
    expect(truncRes.warnings.some((w) => w.code === "too-many-categories")).toBe(true);
  });

  it("compiles line and area charts with connectNulls: false, variants, dataZoom, and brush", () => {
    const ds = makeTimeSeriesDataset(12);
    ds.rows[5]!.metric = null;

    const lineSpec: ChartSpec = {
      schemaVersion: "1",
      id: "line-1",
      datasetId: ds.id,
      type: "line",
      title: "Latency Over Time",
      x: "ts",
      measures: ["metric", "baseline"],
      connectNulls: false,
      presentation: { variant: "dashed" },
    };
    const lineRes = compileEChartsOption(ds, lineSpec, DEFAULT_DARK_THEME_TOKENS, {
      dataZoom: true,
      brush: true,
    });
    expect(lineRes.ok).toBe(true);
    if (!lineRes.ok) return;

    const lineSeries = lineRes.option.series as {
      type: string;
      connectNulls: boolean;
      lineStyle: { type: string };
      data: (number | null)[];
    }[];
    expect(lineSeries).toHaveLength(2);
    expect(lineSeries[0]?.connectNulls).toBe(false);
    expect(lineSeries[0]?.lineStyle.type).toBe("dashed");
    expect(lineSeries[0]?.data[5]).toBeNull();
    expect(Array.isArray(lineRes.option.dataZoom)).toBe(true);
    expect(lineRes.option.brush).toBeDefined();

    // Prevent clipped edge labels on temporal / vertical category axes
    const lineGrid = lineRes.option.grid as { right?: number };
    const lineXAxis = lineRes.option.xAxis as {
      axisLabel?: { alignMinLabel?: string; alignMaxLabel?: string };
    };
    expect(lineGrid.right).toBe(24);
    expect(lineXAxis.axisLabel?.alignMinLabel).toBe("left");
    expect(lineXAxis.axisLabel?.alignMaxLabel).toBe("right");

    // Area variants
    for (const variant of ["default", "gradient", "dotted", "hatched", "dashed", "glow"] as const) {
      const areaRes = compileEChartsOption(ds, {
        ...lineSpec,
        id: `area-${variant}`,
        type: "area",
        presentation: { variant },
      });
      expect(areaRes.ok).toBe(true);
      if (!areaRes.ok) continue;
      const areaSeries = areaRes.option.series as { areaStyle?: unknown }[];
      expect(areaSeries[0]?.areaStyle).toBeDefined();
    }
  });

  it("compiles donut charts with 54%-78% radius, sorted slices, percentages, and gradient variant", () => {
    const ds = makeBarDataset([
      { region: "South", segment: "All", revenue: 250, cost: 100 },
      { region: "West", segment: "All", revenue: 500, cost: 200 },
      { region: "North", segment: "All", revenue: 250, cost: 100 },
    ]);
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "donut-1",
      datasetId: ds.id,
      type: "donut",
      title: "Revenue Share",
      category: "region",
      value: "revenue",
      presentation: { variant: "gradient" },
    };
    const res = compileEChartsOption(ds, spec);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const pie = (
      res.option.series as {
        type: string;
        radius: string[];
        data: { name: string; value: number; itemStyle: { color: unknown } }[];
      }[]
    )[0]!;
    expect(pie.type).toBe("pie");
    expect(pie.radius).toEqual(["54%", "78%"]);
    expect(pie.data.map((d) => d.name)).toEqual(["West", "North", "South"]);
    expect(pie.data[0]?.itemStyle.color).toMatchObject({ type: "linear" });

    const html = invokeTooltipFormatter(res.option as Record<string, unknown>, {
      dataIndex: 0,
      name: "West",
      value: 500,
      percent: 50,
    });
    expect(html).toContain("West");
    expect(html).toContain("$500");
    expect(html).toContain("50.0%");

    expect(res.resolveSelection({ dataIndex: 0 })).toEqual({ fieldId: "region", value: "West" });
  });

  it("compiles single and color-grouped scatter charts with escaped label tooltips", () => {
    const ds = makeScatterDataset(15, true);
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "scatter-1",
      datasetId: ds.id,
      type: "scatter",
      title: "ROI vs Spend",
      x: "spend",
      y: "roi",
      color: "tier",
      label: "account",
      presentation: { variant: "glow" },
    };
    const res = compileEChartsOption(ds, spec, DEFAULT_LIGHT_THEME_TOKENS, {
      dataZoom: true,
      brush: true,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.series.map((s) => s.label)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(res.plottedPoints).toBe(15);
    expect(res.option.dataZoom).toBeDefined();
    expect(res.option.brush).toBeDefined();

    const html = invokeTooltipFormatter(res.option as Record<string, unknown>, {
      seriesIndex: 0,
      dataIndex: 0,
      value: [0, 0],
    });
    expect(html).toContain("Account-0");
    expect(html).toContain("Alpha");
    expect(html).toContain("$0");

    expect(res.resolveSelection({ seriesIndex: 1, dataIndex: 0 })).toEqual({
      fieldId: "account",
      value: "Account-1",
      seriesFieldId: "tier",
      seriesValue: "Beta",
    });

    // Single-group scatter without label returns null on selection
    const singleDs = makeScatterDataset(6, false);
    const singleRes = compileEChartsOption(singleDs, {
      schemaVersion: "1",
      id: "scatter-single",
      datasetId: singleDs.id,
      type: "scatter",
      title: "Spend vs ROI",
      x: "spend",
      y: "roi",
    });
    expect(singleRes.ok).toBe(true);
    if (!singleRes.ok) return;
    expect(singleRes.series).toHaveLength(1);
    expect(singleRes.resolveSelection({ seriesIndex: 0, dataIndex: 0 })).toBeNull();
  });

  it("compiles single-value KPI cards and trend sparkline KPIs", () => {
    const singleDs = makeBarDataset([
      { region: "All", segment: "All", revenue: 1425000, cost: 500000 },
    ]);
    const singleRes = compileEChartsOption(singleDs, {
      schemaVersion: "1",
      id: "kpi-1",
      datasetId: singleDs.id,
      type: "kpi",
      title: "Total Revenue",
      value: "revenue",
      presentation: { variant: "gradient" },
    });
    expect(singleRes.ok).toBe(true);
    if (!singleRes.ok) return;
    expect(singleRes.kpi).toEqual({
      label: "Revenue",
      text: "$1,425,000",
      raw: 1425000,
    });
    expect(singleRes.option.title).toBeDefined();
    expect(singleRes.option.graphic).toBeDefined();

    // Trend KPI
    const trendDs: ChartDataset = {
      schemaVersion: "1",
      id: "ds-kpi-trend",
      grain: "aggregated",
      warnings: [],
      source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
      completeness: { status: "complete", returnedRows: 3 },
      fields: [
        {
          id: "day",
          label: "Day",
          type: "date",
          role: "dimension",
          nullable: false,
          timeGrain: "day",
        },
        {
          id: "mrr",
          label: "MRR",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { day: "2026-10-02", mrr: 92000 },
        { day: "2026-10-01", mrr: 88000 },
        { day: "2026-10-03", mrr: 96500 },
      ],
    };
    const trendRes = compileEChartsOption(trendDs, {
      schemaVersion: "1",
      id: "kpi-trend",
      datasetId: trendDs.id,
      type: "kpi",
      title: "MRR Trend",
      value: "mrr",
      trend: { x: "day", value: "mrr" },
    });
    expect(trendRes.ok).toBe(true);
    if (!trendRes.ok) return;
    expect(trendRes.kpi?.text).toBe("$96,500");
    expect(trendRes.kpi?.raw).toBe(96500);
    expect(trendRes.kpi?.qualifier).toContain("Latest");
    expect((trendRes.option.series as { type: string; data: number[] }[])[0]?.data).toEqual([
      88000, 92000, 96500,
    ]);
    expect(trendRes.resolveSelection({ dataIndex: 2 })).toEqual({
      fieldId: "day",
      value: "2026-10-03",
    });
  });

  it("handles table specs and empty datasets safely", () => {
    const ds = makeBarDataset();
    const tableRes = compileEChartsOption(ds, {
      schemaVersion: "1",
      id: "tbl-1",
      datasetId: ds.id,
      type: "table",
      title: "Raw Sales Table",
      columns: ["region", "revenue"],
    });
    expect(tableRes.ok).toBe(true);
    if (!tableRes.ok) return;
    expect(tableRes.status).toBe("ready");
    expect(tableRes.plottedPoints).toBe(0);
    expect(tableRes.option.title).toBeDefined();

    const emptyDs = makeBarDataset([]);
    const emptyRes = compileEChartsOption(emptyDs, {
      schemaVersion: "1",
      id: "bar-empty",
      datasetId: emptyDs.id,
      type: "bar",
      title: "Empty Bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(emptyRes.ok).toBe(true);
    if (!emptyRes.ok) return;
    expect(emptyRes.status).toBe("empty");
    expect(emptyRes.plottedPoints).toBe(0);
    expect(emptyRes.resolveSelection({ dataIndex: 0 })).toBeNull();
  });
});

describe("high-density 50,000-point mode, performance, and sampling disclosure", () => {
  // Regression guard against accidental O(n^2) blowups, sized for 12-package parallel
  // `turbo run test` runs on 2-vCPU CI runners where 50k compilation can be CPU-starved.
  const COMPILE_50K_BUDGET_MS = process.env.CI ? 2500 : 1000;

  beforeAll(() => {
    // Warm up V8 JIT and Intl formatters across line, area, and scatter paths before
    // timing 50,000-point compilation so cold-start overhead does not skew the first run.
    const warmTs = makeTimeSeriesDataset(100);
    compileEChartsOption(
      warmTs,
      {
        schemaVersion: "1",
        id: "warm-line",
        datasetId: warmTs.id,
        type: "line",
        title: "Warmup Line",
        x: "ts",
        measures: ["metric"],
        connectNulls: false,
      },
      DEFAULT_LIGHT_THEME_TOKENS,
      { dataZoom: true },
    );
    compileEChartsOption(
      warmTs,
      {
        schemaVersion: "1",
        id: "warm-area",
        datasetId: warmTs.id,
        type: "area",
        title: "Warmup Area",
        x: "ts",
        measures: ["metric"],
        connectNulls: false,
        presentation: { variant: "gradient" },
      },
      DEFAULT_LIGHT_THEME_TOKENS,
      { sampling: "none" },
    );
    const warmScatter = makeScatterDataset(100, true);
    compileEChartsOption(warmScatter, {
      schemaVersion: "1",
      id: "warm-scatter",
      datasetId: warmScatter.id,
      type: "scatter",
      title: "Warmup Scatter",
      x: "spend",
      y: "roi",
      color: "tier",
      label: "account",
    });
  });

  it(`compiles a 50,000-point line chart in < ${COMPILE_50K_BUDGET_MS} ms with honest LTTB disclosure and preserved lints`, () => {
    const ds = makeTimeSeriesDataset(50_000, "partial");
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "line-50k",
      datasetId: ds.id,
      type: "line",
      title: "50k Telemetry Series",
      x: "ts",
      measures: ["metric"],
      connectNulls: false,
    };

    const start = performance.now();
    const res = compileEChartsOption(ds, spec, DEFAULT_LIGHT_THEME_TOKENS, {
      dataZoom: true,
    });
    const elapsedMs = performance.now() - start;

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(elapsedMs).toBeLessThan(COMPILE_50K_BUDGET_MS);
    expect(res.plottedPoints).toBe(50_000);
    expect(res.sampling).toMatchObject({
      active: true,
      downsampled: true,
      strategy: "lttb",
      plottedPoints: 50_000,
      totalRows: 50_000,
    });
    expect(res.sampling.message.toLowerCase()).toContain("lttb");
    expect(res.sampling.message.toLowerCase()).toContain("table");
    // Preserves design lint warnings from lintChart even in high-density unlock
    expect(res.warnings.some((w) => w.code === "lint/partial-data")).toBe(true);

    const series = (
      res.option.series as { large?: boolean; sampling?: string; showSymbol?: boolean }[]
    )[0]!;
    expect(series.large).toBe(true);
    expect(series.sampling).toBe("lttb");
    expect(series.showSymbol).toBe(false);
    expect(res.option.animation).toBe(false);
  });

  it(`compiles a 50,000-point area chart in < ${COMPILE_50K_BUDGET_MS} ms and respects sampling: 'none'`, () => {
    const ds = makeTimeSeriesDataset(50_000);
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "area-50k",
      datasetId: ds.id,
      type: "area",
      title: "50k Area Series",
      x: "ts",
      measures: ["metric"],
      connectNulls: false,
      presentation: { variant: "gradient" },
    };

    const start = performance.now();
    const res = compileEChartsOption(ds, spec, DEFAULT_LIGHT_THEME_TOKENS, {
      sampling: "none",
    });
    const elapsedMs = performance.now() - start;

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(elapsedMs).toBeLessThan(COMPILE_50K_BUDGET_MS);
    expect(res.sampling).toEqual({
      active: false,
      downsampled: false,
      strategy: "none",
      plottedPoints: 50_000,
      totalRows: 50_000,
      message: "",
    });
    const series = (res.option.series as { sampling?: string }[])[0]!;
    expect(series.sampling).toBeUndefined();
  });

  it(`compiles a 50,000-point scatter chart in < ${COMPILE_50K_BUDGET_MS} ms with large-canvas disclosure (no LTTB)`, () => {
    const ds = makeScatterDataset(50_000, true);
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "scatter-50k",
      datasetId: ds.id,
      type: "scatter",
      title: "50k Account Scatter",
      x: "spend",
      y: "roi",
      color: "tier",
      label: "account",
    };

    const start = performance.now();
    const res = compileEChartsOption(ds, spec);
    const elapsedMs = performance.now() - start;

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(elapsedMs).toBeLessThan(COMPILE_50K_BUDGET_MS);
    expect(res.plottedPoints).toBe(50_000);
    expect(res.sampling).toMatchObject({
      active: true,
      downsampled: false,
      strategy: "large-canvas",
      plottedPoints: 50_000,
      totalRows: 50_000,
    });

    const firstSeries = (
      res.option.series as {
        large?: boolean;
        largeThreshold?: number;
        progressive?: number;
        sampling?: string;
      }[]
    )[0]!;
    expect(firstSeries.large).toBe(true);
    expect(firstSeries.largeThreshold).toBe(2000);
    expect(firstSeries.progressive).toBe(4000);
    expect(firstSeries.sampling).toBeUndefined();
    expect(res.option.animation).toBe(false);
  });

  it("enforces strict 5,000-point limit and disables large/sampling when highDensityMode is false", () => {
    const dsOver = makeTimeSeriesDataset(5_001);
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "line-strict",
      datasetId: dsOver.id,
      type: "line",
      title: "Strict Limit Line",
      x: "ts",
      measures: ["metric"],
      connectNulls: false,
    };

    const rejected = compileEChartsOption(dsOver, spec, undefined, { highDensityMode: false });
    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.status).toBe("invalid");
    expect(rejected.issues.some((i) => i.code === "too-many-points")).toBe(true);

    // Within 5,000 points with highDensityMode: false -> never enables large or sampling
    const dsWithin = makeTimeSeriesDataset(1_200);
    const accepted = compileEChartsOption(
      dsWithin,
      { ...spec, datasetId: dsWithin.id },
      undefined,
      { highDensityMode: false, highDensityThreshold: 100 },
    );
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const s0 = (accepted.option.series as { large?: boolean; sampling?: string }[])[0]!;
    expect(s0.large).toBeUndefined();
    expect(s0.sampling).toBeUndefined();
    expect(accepted.sampling.active).toBe(false);

    // Respects maxPlottedPoints cap in high-density mode
    const overMax = compileEChartsOption(dsOver, spec, undefined, {
      highDensityMode: true,
      maxPlottedPoints: 5_000,
    });
    expect(overMax.ok).toBe(false);
    if (overMax.ok) return;
    expect(overMax.issues[0]?.code).toBe("too-many-points");
  });
});

describe("XSS escaping and validation rejection", () => {
  it("escapes hostile payloads in bar, line, donut, and scatter tooltip formatters", () => {
    const xssPayload = `<script>alert(1)</script><img src=x onerror=alert(1)> "quote" & 'single'`;
    const ds = makeBarDataset([
      { region: xssPayload, segment: `<b onmouseover="x">S</b>`, revenue: 1234, cost: 500 },
    ]);

    const barRes = compileEChartsOption(ds, {
      schemaVersion: "1",
      id: "bar-xss",
      datasetId: ds.id,
      type: "bar",
      title: "Safe Title",
      category: "region",
      measures: ["revenue"],
      series: "segment",
      orientation: "vertical",
      stacking: "none",
    });
    expect(barRes.ok).toBe(true);
    if (barRes.ok) {
      const html = invokeTooltipFormatter(barRes.option as Record<string, unknown>, [
        { seriesIndex: 0, dataIndex: 0, value: 1234 },
      ]);
      expect(html).not.toContain("<script");
      expect(html).not.toContain("<img");
      expect(html).not.toContain("<b ");
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    }

    const donutRes = compileEChartsOption(ds, {
      schemaVersion: "1",
      id: "donut-xss",
      datasetId: ds.id,
      type: "donut",
      title: "Safe Donut",
      category: "region",
      value: "revenue",
    });
    expect(donutRes.ok).toBe(true);
    if (donutRes.ok) {
      const html = invokeTooltipFormatter(donutRes.option as Record<string, unknown>, {
        dataIndex: 0,
        name: xssPayload,
        value: 1234,
        percent: 100,
      });
      expect(html).not.toContain("<script");
      expect(html).not.toContain("<img");
      expect(html).toContain("&lt;script&gt;");
    }

    const scatterDs = makeScatterDataset(1, true);
    scatterDs.rows[0]!.account = xssPayload;
    scatterDs.rows[0]!.tier = `<script>bad()</script>`;
    const scatterRes = compileEChartsOption(scatterDs, {
      schemaVersion: "1",
      id: "scatter-xss",
      datasetId: scatterDs.id,
      type: "scatter",
      title: "Safe Scatter",
      x: "spend",
      y: "roi",
      color: "tier",
      label: "account",
    });
    expect(scatterRes.ok).toBe(true);
    if (scatterRes.ok) {
      const html = invokeTooltipFormatter(scatterRes.option as Record<string, unknown>, {
        seriesIndex: 0,
        dataIndex: 0,
        value: [10, 20],
      });
      expect(html).not.toContain("<script");
      expect(html).not.toContain("<img");
      expect(html).toContain("&lt;script&gt;bad()&lt;/script&gt;");
    }
  });

  it("rejects invalid specs (unknown field, dataset mismatch, bad variant, unsafe title, incomplete donut)", () => {
    const ds = makeBarDataset();

    const unknownField = compileEChartsOption(ds, {
      schemaVersion: "1",
      id: "bad-1",
      datasetId: ds.id,
      type: "bar",
      title: "Bad Field",
      category: "missing_col",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(unknownField.ok).toBe(false);
    if (!unknownField.ok) {
      expect(unknownField.issues.some((i) => i.code === "unknown-field")).toBe(true);
    }

    const mismatch = compileEChartsOption(ds, {
      schemaVersion: "1",
      id: "bad-2",
      datasetId: "wrong-dataset",
      type: "bar",
      title: "Wrong Dataset",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.issues.some((i) => i.code === "dataset-mismatch")).toBe(true);
    }

    const badVariant = compileEChartsOption(ds, {
      schemaVersion: "1",
      id: "bad-3",
      datasetId: ds.id,
      type: "bar",
      title: "Bad Variant",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
      presentation: { variant: "dashed" },
    });
    expect(badVariant.ok).toBe(false);
    if (!badVariant.ok) {
      expect(badVariant.issues.some((i) => i.code === "unsupported-variant")).toBe(true);
    }

    const unsafeTitle = compileEChartsOption(ds, {
      schemaVersion: "1",
      id: "bad-4",
      datasetId: ds.id,
      type: "bar",
      title: "<script>alert(1)</script>",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(unsafeTitle.ok).toBe(false);

    const partialDs: ChartDataset = {
      ...ds,
      completeness: { status: "partial", reason: "limit", returnedRows: ds.rows.length },
    };
    const badDonut = compileEChartsOption(partialDs, {
      schemaVersion: "1",
      id: "bad-5",
      datasetId: partialDs.id,
      type: "donut",
      title: "Incomplete Donut",
      category: "region",
      value: "revenue",
    });
    expect(badDonut.ok).toBe(false);
    if (!badDonut.ok) {
      expect(badDonut.issues.some((i) => i.code === "donut-incomplete")).toBe(true);
    }
  });
});

describe("selection normalization", () => {
  it("resolves normalized ChartSelection for line charts and ignores out-of-range indices", () => {
    const ds = makeTimeSeriesDataset(5);
    const res = compileEChartsOption(ds, {
      schemaVersion: "1",
      id: "line-sel",
      datasetId: ds.id,
      type: "line",
      title: "Latency",
      x: "ts",
      measures: ["metric"],
      connectNulls: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.resolveSelection({ seriesIndex: 0, dataIndex: 2 })).toEqual({
      fieldId: "ts",
      value: ds.rows[2]!.ts,
    });
    expect(res.resolveSelection({ seriesIndex: 0, dataIndex: 999 })).toBeNull();
    expect(res.resolveSelection({})).toBeNull();
  });
});

describe("modular ECharts import hygiene", () => {
  function collectSourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...collectSourceFiles(full));
      } else if (entry.isFile() && /\.(ts|tsx|mts|cts)$/.test(entry.name)) {
        out.push(full);
      }
    }
    return out;
  }

  it("never imports from the full 'echarts' barrel in packages/echarts/src", () => {
    const srcDir = resolve(import.meta.dirname, "../src");
    const files = collectSourceFiles(srcDir);
    expect(files.length).toBeGreaterThan(0);

    const barrelImportRe = /\bfrom\s+["']echarts["']|import\(\s*["']echarts["']\s*\)/;
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      expect(content, `Forbidden barrel import in ${file}`).not.toMatch(barrelImportRe);
    }
  });
});
