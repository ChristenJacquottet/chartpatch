import { describe, expect, it } from "vitest";
import {
  DetectAnomaliesModelSummarySchema,
  DetectAnomaliesResultSchema,
  detectAnomalies,
} from "../src/index.js";
import { dataset } from "./helpers.js";

function assertValidResult(res: ReturnType<typeof detectAnomalies>) {
  const parsed = DetectAnomaliesResultSchema.safeParse(res);
  expect(parsed.success).toBe(true);
  const summaryParsed = DetectAnomaliesModelSummarySchema.safeParse(res.modelSummary);
  expect(summaryParsed.success).toBe(true);
  const serialized = JSON.stringify(res);
  expect(serialized).not.toContain("NaN");
  expect(serialized).not.toContain("Infinity");
}

function makeTimeSeries(values: (number | null)[], id = "ts-ds") {
  return dataset({
    id,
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
        id: "value",
        label: "Revenue",
        type: "number",
        role: "measure",
        nullable: true,
        unit: "currency",
        currency: "USD",
        aggregation: "sum",
      },
    ],
    rows: values.map((value, i) => ({
      day: `2026-01-${String(i + 1).padStart(2, "0")}`,
      value,
    })),
  });
}

describe("detectAnomalies — rolling MAD robustness against growth and seasonality", () => {
  it("produces ZERO false positives on monotonic linear growth", () => {
    // Global static z-score would misclassify tails; rolling median + MAD produces 0 false positives.
    const linear = Array.from({ length: 20 }, (_, i) => 100 + i * 10);
    const ds = makeTimeSeries(linear, "linear-growth");

    const res = detectAnomalies(ds, { measure: "value", timeField: "day" });
    assertValidResult(res);
    expect(res.anomalies).toEqual([]);
    expect(res.evaluatedPoints).toBe(20);
    expect(res.nullGapCount).toBe(0);
    expect(res.modelSummary).toEqual({
      anomalyCount: 0,
      directions: [],
      hasNullGaps: false,
      isPartialData: false,
    });
  });

  it("produces ZERO false positives on smooth exponential growth", () => {
    const expSeries = Array.from({ length: 15 }, (_, i) => Number((100 * 1.15 ** i).toFixed(2)));
    const ds = makeTimeSeries(expSeries, "exp-growth");

    const res = detectAnomalies(ds, { measure: "value", timeField: "day" });
    assertValidResult(res);
    expect(res.anomalies).toEqual([]);
    expect(res.modelSummary.anomalyCount).toBe(0);
  });

  it("detects an injected spike and an injected drop accurately without shadow false positives", () => {
    const baseline = [100, 102, 98, 101, 99, 100, 101, 99, 100, 102, 98, 100];

    // Single injected spike at rowIndex 6
    const spiked = [...baseline];
    spiked[6] = 260;
    const spikeRes = detectAnomalies(makeTimeSeries(spiked, "spike-ds"), {
      measure: "value",
      timeField: "day",
    });
    assertValidResult(spikeRes);
    expect(spikeRes.anomalies).toHaveLength(1);
    expect(spikeRes.anomalies[0]?.rowIndex).toBe(6);
    expect(spikeRes.anomalies[0]?.direction).toBe("spike");
    expect(spikeRes.anomalies[0]?.expected).toBeCloseTo(100, 1);
    expect(spikeRes.anomalies[0]?.deviation).toBeCloseTo(160, 1);
    expect(spikeRes.anomalies[0]?.score).toBeGreaterThanOrEqual(3.5);
    expect(spikeRes.anomalies[0]?.method).toBe("rolling-mad");
    expect(spikeRes.modelSummary).toEqual({
      anomalyCount: 1,
      directions: ["spike"],
      hasNullGaps: false,
      isPartialData: false,
    });

    // Single injected drop at rowIndex 8
    const dropped = [...baseline];
    dropped[8] = 20;
    const dropRes = detectAnomalies(makeTimeSeries(dropped, "drop-ds"), {
      measure: "value",
      timeField: "day",
    });
    assertValidResult(dropRes);
    expect(dropRes.anomalies).toHaveLength(1);
    expect(dropRes.anomalies[0]?.rowIndex).toBe(8);
    expect(dropRes.anomalies[0]?.direction).toBe("drop");
    expect(dropRes.anomalies[0]?.expected).toBeCloseTo(100, 1);
    expect(dropRes.modelSummary.directions).toEqual(["drop"]);

    // Spike injected on the final observation of a monotonic linear growth series
    const linearEndSpike = Array.from({ length: 12 }, (_, i) => 100 + i * 10);
    linearEndSpike[11] = 450;
    const endRes = detectAnomalies(makeTimeSeries(linearEndSpike, "end-spike"), {
      measure: "value",
      timeField: "day",
    });
    assertValidResult(endRes);
    expect(endRes.anomalies.map((a) => a.rowIndex)).toEqual([11]);
    expect(endRes.anomalies[0]?.direction).toBe("spike");
  });

  it("handles seasonal cycles via seasonLength without false positives and detects seasonal breaks", () => {
    // Quarterly cycle: Q4 is consistently ~2.5x normal quarters
    const seasonal = [100, 120, 110, 250, 105, 125, 115, 260, 110, 130, 120, 270];
    const cleanRes = detectAnomalies(makeTimeSeries(seasonal, "seasonal-clean"), {
      measure: "value",
      timeField: "day",
      seasonLength: 4,
    });
    assertValidResult(cleanRes);
    expect(cleanRes.anomalies).toEqual([]);

    // Now break Q4 in cycle 2 (rowIndex 7 drops from expected ~260 down to 110)
    const broken = [...seasonal];
    broken[7] = 110;
    const brokenRes = detectAnomalies(makeTimeSeries(broken, "seasonal-broken"), {
      measure: "value",
      timeField: "day",
      seasonLength: 4,
    });
    assertValidResult(brokenRes);
    expect(brokenRes.anomalies.map((a) => a.rowIndex)).toEqual([7]);
    expect(brokenRes.anomalies[0]?.direction).toBe("drop");
    expect(brokenRes.anomalies[0]?.expected).toBeGreaterThan(200);
  });
});

describe("detectAnomalies — MAD=0 fallback, constant baselines, period deltas, and null gaps", () => {
  it("falls back safely to rolling std-dev when MAD === 0 and handles constant baselines", () => {
    // Window around index 5 has 4 of 6 neighbors equal to 100 plus 98/102 wobble -> MAD === 0, stdDev > 0
    const madZeroSeries = [100, 100, 100, 100, 98, 200, 100, 100, 102, 100, 100];
    const res = detectAnomalies(makeTimeSeries(madZeroSeries, "mad-zero"), {
      measure: "value",
      timeField: "day",
      windowSize: 7,
    });
    assertValidResult(res);
    expect(res.anomalies.map((a) => a.rowIndex)).toEqual([5]);
    expect(res.anomalies[0]?.method).toBe("rolling-stddev");
    expect(res.anomalies[0]?.direction).toBe("spike");

    // Completely flat series -> 0 anomalies, no NaN
    const flat = [100, 100, 100, 100, 100, 100, 100, 100];
    const flatRes = detectAnomalies(makeTimeSeries(flat, "flat-series"), {
      measure: "value",
      timeField: "day",
    });
    assertValidResult(flatRes);
    expect(flatRes.anomalies).toEqual([]);

    // Strictly constant baseline with a single large spike -> detected with finite score
    const flatWithSpike = [100, 100, 100, 100, 500, 100, 100, 100, 100];
    const flatSpikeRes = detectAnomalies(makeTimeSeries(flatWithSpike, "flat-spike"), {
      measure: "value",
      timeField: "day",
    });
    assertValidResult(flatSpikeRes);
    expect(flatSpikeRes.anomalies.map((a) => a.rowIndex)).toEqual([4]);
    expect(flatSpikeRes.anomalies[0]?.direction).toBe("spike");
    expect(Number.isFinite(flatSpikeRes.anomalies[0]?.score)).toBe(true);
  });

  it("supports optional period-over-period delta anomalies without bridging null gaps", () => {
    // Step change from 100 to 250 at index 6
    const stepSeries = [100, 101, 99, 100, 101, 99, 250, 251, 249, 250, 251, 249];
    const res = detectAnomalies(makeTimeSeries(stepSeries, "step-change"), {
      measure: "value",
      timeField: "day",
      windowSize: 7,
      detectPeriodDelta: true,
    });
    assertValidResult(res);
    const stepAnomaly = res.anomalies.find((a) => a.rowIndex === 6);
    expect(stepAnomaly).toBeDefined();
    expect(stepAnomaly?.direction).toBe("spike");

    // Verify a null gap immediately before the jump prevents a fabricated period-over-period delta
    const gappedStep = [100, 100, 100, 100, 100, null, 250, 250, 250, 250, 250];
    const gappedRes = detectAnomalies(makeTimeSeries(gappedStep, "gapped-step"), {
      measure: "value",
      timeField: "day",
      windowSize: 7,
      detectPeriodDelta: true,
    });
    assertValidResult(gappedRes);
    expect(gappedRes.anomalies.some((a) => a.rowIndex === 6 && a.method === "period-delta")).toBe(
      false,
    );
    expect(gappedRes.modelSummary.hasNullGaps).toBe(true);
    expect(gappedRes.nullGapCount).toBe(1);
  });

  it("preserves null gaps honestly (never imputing 0) and detects real anomalies around them", () => {
    // If nulls were coerced to 0, baseline would shift downward and nulls themselves would flag as drops!
    const withNulls: (number | null)[] = [100, 102, null, 98, 101, null, 450, 99, 100, 101];
    const res = detectAnomalies(makeTimeSeries(withNulls, "null-gaps"), {
      measure: "value",
      timeField: "day",
    });

    assertValidResult(res);
    expect(res.nullGapCount).toBe(2);
    expect(res.evaluatedPoints).toBe(8);
    expect(res.modelSummary).toEqual({
      anomalyCount: 1,
      directions: ["spike"],
      hasNullGaps: true,
      isPartialData: false,
    });
    expect(res.warnings.some((w) => w.code === "null-gaps-preserved")).toBe(true);
    expect(res.anomalies).toHaveLength(1);
    expect(res.anomalies[0]?.rowIndex).toBe(6);
    // Exact median of 6 nearest non-null neighbors [98, 99, 100, 101, 101, 102] is 100.5 (never pulled toward 0)
    expect(res.anomalies[0]?.expected).toBeCloseTo(100.5, 6);
  });
});

describe("detectAnomalies — temporal rowIndex preservation, multi-series, privacy, and edge cases", () => {
  it("reports exact original rowIndex even when input temporal rows are unsorted", () => {
    const ds = dataset({
      id: "unsorted-ts",
      fields: [
        { id: "day", label: "Day", type: "date", role: "dimension", nullable: false },
        { id: "v", label: "Value", type: "number", role: "measure", nullable: false },
      ],
      // Chronologically 2026-01-05 (value 500) is rowIndex 2 in input!
      rows: [
        { day: "2026-01-08", v: 101 },
        { day: "2026-01-02", v: 99 },
        { day: "2026-01-05", v: 500 },
        { day: "2026-01-01", v: 100 },
        { day: "2026-01-04", v: 102 },
        { day: "2026-01-07", v: 100 },
        { day: "2026-01-03", v: 100 },
        { day: "2026-01-06", v: 98 },
      ],
    });

    const res = detectAnomalies(ds, { measure: "v", timeField: "day" });
    assertValidResult(res);
    expect(res.anomalies).toHaveLength(1);
    expect(res.anomalies[0]?.rowIndex).toBe(2);
    expect(res.anomalies[0]?.value).toBe(500);
    expect(res.anomalies[0]?.direction).toBe("spike");
  });

  it("evaluates series independently and keeps modelSummary strictly zero-row-safe", () => {
    const ds = dataset({
      id: "multi-series-canary",
      fields: [
        { id: "day", label: "Day", type: "date", role: "dimension", nullable: false },
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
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
        // East (~100) has a spike at 350 (rowIndex 4)
        { day: "2026-01-01", region: "CANARY_EAST", rev: 100 },
        { day: "2026-01-02", region: "CANARY_EAST", rev: 102 },
        { day: "2026-01-03", region: "CANARY_EAST", rev: 98 },
        { day: "2026-01-04", region: "CANARY_EAST", rev: 101 },
        { day: "2026-01-05", region: "CANARY_EAST", rev: 350 },
        { day: "2026-01-06", region: "CANARY_EAST", rev: 99 },
        { day: "2026-01-07", region: "CANARY_EAST", rev: 100 },
        // West (~9876543) has a drop at 1234567 (rowIndex 10)
        { day: "2026-01-01", region: "CANARY_WEST", rev: 9876543 },
        { day: "2026-01-02", region: "CANARY_WEST", rev: 9876500 },
        { day: "2026-01-03", region: "CANARY_WEST", rev: 9876600 },
        { day: "2026-01-04", region: "CANARY_WEST", rev: 1234567 },
        { day: "2026-01-05", region: "CANARY_WEST", rev: 9876510 },
        { day: "2026-01-06", region: "CANARY_WEST", rev: 9876550 },
        { day: "2026-01-07", region: "CANARY_WEST", rev: 9876520 },
      ],
    });

    const snapshot = JSON.stringify(ds);
    const res = detectAnomalies(ds, {
      measure: "rev",
      timeField: "day",
      seriesField: "region",
    });
    assertValidResult(res);
    expect(JSON.stringify(ds)).toBe(snapshot);

    expect(res.anomalies.map((a) => ({ idx: a.rowIndex, dir: a.direction }))).toEqual([
      { idx: 4, dir: "spike" },
      { idx: 10, dir: "drop" },
    ]);
    expect(res.modelSummary).toEqual({
      anomalyCount: 2,
      directions: ["drop", "spike"],
      hasNullGaps: false,
      isPartialData: false,
    });

    // Zero-row canary guarantee: modelSummary never leaks entity labels, dates, or values
    const serializedSummary = JSON.stringify(res.modelSummary);
    for (const canary of ["CANARY_EAST", "CANARY_WEST", "9876543", "1234567", "350", "2026-01"]) {
      expect(serializedSummary).not.toContain(canary);
    }
  });

  it("handles empty, too-small, partial, and unknown-field inputs safely", () => {
    const emptyRes = detectAnomalies(makeTimeSeries([], "empty"), { measure: "value" });
    assertValidResult(emptyRes);
    expect(emptyRes.anomalies).toEqual([]);
    expect(emptyRes.evaluatedPoints).toBe(0);

    const tinyRes = detectAnomalies(makeTimeSeries([10, 10, 9999], "tiny"), { measure: "value" });
    assertValidResult(tinyRes);
    expect(tinyRes.anomalies).toEqual([]);

    const partialDs = {
      ...makeTimeSeries([100, 101, 99, 100, 500, 101, 99], "partial-ts"),
      completeness: {
        status: "partial" as const,
        returnedRows: 7,
        totalRows: 50,
        reason: "limit" as const,
      },
    };
    const partialRes = detectAnomalies(partialDs, { measure: "value", timeField: "day" });
    assertValidResult(partialRes);
    expect(partialRes.modelSummary.isPartialData).toBe(true);
    expect(partialRes.warnings.some((w) => w.code === "partial-completeness")).toBe(true);

    const badFieldRes = detectAnomalies(partialDs, { measure: "missing_col" });
    assertValidResult(badFieldRes);
    expect(badFieldRes.warnings.some((w) => w.code === "unknown-field")).toBe(true);
  });
});

describe("detectAnomalies — PR #52 regression suite (discontinuities, symmetry, constant scores, options)", () => {
  it("retains an explicit discontinuity when a row has a null timestamp so period-delta never fires across the gap (Blocking #6)", () => {
    const values: (number | null)[] = [100, 100, 100, 100, 100, null, 250, 250, 250, 250, 250];
    const ds = dataset({
      id: "null-timestamp-gap",
      fields: [
        {
          id: "day",
          label: "Day",
          type: "date",
          role: "dimension",
          nullable: true,
          timeGrain: "day",
        },
        { id: "value", label: "Revenue", type: "number", role: "measure", nullable: true },
      ],
      rows: values.map((value, i) => ({
        day: i === 5 ? null : `2026-01-${String(i + 1).padStart(2, "0")}`,
        value,
      })),
    });

    const res = detectAnomalies(ds, {
      measure: "value",
      timeField: "day",
      windowSize: 7,
      detectPeriodDelta: true,
    });
    assertValidResult(res);
    expect(res.nullGapCount).toBe(1);
    expect(res.evaluatedPoints).toBe(10);
    expect(res.modelSummary.hasNullGaps).toBe(true);
    expect(res.anomalies.some((a) => a.rowIndex === 6 && a.method === "period-delta")).toBe(false);

    // Also verify when timestamp is null while measure is non-null, and when rows are shuffled
    const shuffledRows = [...ds.rows];
    const first = shuffledRows[0]!;
    shuffledRows[0] = shuffledRows[7]!;
    shuffledRows[7] = first;
    shuffledRows[5] = { day: null, value: 175 };
    const shuffledRes = detectAnomalies(
      { ...ds, id: "null-ts-shuffled", rows: shuffledRows },
      { measure: "value", timeField: "day", windowSize: 7, detectPeriodDelta: true },
    );
    assertValidResult(shuffledRes);
    expect(shuffledRes.anomalies.some((a) => a.method === "period-delta")).toBe(false);
    expect(shuffledRes.warnings.some((w) => w.code === "unorderable-timestamp-discontinuity")).toBe(
      true,
    );

    // Round 2 #3 counterexample: irregular descending January days [22,18,16,14,12,null,9,7,5,3,1]
    // with values [250,250,250,250,250,null,100,100,100,100,100] must produce ZERO false period-delta
    // anomalies, both in descending order and when shuffled.
    const irregularDays: (number | null)[] = [22, 18, 16, 14, 12, null, 9, 7, 5, 3, 1];
    const irregularValues: (number | null)[] = [
      250,
      250,
      250,
      250,
      250,
      null,
      100,
      100,
      100,
      100,
      100,
    ];
    const descIrregularDs = dataset({
      id: "irregular-desc-null-ts",
      fields: ds.fields,
      rows: irregularDays.map((d, i) => ({
        day: d === null ? null : `2026-01-${String(d).padStart(2, "0")}`,
        value: irregularValues[i]!,
      })),
    });

    const descIrregularRes = detectAnomalies(descIrregularDs, {
      measure: "value",
      timeField: "day",
      windowSize: 7,
      detectPeriodDelta: true,
    });
    assertValidResult(descIrregularRes);
    expect(descIrregularRes.nullGapCount).toBe(1);
    expect(descIrregularRes.anomalies.some((a) => a.method === "period-delta")).toBe(false);

    // Shuffled version of the exact same irregular dataset must ALSO suppress period-delta
    const shuffledIrregularRows = [...descIrregularDs.rows];
    const tmp = shuffledIrregularRows[0]!;
    shuffledIrregularRows[0] = shuffledIrregularRows[2]!;
    shuffledIrregularRows[2] = tmp;
    const shuffledIrregularRes = detectAnomalies(
      { ...descIrregularDs, id: "irregular-shuffled-null-ts", rows: shuffledIrregularRows },
      { measure: "value", timeField: "day", windowSize: 7, detectPeriodDelta: true },
    );
    assertValidResult(shuffledIrregularRes);
    expect(shuffledIrregularRes.anomalies.some((a) => a.method === "period-delta")).toBe(false);
    expect(
      shuffledIrregularRes.warnings.some((w) => w.code === "unorderable-timestamp-discontinuity"),
    ).toBe(true);
  });

  it("enforces symmetric reversal-invariant neighborhoods for windowSize=3 and all window sizes (Blocking #7)", () => {
    const seq = [100, 100, 250, 150, 1000];
    const rev = [...seq].reverse();

    const fwdRes = detectAnomalies(makeTimeSeries(seq, "sym-fwd"), {
      measure: "value",
      timeField: "day",
      windowSize: 3,
    });
    const revRes = detectAnomalies(makeTimeSeries(rev, "sym-rev"), {
      measure: "value",
      timeField: "day",
      windowSize: 3,
    });
    assertValidResult(fwdRes);
    assertValidResult(revRes);

    const n = seq.length;
    const mirror = (anomalies: typeof fwdRes.anomalies) =>
      anomalies
        .map((a) => ({
          rowIndex: n - 1 - a.rowIndex,
          value: a.value,
          expected: a.expected,
          deviation: a.deviation,
          score: a.score,
          direction: a.direction,
          method: a.method,
        }))
        .sort((a, b) => a.rowIndex - b.rowIndex);

    expect(
      fwdRes.anomalies.map((a) => ({
        rowIndex: a.rowIndex,
        value: a.value,
        expected: a.expected,
        deviation: a.deviation,
        score: a.score,
        direction: a.direction,
        method: a.method,
      })),
    ).toEqual(mirror(revRes.anomalies));
    // Specifically: index 2 (250) must NOT be asymmetrically flagged in only one direction
    expect(fwdRes.anomalies.some((a) => a.rowIndex === 2)).toBe(
      revRes.anomalies.some((a) => a.rowIndex === 2),
    );

    // Reversal invariance holds across windowSize=3,4,5,7 even with asymmetric null gaps
    const withNulls: (number | null)[] = [100, null, 100, 250, 150, 1000, 2000, 120, 110];
    const revWithNulls = [...withNulls].reverse();
    for (const ws of [3, 4, 5, 7]) {
      const f = detectAnomalies(makeTimeSeries(withNulls, `sym-null-f-${ws}`), {
        measure: "value",
        timeField: "day",
        windowSize: ws,
      });
      const r = detectAnomalies(makeTimeSeries(revWithNulls, `sym-null-r-${ws}`), {
        measure: "value",
        timeField: "day",
        windowSize: ws,
      });
      assertValidResult(f);
      assertValidResult(r);
      const len = withNulls.length;
      expect(
        f.anomalies.map((a) => ({
          idx: a.rowIndex,
          val: a.value,
          exp: a.expected,
          score: a.score,
          dir: a.direction,
        })),
      ).toEqual(
        r.anomalies
          .map((a) => ({
            idx: len - 1 - a.rowIndex,
            val: a.value,
            exp: a.expected,
            score: a.score,
            dir: a.direction,
          }))
          .sort((a, b) => a.idx - b.idx),
      );
    }
  });

  it("computes finite, threshold-independent scores on constant windows and honors configured threshold (Blocking #8)", () => {
    const ds = makeTimeSeries([100, 100, 100, 105, 100, 100, 100], "const-window-thresh");

    const lowThresh = detectAnomalies(ds, { measure: "value", timeField: "day", threshold: 3.5 });
    const midThresh = detectAnomalies(ds, { measure: "value", timeField: "day", threshold: 4.5 });
    const highThresh = detectAnomalies(ds, { measure: "value", timeField: "day", threshold: 100 });
    const aboveScore = detectAnomalies(ds, { measure: "value", timeField: "day", threshold: 6 });

    for (const r of [lowThresh, midThresh, highThresh, aboveScore]) {
      assertValidResult(r);
    }

    expect(lowThresh.anomalies).toHaveLength(1);
    expect(lowThresh.anomalies[0]?.rowIndex).toBe(3);
    expect(lowThresh.anomalies[0]?.score).toBe(5);

    // Score MUST be identical regardless of threshold
    expect(midThresh.anomalies).toHaveLength(1);
    expect(midThresh.anomalies[0]?.score).toBe(lowThresh.anomalies[0]?.score);

    // Thresholds above the constant-window score MUST NOT flag the observation
    expect(aboveScore.anomalies).toEqual([]);
    expect(highThresh.anomalies).toEqual([]);
  });

  it("validates and bounds numeric options before allocation without schema errors or RangeError (Nit #2)", () => {
    const ds = makeTimeSeries([100, 101, 99, 100, 250, 101, 99], "invalid-options");

    const badOptionCases: Array<Parameters<typeof detectAnomalies>[1]> = [
      { measure: "value", windowSize: Number.POSITIVE_INFINITY },
      { measure: "value", windowSize: Number.NaN },
      { measure: "value", windowSize: 3.5 },
      { measure: "value", windowSize: 2 },
      { measure: "value", windowSize: -4 },
      { measure: "value", windowSize: 100_000 },
      { measure: "value", seasonLength: 4_294_967_296 },
      { measure: "value", seasonLength: Number.POSITIVE_INFINITY },
      { measure: "value", seasonLength: Number.NaN },
      { measure: "value", seasonLength: 1 },
      { measure: "value", seasonLength: 3.5 },
      { measure: "value", seasonLength: 100_000 },
      { measure: "value", threshold: Number.NaN },
      { measure: "value", threshold: Number.POSITIVE_INFINITY },
      { measure: "value", threshold: 0 },
      { measure: "value", threshold: -2 },
      { measure: "value", deltaThreshold: Number.NaN },
      { measure: "value", deltaThreshold: Number.POSITIVE_INFINITY },
      { measure: "value", deltaThreshold: 0 },
    ];

    for (const opts of badOptionCases) {
      let res: ReturnType<typeof detectAnomalies> | undefined;
      expect(() => {
        res = detectAnomalies(ds, opts);
      }).not.toThrow();
      assertValidResult(res!);
      expect(res!.anomalies).toEqual([]);
      expect(res!.warnings.some((w) => w.code === "invalid-option")).toBe(true);
    }
  });
});
