// @vitest-environment node
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import { renderChartToSvg } from "../src/ssr.js";
import { DEFAULT_DARK_THEME_TOKENS, DEFAULT_LIGHT_THEME_TOKENS } from "../src/theme-defaults.js";

function makeBarDataset(): ChartDataset {
  return {
    schemaVersion: "1",
    id: "ssr-bar",
    grain: "aggregated",
    warnings: [],
    source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
    completeness: { status: "complete", returnedRows: 3 },
    fields: [
      { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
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
    ],
    rows: [
      { region: "North", revenue: 120000 },
      { region: "South", revenue: 95000 },
      { region: "West", revenue: 165000 },
    ],
  };
}

function makeTimeSeriesDataset(): ChartDataset {
  return {
    schemaVersion: "1",
    id: "ssr-ts",
    grain: "aggregated",
    warnings: [],
    source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
    completeness: { status: "complete", returnedRows: 4 },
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
      { day: "2026-10-01", mrr: 82000 },
      { day: "2026-10-02", mrr: 86500 },
      { day: "2026-10-03", mrr: 91000 },
      { day: "2026-10-04", mrr: 94250 },
    ],
  };
}

function makeScatterDataset(): ChartDataset {
  return {
    schemaVersion: "1",
    id: "ssr-scatter",
    grain: "raw",
    warnings: [],
    source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
    completeness: { status: "complete", returnedRows: 3 },
    fields: [
      { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
      { id: "tier", label: "Tier", type: "string", role: "dimension", nullable: false },
      {
        id: "spend",
        label: "Spend",
        type: "number",
        role: "measure",
        nullable: false,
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
    rows: [
      { account: "Acme", tier: "Enterprise", spend: 1200, roi: 4.5 },
      { account: "Globex", tier: "SMB", spend: 450, roi: 3.1 },
      { account: "Initech", tier: "Enterprise", spend: 980, roi: 3.9 },
    ],
  };
}

function assertValidSvg(svg: string): void {
  const trimmed = svg.trim();
  expect(trimmed).toContain("<svg");
  expect(trimmed.endsWith("</svg>")).toBe(true);
  expect(trimmed).not.toMatch(/\b(?:NaN|Infinity)\b/);
  expect(trimmed.toLowerCase()).not.toContain("<script");
}

describe("renderChartToSvg — DOM-free Node SSR SVG engine", () => {
  it("runs in pure Node without window or document", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
  });

  it("renders valid SVG across bar, line, area, donut, scatter, kpi (trend & single), table, and empty", () => {
    const barDs = makeBarDataset();
    const tsDs = makeTimeSeriesDataset();
    const scatterDs = makeScatterDataset();

    const cases: { name: string; dataset: ChartDataset; spec: ChartSpec }[] = [
      {
        name: "bar",
        dataset: barDs,
        spec: {
          schemaVersion: "1",
          id: "svg-bar",
          datasetId: barDs.id,
          type: "bar",
          title: "Revenue by Region",
          category: "region",
          measures: ["revenue"],
          orientation: "vertical",
          stacking: "none",
          presentation: { variant: "gradient" },
        },
      },
      {
        name: "line",
        dataset: tsDs,
        spec: {
          schemaVersion: "1",
          id: "svg-line",
          datasetId: tsDs.id,
          type: "line",
          title: "MRR Line",
          x: "day",
          measures: ["mrr"],
          connectNulls: false,
        },
      },
      {
        name: "area",
        dataset: tsDs,
        spec: {
          schemaVersion: "1",
          id: "svg-area",
          datasetId: tsDs.id,
          type: "area",
          title: "MRR Area",
          x: "day",
          measures: ["mrr"],
          connectNulls: false,
          presentation: { variant: "gradient" },
        },
      },
      {
        name: "donut",
        dataset: barDs,
        spec: {
          schemaVersion: "1",
          id: "svg-donut",
          datasetId: barDs.id,
          type: "donut",
          title: "Revenue Share",
          category: "region",
          value: "revenue",
          presentation: { variant: "gradient" },
        },
      },
      {
        name: "scatter",
        dataset: scatterDs,
        spec: {
          schemaVersion: "1",
          id: "svg-scatter",
          datasetId: scatterDs.id,
          type: "scatter",
          title: "ROI vs Spend",
          x: "spend",
          y: "roi",
          color: "tier",
          label: "account",
        },
      },
      {
        name: "kpi-trend",
        dataset: tsDs,
        spec: {
          schemaVersion: "1",
          id: "svg-kpi-trend",
          datasetId: tsDs.id,
          type: "kpi",
          title: "MRR KPI",
          value: "mrr",
          trend: { x: "day", value: "mrr" },
          presentation: { variant: "gradient" },
        },
      },
      {
        name: "kpi-single",
        dataset: { ...barDs, rows: [barDs.rows[0]!] },
        spec: {
          schemaVersion: "1",
          id: "svg-kpi-single",
          datasetId: barDs.id,
          type: "kpi",
          title: "North Revenue",
          value: "revenue",
        },
      },
      {
        name: "table",
        dataset: barDs,
        spec: {
          schemaVersion: "1",
          id: "svg-table",
          datasetId: barDs.id,
          type: "table",
          title: "Sales Table",
          columns: ["region", "revenue"],
        },
      },
      {
        name: "empty",
        dataset: { ...barDs, rows: [] },
        spec: {
          schemaVersion: "1",
          id: "svg-empty",
          datasetId: barDs.id,
          type: "bar",
          title: "Empty Chart",
          category: "region",
          measures: ["revenue"],
          orientation: "vertical",
          stacking: "none",
        },
      },
    ];

    for (const tc of cases) {
      const res = renderChartToSvg(tc.dataset, tc.spec, { width: 640, height: 320 });
      expect(res.ok, `Expected SSR success for ${tc.name}`).toBe(true);
      if (!res.ok) continue;
      expect(res.width).toBe(640);
      expect(res.height).toBe(320);
      assertValidSvg(res.svg);
    }
  });

  it("renders distinct light and dark themed SVGs", () => {
    const ds = makeBarDataset();
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "svg-theme",
      datasetId: ds.id,
      type: "bar",
      title: "Theme Test",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    };

    const light = renderChartToSvg(ds, spec, { theme: "light" });
    const dark = renderChartToSvg(ds, spec, { theme: "dark" });

    expect(light.ok).toBe(true);
    expect(dark.ok).toBe(true);
    if (!light.ok || !dark.ok) return;

    assertValidSvg(light.svg);
    assertValidSvg(dark.svg);
    expect(light.svg).not.toBe(dark.svg);
    expect(light.svg).toContain(DEFAULT_LIGHT_THEME_TOKENS.chartColors[0]);
    expect(dark.svg).toContain(DEFAULT_DARK_THEME_TOKENS.chartColors[0]);

    const custom = renderChartToSvg(ds, spec, {
      theme: { dark: true, background: "#09090b", chartColors: ["#ff0055"] },
    });
    expect(custom.ok).toBe(true);
    if (custom.ok) {
      assertValidSvg(custom.svg);
      expect(custom.svg).toContain("#09090b");
      expect(custom.svg).toContain("#ff0055");
    }
  });

  it("never emits raw <script> tags even when data cells contain XSS payloads", () => {
    const hostileDs: ChartDataset = {
      ...makeBarDataset(),
      rows: [
        { region: `<script>alert(1)</script>`, revenue: 50000 },
        { region: `<img src=x onerror=alert(1)>`, revenue: 75000 },
      ],
    };
    const res = renderChartToSvg(hostileDs, {
      schemaVersion: "1",
      id: "svg-xss",
      datasetId: hostileDs.id,
      type: "bar",
      title: "Hostile Data",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    assertValidSvg(res.svg);
    expect(res.svg).not.toMatch(/<\s*script/i);
  });

  it("returns structured failure for invalid specs without throwing", () => {
    const ds = makeBarDataset();
    const res = renderChartToSvg(ds, {
      schemaVersion: "1",
      id: "svg-bad",
      datasetId: ds.id,
      type: "bar",
      title: "Invalid",
      category: "nonexistent",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.issues.some((i) => i.code === "unknown-field")).toBe(true);
  });
});
