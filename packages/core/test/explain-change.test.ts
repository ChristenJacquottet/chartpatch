import { describe, expect, it } from "vitest";
import {
  type ChartDataset,
  ExplainChangeModelFactsSchema,
  ExplainChangeResultSchema,
  explainChange,
  validateChart,
  validateDataset,
} from "../src/index.js";
import { rationalToNumber } from "../src/insights/decimal.js";
import { dataset } from "./helpers.js";

function assertValidResult(res: ReturnType<typeof explainChange>) {
  const parsed = ExplainChangeResultSchema.safeParse(res);
  expect(parsed.success).toBe(true);
  const factsParsed = ExplainChangeModelFactsSchema.safeParse(res.modelFacts);
  expect(factsParsed.success).toBe(true);
  const serialized = JSON.stringify(res);
  expect(serialized).not.toContain("NaN");
  expect(serialized).not.toContain("Infinity");
}

function assertValidWaterfall(res: ReturnType<typeof explainChange>) {
  expect(res.waterfall).not.toBeNull();
  if (!res.waterfall) return;
  const dsCheck = validateDataset(res.waterfall.dataset);
  expect(dsCheck.ok).toBe(true);
  const chartCheck = validateChart(res.waterfall.dataset, res.waterfall.spec);
  expect(chartCheck.ok).toBe(true);
}

describe("explainChange — additive decomposition, ranking, and waterfall bridge", () => {
  it("computes exact additive contributions summing to netDelta and picks causal dimension via surprise", () => {
    // East dropped -90 (300 -> 210), while West (300 -> 300) and North (300 -> 300) stayed flat.
    // Across channel (Web/App/Store), every channel dropped uniformly by -30 (share distribution unchanged -> surprise === 0).
    // Constant dimension currency ("USD") has only 1 bucket and must never outrank multi-bucket breakdowns.
    const ds = dataset({
      id: "multi-dim-drop",
      fields: [
        { id: "month", label: "Month", type: "string", role: "dimension", nullable: false },
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        { id: "channel", label: "Channel", type: "string", role: "dimension", nullable: false },
        { id: "currency", label: "Currency", type: "string", role: "dimension", nullable: false },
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
        // Baseline 2026-09: total = 900 (each region = 300, each channel = 300)
        { month: "2026-09", region: "East", channel: "Web", currency: "USD", revenue: 100 },
        { month: "2026-09", region: "East", channel: "App", currency: "USD", revenue: 100 },
        { month: "2026-09", region: "East", channel: "Store", currency: "USD", revenue: 100 },
        { month: "2026-09", region: "West", channel: "Web", currency: "USD", revenue: 100 },
        { month: "2026-09", region: "West", channel: "App", currency: "USD", revenue: 100 },
        { month: "2026-09", region: "West", channel: "Store", currency: "USD", revenue: 100 },
        { month: "2026-09", region: "North", channel: "Web", currency: "USD", revenue: 100 },
        { month: "2026-09", region: "North", channel: "App", currency: "USD", revenue: 100 },
        { month: "2026-09", region: "North", channel: "Store", currency: "USD", revenue: 100 },
        // Current 2026-10: East fell by 30 in every channel (-90 total); West & North unchanged; total = 810
        { month: "2026-10", region: "East", channel: "Web", currency: "USD", revenue: 70 },
        { month: "2026-10", region: "East", channel: "App", currency: "USD", revenue: 70 },
        { month: "2026-10", region: "East", channel: "Store", currency: "USD", revenue: 70 },
        { month: "2026-10", region: "West", channel: "Web", currency: "USD", revenue: 100 },
        { month: "2026-10", region: "West", channel: "App", currency: "USD", revenue: 100 },
        { month: "2026-10", region: "West", channel: "Store", currency: "USD", revenue: 100 },
        { month: "2026-10", region: "North", channel: "Web", currency: "USD", revenue: 100 },
        { month: "2026-10", region: "North", channel: "App", currency: "USD", revenue: 100 },
        { month: "2026-10", region: "North", channel: "Store", currency: "USD", revenue: 100 },
        // Unrelated period 2026-08 must be ignored cleanly
        { month: "2026-08", region: "East", channel: "Web", currency: "USD", revenue: 999999 },
      ],
    });

    const res = explainChange(ds, {
      measure: "revenue",
      compareField: "month",
      baseline: "2026-09",
      current: "2026-10",
    });

    assertValidResult(res);
    assertValidWaterfall(res);

    expect(res.mode).toBe("additive");
    expect(res.baselineTotal).toBe(900);
    expect(res.currentTotal).toBe(810);
    expect(res.netDelta).toBe(-90);
    expect(res.netDeltaPct).toBeCloseTo(-0.1, 9);
    expect(res.nullRowsSkipped).toBe(0);

    // Primary dimension MUST be region (high JSD surprise vs channel's 0 surprise).
    expect(res.primaryDimension?.dimensionId).toBe("region");
    const region = res.dimensions.find((d) => d.dimensionId === "region")!;
    const channel = res.dimensions.find((d) => d.dimensionId === "channel")!;
    const currency = res.dimensions.find((d) => d.dimensionId === "currency")!;

    expect(region.surprise).toBeGreaterThan(0);
    expect(channel.surprise).toBeCloseTo(0, 12);
    expect(currency.surprise).toBe(0);
    expect(region.rankScore).toBeGreaterThan(channel.rankScore);
    expect(res.dimensions[res.dimensions.length - 1]?.dimensionId).toBe("currency");

    // Exact additive identity: sum(driver deltas) + otherDelta === netDelta (strict === on exact integers)
    const sumDeltas = region.drivers.reduce((acc, d) => acc + d.delta, 0) + region.otherDelta;
    expect(sumDeltas).toBe(res.netDelta);
    const sumContrib = region.drivers.reduce((acc, d) => acc + (d.contributionPct ?? 0), 0);
    expect(sumContrib).toBe(1);

    // East is the sole driver (-90 / -90 = +100% contribution to the drop)
    const east = region.drivers[0]!;
    expect(east.label).toBe("East");
    expect(east.baselineValue).toBe(300);
    expect(east.currentValue).toBe(210);
    expect(east.delta).toBe(-90);
    expect(east.deltaPct).toBeCloseTo(-0.3, 9);
    expect(east.contributionPct).toBeCloseTo(1.0, 9);
    expect(region.explanatoryPower).toBeCloseTo(1.0, 9);

    // Model facts reflect single-driver drop with opaque dimension ID by default (zero-PII posture)
    expect(res.modelFacts).toEqual({
      mode: "additive",
      direction: "down",
      primaryDimensionId: "dim_0",
      concentrationClass: "single-driver",
      driverCount: 3,
      isPartialData: false,
      hasNullRows: false,
    });

    // Explicitly approving schema dimension IDs opts them into modelFacts.primaryDimensionId
    const approvedRes = explainChange(ds, {
      measure: "revenue",
      compareField: "month",
      baseline: "2026-09",
      current: "2026-10",
      approvedModelFieldIds: ["region", "channel"],
    });
    assertValidResult(approvedRes);
    expect(approvedRes.modelFacts.primaryDimensionId).toBe("region");
  });

  it("classifies single-driver, few-drivers, and broad-based concentration accurately", () => {
    const makeSegments = (deltas: number[]) =>
      dataset({
        id: "conc-ds",
        fields: [
          { id: "period", label: "Period", type: "string", role: "dimension", nullable: false },
          { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
          { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: false },
        ],
        rows: deltas.flatMap((d, idx) => [
          { period: "P1", seg: `S${idx + 1}`, rev: 100 },
          { period: "P2", seg: `S${idx + 1}`, rev: 100 + d },
        ]),
      });

    // Single driver: 80% from S1
    const single = explainChange(makeSegments([-80, -5, -5, -5, -5]), {
      measure: "rev",
      compareField: "period",
      baseline: "P1",
      current: "P2",
    });
    assertValidResult(single);
    expect(single.modelFacts.concentrationClass).toBe("single-driver");

    // Few drivers: 2 of 8 segments drive 80% of the drop
    const few = explainChange(makeSegments([-45, -35, -5, -5, -3, -3, -2, -2]), {
      measure: "rev",
      compareField: "period",
      baseline: "P1",
      current: "P2",
    });
    assertValidResult(few);
    expect(few.modelFacts.concentrationClass).toBe("few-drivers");

    // Broad-based: all 8 segments dropped uniformly
    const broad = explainChange(makeSegments([-10, -10, -10, -10, -10, -10, -10, -10]), {
      measure: "rev",
      compareField: "period",
      baseline: "P1",
      current: "P2",
    });
    assertValidResult(broad);
    expect(broad.modelFacts.concentrationClass).toBe("broad-based");
    expect(broad.primaryDimension?.surprise).toBeCloseTo(0, 12);
  });

  it("caps top drivers at maxDrivers, computes exact Other residual, and emits a valid waterfall", () => {
    const ds = dataset({
      id: "many-segments",
      fields: [
        { id: "q", label: "Quarter", type: "string", role: "dimension", nullable: false },
        { id: "sku", label: "SKU", type: "string", role: "dimension", nullable: false },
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
      rows: Array.from({ length: 12 }, (_, i) => [
        { q: "Q1", sku: `SKU-${i + 1}`, sales: 1000 },
        { q: "Q2", sku: `SKU-${i + 1}`, sales: 1000 + (i < 2 ? (i + 1) * 500 : -25) },
      ]).flat(),
    });

    const res = explainChange(ds, {
      measure: "sales",
      compareField: "q",
      baseline: "Q1",
      current: "Q2",
      maxDrivers: 3,
    });

    assertValidResult(res);
    assertValidWaterfall(res);

    const primary = res.primaryDimension!;
    expect(primary.drivers).toHaveLength(3);
    expect(primary.otherCount).toBe(9);
    const totalFromParts = primary.drivers.reduce((a, d) => a + d.delta, 0) + primary.otherDelta;
    expect(totalFromParts).toBe(res.netDelta);

    // Waterfall has Start + 3 drivers + Other(9) + End = 6 rows
    const wfRows = res.waterfall!.dataset.rows;
    expect(wfRows).toHaveLength(6);
    expect(wfRows[0]?.role).toBe("start");
    expect(wfRows[wfRows.length - 1]?.role).toBe("total");
    expect(wfRows[wfRows.length - 2]?.step).toContain("Other");
  });

  it("handles offsetting drivers cleanly with bounded explanatoryPower", () => {
    const ds = dataset({
      id: "offsetting",
      fields: [
        { id: "m", label: "Month", type: "string", role: "dimension", nullable: false },
        { id: "reg", label: "Region", type: "string", role: "dimension", nullable: false },
        { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { m: "M1", reg: "East", rev: 500 },
        { m: "M1", reg: "West", rev: 500 },
        { m: "M2", reg: "East", rev: 380 }, // -120
        { m: "M2", reg: "West", rev: 520 }, // +20
      ],
    });

    const res = explainChange(ds, {
      measure: "rev",
      compareField: "m",
      baseline: "M1",
      current: "M2",
    });

    assertValidResult(res);
    assertValidWaterfall(res);

    expect(res.netDelta).toBe(-100);
    const east = res.primaryDimension!.drivers[0]!;
    const west = res.primaryDimension!.drivers[1]!;
    expect(east.contributionPct).toBeCloseTo(1.2, 9);
    expect(west.contributionPct).toBeCloseTo(-0.2, 9);
    expect(east.contributionPct! + west.contributionPct!).toBeCloseTo(1.0, 9);
    expect(res.primaryDimension!.explanatoryPower).toBe(1);
  });
});

describe("explainChange — Ratio / Rate PVM decomposition & Simpson's Paradox", () => {
  it("resolves classic Simpson's Paradox with exact sum(mix) + sum(rate) === overallDelta", () => {
    // Desktop: 80/800 (10%) -> 22/200 (11%)  [rate UP +1pp]
    // Mobile:   4/200 ( 2%) -> 24/800 ( 3%)  [rate UP +1pp]
    // Overall: 84/1000 (8.4%) -> 46/1000 (4.6%) [overall DOWN -3.8pp purely from mix shift!]
    const ds = dataset({
      id: "simpsons-paradox",
      fields: [
        { id: "month", label: "Month", type: "string", role: "dimension", nullable: false },
        { id: "device", label: "Device", type: "string", role: "dimension", nullable: false },
        { id: "cohort", label: "Cohort", type: "string", role: "dimension", nullable: false },
        {
          id: "conversions",
          label: "Conversions",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "count",
          aggregation: "sum",
        },
        {
          id: "visits",
          label: "Visits",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "count",
          aggregation: "sum",
        },
      ],
      rows: [
        // Split each device evenly across cohort A/B so cohort has zero mix/rate surprise while device drives everything
        { month: "2026-09", device: "Desktop", cohort: "A", conversions: 40, visits: 400 },
        { month: "2026-09", device: "Desktop", cohort: "B", conversions: 40, visits: 400 },
        { month: "2026-09", device: "Mobile", cohort: "A", conversions: 2, visits: 100 },
        { month: "2026-09", device: "Mobile", cohort: "B", conversions: 2, visits: 100 },
        { month: "2026-10", device: "Desktop", cohort: "A", conversions: 11, visits: 100 },
        { month: "2026-10", device: "Desktop", cohort: "B", conversions: 11, visits: 100 },
        { month: "2026-10", device: "Mobile", cohort: "A", conversions: 12, visits: 400 },
        { month: "2026-10", device: "Mobile", cohort: "B", conversions: 12, visits: 400 },
      ],
    });

    const res = explainChange(ds, {
      measure: "conversions",
      denominator: "visits",
      compareField: "month",
      baseline: "2026-09",
      current: "2026-10",
    });

    assertValidResult(res);
    assertValidWaterfall(res);

    expect(res.mode).toBe("ratio");
    expect(res.baselineTotal).toBeCloseTo(0.084, 12);
    expect(res.currentTotal).toBeCloseTo(0.046, 12);
    expect(res.netDelta).toBeCloseTo(-0.038, 12);

    // Device must rank first over Cohort (which had identical 50/50 mix and identical rates)
    expect(res.primaryDimension?.dimensionId).toBe("device");
    const device = res.primaryDimension!;

    // Verify algebraic PVM identity within IEEE-754 float64 precision (16 * Number.EPSILON)
    const sumMix = device.drivers.reduce((acc, d) => acc + (d.mixContribution ?? 0), 0);
    const sumRate = device.drivers.reduce((acc, d) => acc + (d.rateContribution ?? 0), 0);
    const sumTotal = device.drivers.reduce((acc, d) => acc + (d.totalContribution ?? 0), 0);
    const floatTol = 16 * Number.EPSILON;

    expect(Math.abs(sumMix - -0.048)).toBeLessThan(floatTol);
    expect(Math.abs(sumRate - 0.01)).toBeLessThan(floatTol);
    expect(Math.abs(sumMix + sumRate - res.netDelta!)).toBeLessThan(floatTol);
    expect(Math.abs(sumTotal - res.netDelta!)).toBeLessThan(floatTol);
    expect(Math.abs(device.mixEffectTotal! + device.rateEffectTotal! - res.netDelta!)).toBeLessThan(
      floatTol,
    );

    // Every single segment improved its own rate, yet dominantEffect MUST be "mix"!
    for (const d of device.drivers) {
      expect(d.rateDelta!).toBeGreaterThan(0);
    }
    expect(res.dominantEffect).toBe("mix");
    expect(device.dominantEffect).toBe("mix");
    expect(res.modelFacts.dominantEffect).toBe("mix");
    expect(res.modelFacts.direction).toBe("down");
    expect(res.uiSummary.cautions.some((c) => c.includes("Simpson's Paradox"))).toBe(true);
  });

  it("distinguishes pure rate deterioration, balanced mix/rate, and currency AOV ratio", () => {
    // Pure rate drop: weights unchanged (50/50), Enterprise AOV drops from $200 to $140
    const rateDs = dataset({
      id: "aov-rate-drop",
      fields: [
        { id: "m", label: "Month", type: "string", role: "dimension", nullable: false },
        { id: "tier", label: "Tier", type: "string", role: "dimension", nullable: false },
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
          id: "orders",
          label: "Orders",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "count",
          aggregation: "sum",
        },
      ],
      rows: [
        { m: "Sep", tier: "Enterprise", revenue: 20000, orders: 100 }, // $200
        { m: "Sep", tier: "SMB", revenue: 5000, orders: 100 }, // $50
        { m: "Oct", tier: "Enterprise", revenue: 14000, orders: 100 }, // $140
        { m: "Oct", tier: "SMB", revenue: 5000, orders: 100 }, // $50
      ],
    });

    const rateRes = explainChange(rateDs, {
      measure: "revenue",
      denominator: "orders",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
    });

    assertValidResult(rateRes);
    assertValidWaterfall(rateRes);
    expect(rateRes.baselineTotal).toBeCloseTo(125, 9);
    expect(rateRes.currentTotal).toBeCloseTo(95, 9);
    expect(rateRes.mixEffectTotal).toBeCloseTo(0, 9);
    expect(rateRes.rateEffectTotal).toBeCloseTo(-30, 9);
    expect(rateRes.dominantEffect).toBe("rate");
    expect(rateRes.modelFacts.dominantEffect).toBe("rate");
    expect(rateRes.uiSummary.formattedBaselineTotal).toContain("$125");

    // Balanced mix + rate (both ~50% magnitude)
    const balancedDs = dataset({
      id: "balanced-pvm",
      fields: rateDs.fields,
      rows: [
        // Baseline: Ent $200 (50 orders), SMB $100 (50 orders) -> R0 = $150
        { m: "Sep", tier: "Enterprise", revenue: 10000, orders: 50 },
        { m: "Sep", tier: "SMB", revenue: 5000, orders: 50 },
        // Current: Ent $180 (40 orders), SMB $100 (60 orders) -> R1 = $132
        // Mix: (0.4-0.5)*(200-150) + (0.6-0.5)*(100-150) = -5 + -5 = -10
        // Rate: 0.4*(180-200) + 0.6*(100-100) = -8 + 0 = -8  (|mix|=10, |rate|=8 -> 55.6% mix -> "balanced")
        { m: "Oct", tier: "Enterprise", revenue: 7200, orders: 40 },
        { m: "Oct", tier: "SMB", revenue: 6000, orders: 60 },
      ],
    });

    const balRes = explainChange(balancedDs, {
      measure: "revenue",
      denominator: "orders",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
    });
    assertValidResult(balRes);
    assertValidWaterfall(balRes);
    expect(balRes.mixEffectTotal).toBeCloseTo(-10, 9);
    expect(balRes.rateEffectTotal).toBeCloseTo(-8, 9);
    expect(balRes.dominantEffect).toBe("balanced");
    expect(balRes.modelFacts.dominantEffect).toBe("balanced");
  });

  it("preserves exact PVM identity when segments enter or exit between periods", () => {
    const ds = dataset({
      id: "entry-exit-pvm",
      fields: [
        { id: "m", label: "Month", type: "string", role: "dimension", nullable: false },
        { id: "ch", label: "Channel", type: "string", role: "dimension", nullable: false },
        { id: "conv", label: "Conversions", type: "number", role: "measure", nullable: false },
        { id: "vis", label: "Visits", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        // Legacy exists ONLY in baseline; NewApp exists ONLY in current; Core in both
        { m: "M1", ch: "Core", conv: 30, vis: 300 },
        { m: "M1", ch: "Legacy", conv: 20, vis: 100 },
        { m: "M2", ch: "Core", conv: 33, vis: 300 },
        { m: "M2", ch: "NewApp", conv: 5, vis: 200 },
      ],
    });

    const res = explainChange(ds, {
      measure: "conv",
      denominator: "vis",
      compareField: "m",
      baseline: "M1",
      current: "M2",
    });

    assertValidResult(res);
    assertValidWaterfall(res);

    const dim = res.primaryDimension!;
    const legacy = dim.drivers.find((d) => d.label === "Legacy")!;
    const newApp = dim.drivers.find((d) => d.label === "NewApp")!;
    expect(legacy.currentValue).toBeNull();
    expect(newApp.baselineValue).toBeNull();
    expect(Math.abs(dim.mixEffectTotal! + dim.rateEffectTotal! - res.netDelta!)).toBeLessThan(
      16 * Number.EPSILON,
    );
  });
});

describe("explainChange — planted-canary zero-row privacy isolation", () => {
  it("never leaks entity labels, period strings, or raw dollar figures into modelFacts", () => {
    const canaries = [
      "CANARY_SECRET_ACCT_ALPHA",
      "CANARY_SECRET_ACCT_OMEGA",
      "CANARY_PERIOD_BEFORE",
      "CANARY_PERIOD_AFTER",
      "9876543",
      "4321987",
      "5554556",
      "1234567",
    ];
    const ds = dataset({
      id: "canary-explain",
      fields: [
        { id: "period", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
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
          id: "orders",
          label: "Orders",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "count",
          aggregation: "sum",
        },
      ],
      rows: [
        {
          period: "CANARY_PERIOD_BEFORE",
          account: "CANARY_SECRET_ACCT_ALPHA",
          revenue: 9876543,
          orders: 1000,
        },
        {
          period: "CANARY_PERIOD_BEFORE",
          account: "CANARY_SECRET_ACCT_OMEGA",
          revenue: 4321987,
          orders: 500,
        },
        {
          period: "CANARY_PERIOD_AFTER",
          account: "CANARY_SECRET_ACCT_ALPHA",
          revenue: 4321987,
          orders: 900,
        },
        {
          period: "CANARY_PERIOD_AFTER",
          account: "CANARY_SECRET_ACCT_OMEGA",
          revenue: 1234567,
          orders: 400,
        },
      ],
    });

    const addRes = explainChange(ds, {
      measure: "revenue",
      compareField: "period",
      baseline: "CANARY_PERIOD_BEFORE",
      current: "CANARY_PERIOD_AFTER",
    });
    assertValidResult(addRes);

    const ratioRes = explainChange(ds, {
      measure: "revenue",
      denominator: "orders",
      compareField: "period",
      baseline: "CANARY_PERIOD_BEFORE",
      current: "CANARY_PERIOD_AFTER",
    });
    assertValidResult(ratioRes);

    for (const r of [addRes, ratioRes]) {
      const serializedFacts = JSON.stringify(r.modelFacts);
      for (const canary of canaries) {
        expect(serializedFacts).not.toContain(canary);
      }
      // Browser UI summary genuinely includes formatted entity data.
      expect(JSON.stringify(r.uiSummary)).toContain("CANARY_SECRET_ACCT_ALPHA");
    }
  });
});

describe("explainChange — edge cases, null handling, partial data, and determinism", () => {
  it("handles baseline === 0 without Infinity/NaN and emits a valid waterfall", () => {
    const ds = dataset({
      id: "zero-baseline",
      fields: [
        { id: "m", label: "Month", type: "string", role: "dimension", nullable: false },
        { id: "reg", label: "Region", type: "string", role: "dimension", nullable: false },
        {
          id: "rev",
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
        { m: "M1", reg: "East", rev: 0 },
        { m: "M1", reg: "West", rev: 0 },
        { m: "M2", reg: "East", rev: 400 },
        { m: "M2", reg: "West", rev: 100 },
      ],
    });

    const res = explainChange(ds, {
      measure: "rev",
      compareField: "m",
      baseline: "M1",
      current: "M2",
    });
    assertValidResult(res);
    assertValidWaterfall(res);

    expect(res.baselineTotal).toBe(0);
    expect(res.currentTotal).toBe(500);
    expect(res.netDelta).toBe(500);
    expect(res.netDeltaPct).toBeNull();
    expect(res.modelFacts.direction).toBe("up");
    expect(res.primaryDimension?.drivers[0]?.deltaPct).toBeNull();
  });

  it("handles negative baseline and negative deltas cleanly", () => {
    const ds = dataset({
      id: "neg-profit",
      fields: [
        { id: "q", label: "Quarter", type: "string", role: "dimension", nullable: false },
        { id: "unit", label: "Unit", type: "string", role: "dimension", nullable: false },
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
        { q: "Q1", unit: "Alpha", profit: -150 },
        { q: "Q1", unit: "Beta", profit: -50 },
        { q: "Q2", unit: "Alpha", profit: -20 },
        { q: "Q2", unit: "Beta", profit: -30 },
      ],
    });

    const res = explainChange(ds, {
      measure: "profit",
      compareField: "q",
      baseline: "Q1",
      current: "Q2",
    });
    assertValidResult(res);
    assertValidWaterfall(res);

    expect(res.baselineTotal).toBe(-200);
    expect(res.currentTotal).toBe(-50);
    expect(res.netDelta).toBe(150);
    expect(res.netDeltaPct).toBeCloseTo(0.75, 9);
    expect(res.modelFacts.direction).toBe("up");
  });

  it("preserves null dimensions in an explicit Unattributed bucket so totals, drivers, and waterfall reconcile", () => {
    const ds = dataset({
      id: "null-rows",
      fields: [
        { id: "m", label: "Month", type: "string", role: "dimension", nullable: true },
        { id: "reg", label: "Region", type: "string", role: "dimension", nullable: true },
        { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: true },
      ],
      rows: [
        { m: "Sep", reg: "East", rev: 200 },
        { m: "Sep", reg: "West", rev: 100 },
        { m: "Sep", reg: "South", rev: null }, // skipped measure null
        { m: null, reg: "East", rev: 999 }, // skipped compareField null
        { m: "Oct", reg: "East", rev: 150 },
        { m: "Oct", reg: "West", rev: 100 },
        { m: "Oct", reg: null, rev: 50 }, // preserved in explicit Unattributed bucket
      ],
    });

    const res = explainChange(ds, {
      measure: "rev",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
    });
    assertValidResult(res);
    assertValidWaterfall(res);

    expect(res.baselineTotal).toBe(300);
    expect(res.currentTotal).toBe(300);
    expect(res.netDelta).toBe(0);
    expect(res.nullRowsSkipped).toBe(2);

    const primary = res.primaryDimension!;
    expect(primary.baselineTotal).toBe(300);
    expect(primary.currentTotal).toBe(300);
    expect(primary.netDelta).toBe(0);
    expect(primary.nullRowsSkipped).toBe(2);

    const unattributed = primary.drivers.find((d) => d.rawValue === null);
    expect(unattributed).toBeDefined();
    expect(unattributed?.baselineValue).toBe(0);
    expect(unattributed?.currentValue).toBe(50);
    expect(unattributed?.delta).toBe(50);

    const sumDeltas = primary.drivers.reduce((acc, d) => acc + d.delta, 0) + primary.otherDelta;
    expect(sumDeltas).toBe(res.netDelta);

    const wfRows = res.waterfall!.dataset.rows;
    expect(wfRows[0]?.value).toBe(300);
    expect(wfRows[wfRows.length - 1]?.value).toBe(300);

    expect(res.modelFacts.hasNullRows).toBe(true);
    expect(res.warnings.some((w) => w.code === "null-rows-skipped")).toBe(true);
    expect(res.warnings.some((w) => w.code === "null-dimension-unattributed")).toBe(true);
  });

  it("propagates partial and unknown dataset completeness warnings", () => {
    const base = dataset({
      id: "partial-ds",
      completeness: { status: "partial", returnedRows: 4, totalRows: 100, reason: "limit" },
      fields: [
        { id: "m", label: "Month", type: "string", role: "dimension", nullable: false },
        { id: "reg", label: "Region", type: "string", role: "dimension", nullable: false },
        { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { m: "Sep", reg: "East", rev: 100 },
        { m: "Sep", reg: "West", rev: 100 },
        { m: "Oct", reg: "East", rev: 60 },
        { m: "Oct", reg: "West", rev: 100 },
      ],
    });

    const partialRes = explainChange(base, {
      measure: "rev",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
    });
    assertValidResult(partialRes);
    assertValidWaterfall(partialRes);
    expect(partialRes.modelFacts.isPartialData).toBe(true);
    expect(partialRes.warnings.some((w) => w.code === "partial-completeness")).toBe(true);
    expect(partialRes.uiSummary.cautions.some((c) => c.includes("partial"))).toBe(true);
    expect(partialRes.waterfall?.dataset.completeness.status).toBe("partial");

    const unknownDs: ChartDataset = {
      ...base,
      completeness: { status: "unknown", returnedRows: 4 },
    };
    const unknownRes = explainChange(unknownDs, {
      measure: "rev",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
    });
    assertValidResult(unknownRes);
    expect(unknownRes.modelFacts.isPartialData).toBe(true);
    expect(unknownRes.warnings.some((w) => w.code === "unknown-completeness")).toBe(true);
  });

  it("handles empty datasets, single-row datasets, colliding/unsafe labels, and unknown fields safely", () => {
    const emptyDs = dataset({
      id: "empty",
      fields: [
        { id: "m", label: "Month", type: "string", role: "dimension", nullable: false },
        { id: "reg", label: "Region", type: "string", role: "dimension", nullable: false },
        { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: false },
      ],
      rows: [],
    });
    const emptyRes = explainChange(emptyDs, {
      measure: "rev",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
    });
    assertValidResult(emptyRes);
    expect(emptyRes.waterfall).toBeNull();
    expect(emptyRes.primaryDimension).toBeNull();
    expect(emptyRes.warnings.some((w) => w.code === "empty-dataset")).toBe(true);

    // Single-row dataset: current period absent -> never fabricates 0
    const singleRowDs = dataset({
      id: "single-row",
      fields: emptyDs.fields,
      rows: [{ m: "Sep", reg: "East", rev: 500 }],
    });
    const singleRes = explainChange(singleRowDs, {
      measure: "rev",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
    });
    assertValidResult(singleRes);
    expect(singleRes.baselineTotal).toBe(500);
    expect(singleRes.currentTotal).toBeNull();
    expect(singleRes.netDelta).toBeNull();
    expect(singleRes.waterfall).toBeNull();
    expect(singleRes.warnings.some((w) => w.code === "missing-current-period")).toBe(true);

    // Colliding labels ("Sep", "Oct", "Other") and unsafe label characters still produce valid waterfall
    const trickyDs = dataset({
      id: "tricky-labels",
      fields: [
        { id: "m", label: "Month", type: "string", role: "dimension", nullable: false },
        {
          id: "cat",
          label: "Category <img src=x>",
          type: "string",
          role: "dimension",
          nullable: false,
        },
        {
          id: "rev",
          label: "Revenue https://evil.test",
          type: "number",
          role: "measure",
          nullable: false,
        },
      ],
      rows: [
        { m: "Sep", cat: "Sep", rev: 100 },
        { m: "Sep", cat: "Oct", rev: 100 },
        { m: "Sep", cat: "Other", rev: 100 },
        { m: "Oct", cat: "Sep", rev: 40 },
        { m: "Oct", cat: "Oct", rev: 120 },
        { m: "Oct", cat: "Other", rev: 90 },
      ],
    });
    const trickyRes = explainChange(trickyDs, {
      measure: "rev",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
      maxDrivers: 2,
    });
    assertValidResult(trickyRes);
    assertValidWaterfall(trickyRes);

    // Unknown field returns safe empty result with warning
    const unknownFieldRes = explainChange(trickyDs, {
      measure: "does_not_exist",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
    });
    assertValidResult(unknownFieldRes);
    expect(unknownFieldRes.warnings.some((w) => w.code === "unknown-field")).toBe(true);

    // Zero denominator in ratio mode returns safe result without NaN
    const zeroDenomDs = dataset({
      id: "zero-denom",
      fields: [
        { id: "m", label: "Month", type: "string", role: "dimension", nullable: false },
        { id: "reg", label: "Region", type: "string", role: "dimension", nullable: false },
        { id: "conv", label: "Conv", type: "number", role: "measure", nullable: false },
        { id: "vis", label: "Visits", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { m: "Sep", reg: "East", conv: 0, vis: 0 },
        { m: "Oct", reg: "East", conv: 10, vis: 100 },
      ],
    });
    const zdRes = explainChange(zeroDenomDs, {
      measure: "conv",
      denominator: "vis",
      compareField: "m",
      baseline: "Sep",
      current: "Oct",
    });
    assertValidResult(zdRes);
    expect(zdRes.warnings.some((w) => w.code === "zero-denominator")).toBe(true);
    expect(zdRes.waterfall).toBeNull();
  });

  it("is strictly deterministic, supports decimal strings and locale formatting, and never mutates input", () => {
    const ds = dataset({
      id: "det-ds",
      fields: [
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
          id: "rev",
          label: "Revenue",
          type: "decimal",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { month: "2026-09-01", region: "East", rev: "1000.25" },
        { month: "2026-09-01", region: "West", rev: "500.50" },
        { month: "2026-10-01", region: "East", rev: "1400.75" },
        { month: "2026-10-01", region: "West", rev: "500.50" },
      ],
    });

    const snapshot = JSON.stringify(ds);
    const first = explainChange(ds, {
      measure: "rev",
      compareField: "month",
      baseline: "2026-09-01",
      current: "2026-10-01",
      format: { locale: "de-DE" },
    });
    const second = explainChange(ds, {
      measure: "rev",
      compareField: "month",
      baseline: "2026-09-01",
      current: "2026-10-01",
      format: { locale: "de-DE" },
    });

    assertValidResult(first);
    assertValidWaterfall(first);
    expect(first).toEqual(second);
    expect(JSON.stringify(ds)).toBe(snapshot);
    expect(first.netDelta).toBe(400.5);
    expect(first.uiSummary.formattedNetDelta).toContain("400,5");
  });
});

describe("explainChange — PR #52 regression suite (reconciliation, precision, overflow, privacy, options)", () => {
  it("reconciles ratio PVM decomposition when null dimension rows appear in current period (Blocking #1)", () => {
    // Baseline A=1/2 (50%), current A=0/2 + null=8/8 -> overall 8/10 (80%), netDelta = +30 pp.
    const ds = dataset({
      id: "ratio-null-dim",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: true },
        { id: "num", label: "Converted", type: "number", role: "measure", nullable: false },
        { id: "den", label: "Total", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", num: 1, den: 2 },
        { p: "C", seg: "A", num: 0, den: 2 },
        { p: "C", seg: null, num: 8, den: 8 },
      ],
    });

    const res = explainChange(ds, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });

    assertValidResult(res);
    assertValidWaterfall(res);

    const floatTol = 16 * Number.EPSILON;
    expect(res.baselineTotal).toBe(0.5);
    expect(res.currentTotal).toBe(0.8);
    expect(Math.abs(res.netDelta! - 0.3)).toBeLessThan(floatTol);

    const primary = res.primaryDimension!;
    expect(primary.baselineTotal).toBe(res.baselineTotal);
    expect(primary.currentTotal).toBe(res.currentTotal);
    expect(primary.netDelta).toBe(res.netDelta);

    const unattr = primary.drivers.find((d) => d.rawValue === null)!;
    const segA = primary.drivers.find((d) => d.rawValue === "A")!;
    expect(unattr).toBeDefined();
    expect(Math.abs(unattr.mixContribution! - 0.4)).toBeLessThan(floatTol);
    expect(unattr.rateContribution).toBe(0);
    expect(Math.abs(segA.rateContribution! - -0.1)).toBeLessThan(floatTol);
    expect(segA.mixContribution).toBe(0);

    expect(Math.abs(res.mixEffectTotal! - 0.4)).toBeLessThan(floatTol);
    expect(Math.abs(res.rateEffectTotal! - -0.1)).toBeLessThan(floatTol);
    expect(Math.abs(res.mixEffectTotal! + res.rateEffectTotal! - res.netDelta!)).toBeLessThan(
      floatTol,
    );

    const wfRows = res.waterfall!.dataset.rows;
    expect(wfRows[0]?.value).toBe(0.5);
    expect(wfRows[wfRows.length - 1]?.value).toBe(0.8);
    expect(res.modelFacts.hasNullRows).toBe(true);
    expect(res.warnings.some((w) => w.code === "null-dimension-unattributed")).toBe(true);
  });

  it("accumulates scientific notation and decimals without independent rounding or phantom Other bars (Blocking #2)", () => {
    // Counterexample 2a: Baseline A=0, current A=4e-7, B=4e-7
    const sciDs = dataset({
      id: "sci-small",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "v", label: "Value", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", v: 0 },
        { p: "C", seg: "A", v: 4e-7 },
        { p: "C", seg: "B", v: 4e-7 },
      ],
    });

    const sciRes = explainChange(sciDs, {
      measure: "v",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(sciRes);
    assertValidWaterfall(sciRes);

    expect(sciRes.baselineTotal).toBe(0);
    expect(sciRes.currentTotal).toBe(8e-7);
    expect(sciRes.netDelta).toBe(8e-7);
    const sciDim = sciRes.primaryDimension!;
    expect(sciDim.otherCount).toBe(0);
    expect(sciDim.otherDelta).toBe(0);
    expect(sciDim.drivers.map((d) => d.delta)).toEqual([4e-7, 4e-7]);
    expect(sciDim.drivers.reduce((acc, d) => acc + d.delta, 0)).toBe(sciRes.netDelta);
    // Waterfall must have exactly Start + A + B + Total (NO phantom Other bar).
    expect(sciRes.waterfall!.dataset.rows).toHaveLength(4);
    expect(sciRes.waterfall!.dataset.rows.some((r) => String(r.step).startsWith("Other"))).toBe(
      false,
    );

    // Counterexample 2b: Decimal 0.1 + 0.2 === 0.3 in exact decimal accumulation (no 0.30000000000000004 drift)
    const decDs = dataset({
      id: "dec-01-02",
      fields: sciDs.fields,
      rows: [
        { p: "B", seg: "A", v: 0 },
        { p: "B", seg: "B", v: 0 },
        { p: "C", seg: "A", v: 0.1 },
        { p: "C", seg: "B", v: 0.2 },
      ],
    });
    const decRes = explainChange(decDs, {
      measure: "v",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(decRes);
    assertValidWaterfall(decRes);
    expect(decRes.baselineTotal).toBe(0);
    expect(decRes.currentTotal).toBe(0.3);
    expect(decRes.netDelta).toBe(0.3);
    expect(decRes.primaryDimension!.otherCount).toBe(0);
    expect(decRes.primaryDimension!.otherDelta).toBe(0);
    expect(decRes.primaryDimension!.drivers.find((d) => d.label === "A")?.delta).toBe(0.1);
    expect(decRes.primaryDimension!.drivers.find((d) => d.label === "B")?.delta).toBe(0.2);
    expect(decRes.waterfall!.dataset.rows).toHaveLength(4);

    // Zero-net decimal cancellation: 0.1 + 0.2 vs 0.3 + 0 -> netDelta === 0 exactly
    const cancelDs = dataset({
      id: "dec-cancel",
      fields: sciDs.fields,
      rows: [
        { p: "B", seg: "A", v: 0.1 },
        { p: "B", seg: "B", v: 0.2 },
        { p: "C", seg: "A", v: 0.3 },
        { p: "C", seg: "B", v: 0 },
      ],
    });
    const cancelRes = explainChange(cancelDs, {
      measure: "v",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(cancelRes);
    assertValidWaterfall(cancelRes);
    expect(cancelRes.baselineTotal).toBe(0.3);
    expect(cancelRes.currentTotal).toBe(0.3);
    expect(cancelRes.netDelta).toBe(0);
    expect(cancelRes.modelFacts.direction).toBe("flat");
    for (const d of cancelRes.primaryDimension!.drivers) {
      expect(d.contributionPct).toBeNull();
    }
  });

  it("applies scale-aware numerical zero in ratio mode so equal rates never yield astronomical contributionPct (Blocking #3)", () => {
    // Baseline A=0.1/1, B=0.2/1 -> R0 = 0.15; Current A=0.3/1, B=0/1 -> R1 = 0.15.
    const ds = dataset({
      id: "ratio-equal-rates",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "num", label: "Num", type: "number", role: "measure", nullable: false },
        { id: "den", label: "Den", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", num: 0.1, den: 1 },
        { p: "B", seg: "B", num: 0.2, den: 1 },
        { p: "C", seg: "A", num: 0.3, den: 1 },
        { p: "C", seg: "B", num: 0, den: 1 },
      ],
    });

    const res = explainChange(ds, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });

    assertValidResult(res);
    assertValidWaterfall(res);

    expect(res.baselineTotal).toBe(0.15);
    expect(res.currentTotal).toBe(0.15);
    expect(res.netDelta).toBe(0);
    expect(res.modelFacts.direction).toBe("flat");
    expect(res.mixEffectTotal).toBe(0);
    expect(res.rateEffectTotal).toBe(0);
    expect(res.dominantEffect).toBe("balanced");
    for (const d of res.primaryDimension!.drivers) {
      expect(d.contributionPct).toBeNull();
      expect(d.formattedContributionPct).toBeNull();
    }

    // Also verify mathematically equal decimal-fraction ratios where float division differs
    // (0.1 / 0.3 === 0.33333333333333337 vs 1 / 3 === 0.3333333333333333 in raw IEEE-754)
    const exactFracDs = dataset({
      id: "ratio-exact-frac-equal",
      fields: ds.fields,
      rows: [
        { p: "B", seg: "A", num: 0.1, den: 0.3 },
        { p: "B", seg: "B", num: 0, den: 0.3 },
        { p: "C", seg: "A", num: 1, den: 3 },
        { p: "C", seg: "B", num: 0, den: 3 },
      ],
    });
    const exactFracRes = explainChange(exactFracDs, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(exactFracRes);
    expect(exactFracRes.netDelta).toBe(0);
    expect(exactFracRes.mixEffectTotal).toBe(0);
    expect(exactFracRes.rateEffectTotal).toBe(0);
    expect(exactFracRes.modelFacts.direction).toBe("flat");
    for (const d of exactFracRes.primaryDimension!.drivers) {
      expect(d.contributionPct).toBeNull();
    }
  });

  it("handles subnormal denominators and overflowing segment rates without NaN or schema failure (Blocking #4)", () => {
    // Entering segment with subnormal denominator: r1 = 1/5e-324 = Infinity, w1 = 0 -> 0*Infinity hazard.
    const enterDs = dataset({
      id: "ratio-subnormal-enter",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "num", label: "Num", type: "number", role: "measure", nullable: false },
        { id: "den", label: "Den", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", num: 1, den: 10 },
        { p: "C", seg: "A", num: 1, den: 10 },
        { p: "C", seg: "New", num: 1, den: 5e-324 },
      ],
    });

    const enterRes = explainChange(enterDs, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(enterRes);
    assertValidWaterfall(enterRes);

    const floatTol = 16 * Number.EPSILON;
    expect(enterRes.baselineTotal).toBe(0.1);
    expect(enterRes.currentTotal).toBe(0.2);
    expect(Math.abs(enterRes.netDelta! - 0.1)).toBeLessThan(floatTol);

    const newDrv = enterRes.primaryDimension!.drivers.find((d) => d.label === "New")!;
    expect(newDrv.baselineValue).toBeNull();
    expect(newDrv.currentValue).toBeNull();
    expect(Math.abs(newDrv.mixContribution! - 0.1)).toBeLessThan(floatTol);
    expect(newDrv.rateContribution).toBe(0);
    expect(Math.abs(newDrv.totalContribution! - 0.1)).toBeLessThan(floatTol);
    expect(enterRes.warnings.some((w) => w.code === "unrepresentable-segment-rate")).toBe(true);

    // Exiting mirror: Baseline A=1/10, Old=1/5e-324 -> Current A=1/10
    const exitDs = dataset({
      id: "ratio-subnormal-exit",
      fields: enterDs.fields,
      rows: [
        { p: "B", seg: "A", num: 1, den: 10 },
        { p: "B", seg: "Old", num: 1, den: 5e-324 },
        { p: "C", seg: "A", num: 1, den: 10 },
      ],
    });
    const exitRes = explainChange(exitDs, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(exitRes);
    expect(Math.abs(exitRes.netDelta! - -0.1)).toBeLessThan(floatTol);
    expect(Math.abs(exitRes.mixEffectTotal! - -0.1)).toBeLessThan(floatTol);
    expect(exitRes.warnings.some((w) => w.code === "unrepresentable-segment-rate")).toBe(true);

    // Continuing mirror: Baseline A=1/10, Tiny=1/5e-324 -> Current A=1/10, Tiny=2/5e-324
    const contDs = dataset({
      id: "ratio-subnormal-cont",
      fields: enterDs.fields,
      rows: [
        { p: "B", seg: "A", num: 1, den: 10 },
        { p: "B", seg: "Tiny", num: 1, den: 5e-324 },
        { p: "C", seg: "A", num: 1, den: 10 },
        { p: "C", seg: "Tiny", num: 2, den: 5e-324 },
      ],
    });
    const contRes = explainChange(contDs, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(contRes);
    expect(Math.abs(contRes.netDelta! - 0.1)).toBeLessThan(floatTol);
    expect(
      Math.abs(contRes.mixEffectTotal! + contRes.rateEffectTotal! - contRes.netDelta!),
    ).toBeLessThan(floatTol);

    // Overall ratio overflow returns safe empty result with warning
    const overflowDs = dataset({
      id: "ratio-overall-overflow",
      fields: enterDs.fields,
      rows: [
        { p: "B", seg: "A", num: 1, den: 5e-324 },
        { p: "C", seg: "A", num: 1, den: 10 },
      ],
    });
    const overflowRes = explainChange(overflowDs, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(overflowRes);
    expect(overflowRes.waterfall).toBeNull();
    expect(overflowRes.warnings.some((w) => w.code === "numeric-overflow")).toBe(true);
  });

  it("omits waterfall with precision warning when catastrophic cancellation fails validateChart (Blocking #5)", () => {
    // Baseline X=0, current X=1e12, Y=-999999999999.99, maxDrivers=1.
    // Exact netDelta = 0.01, but float64 running sum 0 + 1e12 - 999999999999.99 = 0.010009765625
    // exceeds validateChart's 1e-6 tolerance.
    const ds = dataset({
      id: "catastrophic-wf",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "v", label: "Value", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "X", v: 0 },
        { p: "C", seg: "X", v: 1e12 },
        { p: "C", seg: "Y", v: -999999999999.99 },
      ],
    });

    const res = explainChange(ds, {
      measure: "v",
      compareField: "p",
      baseline: "B",
      current: "C",
      maxDrivers: 1,
    });

    assertValidResult(res);
    expect(res.baselineTotal).toBe(0);
    expect(res.currentTotal).toBe(0.01);
    expect(res.netDelta).toBe(0.01);
    expect(res.primaryDimension!.drivers).toHaveLength(1);
    expect(res.primaryDimension!.drivers[0]!.delta).toBe(1e12);
    expect(res.primaryDimension!.otherCount).toBe(1);
    expect(res.primaryDimension!.otherDelta).toBe(-999999999999.99);
    expect(res.waterfall).toBeNull();
    expect(res.warnings.some((w) => w.code === "waterfall-precision-mismatch")).toBe(true);
    expect(res.uiSummary.cautions.some((c) => c.includes("Waterfall bridge omitted"))).toBe(true);
  });

  it("masks all dimension IDs in modelFacts by default unless explicitly allowlisted via approvedModelFieldIds (Round 2 #6)", () => {
    const ds = dataset({
      id: "privacy-dim-id",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        {
          id: "Acme_9876543",
          label: "Account",
          type: "string",
          role: "dimension",
          nullable: false,
        },
        { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", Acme_9876543: "Alpha", rev: 100 },
        { p: "B", Acme_9876543: "Beta", rev: 100 },
        { p: "C", Acme_9876543: "Alpha", rev: 180 },
        { p: "C", Acme_9876543: "Beta", rev: 100 },
      ],
    });

    // Default behavior masks numeric-ID-bearing field IDs automatically
    const defaultRes = explainChange(ds, {
      measure: "rev",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(defaultRes);
    expect(defaultRes.modelFacts.primaryDimensionId).toBe("dim_0");
    expect(JSON.stringify(defaultRes.modelFacts)).not.toContain("Acme_9876543");
    expect(JSON.stringify(defaultRes.modelFacts)).not.toContain("9876543");

    // Default behavior ALSO masks non-numeric entity-bearing IDs like "Acme_Corp" without needing opaqueModelFieldIds
    const entityDs = dataset({
      id: "privacy-opaque",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "Acme_Corp", label: "Entity", type: "string", role: "dimension", nullable: false },
        { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", Acme_Corp: "A", rev: 100 },
        { p: "B", Acme_Corp: "B", rev: 100 },
        { p: "C", Acme_Corp: "A", rev: 150 },
        { p: "C", Acme_Corp: "B", rev: 100 },
      ],
    });

    const entityDefaultRes = explainChange(entityDs, {
      measure: "rev",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(entityDefaultRes);
    expect(entityDefaultRes.modelFacts.primaryDimensionId).toBe("dim_0");
    expect(JSON.stringify(entityDefaultRes.modelFacts)).not.toContain("Acme_Corp");
    // Browser-facing breakdown still exposes the real dimension metadata and driver labels
    expect(entityDefaultRes.primaryDimension?.dimensionId).toBe("Acme_Corp");
    expect(entityDefaultRes.primaryDimension?.drivers[0]?.label).toBe("A");

    // Allowlist permits only explicitly approved IDs verbatim
    const deniedRes = explainChange(entityDs, {
      measure: "rev",
      compareField: "p",
      baseline: "B",
      current: "C",
      approvedModelFieldIds: ["region", "channel"],
    });
    assertValidResult(deniedRes);
    expect(deniedRes.modelFacts.primaryDimensionId).toBe("dim_0");
    expect(JSON.stringify(deniedRes.modelFacts)).not.toContain("Acme_Corp");

    const allowedRes = explainChange(entityDs, {
      measure: "rev",
      compareField: "p",
      baseline: "B",
      current: "C",
      approvedModelFieldIds: ["Acme_Corp"],
    });
    assertValidResult(allowedRes);
    expect(allowedRes.modelFacts.primaryDimensionId).toBe("Acme_Corp");

    // Explicit opaqueModelFieldIds overrides approvedModelFieldIds
    const forcedOpaqueRes = explainChange(entityDs, {
      measure: "rev",
      compareField: "p",
      baseline: "B",
      current: "C",
      approvedModelFieldIds: ["Acme_Corp"],
      opaqueModelFieldIds: true,
    });
    assertValidResult(forcedOpaqueRes);
    expect(forcedOpaqueRes.modelFacts.primaryDimensionId).toBe("dim_0");
    expect(JSON.stringify(forcedOpaqueRes.modelFacts)).not.toContain("Acme_Corp");
  });

  it("parses validated >15-digit decimal strings directly without dropping rows (Round 2 #1)", () => {
    const ds = dataset({
      id: "high-prec-decimals",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        {
          id: "amt",
          label: "Amount",
          type: "decimal",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        { p: "B", seg: "A", amt: "0" },
        { p: "B", seg: "B", amt: "0" },
        { p: "B", seg: "C", amt: "0" },
        { p: "C", seg: "A", amt: "42" },
        { p: "C", seg: "B", amt: "1.0000000000000001" },
        { p: "C", seg: "C", amt: "0.9999999999999999" },
      ],
    });

    expect(validateDataset(ds).ok).toBe(true);
    const res = explainChange(ds, {
      measure: "amt",
      compareField: "p",
      baseline: "B",
      current: "C",
    });

    assertValidResult(res);
    assertValidWaterfall(res);
    expect(res.nullRowsSkipped).toBe(0);
    expect(res.baselineRowCount).toBe(3);
    expect(res.currentRowCount).toBe(3);
    expect(res.baselineTotal).toBe(0);
    expect(res.currentTotal).toBe(44);
    expect(res.netDelta).toBe(44);
    expect(res.modelFacts.hasNullRows).toBe(false);
    expect(res.warnings.some((w) => w.code === "null-rows-skipped")).toBe(false);
  });

  it("preserves exact rational PVM reconciliation under cancellation and rejects irreconcilable float64 cancellation (Round 2 #2)", () => {
    // Counterexample A: Unit denominators, baseline [0,0,0], current [1e12, -1e12, 1] -> netDelta = 1/3
    const cancelUnitDs = dataset({
      id: "ratio-unit-cancel",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "num", label: "Num", type: "number", role: "measure", nullable: false },
        { id: "den", label: "Den", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", num: 0, den: 1 },
        { p: "B", seg: "B", num: 0, den: 1 },
        { p: "B", seg: "C", num: 0, den: 1 },
        { p: "C", seg: "A", num: 1e12, den: 1 },
        { p: "C", seg: "B", num: -1e12, den: 1 },
        { p: "C", seg: "C", num: 1, den: 1 },
      ],
    });

    const cancelUnitRes = explainChange(cancelUnitDs, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(cancelUnitRes);
    assertValidWaterfall(cancelUnitRes);

    const floatTol = 16 * Number.EPSILON;
    expect(cancelUnitRes.baselineTotal).toBe(0);
    expect(Math.abs(cancelUnitRes.currentTotal! - 1 / 3)).toBeLessThan(floatTol);
    expect(Math.abs(cancelUnitRes.netDelta! - 1 / 3)).toBeLessThan(floatTol);
    expect(cancelUnitRes.mixEffectTotal).toBe(0);
    expect(Math.abs(cancelUnitRes.rateEffectTotal! - 1 / 3)).toBeLessThan(floatTol);
    expect(
      Math.abs(
        cancelUnitRes.mixEffectTotal! + cancelUnitRes.rateEffectTotal! - cancelUnitRes.netDelta!,
      ),
    ).toBeLessThan(floatTol);
    expect(cancelUnitRes.dominantEffect).toBe("rate");

    const unitDim = cancelUnitRes.primaryDimension!;
    const unitDriverSum = unitDim.drivers.reduce((acc, d) => acc + d.delta, 0) + unitDim.otherDelta;
    expect(Math.abs(unitDriverSum - cancelUnitRes.netDelta!)).toBeLessThan(floatTol);

    // Counterexample B: Continuing segment A (1 / 1e-20 -> 4 / 1) & B (0 / 1 -> 0 / 1).
    // Exact netDelta = 1, exact mix ≈ +5e19 - 1, exact rate = 2 - 5e19; in IEEE-754 float64
    // +5e19 + (-5e19) = 0 !== 1, so the engine must reject the irreconcilable breakdown with
    // ratio-precision-mismatch instead of returning contradictory numbers.
    const contCancelDs = dataset({
      id: "ratio-cont-cancel",
      fields: cancelUnitDs.fields,
      rows: [
        { p: "B", seg: "A", num: 1, den: 1e-20 },
        { p: "B", seg: "B", num: 0, den: 1 },
        { p: "C", seg: "A", num: 4, den: 1 },
        { p: "C", seg: "B", num: 0, den: 1 },
      ],
    });
    const contCancelRes = explainChange(contCancelDs, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(contCancelRes);
    expect(contCancelRes.baselineTotal).toBe(1);
    expect(contCancelRes.currentTotal).toBe(2);
    expect(contCancelRes.netDelta).toBe(1);
    expect(contCancelRes.primaryDimension).toBeNull();
    expect(contCancelRes.dimensions).toEqual([]);
    expect(contCancelRes.mixEffectTotal).toBeUndefined();
    expect(contCancelRes.rateEffectTotal).toBeUndefined();
    expect(contCancelRes.dominantEffect).toBeUndefined();
    expect(contCancelRes.waterfall).toBeNull();
    expect(contCancelRes.warnings.some((w) => w.code === "ratio-precision-mismatch")).toBe(true);

    // Continuing tiny-denominator segment WITHOUT catastrophic mix/rate cancellation reconciles cleanly
    const contCleanDs = dataset({
      id: "ratio-cont-clean",
      fields: cancelUnitDs.fields,
      rows: [
        { p: "B", seg: "A", num: 1, den: 1e-20 },
        { p: "B", seg: "B", num: 0, den: 1 },
        { p: "C", seg: "A", num: 2, den: 1e-20 },
        { p: "C", seg: "B", num: 0, den: 1 },
      ],
    });
    const contCleanRes = explainChange(contCleanDs, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(contCleanRes);
    assertValidWaterfall(contCleanRes);
    expect(contCleanRes.netDelta).toBe(1);
    expect(contCleanRes.mixEffectTotal).toBe(0);
    expect(contCleanRes.rateEffectTotal).toBe(1);
    expect(contCleanRes.primaryDimension!.drivers.reduce((acc, d) => acc + d.delta, 0)).toBe(1);
  });

  it("ranks drivers strictly by exact descending |delta| without collapsing -1 into 0 (Round 2 #4)", () => {
    const ds = dataset({
      id: "driver-order-exact",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "v", label: "Value", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", v: 0 },
        { p: "B", seg: "B", v: 0 },
        { p: "B", seg: "C", v: 0 },
        { p: "C", seg: "A", v: 0 },
        { p: "C", seg: "B", v: -1 },
        { p: "C", seg: "C", v: 1e12 },
      ],
    });

    const res = explainChange(ds, {
      measure: "v",
      compareField: "p",
      baseline: "B",
      current: "C",
      maxDrivers: 2,
    });

    assertValidResult(res);
    const primary = res.primaryDimension!;
    expect(primary.drivers).toHaveLength(2);
    expect(primary.drivers.map((d) => d.label)).toEqual(["C", "B"]);
    expect(primary.drivers.map((d) => d.delta)).toEqual([1e12, -1]);
    expect(primary.otherCount).toBe(1);
    expect(primary.otherDelta).toBe(0);
  });

  it("classifies direction as 'up' or 'down' when relative change overflows Infinity (Round 2 #5)", () => {
    const upDs = dataset({
      id: "dir-overflow-up",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "v", label: "Value", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", v: 5e-324 },
        { p: "C", seg: "A", v: 1 },
      ],
    });

    const upRes = explainChange(upDs, {
      measure: "v",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(upRes);
    expect(upRes.baselineTotal).toBe(5e-324);
    expect(upRes.currentTotal).toBe(1);
    expect(upRes.netDelta).toBe(1);
    expect(upRes.netDeltaPct).toBeNull();
    expect(upRes.modelFacts.direction).toBe("up");

    const downDs = dataset({
      id: "dir-overflow-down",
      fields: upDs.fields,
      rows: [
        { p: "B", seg: "A", v: 5e-324 },
        { p: "C", seg: "A", v: -1 },
      ],
    });
    const downRes = explainChange(downDs, {
      measure: "v",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(downRes);
    expect(downRes.netDeltaPct).toBeNull();
    expect(downRes.modelFacts.direction).toBe("down");
  });

  it("preserves exact PVM effects on large baselines without scale-based snap-to-zero (Round 3 #1)", () => {
    // Baseline: A=999999999998/1, B=1000000000002/1 -> R0 = 1e12
    // Current:  A=999999999999/1, B=3000000000009/3 -> R1 = 1e12 + 2
    // Exact: netDelta = 2, mixEffectTotal = 1, rateEffectTotal = 1 (A: mix 0.5, rate 0.25; B: mix 0.5, rate 0.75)
    const ds = dataset({
      id: "pvm-large-scale-exact",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "num", label: "Num", type: "number", role: "measure", nullable: false },
        { id: "den", label: "Den", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", num: 999999999998, den: 1 },
        { p: "B", seg: "B", num: 1000000000002, den: 1 },
        { p: "C", seg: "A", num: 999999999999, den: 1 },
        { p: "C", seg: "B", num: 3000000000009, den: 3 },
      ],
    });

    expect(validateDataset(ds).ok).toBe(true);
    const res = explainChange(ds, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });

    assertValidResult(res);
    assertValidWaterfall(res);
    expect(res.warnings).toEqual([]);
    expect(res.baselineTotal).toBe(1e12);
    expect(res.currentTotal).toBe(1e12 + 2);
    expect(res.netDelta).toBe(2);
    expect(res.mixEffectTotal).toBe(1);
    expect(res.rateEffectTotal).toBe(1);
    expect(res.dominantEffect).toBe("balanced");

    const primary = res.primaryDimension!;
    const segA = primary.drivers.find((d) => d.label === "A")!;
    const segB = primary.drivers.find((d) => d.label === "B")!;
    expect(segA.mixContribution).toBe(0.5);
    expect(segA.rateContribution).toBe(0.25);
    expect(segA.totalContribution).toBe(0.75);
    expect(segA.rateDelta).toBe(1);
    expect(segB.mixContribution).toBe(0.5);
    expect(segB.rateContribution).toBe(0.75);
    expect(segB.totalContribution).toBe(1.25);
    expect(segB.rateDelta).toBe(1);
  });

  it("rounds exact rationals to IEEE-754 binary64 with exact round-half-to-even (Round 3 #2)", () => {
    // Counterexample: 2^52 / MAX_SAFE_INTEGER is strictly above 0.5 + 2^-54 -> 0.5000000000000001
    const exactHalfPlus = rationalToNumber({
      num: 1n << 52n,
      den: BigInt(Number.MAX_SAFE_INTEGER),
    });
    expect(exactHalfPlus).toBe(2 ** 52 / Number.MAX_SAFE_INTEGER);
    expect(exactHalfPlus).toBe(0.5000000000000001);

    // Exact midpoint tie-to-even: 0.5 + 2^-54 rounds to even 0.5; 0.5 + 3*2^-54 rounds up to 0.5 + 2^-52
    expect(rationalToNumber({ num: (1n << 53n) + 1n, den: 1n << 54n })).toBe(0.5);
    expect(rationalToNumber({ num: (1n << 53n) + 3n, den: 1n << 54n })).toBe(0.5 + 2 ** -52);

    // Subnormal boundaries: exact half of MIN_VALUE ties to 0; strictly above rounds to MIN_VALUE
    expect(rationalToNumber({ num: 1n, den: 1n << 1075n })).toBe(0);
    expect(rationalToNumber({ num: (1n << 100n) + 1n, den: 1n << 1175n })).toBe(Number.MIN_VALUE);
    expect(rationalToNumber({ num: (1n << 52n) - 1n, den: 1n << 1074n })).toBe(
      (2 ** 52 - 1) * 2 ** -1074,
    );
    expect(rationalToNumber({ num: 1n << 52n, den: 1n << 1074n })).toBe(2 ** -1022);

    // Overflow boundary: MAX_VALUE exact, 2^1024 -> Infinity
    expect(
      rationalToNumber({
        num: ((1n << 53n) - 1n) << 971n,
        den: 1n,
      }),
    ).toBe(Number.MAX_VALUE);
    expect(rationalToNumber({ num: 1n << 1024n, den: 1n })).toBe(Number.POSITIVE_INFINITY);

    // End-to-end ratio mode check with 2^52 / MAX_SAFE_INTEGER
    const ds = dataset({
      id: "ratio-half-even-e2e",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "num", label: "Num", type: "number", role: "measure", nullable: false },
        { id: "den", label: "Den", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", num: 0, den: 1 },
        { p: "C", seg: "A", num: 2 ** 52, den: Number.MAX_SAFE_INTEGER },
      ],
    });
    const res = explainChange(ds, {
      measure: "num",
      denominator: "den",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(res);
    expect(res.currentTotal).toBe(0.5000000000000001);
    expect(res.netDelta).toBe(0.5000000000000001);
  });

  it("supports validated >1000-digit decimal strings without dropping them as null (Round 3 #3)", () => {
    const longDecimal = `1.${"0".repeat(1000)}1`;
    const ds = dataset({
      id: "long-validated-decimal",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        {
          id: "amt",
          label: "Amount",
          type: "decimal",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        { p: "B", seg: "A", amt: "0" },
        { p: "B", seg: "B", amt: "0" },
        { p: "C", seg: "A", amt: "42" },
        { p: "C", seg: "B", amt: longDecimal },
      ],
    });

    expect(validateDataset(ds).ok).toBe(true);
    const res = explainChange(ds, {
      measure: "amt",
      compareField: "p",
      baseline: "B",
      current: "C",
    });

    assertValidResult(res);
    assertValidWaterfall(res);
    expect(res.nullRowsSkipped).toBe(0);
    expect(res.baselineTotal).toBe(0);
    expect(res.currentTotal).toBe(43);
    expect(res.netDelta).toBe(43);
    expect(res.modelFacts.hasNullRows).toBe(false);
    expect(res.warnings.some((w) => w.code === "null-rows-skipped")).toBe(false);

    // Extremely long decimal beyond the 10,000-digit safety cap emits numeric-overflow (never nullRowsSkipped)
    const extremeDecimal = `1.${"0".repeat(10_500)}1`;
    const extremeDs = dataset({
      id: "extreme-decimal-cap",
      fields: ds.fields,
      rows: [
        { p: "B", seg: "A", amt: "0" },
        { p: "C", seg: "A", amt: extremeDecimal },
      ],
    });
    const extremeRes = explainChange(extremeDs, {
      measure: "amt",
      compareField: "p",
      baseline: "B",
      current: "C",
    });
    assertValidResult(extremeRes);
    expect(extremeRes.nullRowsSkipped).toBe(0);
    expect(extremeRes.warnings.some((w) => w.code === "numeric-overflow")).toBe(true);
  });

  it("rejects invalid maxDrivers numeric options cleanly without throwing (Nit #2)", () => {
    const ds = dataset({
      id: "invalid-opt-explain",
      fields: [
        { id: "p", label: "Period", type: "string", role: "dimension", nullable: false },
        { id: "seg", label: "Segment", type: "string", role: "dimension", nullable: false },
        { id: "rev", label: "Revenue", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { p: "B", seg: "A", rev: 100 },
        { p: "C", seg: "A", rev: 150 },
      ],
    });

    for (const badMax of [Number.POSITIVE_INFINITY, Number.NaN, -1, 2.5, 100_000]) {
      const res = explainChange(ds, {
        measure: "rev",
        compareField: "p",
        baseline: "B",
        current: "C",
        maxDrivers: badMax,
      });
      assertValidResult(res);
      expect(res.waterfall).toBeNull();
      expect(res.warnings.some((w) => w.code === "invalid-option")).toBe(true);
    }
  });
});
