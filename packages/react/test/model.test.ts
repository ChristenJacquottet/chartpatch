import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildChartModel, useChartModel } from "../src/index.js";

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
