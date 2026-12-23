import { describe, expect, it } from "vitest";
import { type Field, suggestCharts } from "../src/index.js";
import { dataset, revenueDataset } from "./helpers.js";

const monthly = () => {
  const fields: Field[] = [
    {
      id: "month",
      label: "Month",
      type: "date",
      role: "dimension",
      nullable: false,
      timeGrain: "month",
    },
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
  ];
  const rows = ["2026-01-01", "2026-02-01", "2026-03-01"].flatMap((month, i) =>
    ["East", "West"].map((region, j) => ({ month, region, revenue: 1000 * (i + 1) + j })),
  );
  return dataset({ fields, rows });
};

describe("suggestCharts (A03 metadata mapping)", () => {
  it("maps temporal + category + measure to a multi-series line with reasons", () => {
    const s = suggestCharts(monthly());
    expect(s[0]?.spec).toMatchObject({
      type: "line",
      x: "month",
      measures: ["revenue"],
      series: "region",
    });
    expect(s[0]?.reasons.join(" ")).toContain('"Month" orders the points in time');
    // A single line over Month would hide duplicate months per region, so it is refused, not summed.
    expect(s.map((x) => x.spec.type)).toEqual(["line", "table"]);
  });

  it("is deterministic", () => {
    expect(JSON.stringify(suggestCharts(monthly()))).toBe(JSON.stringify(suggestCharts(monthly())));
  });

  it("maps category + measure to bars, with a donut alternative", () => {
    const s = suggestCharts(revenueDataset(), { maxSuggestions: 10 });
    expect(s[0]?.spec.type).toBe("bar");
    expect(s.map((x) => x.spec.type)).toContain("donut");
    expect(s.at(-1)?.spec.type).toBe("table");
  });

  it("uses metadata, not names: a field named revenue with a dimension role is not a measure", () => {
    const fields: Field[] = [
      { id: "revenue", label: "Revenue", type: "number", role: "dimension", nullable: false },
      { id: "count", label: "Count", type: "number", role: "measure", nullable: false },
    ];
    const s = suggestCharts(
      dataset({
        fields,
        rows: [
          { revenue: 1, count: 2 },
          { revenue: 2, count: 3 },
        ],
      }),
    );
    expect(s[0]?.spec).toMatchObject({ type: "bar", category: "revenue", measures: ["count"] });
  });

  it("prefers a KPI for one row and one measure", () => {
    const fields: Field[] = [
      {
        id: "orders",
        label: "Orders",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "count",
      },
    ];
    expect(suggestCharts(dataset({ fields, rows: [{ orders: 42 }] }))[0]?.spec.type).toBe("kpi");
  });

  it("honors a preferred type and cites an upstream hint only as a tie-breaker", () => {
    expect(suggestCharts(revenueDataset(), { preferredType: "donut" })[0]?.spec.type).toBe("donut");
    const hinted = suggestCharts(revenueDataset(), {
      upstreamHint: { chartType: "donut", source: "The source" },
    });
    expect(hinted[0]?.spec.type).toBe("bar");
  });
});

describe("suggestCharts (A04 ambiguous mapping)", () => {
  it("falls back to a table and requires confirmation when roles are unknown", () => {
    const fields: Field[] = [
      { id: "c0", label: "A", type: "string", role: "unknown", nullable: false },
      { id: "c1", label: "B", type: "number", role: "unknown", nullable: false },
    ];
    const s = suggestCharts(
      dataset({
        fields,
        rows: [
          { c0: "x", c1: 1 },
          { c0: "y", c1: 2 },
        ],
      }),
    );
    expect(s[0]?.spec.type).toBe("table");
    expect(s[0]?.reasons[0]).toContain("ambiguous");
    expect(s.filter((x) => x.spec.type !== "table").every((x) => x.requiresConfirmation)).toBe(
      true,
    );
  });

  it("returns an empty-state table, never a zero chart, for no rows", () => {
    const s = suggestCharts({
      ...revenueDataset(),
      rows: [],
      completeness: { status: "complete", returnedRows: 0, totalRows: 0 },
    });
    expect(s).toHaveLength(1);
    expect(s[0]?.spec.type).toBe("table");
    expect(s[0]?.warnings[0]).toContain("not the same as a zero");
  });

  it("prefers a table when measures have different units", () => {
    const fields: Field[] = [
      { id: "r", label: "Region", type: "string", role: "dimension", nullable: false },
      {
        id: "usd",
        label: "Revenue",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "currency",
        currency: "USD",
      },
      {
        id: "pct",
        label: "Margin",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "percent",
        percentScale: "fraction",
      },
    ];
    const s = suggestCharts(dataset({ fields, rows: [{ r: "a", usd: 1, pct: 0.1 }] }));
    expect(s[0]?.spec.type).toBe("table");
  });
});

describe("edit history", () => {
  it("keeps at most 10 revisions and undo restores presentation only", async () => {
    const { ChartHistory } = await import("../src/index.js");
    const ds = revenueDataset();
    const spec = suggestCharts(ds)[0]!.spec;
    const h = new ChartHistory(spec);
    for (let i = 0; i < 12; i++) h.apply(ds, { op: "setTitle", value: `T${i}` });
    expect(h.size).toBe(10);
    expect(h.apply(ds, { op: "setVariant", value: "dashed" }).ok).toBe(false);
    expect(h.current.title).toBe("T11");
    expect(h.undo().title).toBe("T10");
  });
});
