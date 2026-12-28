import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildChartModel, buildMarkContextMenuEvent, useChartModel } from "../src/index.js";

const load = <T>(p: string) =>
  JSON.parse(readFileSync(resolve(__dirname, "../../../fixtures", p), "utf8")) as T;
const ds = () => load<ChartDataset>("datasets/revenue-by-region.json");
const spec = () => load<ChartSpec>("specs/revenue-by-region-bar.json");

describe("buildChartModel — bar-basic fixture", () => {
  it("produces three bars with exact values and USD formatting", () => {
    const m = buildChartModel(ds(), spec());
    expect(m.status).toBe("ready");
    expect(m.data.map((d) => [d.category, d.s0])).toEqual([
      ["East", 125000],
      ["West", 98000],
      ["Central", 112000],
    ]);
    expect(m.formatValue("s0", 125000)).toBe("$125,000");
    expect(m.formatAxis(125000)).toBe("$125K");
    expect(m.config).toEqual({ s0: { label: "Revenue", color: "var(--chart-1)" } });
    expect(m.table.rows.map((r) => r.cells[1]?.text)).toEqual(["$125,000", "$98,000", "$112,000"]);
    expect(m.description).toBe(
      "Bar chart of Revenue by Region. 3 categories. Highest: East ($125,000). Lowest: West ($98,000).",
    );
    expect(m.legend).toBe("hide");
  });

  it("localizes the partial row count for a table with selected columns", () => {
    const d = ds();
    d.completeness = { status: "partial", returnedRows: 3, totalRows: 1240 };
    const m = buildChartModel(
      d,
      {
        schemaVersion: "1",
        id: "regions",
        datasetId: d.id,
        title: "Regions",
        type: "table",
        columns: ["region"],
      },
      { locale: "de-DE" },
    );
    expect(m.status).toBe("ready");
    expect(m.table.columns).toHaveLength(1);
    expect(m.table.partialSummary).toBe("Partial: 3 of 1.240 rows");
  });

  it("discloses partial chart data without inferring a total", () => {
    const d = ds();
    d.completeness = { status: "partial", returnedRows: 3 };
    expect(buildChartModel(d, spec()).table.partialSummary).toBe("Partial: 3 rows");
  });

  it("formats the returned count independently of chart limits and pagination", () => {
    const d = ds();
    d.rows = Array.from({ length: 1234 }, (_, i) => ({ region: String(i), revenue: i }));
    d.completeness = { status: "partial", returnedRows: d.rows.length };
    const m = buildChartModel(d, spec(), { locale: "de-DE" });
    expect(m.table.partialSummary).toBe("Partial: 1.234 rows");
  });

  it("keeps the disclosure when an invalid chart falls back to one row", () => {
    const d = ds();
    d.rows = d.rows.slice(0, 1);
    d.completeness = { status: "partial", returnedRows: 1 };
    const m = buildChartModel(d, { ...spec(), measures: ["profit"] });
    expect(m.status).toBe("invalid");
    expect(m.table.partialSummary).toBe("Partial: 1 row");
  });

  it("leaves complete and unknown results without a partial summary", () => {
    const d = ds();
    expect(buildChartModel(d, spec()).table.partialSummary).toBeUndefined();
    d.completeness = { status: "unknown", returnedRows: 3 };
    expect(buildChartModel(d, spec()).table.partialSummary).toBeUndefined();
  });

  it("an invalid spec yields an invalid model with the table intact", () => {
    const m = buildChartModel(ds(), { ...spec(), measures: ["profit"] });
    expect(m.status).toBe("invalid");
    expect(m.issues[0]?.code).toBe("unknown-field");
    expect(m.table.rows).toHaveLength(3);
    expect(m.data).toEqual([]);
  });

  it("distinguishes no rows from invalid", () => {
    const empty = {
      ...ds(),
      rows: [],
      completeness: { status: "complete" as const, returnedRows: 0, totalRows: 0 },
    };
    expect(buildChartModel(empty, spec()).status).toBe("empty");
  });

  it("sorts by value for display without changing rows", () => {
    const d = ds();
    const m = buildChartModel(d, {
      ...spec(),
      presentation: { sort: { by: "value", direction: "desc" } },
    });
    expect(m.data.map((x) => x.category)).toEqual(["East", "Central", "West"]);
    expect(d.rows.map((r) => r.region)).toEqual(["East", "West", "Central"]);
  });

  it("palette changes swap color tokens only", () => {
    const m = buildChartModel(ds(), { ...spec(), presentation: { palette: "categorical" } });
    const base = buildChartModel(ds(), spec());
    expect(m.data).toEqual(base.data);
    expect(m.series[0]?.color).toBe("var(--chart-1)");
  });

  it("removes stale series when the mapping narrows", () => {
    const d: ChartDataset = {
      ...ds(),
      fields: [
        ...ds().fields,
        {
          id: "cost",
          label: "Cost",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
        },
      ],
      rows: ds().rows.map((r, i) => ({ ...r, cost: 1000 * (i + 1) })),
    };
    const two = buildChartModel(d, { ...spec(), measures: ["revenue", "cost"] });
    expect(two.series.map((s) => s.key)).toEqual(["s0", "s1"]);
    const one = buildChartModel(d, spec());
    expect(one.series.map((s) => s.key)).toEqual(["s0"]);
    expect(Object.keys(one.data[0]!)).not.toContain("s1");
  });

  it("emits normalized selections", () => {
    const m = buildChartModel(ds(), spec());
    expect(m.toSelection(m.data[1]!, "s0")).toEqual({ fieldId: "region", value: "West" });
  });

  it("uses safe series keys for hostile labels", () => {
    const d: ChartDataset = {
      ...ds(),
      fields: [
        ...ds().fields,
        { id: "ch", label: "Channel", type: "string", role: "dimension", nullable: false },
      ],
      rows: [
        { region: "East", revenue: 1, ch: "a.b[0]" },
        { region: "East", revenue: 2, ch: "<script>" },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
    };
    const m = buildChartModel(d, { ...spec(), series: "ch" });
    expect(m.series.map((s) => [s.key, s.label])).toEqual([
      ["s0", "<script>"],
      ["s1", "a.b[0]"],
    ]);
  });
});

describe("useChartModel", () => {
  it("memoizes on equal inputs", () => {
    const d = ds();
    const { result, rerender } = renderHook(({ s }) => useChartModel(d, s), {
      initialProps: { s: spec() },
    });
    const first = result.current;
    rerender({ s: spec() });
    expect(result.current).toBe(first);
    rerender({ s: { ...spec(), title: "Changed" } });
    expect(result.current).not.toBe(first);
  });
});

describe("scatter toSelection and buildMarkContextMenuEvent", () => {
  const scatterDataset: ChartDataset = {
    schemaVersion: "1",
    id: "synthetic-scatter-accounts",
    grain: "raw",
    fields: [
      { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
      { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
      { id: "orders", label: "Orders", type: "number", role: "measure", nullable: false },
      {
        id: "revenue",
        label: "Revenue",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "currency",
        currency: "USD",
      },
    ],
    rows: [
      { account: "Acme", region: "East", orders: 12, revenue: 4500 },
      { account: "Beacon", region: "West", orders: 8, revenue: 3200 },
    ],
    completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
    source: {
      provider: "fixture",
      resourceLabel: "Synthetic scatter accounts",
      retrievedAt: "2026-01-01T00:00:00Z",
    },
    warnings: [],
  };

  it("resolves scatter selections with spec.color even when spec.label is omitted", () => {
    const noLabelSpec: ChartSpec = {
      schemaVersion: "1",
      id: "sc-no-label",
      datasetId: scatterDataset.id,
      title: "Orders vs Revenue",
      type: "scatter",
      x: "orders",
      y: "revenue",
      color: "region",
    };
    const m = buildChartModel(scatterDataset, noLabelSpec);
    expect(m.status).toBe("ready");
    const eastPoint = m.data.find((d) => d.series === "s0")!;
    const westPoint = m.data.find((d) => d.series === "s1")!;

    expect(m.toSelection(eastPoint, "s0")).toEqual({ fieldId: "region", value: "East" });
    expect(m.toSelection(westPoint, "s1")).toEqual({ fieldId: "region", value: "West" });
    // Also resolves when seriesKey is omitted by falling back to datum.series
    expect(m.toSelection(westPoint)).toEqual({ fieldId: "region", value: "West" });

    const markEvent = buildMarkContextMenuEvent({
      model: m,
      dataset: scatterDataset,
      datum: eastPoint,
      index: 0,
      seriesKey: "s0",
      anchor: { x: 120, y: 80 },
      trigger: "contextmenu",
    });
    expect(markEvent).toMatchObject({
      selection: { fieldId: "region", value: "East" },
      displayLabel: "East",
      measureFieldId: "revenue",
      measureValue: 4500,
      formattedValue: "$4,500",
      anchor: { x: 120, y: 80 },
      trigger: "contextmenu",
    });
  });

  it("includes both label and color series context on scatter selections when spec.label is set", () => {
    const labeledSpec: ChartSpec = {
      schemaVersion: "1",
      id: "sc-labeled",
      datasetId: scatterDataset.id,
      title: "Orders vs Revenue",
      type: "scatter",
      x: "orders",
      y: "revenue",
      color: "region",
      label: "account",
    };
    const m = buildChartModel(scatterDataset, labeledSpec);
    const eastPoint = m.data.find((d) => d.raw === "Acme")!;
    expect(m.toSelection(eastPoint, "s0")).toEqual({
      fieldId: "account",
      value: "Acme",
      seriesFieldId: "region",
      seriesValue: "East",
    });

    // Without color or label, scatter selection stays null
    const bare = buildChartModel(scatterDataset, {
      schemaVersion: "1",
      id: "sc-bare",
      datasetId: scatterDataset.id,
      title: "Orders vs Revenue",
      type: "scatter",
      x: "orders",
      y: "revenue",
    });
    expect(bare.toSelection(bare.data[0]!, "s0")).toBeNull();
  });

  it("populates share ONLY for nonnegative additive measures on complete datasets (Rule 9)", () => {
    const completeDs = ds();
    const barModel = buildChartModel(completeDs, spec());
    const eastEvent = buildMarkContextMenuEvent({
      model: barModel,
      dataset: completeDs,
      datum: barModel.data[0]!,
      index: 0,
      seriesKey: "s0",
      anchor: { x: 10, y: 20 },
      trigger: "contextmenu",
    });
    // 125000 / (125000 + 98000 + 112000) = 37.313% -> "37.3%"
    expect(eastEvent?.share).toBe("37.3%");
    expect(eastEvent?.formattedValue).toBe("$125,000");

    // Partial dataset MUST NOT emit share
    const partialDs: ChartDataset = {
      ...ds(),
      completeness: { status: "partial", returnedRows: 3, totalRows: 10 },
    };
    const partialModel = buildChartModel(partialDs, spec());
    expect(
      buildMarkContextMenuEvent({
        model: partialModel,
        dataset: partialDs,
        datum: partialModel.data[0]!,
        index: 0,
        seriesKey: "s0",
        anchor: { x: 10, y: 20 },
        trigger: "contextmenu",
      })?.share,
    ).toBeUndefined();

    // Average measure MUST NOT emit share
    const avgDs: ChartDataset = {
      ...ds(),
      fields: ds().fields.map((f) => (f.id === "revenue" ? { ...f, aggregation: "avg" } : f)),
    };
    const avgModel = buildChartModel(avgDs, spec());
    expect(
      buildMarkContextMenuEvent({
        model: avgModel,
        dataset: avgDs,
        datum: avgModel.data[0]!,
        index: 0,
        seriesKey: "s0",
        anchor: { x: 10, y: 20 },
        trigger: "contextmenu",
      })?.share,
    ).toBeUndefined();

    // Percent measure MUST NOT emit share
    const pctDs: ChartDataset = {
      ...ds(),
      fields: [
        ds().fields[0]!,
        {
          id: "revenue",
          label: "Margin",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "fraction",
        },
      ],
      rows: [
        { region: "East", revenue: 0.42 },
        { region: "West", revenue: 0.35 },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
    };
    const pctModel = buildChartModel(pctDs, spec());
    expect(
      buildMarkContextMenuEvent({
        model: pctModel,
        dataset: pctDs,
        datum: pctModel.data[0]!,
        index: 0,
        seriesKey: "s0",
        anchor: { x: 10, y: 20 },
        trigger: "contextmenu",
      })?.share,
    ).toBeUndefined();
  });

  it("computes honest period-over-period change on ordered time-series points", () => {
    const lineDs: ChartDataset = {
      schemaVersion: "1",
      id: "synthetic-monthly",
      grain: "aggregated",
      fields: [
        {
          id: "month",
          label: "Month",
          type: "date",
          role: "dimension",
          nullable: false,
          timeGrain: "month",
        },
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
        { month: "2026-08-01", revenue: 100 },
        { month: "2026-09-01", revenue: 120 },
        { month: "2026-10-01", revenue: 108 },
      ],
      completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
      source: {
        provider: "fixture",
        resourceLabel: "Synthetic monthly revenue",
        retrievedAt: "2026-01-01T00:00:00Z",
      },
      warnings: [],
    };
    const lineSpec: ChartSpec = {
      schemaVersion: "1",
      id: "line-monthly",
      datasetId: lineDs.id,
      title: "Monthly Revenue",
      type: "line",
      x: "month",
      measures: ["revenue"],
    };
    const m = buildChartModel(lineDs, lineSpec);
    const first = buildMarkContextMenuEvent({
      model: m,
      dataset: lineDs,
      datum: m.data[0]!,
      index: 0,
      seriesKey: "s0",
      anchor: { x: 10, y: 10 },
      trigger: "contextmenu",
    });
    const second = buildMarkContextMenuEvent({
      model: m,
      dataset: lineDs,
      datum: m.data[1]!,
      index: 1,
      seriesKey: "s0",
      anchor: { x: 20, y: 10 },
      trigger: "contextmenu",
    });
    const third = buildMarkContextMenuEvent({
      model: m,
      dataset: lineDs,
      datum: m.data[2]!,
      index: 2,
      seriesKey: "s0",
      anchor: { x: 30, y: 10 },
      trigger: "contextmenu",
    });

    expect(first?.change).toBeUndefined();
    expect(second?.change).toBe(`+20.0% vs ${m.data[0]!.category}`);
    expect(third?.change).toBe(`-10.0% vs ${m.data[1]!.category}`);
    expect(second?.share).toBeUndefined();
  });
});
