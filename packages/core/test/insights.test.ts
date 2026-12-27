import { describe, expect, it } from "vitest";
import {
  type ChartDataset,
  ChartInsightsSchema,
  type ChartSpec,
  fromCubeResponse,
  fromMetabaseDataset,
  MODEL_INSIGHT_DESCRIPTORS,
  summarizeInsights,
} from "../src/index.js";
import { dataset, loadJson, revenueDataset, revenueSpec } from "./helpers.js";

const DESCRIPTOR_SET = new Set<string>(MODEL_INSIGHT_DESCRIPTORS);

function assertValidAndSorted(result: ReturnType<typeof summarizeInsights>) {
  const parsed = ChartInsightsSchema.safeParse(result);
  expect(parsed.success).toBe(true);
  const sorted = [...result.modelDescriptors].sort();
  expect(result.modelDescriptors).toEqual(sorted);
  expect(new Set(result.modelDescriptors).size).toBe(result.modelDescriptors.length);
  for (const tag of result.modelDescriptors) {
    expect(DESCRIPTOR_SET.has(tag)).toBe(true);
  }
}

function assertZeroCanaryLeak(
  result: ReturnType<typeof summarizeInsights>,
  canaries: readonly string[],
) {
  assertValidAndSorted(result);
  const serialized = JSON.stringify(result.modelDescriptors);
  for (const canary of canaries) {
    expect(serialized).not.toContain(canary);
  }
}

describe("summarizeInsights — planted-canary zero-row isolation", () => {
  const CANARY_NUMS = ["9876543", "8765432", "7654321", "6543210", "5432198", "4321987"];

  it("never leaks canary labels or numbers into modelDescriptors for bar", () => {
    const ds = dataset({
      id: "canary-bar",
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
        { region: "CANARY_SECRET_REGION_991", revenue: 9876543.21 },
        { region: "CANARY_SECRET_REGION_992", revenue: 1234567.89 },
        { region: "CANARY_SECRET_REGION_993", revenue: 4321987 },
      ],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-bar",
      datasetId: ds.id,
      title: "Canary bar",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    };

    const out = summarizeInsights(ds, spec);
    assertZeroCanaryLeak(out, [
      "CANARY_SECRET_REGION_991",
      "CANARY_SECRET_REGION_992",
      "CANARY_SECRET_REGION_993",
      "1234567",
      ...CANARY_NUMS,
    ]);
    // Browser-only uiInsights genuinely processed the rows.
    expect(JSON.stringify(out.uiInsights)).toContain("CANARY_SECRET_REGION_991");
    expect(JSON.stringify(out.uiInsights)).toContain("$9,876,543.21");
  });

  it("never leaks canary values for line, area, and kpi-trend", () => {
    const ds = dataset({
      id: "canary-temporal",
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
        { month: "2026-01-01", revenue: 4321987 },
        { month: "2026-02-01", revenue: 5432198 },
        { month: "2026-03-01", revenue: 7654321 },
        { month: "2026-04-01", revenue: 9876543.21 },
      ],
    });
    const specs: ChartSpec[] = [
      {
        schemaVersion: "1",
        id: "s-line",
        datasetId: ds.id,
        title: "Canary line",
        type: "line",
        x: "month",
        measures: ["revenue"],
      },
      {
        schemaVersion: "1",
        id: "s-area",
        datasetId: ds.id,
        title: "Canary area",
        type: "area",
        x: "month",
        measures: ["revenue"],
      },
      {
        schemaVersion: "1",
        id: "s-kpi",
        datasetId: ds.id,
        title: "Canary KPI",
        type: "kpi",
        value: "revenue",
        trend: { x: "month", value: "revenue" },
      },
    ];

    for (const spec of specs) {
      const out = summarizeInsights(ds, spec);
      assertZeroCanaryLeak(out, ["2026", "Jan", "Apr", ...CANARY_NUMS]);
      expect(out.modelDescriptors).toContain("trend-up");
      expect(JSON.stringify(out.uiInsights)).toContain("$9,876,543.21");
    }
  });

  it("never leaks canary values for donut, funnel, waterfall, heatmap, combo, scatter, and table", () => {
    const donutDs = dataset({
      id: "canary-donut",
      fields: [
        { id: "channel", label: "Channel", type: "string", role: "dimension", nullable: false },
        { id: "orders", label: "Orders", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { channel: "CANARY_CHANNEL_ALPHA", orders: 9876543 },
        { channel: "CANARY_CHANNEL_BETA", orders: 4321987 },
      ],
    });
    assertZeroCanaryLeak(
      summarizeInsights(donutDs, {
        schemaVersion: "1",
        id: "s-donut",
        datasetId: donutDs.id,
        title: "Canary donut",
        type: "donut",
        category: "channel",
        value: "orders",
      }),
      ["CANARY_CHANNEL_ALPHA", "CANARY_CHANNEL_BETA", ...CANARY_NUMS],
    );

    const funnelDs = dataset({
      id: "canary-funnel",
      fields: [
        { id: "stage", label: "Stage", type: "string", role: "dimension", nullable: false },
        { id: "users", label: "Users", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { stage: "CANARY_STAGE_VISIT", users: 9876543 },
        { stage: "CANARY_STAGE_SIGNUP", users: 5432198 },
        { stage: "CANARY_STAGE_PAID", users: 4321987 },
      ],
    });
    const funnelOut = summarizeInsights(funnelDs, {
      schemaVersion: "1",
      id: "s-funnel",
      datasetId: funnelDs.id,
      title: "Canary funnel",
      type: "funnel",
      stage: "stage",
      value: "users",
    });
    assertZeroCanaryLeak(funnelOut, [
      "CANARY_STAGE_VISIT",
      "CANARY_STAGE_SIGNUP",
      "CANARY_STAGE_PAID",
      ...CANARY_NUMS,
    ]);
    expect(funnelOut.modelDescriptors).toContain("has-conversion-dropoff");

    const waterfallDs = dataset({
      id: "canary-waterfall",
      fields: [
        { id: "step", label: "Step", type: "string", role: "dimension", nullable: false },
        { id: "role", label: "Role", type: "string", role: "dimension", nullable: false },
        {
          id: "amount",
          label: "Amount",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
        },
      ],
      rows: [
        { step: "CANARY_START_STEP", role: "start", amount: 9876543 },
        { step: "CANARY_GAIN_STEP", role: "delta", amount: 5432198 },
        { step: "CANARY_LOSS_STEP", role: "delta", amount: -4321987 },
        { step: "CANARY_END_STEP", role: "total", amount: 10986754 },
      ],
    });
    const wfOut = summarizeInsights(waterfallDs, {
      schemaVersion: "1",
      id: "s-wf",
      datasetId: waterfallDs.id,
      title: "Canary waterfall",
      type: "waterfall",
      category: "step",
      value: "amount",
      roleField: "role",
    });
    assertZeroCanaryLeak(wfOut, [
      "CANARY_START_STEP",
      "CANARY_GAIN_STEP",
      "CANARY_LOSS_STEP",
      "CANARY_END_STEP",
      "10986754",
      ...CANARY_NUMS,
    ]);
    expect(wfOut.modelDescriptors).toContain("has-net-positive-variance");
    expect(wfOut.modelDescriptors).toContain("has-negative-values");

    const heatmapDs = dataset({
      id: "canary-heatmap",
      fields: [
        { id: "day", label: "Day", type: "string", role: "dimension", nullable: false },
        { id: "hour", label: "Hour", type: "string", role: "dimension", nullable: false },
        { id: "events", label: "Events", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { day: "CANARY_DAY_MON", hour: "CANARY_HR_09", events: 9876543 },
        { day: "CANARY_DAY_TUE", hour: "CANARY_HR_10", events: 4321987 },
      ],
    });
    assertZeroCanaryLeak(
      summarizeInsights(heatmapDs, {
        schemaVersion: "1",
        id: "s-heat",
        datasetId: heatmapDs.id,
        title: "Canary heatmap",
        type: "heatmap",
        x: "day",
        y: "hour",
        value: "events",
      }),
      ["CANARY_DAY_MON", "CANARY_DAY_TUE", "CANARY_HR_09", "CANARY_HR_10", ...CANARY_NUMS],
    );

    const comboDs = dataset({
      id: "canary-combo",
      fields: [
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: false },
        { id: "cnt", label: "Orders", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { seg: "CANARY_SEG_ENT", rev: 9876543, cnt: 5432198 },
        { seg: "CANARY_SEG_SMB", rev: 4321987, cnt: 7654321 },
      ],
    });
    assertZeroCanaryLeak(
      summarizeInsights(comboDs, {
        schemaVersion: "1",
        id: "s-combo",
        datasetId: comboDs.id,
        title: "Canary combo",
        type: "combo",
        category: "seg",
        barMeasures: ["rev"],
        lineMeasures: ["cnt"],
      }),
      ["CANARY_SEG_ENT", "CANARY_SEG_SMB", ...CANARY_NUMS],
    );

    const scatterDs = dataset({
      id: "canary-scatter",
      fields: [
        { id: "acct", label: "Account", type: "string", role: "dimension", nullable: false },
        { id: "seats", label: "Seats", type: "number", role: "measure", nullable: false },
        { id: "arr", label: "ARR", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { acct: "CANARY_ACCT_X", seats: 5432198, arr: 9876543 },
        { acct: "CANARY_ACCT_Y", seats: 4321987, arr: 7654321 },
      ],
    });
    assertZeroCanaryLeak(
      summarizeInsights(scatterDs, {
        schemaVersion: "1",
        id: "s-scatter",
        datasetId: scatterDs.id,
        title: "Canary scatter",
        type: "scatter",
        x: "seats",
        y: "arr",
        label: "acct",
      }),
      ["CANARY_ACCT_X", "CANARY_ACCT_Y", ...CANARY_NUMS],
    );

    assertZeroCanaryLeak(
      summarizeInsights(donutDs, {
        schemaVersion: "1",
        id: "s-table",
        datasetId: donutDs.id,
        title: "Canary table",
        type: "table",
        columns: ["channel", "orders"],
      }),
      ["CANARY_CHANNEL_ALPHA", "CANARY_CHANNEL_BETA", ...CANARY_NUMS],
    );
  });
});

describe("summarizeInsights — empty datasets, completeness, and nulls", () => {
  it("emits empty-dataset descriptor and zero numeric takeaways for empty complete dataset", () => {
    const ds = dataset({
      id: "empty",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        { id: "revenue", label: "Revenue", type: "number", role: "measure", nullable: false },
      ],
      rows: [],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-empty",
      datasetId: "empty",
      title: "Empty",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    };

    const out = summarizeInsights(ds, spec);
    assertValidAndSorted(out);
    expect(out.modelDescriptors).toEqual(["empty-dataset"]);
    expect(out.uiInsights).toEqual([]);
  });

  it("discloses partial and unknown completeness and withholds share calculations", () => {
    const base = revenueDataset();
    const spec = revenueSpec();

    const partialDs: ChartDataset = {
      ...base,
      completeness: { status: "partial", returnedRows: 3, totalRows: 12, reason: "limit" },
    };
    const partialOut = summarizeInsights(partialDs, spec);
    assertValidAndSorted(partialOut);
    expect(partialOut.modelDescriptors).toContain("partial-completeness");
    expect(partialOut.modelDescriptors).not.toContain("has-complete-share");
    expect(partialOut.modelDescriptors).not.toContain("concentrated-top-share");
    const comp = partialOut.uiInsights.find((i) => i.kind === "completeness");
    expect(comp).toBeDefined();
    expect(comp?.severity).toBe("caution");
    expect(comp?.value).toBe("3 / 12");
    expect(comp?.detail).toContain("limit");
    expect(
      partialOut.uiInsights.some((i) => i.kind === "share" || i.kind === "concentration"),
    ).toBe(false);

    const unknownDs: ChartDataset = {
      ...base,
      completeness: { status: "unknown", returnedRows: 3 },
    };
    const unknownOut = summarizeInsights(unknownDs, spec);
    assertValidAndSorted(unknownOut);
    expect(unknownOut.modelDescriptors).toContain("unknown-completeness");
    expect(unknownOut.modelDescriptors).not.toContain("has-complete-share");
    expect(unknownOut.uiInsights.find((i) => i.kind === "completeness")?.severity).toBe("caution");
    expect(unknownOut.uiInsights.some((i) => i.kind === "share")).toBe(false);
  });

  it("discloses exact null counts without interpolating and withholds share on missing values", () => {
    const ds = dataset({
      id: "null-bar",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: true },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: true,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { region: "North", revenue: 120000 },
        { region: "South", revenue: null },
        { region: null, revenue: 80000 },
        { region: "West", revenue: 60000 },
      ],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-null-bar",
      datasetId: ds.id,
      title: "Null bar",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    };

    const out = summarizeInsights(ds, spec);
    assertValidAndSorted(out);
    expect(out.modelDescriptors).toContain("has-nulls");
    expect(out.modelDescriptors).not.toContain("has-complete-share");
    const nullInsight = out.uiInsights.find((i) => i.kind === "nulls");
    expect(nullInsight?.severity).toBe("caution");
    expect(nullInsight?.value).toBe("2 missing");
    expect(nullInsight?.detail).toContain("Region, Revenue");
    expect(out.uiInsights.find((i) => i.kind === "leader")?.value).toBe("$120,000");
    expect(out.uiInsights.find((i) => i.kind === "trailer")?.value).toBe("$60,000");
  });

  it("emits zero numeric takeaways when all measure values are null", () => {
    const ds = dataset({
      id: "all-nulls",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        { id: "revenue", label: "Revenue", type: "number", role: "measure", nullable: true },
      ],
      rows: [
        { region: "North", revenue: null },
        { region: "South", revenue: null },
      ],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-all-nulls",
      datasetId: ds.id,
      title: "All nulls",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    };
    const out = summarizeInsights(ds, spec);
    assertValidAndSorted(out);
    expect(out.modelDescriptors).toEqual(["has-nulls"]);
    expect(out.uiInsights).toHaveLength(1);
    expect(out.uiInsights[0]?.kind).toBe("nulls");
  });
});

describe("summarizeInsights — leader, trailer, share, and concentration rules", () => {
  it("computes exact leader, trailer, and share on the SPEC §7.3 revenue-by-region fixture", () => {
    const out = summarizeInsights(revenueDataset(), revenueSpec());
    assertValidAndSorted(out);
    expect(out.modelDescriptors).toEqual(["has-complete-share", "has-leader", "has-trailer"]);

    const leader = out.uiInsights.find((i) => i.kind === "leader");
    const trailer = out.uiInsights.find((i) => i.kind === "trailer");
    const share = out.uiInsights.find((i) => i.kind === "share");
    expect(leader?.value).toBe("$125,000");
    expect(leader?.detail).toContain("East");
    expect(trailer?.value).toBe("$98,000");
    expect(trailer?.detail).toContain("West");
    expect(share?.value).toBe("37.3%");
    expect(share?.detail).toContain("$335,000");
  });

  it("emits concentration insight when top share meets or exceeds concentrationThreshold", () => {
    const ds = dataset({
      id: "concentrated",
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
        { region: "North", revenue: 200000 },
        { region: "South", revenue: 50000 },
        { region: "West", revenue: 50000 },
      ],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-conc",
      datasetId: ds.id,
      title: "Concentrated",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    };

    const defaultOut = summarizeInsights(ds, spec);
    assertValidAndSorted(defaultOut);
    expect(defaultOut.modelDescriptors).toContain("has-complete-share");
    expect(defaultOut.modelDescriptors).toContain("concentrated-top-share");
    const conc = defaultOut.uiInsights.find((i) => i.kind === "concentration");
    expect(conc?.severity).toBe("caution");
    expect(conc?.value).toBe("66.7%");
    expect(conc?.detail).toContain("North");
    expect(conc?.detail).toContain("$300,000");

    // Raising the threshold above 66.7% switches back to regular share.
    const raisedOut = summarizeInsights(ds, spec, { concentrationThreshold: 0.7 });
    assertValidAndSorted(raisedOut);
    expect(raisedOut.modelDescriptors).toContain("has-complete-share");
    expect(raisedOut.modelDescriptors).not.toContain("concentrated-top-share");
    expect(raisedOut.uiInsights.some((i) => i.kind === "share")).toBe(true);
    expect(raisedOut.uiInsights.some((i) => i.kind === "concentration")).toBe(false);
  });

  it("forbids share computation for averages, percentages, and datasets with negatives", () => {
    const avgDs = dataset({
      id: "avg-bar",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        {
          id: "aov",
          label: "Average order value",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "avg",
        },
      ],
      rows: [
        { region: "North", aov: 200 },
        { region: "South", aov: 50 },
      ],
    });
    const avgOut = summarizeInsights(avgDs, {
      schemaVersion: "1",
      id: "s-avg",
      datasetId: avgDs.id,
      title: "AOV",
      type: "bar",
      category: "region",
      measures: ["aov"],
      orientation: "vertical",
      stacking: "none",
    });
    assertValidAndSorted(avgOut);
    expect(avgOut.modelDescriptors).not.toContain("has-complete-share");
    expect(avgOut.modelDescriptors).not.toContain("concentrated-top-share");
    expect(avgOut.uiInsights.some((i) => i.kind === "share" || i.kind === "concentration")).toBe(
      false,
    );

    const pctDs = dataset({
      id: "pct-bar",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        {
          id: "margin",
          label: "Margin",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "fraction",
          aggregation: "sum",
        },
      ],
      rows: [
        { region: "North", margin: 0.45 },
        { region: "South", margin: 0.15 },
      ],
    });
    const pctOut = summarizeInsights(pctDs, {
      schemaVersion: "1",
      id: "s-pct",
      datasetId: pctDs.id,
      title: "Margin",
      type: "bar",
      category: "region",
      measures: ["margin"],
      orientation: "vertical",
      stacking: "none",
    });
    assertValidAndSorted(pctOut);
    expect(pctOut.modelDescriptors).not.toContain("has-complete-share");
    expect(pctOut.uiInsights.some((i) => i.kind === "share" || i.kind === "concentration")).toBe(
      false,
    );

    const negDs = dataset({
      id: "neg-bar",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        {
          id: "profit",
          label: "Profit",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { region: "North", profit: 100000 },
        { region: "South", profit: -20000 },
        { region: "West", profit: 10000 },
      ],
    });
    const negOut = summarizeInsights(negDs, {
      schemaVersion: "1",
      id: "s-neg",
      datasetId: negDs.id,
      title: "Profit",
      type: "bar",
      category: "region",
      measures: ["profit"],
      orientation: "vertical",
      stacking: "none",
    });
    assertValidAndSorted(negOut);
    expect(negOut.modelDescriptors).toContain("has-negative-values");
    expect(negOut.modelDescriptors).not.toContain("has-complete-share");
    expect(negOut.modelDescriptors).not.toContain("concentrated-top-share");
    expect(negOut.uiInsights.some((i) => i.kind === "share" || i.kind === "concentration")).toBe(
      false,
    );
  });
});

describe("summarizeInsights — temporal trends and period-over-period deltas", () => {
  it("sorts by temporalKey, skips nulls without interpolation, and computes exact deltas", () => {
    const ds = dataset({
      id: "unsorted-null-trend",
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
          nullable: true,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      // Deliberately out of chronological order and containing leading/middle/trailing nulls.
      rows: [
        { month: "2026-04-01", revenue: 150000 },
        { month: "2026-05-01", revenue: null },
        { month: "2026-02-01", revenue: 100000 },
        { month: "2026-03-01", revenue: null },
        { month: "2026-01-01", revenue: null },
        { month: "2026-03-15", revenue: 120000 },
      ],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-trend",
      datasetId: ds.id,
      title: "Monthly revenue",
      type: "line",
      x: "month",
      measures: ["revenue"],
    };

    const out = summarizeInsights(ds, spec);
    assertValidAndSorted(out);
    expect(out.modelDescriptors).toContain("trend-up");
    expect(out.modelDescriptors).toContain("has-nulls");

    const trend = out.uiInsights.find((i) => i.kind === "trend");
    expect(trend?.severity).toBe("positive");
    // 100000 -> 150000 = +50%; latest period 120000 -> 150000 = +$30,000 (+25%).
    expect(trend?.value).toBe("+50%");
    expect(trend?.detail).toContain("+$50,000");
    expect(trend?.detail).toContain("+$30,000");
    expect(trend?.detail).toContain("+25%");
    expect(out.uiInsights.find((i) => i.kind === "nulls")?.value).toBe("3 missing");
  });

  it("classifies trend-down and trend-flat (within 0.5% relative change)", () => {
    const makeSeries = (values: number[]) =>
      dataset({
        id: "t-series",
        fields: [
          {
            id: "month",
            label: "Month",
            type: "date",
            role: "dimension",
            nullable: false,
            timeGrain: "month",
          },
          { id: "val", label: "Value", type: "number", role: "measure", nullable: false },
        ],
        rows: values.map((val, i) => ({
          month: `2026-0${i + 1}-01`,
          val,
        })),
      });
    const lineSpec: ChartSpec = {
      schemaVersion: "1",
      id: "s-t",
      datasetId: "t-series",
      title: "Trend",
      type: "area",
      x: "month",
      measures: ["val"],
    };

    const downOut = summarizeInsights(makeSeries([1000, 950, 800]), lineSpec);
    assertValidAndSorted(downOut);
    expect(downOut.modelDescriptors).toContain("trend-down");
    expect(downOut.uiInsights.find((i) => i.kind === "trend")?.severity).toBe("negative");
    expect(downOut.uiInsights.find((i) => i.kind === "trend")?.value).toBe("-20%");

    const flatOut = summarizeInsights(makeSeries([1000, 1002, 1004]), lineSpec);
    assertValidAndSorted(flatOut);
    expect(flatOut.modelDescriptors).toContain("trend-flat");
    expect(flatOut.uiInsights.find((i) => i.kind === "trend")?.severity).toBe("info");
  });

  it("handles zero baselines without Infinity or NaN and never fabricates a baseline for 1 point", () => {
    const zeroBaseDs = dataset({
      id: "zero-base",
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
          id: "rev",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
        },
      ],
      rows: [
        { month: "2026-01-01", rev: 0 },
        { month: "2026-02-01", rev: 0 },
        { month: "2026-03-01", rev: 25000 },
      ],
    });
    const out = summarizeInsights(zeroBaseDs, {
      schemaVersion: "1",
      id: "s-zero",
      datasetId: zeroBaseDs.id,
      title: "Zero baseline",
      type: "line",
      x: "month",
      measures: ["rev"],
    });
    assertValidAndSorted(out);
    expect(out.modelDescriptors).toContain("trend-up");
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain("Infinity");
    expect(serialized).not.toContain("NaN");
    expect(out.uiInsights.find((i) => i.kind === "trend")?.value).toBe("+$25,000");

    // Only one non-null point: do not invent a baseline.
    const onePointDs = dataset({
      id: "one-point",
      fields: [
        { id: "month", label: "Month", type: "date", role: "dimension", nullable: false },
        { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: true },
      ],
      rows: [
        { month: "2026-01-01", rev: null },
        { month: "2026-02-01", rev: 500 },
      ],
    });
    const oneOut = summarizeInsights(onePointDs, {
      schemaVersion: "1",
      id: "s-one",
      datasetId: onePointDs.id,
      title: "Single point",
      type: "kpi",
      value: "rev",
      trend: { x: "month", value: "rev" },
    });
    assertValidAndSorted(oneOut);
    expect(oneOut.uiInsights.some((i) => i.kind === "trend")).toBe(false);
    expect(oneOut.modelDescriptors).toEqual(["has-nulls"]);
  });

  it("supports temporal combo charts and multi-series temporal lines", () => {
    const multiDs = loadJson<ChartDataset>("datasets/retail-monthly-revenue-by-region.json");
    const multiOut = summarizeInsights(multiDs, {
      schemaVersion: "1",
      id: "s-multi",
      datasetId: multiDs.id,
      title: "Revenue by region",
      type: "line",
      x: "month",
      measures: ["revenue"],
      series: "region",
    });
    assertValidAndSorted(multiOut);
    expect(multiOut.modelDescriptors).toContain("trend-up");
    expect(multiOut.uiInsights.find((i) => i.kind === "trend")?.detail).toContain("East");

    const comboDs = dataset({
      id: "temporal-combo",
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
        },
        {
          id: "orders",
          label: "Orders",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "count",
        },
      ],
      rows: [
        { month: "2026-01-01", revenue: 10000, orders: 100 },
        { month: "2026-02-01", revenue: 12000, orders: 115 },
        { month: "2026-03-01", revenue: 15000, orders: 140 },
      ],
    });
    const comboOut = summarizeInsights(comboDs, {
      schemaVersion: "1",
      id: "s-tcombo",
      datasetId: comboDs.id,
      title: "Revenue & orders",
      type: "combo",
      category: "month",
      barMeasures: ["revenue"],
      lineMeasures: ["orders"],
    });
    assertValidAndSorted(comboOut);
    expect(comboOut.modelDescriptors).toContain("trend-up");
    expect(comboOut.uiInsights.find((i) => i.kind === "trend")?.value).toBe("+50%");
  });
});

describe("summarizeInsights — funnel conversion and waterfall variance", () => {
  it("computes overall funnel conversion and largest stage-to-stage dropoff without share", () => {
    const ds = dataset({
      id: "funnel-ds",
      fields: [
        { id: "stage", label: "Stage", type: "string", role: "dimension", nullable: false },
        {
          id: "users",
          label: "Users",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "count",
          aggregation: "sum",
        },
      ],
      rows: [
        { stage: "Visits", users: 10000 },
        { stage: "Signups", users: 3000 },
        { stage: "Activated", users: 1500 },
        { stage: "Paid", users: 500 },
      ],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-funnel",
      datasetId: ds.id,
      title: "Signup funnel",
      type: "funnel",
      stage: "stage",
      value: "users",
    };

    const out = summarizeInsights(ds, spec);
    assertValidAndSorted(out);
    expect(out.modelDescriptors).toContain("has-conversion-dropoff");
    expect(out.modelDescriptors).not.toContain("has-complete-share");

    const conv = out.uiInsights.find((i) => i.kind === "conversion");
    expect(conv?.value).toBe("5%");
    expect(conv?.detail).toContain("Visits");
    expect(conv?.detail).toContain("Signups");
    expect(conv?.detail).toContain("-7,000");
    expect(conv?.detail).toContain("-70%");

    // Funnel without any stage dropoff does not emit has-conversion-dropoff.
    const risingFunnelDs = dataset({
      id: "funnel-rising",
      fields: ds.fields,
      rows: [
        { stage: "Stage 1", users: 100 },
        { stage: "Stage 2", users: 150 },
      ],
    });
    const risingOut = summarizeInsights(risingFunnelDs, {
      ...spec,
      datasetId: risingFunnelDs.id,
    });
    assertValidAndSorted(risingOut);
    expect(risingOut.modelDescriptors).not.toContain("has-conversion-dropoff");
  });

  it("handles waterfall without roleField and zero-net-variance cleanly", () => {
    const noRoleDs = dataset({
      id: "wf-norole",
      fields: [
        { id: "step", label: "Step", type: "string", role: "dimension", nullable: false },
        { id: "val", label: "Delta", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { step: "Gain", val: 50 },
        { step: "Loss", val: -50 },
      ],
    });
    const out = summarizeInsights(noRoleDs, {
      schemaVersion: "1",
      id: "s-wf-zero",
      datasetId: noRoleDs.id,
      title: "Flat bridge",
      type: "waterfall",
      category: "step",
      value: "val",
    });
    assertValidAndSorted(out);
    expect(out.modelDescriptors).not.toContain("has-net-positive-variance");
    expect(out.modelDescriptors).not.toContain("has-net-negative-variance");
    expect(out.modelDescriptors).toContain("has-negative-values");
    const variance = out.uiInsights.find((i) => i.kind === "variance");
    expect(variance?.severity).toBe("info");
    expect(variance?.value).toBe("0");
  });

  it("never double-counts start, subtotal, or total rows in waterfall net variance", () => {
    const ds = dataset({
      id: "wf-ds",
      fields: [
        { id: "step", label: "Step", type: "string", role: "dimension", nullable: false },
        { id: "role", label: "Role", type: "string", role: "dimension", nullable: false },
        {
          id: "amount",
          label: "ARR",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
        },
      ],
      rows: [
        { step: "Starting ARR", role: "start", amount: 1000000 },
        { step: "New business", role: "delta", amount: 250000 },
        { step: "Expansion", role: "delta", amount: 100000 },
        { step: "Midpoint subtotal", role: "subtotal", amount: 1350000 },
        { step: "Churn", role: "delta", amount: -150000 },
        { step: "Ending ARR", role: "total", amount: 1200000 },
      ],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-wf",
      datasetId: ds.id,
      title: "ARR bridge",
      type: "waterfall",
      category: "step",
      value: "amount",
      roleField: "role",
    };

    const out = summarizeInsights(ds, spec);
    assertValidAndSorted(out);
    expect(out.modelDescriptors).toContain("has-net-positive-variance");
    expect(out.modelDescriptors).not.toContain("has-net-negative-variance");
    expect(out.modelDescriptors).toContain("has-negative-values");
    expect(out.modelDescriptors).not.toContain("has-complete-share");

    const variance = out.uiInsights.find((i) => i.kind === "variance");
    // Exact delta sum: 250000 + 100000 - 150000 = +$200,000 (NOT +$3,750,000!)
    expect(variance?.severity).toBe("positive");
    expect(variance?.value).toBe("+$200,000");
    expect(variance?.detail).toContain("3 delta steps");
    expect(variance?.detail).toContain("New business");
    expect(variance?.detail).toContain("Churn");
    expect(variance?.detail).not.toContain("Midpoint subtotal");
    expect(variance?.detail).not.toContain("Ending ARR");

    // Negative net variance bridge
    const negDs = dataset({
      id: "wf-neg",
      fields: ds.fields,
      rows: [
        { step: "Start", role: "start", amount: 500000 },
        { step: "Upsell", role: "delta", amount: 50000 },
        { step: "Churn", role: "delta", amount: -200000 },
        { step: "End", role: "total", amount: 350000 },
      ],
    });
    const negOut = summarizeInsights(negDs, { ...spec, datasetId: negDs.id });
    assertValidAndSorted(negOut);
    expect(negOut.modelDescriptors).toContain("has-net-negative-variance");
    expect(negOut.uiInsights.find((i) => i.kind === "variance")?.severity).toBe("negative");
    expect(negOut.uiInsights.find((i) => i.kind === "variance")?.value).toBe("-$150,000");
  });
});

describe("summarizeInsights — outlier detection", () => {
  it("flags statistical outliers when >= 4 points and |z| >= outlierZThreshold", () => {
    // 8 points: 7 values around 100, 1 huge spike at 1000 -> sample |z| ≈ 2.47 (>= 2.0).
    const ds = dataset({
      id: "outlier-ds",
      fields: [
        { id: "store", label: "Store", type: "string", role: "dimension", nullable: false },
        {
          id: "sales",
          label: "Sales",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { store: "S1", sales: 100 },
        { store: "S2", sales: 102 },
        { store: "S3", sales: 98 },
        { store: "S4", sales: 101 },
        { store: "S5", sales: 99 },
        { store: "S6", sales: 100 },
        { store: "S7", sales: 100 },
        { store: "Flagship", sales: 1000 },
      ],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-outlier",
      datasetId: ds.id,
      title: "Store sales",
      type: "bar",
      category: "store",
      measures: ["sales"],
      orientation: "vertical",
      stacking: "none",
    };

    const out = summarizeInsights(ds, spec);
    assertValidAndSorted(out);
    expect(out.modelDescriptors).toContain("has-outlier");
    const outlier = out.uiInsights.find((i) => i.kind === "outlier");
    expect(outlier?.severity).toBe("caution");
    expect(outlier?.value).toBe("$1,000");
    expect(outlier?.detail).toContain("Flagship");
    expect(outlier?.detail).toContain("above");

    // Fewer than 4 points never trigger outlier detection even with low threshold.
    const smallDs = dataset({
      id: "small-ds",
      fields: ds.fields,
      rows: [
        { store: "S1", sales: 10 },
        { store: "S2", sales: 10 },
        { store: "Spike", sales: 100000 },
      ],
    });
    const smallOut = summarizeInsights(
      smallDs,
      { ...spec, datasetId: smallDs.id },
      { outlierZThreshold: 1.0 },
    );
    assertValidAndSorted(smallOut);
    expect(smallOut.modelDescriptors).not.toContain("has-outlier");

    // 4 points with identical values (stdDev = 0) never trigger or produce NaN.
    const flatDs = dataset({
      id: "flat-ds",
      fields: ds.fields,
      rows: [
        { store: "S1", sales: 50 },
        { store: "S2", sales: 50 },
        { store: "S3", sales: 50 },
        { store: "S4", sales: 50 },
      ],
    });
    const flatOut = summarizeInsights(flatDs, { ...spec, datasetId: flatDs.id });
    assertValidAndSorted(flatOut);
    expect(flatOut.modelDescriptors).not.toContain("has-outlier");
    expect(JSON.stringify(flatOut)).not.toContain("NaN");

    // 4 points with custom threshold 1.4 triggers cleanly (max sample |z| for n=4 is 1.5).
    const fourDs = dataset({
      id: "four-ds",
      fields: ds.fields,
      rows: [
        { store: "S1", sales: 10 },
        { store: "S2", sales: 10 },
        { store: "S3", sales: 10 },
        { store: "Spike", sales: 1000 },
      ],
    });
    const fourOut = summarizeInsights(
      fourDs,
      { ...spec, datasetId: fourDs.id },
      { outlierZThreshold: 1.4 },
    );
    assertValidAndSorted(fourOut);
    expect(fourOut.modelDescriptors).toContain("has-outlier");

    // Low-end outlier flags "below" mean accurately.
    const lowOutlierDs = dataset({
      id: "low-outlier-ds",
      fields: ds.fields,
      rows: [
        { store: "S1", sales: 500 },
        { store: "S2", sales: 502 },
        { store: "S3", sales: 498 },
        { store: "S4", sales: 501 },
        { store: "S5", sales: 499 },
        { store: "S6", sales: 500 },
        { store: "S7", sales: 500 },
        { store: "Closed", sales: 0 },
      ],
    });
    const lowOut = summarizeInsights(lowOutlierDs, { ...spec, datasetId: lowOutlierDs.id });
    assertValidAndSorted(lowOut);
    expect(lowOut.modelDescriptors).toContain("has-outlier");
    expect(lowOut.uiInsights.find((i) => i.kind === "outlier")?.detail).toContain("below");
  });
});

describe("summarizeInsights — locale, timezone, decimal precision, caps, and determinism", () => {
  it("formats values according to explicit locale (en-US vs de-DE) and timezone", () => {
    const ds = revenueDataset();
    const spec = revenueSpec();

    const enOut = summarizeInsights(ds, spec, { locale: "en-US" });
    const deOut = summarizeInsights(ds, spec, { locale: "de-DE" });
    assertValidAndSorted(enOut);
    assertValidAndSorted(deOut);

    expect(enOut.uiInsights.find((i) => i.kind === "leader")?.value).toBe("$125,000");
    expect(enOut.uiInsights.find((i) => i.kind === "share")?.value).toBe("37.3%");

    const deLeader = deOut.uiInsights.find((i) => i.kind === "leader")?.value ?? "";
    const deShare = deOut.uiInsights.find((i) => i.kind === "share")?.value ?? "";
    expect(deLeader).toContain("125.000");
    expect(deShare).toContain("37,3");

    // Timezone formatting for datetime instants.
    const dtDs = dataset({
      id: "dt-tz",
      fields: [
        { id: "ts", label: "Time", type: "datetime", role: "dimension", nullable: false },
        { id: "v", label: "Count", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { ts: "2026-07-01T15:00:00Z", v: 10 },
        { ts: "2026-07-02T15:00:00Z", v: 20 },
      ],
    });
    const dtSpec: ChartSpec = {
      schemaVersion: "1",
      id: "s-dt",
      datasetId: dtDs.id,
      title: "Events",
      type: "line",
      x: "ts",
      measures: ["v"],
    };
    const utcOut = summarizeInsights(dtDs, dtSpec, { locale: "en-US", timeZone: "UTC" });
    const nyOut = summarizeInsights(dtDs, dtSpec, {
      locale: "en-US",
      timeZone: "America/New_York",
    });
    expect(utcOut.uiInsights.find((i) => i.kind === "trend")?.detail).toContain("UTC");
    expect(nyOut.uiInsights.find((i) => i.kind === "trend")?.detail).toContain("EDT");
  });

  it("preserves exact decimal string values and caps uiInsights while keeping full modelDescriptors", () => {
    const ds = dataset({
      id: "dec-ds",
      completeness: { status: "partial", returnedRows: 8, totalRows: 50, reason: "limit" },
      fields: [
        { id: "acct", label: "Account", type: "string", role: "dimension", nullable: false },
        {
          id: "amt",
          label: "Balance",
          type: "decimal",
          role: "measure",
          nullable: true,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { acct: "A1", amt: "100.125" },
        { acct: "A2", amt: "100.25" },
        { acct: "A3", amt: "100.50" },
        { acct: "A4", amt: "100.00" },
        { acct: "A5", amt: "100.00" },
        { acct: "A6", amt: "100.00" },
        { acct: "A7", amt: null },
        { acct: "Big", amt: "1000.125" },
      ],
    });
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "s-dec",
      datasetId: ds.id,
      title: "Balances",
      type: "bar",
      category: "acct",
      measures: ["amt"],
      orientation: "vertical",
      stacking: "none",
    };

    const full = summarizeInsights(ds, spec);
    assertValidAndSorted(full);
    expect(full.uiInsights.find((i) => i.kind === "leader")?.value).toBe("$1,000.125");
    expect(full.modelDescriptors).toEqual([
      "has-leader",
      "has-nulls",
      "has-outlier",
      "has-trailer",
      "partial-completeness",
    ]);

    const capped = summarizeInsights(ds, spec, { maxInsights: 2 });
    assertValidAndSorted(capped);
    expect(capped.uiInsights).toHaveLength(2);
    // Caution disclosures come first under maxInsights truncation.
    expect(capped.uiInsights[0]?.kind).toBe("completeness");
    expect(capped.uiInsights[1]?.kind).toBe("nulls");
    // Full structural modelDescriptors are never truncated.
    expect(capped.modelDescriptors).toEqual(full.modelDescriptors);
  });

  it("is strictly deterministic and never mutates input dataset or spec", () => {
    const ds = loadJson<ChartDataset>("datasets/retail-monthly-revenue.json");
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "det-line",
      datasetId: ds.id,
      title: "Monthly revenue",
      type: "line",
      x: "month",
      measures: ["revenue"],
    };
    const dsSnapshot = JSON.stringify(ds);
    const specSnapshot = JSON.stringify(spec);

    const first = summarizeInsights(ds, spec, { locale: "en-US" });
    const second = summarizeInsights(ds, spec, { locale: "en-US" });

    expect(first).toEqual(second);
    expect(JSON.stringify(ds)).toBe(dsSnapshot);
    expect(JSON.stringify(spec)).toBe(specSnapshot);
  });

  it("never emits has-complete-share for Cube offset pages, Metabase unresolved percentages, or unknown aggregation", () => {
    const fixedTime = "2026-10-31T12:00:00Z";

    // 1. Cube offset pagination without total -> partial completeness -> no has-complete-share
    const cubeRes = fromCubeResponse(
      {
        query: { offset: 10, limit: 10 },
        annotation: {
          dimensions: { "Orders.region": { title: "Region", type: "string" } },
          measures: { "Orders.revenue": { title: "Revenue", type: "number", aggType: "sum" } },
        },
        data: [
          { "Orders.region": "East", "Orders.revenue": "300" },
          { "Orders.region": "West", "Orders.revenue": "100" },
        ],
      },
      { id: "cube-offset", retrievedAt: fixedTime },
    );
    expect(cubeRes.ok).toBe(true);
    if (!cubeRes.ok) return;
    const cubeInsights = summarizeInsights(cubeRes.value, {
      schemaVersion: "1",
      id: "s-cube",
      datasetId: "cube-offset",
      title: "Cube offset",
      type: "bar",
      category: "Orders_region",
      measures: ["Orders_revenue"],
      orientation: "vertical",
      stacking: "none",
    });
    assertValidAndSorted(cubeInsights);
    expect(cubeInsights.modelDescriptors).toContain("partial-completeness");
    expect(cubeInsights.modelDescriptors).not.toContain("has-complete-share");
    expect(cubeInsights.modelDescriptors).not.toContain("concentrated-top-share");

    // 2. Metabase type/Percentage without percentScale -> aggregation: "unknown" -> no has-complete-share
    const mbRes = fromMetabaseDataset(
      {
        data: {
          cols: [
            { name: "region", display_name: "Region", base_type: "type/Text" },
            {
              name: "rate",
              display_name: "Rate",
              base_type: "type/Float",
              semantic_type: "type/Percentage",
            },
          ],
          rows: [
            ["East", 0.75],
            ["West", 0.25],
          ],
        },
      },
      { id: "mb-pct", retrievedAt: fixedTime },
    );
    expect(mbRes.ok).toBe(true);
    if (!mbRes.ok) return;
    const mbInsights = summarizeInsights(mbRes.value, {
      schemaVersion: "1",
      id: "s-mb",
      datasetId: "mb-pct",
      title: "Metabase pct",
      type: "bar",
      category: "region",
      measures: ["rate"],
      orientation: "vertical",
      stacking: "none",
    });
    assertValidAndSorted(mbInsights);
    expect(mbInsights.modelDescriptors).not.toContain("has-complete-share");
    expect(mbInsights.modelDescriptors).not.toContain("concentrated-top-share");

    // 3. Explicit unknown aggregation -> no has-complete-share
    const unknownAggDs = dataset({
      id: "unknown-agg",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        {
          id: "metric",
          label: "Metric",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "unknown",
        },
      ],
      rows: [
        { region: "East", metric: 800 },
        { region: "West", metric: 200 },
      ],
    });
    const unknownAggInsights = summarizeInsights(unknownAggDs, {
      schemaVersion: "1",
      id: "s-unk",
      datasetId: unknownAggDs.id,
      title: "Unknown agg",
      type: "bar",
      category: "region",
      measures: ["metric"],
      orientation: "vertical",
      stacking: "none",
    });
    assertValidAndSorted(unknownAggInsights);
    expect(unknownAggInsights.modelDescriptors).not.toContain("has-complete-share");
    expect(unknownAggInsights.modelDescriptors).not.toContain("concentrated-top-share");

    // 4. Cube type: "percent" + aggType: "sum" without percentScale -> zero has-complete-share
    const cubePctSum = fromCubeResponse(
      {
        query: { offset: 0, limit: 10 },
        annotation: {
          dimensions: { "Orders.region": { title: "Region", type: "string" } },
          measures: { "Orders.margin": { title: "Margin", type: "percent", aggType: "sum" } },
        },
        data: [
          { "Orders.region": "East", "Orders.margin": "0.70" },
          { "Orders.region": "West", "Orders.margin": "0.30" },
        ],
        total: 2,
      },
      { id: "cube-pct-sum", retrievedAt: fixedTime },
    );
    expect(cubePctSum.ok).toBe(true);
    if (!cubePctSum.ok) return;
    const cubePctInsights = summarizeInsights(cubePctSum.value, {
      schemaVersion: "1",
      id: "s-cube-pct",
      datasetId: "cube-pct-sum",
      title: "Cube percent sum",
      type: "bar",
      category: "Orders_region",
      measures: ["Orders_margin"],
      orientation: "vertical",
      stacking: "none",
    });
    assertValidAndSorted(cubePctInsights);
    expect(cubePctInsights.modelDescriptors).not.toContain("has-complete-share");
    expect(cubePctInsights.modelDescriptors).not.toContain("concentrated-top-share");

    // 5. Metabase type/Percentage + settings.currency: "USD" -> zero has-complete-share
    const mbConflict = fromMetabaseDataset(
      {
        data: {
          cols: [
            { name: "region", display_name: "Region", base_type: "type/Text" },
            {
              name: "margin",
              display_name: "Margin",
              base_type: "type/Float",
              semantic_type: "type/Percentage",
              settings: { currency: "USD" },
            },
          ],
          rows: [
            ["East", 0.75],
            ["West", 0.25],
          ],
        },
      },
      { id: "mb-pct-usd", retrievedAt: fixedTime },
    );
    expect(mbConflict.ok).toBe(true);
    if (!mbConflict.ok) return;
    const mbConflictInsights = summarizeInsights(mbConflict.value, {
      schemaVersion: "1",
      id: "s-mb-conflict",
      datasetId: "mb-pct-usd",
      title: "Metabase conflicting percent",
      type: "bar",
      category: "region",
      measures: ["margin"],
      orientation: "vertical",
      stacking: "none",
    });
    assertValidAndSorted(mbConflictInsights);
    expect(mbConflictInsights.modelDescriptors).not.toContain("has-complete-share");
    expect(mbConflictInsights.modelDescriptors).not.toContain("concentrated-top-share");
  });
});
