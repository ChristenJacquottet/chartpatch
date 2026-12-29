import {
  canBeDimension,
  canBeMeasure,
  fieldMap,
  isTemporal,
  temporalKey,
  toPlotNumber,
} from "../fields.js";
import { type FormatOptions, formatValue } from "../formatting/format.js";
import { LIMITS } from "../limits.js";
import type { ChartDataset, DataWarning, Scalar } from "../schemas/dataset.js";
import type {
  AnomalyDirection,
  AnomalyMethod,
  AnomalyPoint,
  DetectAnomaliesOptions,
  DetectAnomaliesResult,
} from "../schemas/insights.js";
import { formatCount, resolveLocale } from "./format.js";

/** Standard normal consistency constant `1 / Phi^-1(0.75)` scaling MAD to sigma. */
const MAD_SCALE_FACTOR = 1.4826;
const DEFAULT_WINDOW_SIZE = 7;
const DEFAULT_THRESHOLD = 3.5;
const MIN_WINDOW_SIZE = 3;
const MAX_WINDOW_SIZE = LIMITS.rows;
const MIN_SEASON_LENGTH = 2;
const MAX_SEASON_LENGTH = Math.floor(LIMITS.rows / 2);
const MIN_POINTS_FOR_DETECTION = 4;
const MAX_FINITE_SCORE = 999;
const EPS = 1e-12;

interface OrderedSlot {
  rowIndex: number;
  value: number | null;
  rawValue: Scalar | undefined;
  /** Parsed chronological key, or `null` for an explicit discontinuity marker. */
  timeKey: number | null;
  label: string;
  seriesLabel?: string;
}

interface ScaleEvaluation {
  score: number;
  method: AnomalyMethod;
}

/**
 * Rolling-window median + MAD (Median Absolute Deviation, scaled by `1.4826`) anomaly detection
 * with safe fallback to rolling sample standard deviation when MAD is 0, optional seasonal
 * phase adjustment, and optional period-over-period delta anomaly checks.
 *
 * - Never imputes `null` values as `0`; preserves null gaps and missing-timestamp discontinuities.
 * - Uses strictly symmetric, reversal-invariant interior neighborhoods (`halfNeighbors` left +
 *   `halfNeighbors` right) for every valid `windowSize >= 3`.
 * - Computes finite, threshold-independent deviation scores even on strictly constant windows,
 *   then applies `threshold` / `deltaThreshold` normally.
 * - Reports exact original 0-based `rowIndex` in `dataset.rows` even when sorting temporally.
 * - Emits a strictly zero-row-safe `modelSummary` (`{ anomalyCount, directions, hasNullGaps, isPartialData }`).
 */
export function detectAnomalies(
  dataset: ChartDataset,
  options: DetectAnomaliesOptions,
): DetectAnomaliesResult {
  const formatOpts: FormatOptions = options.format ?? {};
  const locale = resolveLocale(formatOpts);
  const warnings: DataWarning[] = [];
  const isPartialData = dataset.completeness.status !== "complete";

  if (dataset.completeness.status === "partial") {
    warnings.push({
      code: "partial-completeness",
      message: "Dataset is partial; anomaly baselines reflect only the returned rows.",
    });
  } else if (dataset.completeness.status === "unknown") {
    warnings.push({
      code: "unknown-completeness",
      message: "Dataset completeness is unknown; anomaly baselines may miss surrounding periods.",
    });
  }

  // Validate and bound all numeric options before any row scan or allocation.
  let windowSize = DEFAULT_WINDOW_SIZE;
  let threshold = DEFAULT_THRESHOLD;
  let deltaThreshold = DEFAULT_THRESHOLD;
  let seasonLength: number | undefined;
  let hasInvalidOption = false;

  if (options.windowSize !== undefined) {
    if (
      typeof options.windowSize !== "number" ||
      !Number.isInteger(options.windowSize) ||
      options.windowSize < MIN_WINDOW_SIZE ||
      options.windowSize > MAX_WINDOW_SIZE
    ) {
      hasInvalidOption = true;
      warnings.push({
        code: "invalid-option",
        message: `windowSize must be an integer between ${MIN_WINDOW_SIZE} and ${MAX_WINDOW_SIZE}.`,
      });
    } else {
      windowSize = options.windowSize;
    }
  }

  if (options.threshold !== undefined) {
    if (
      typeof options.threshold !== "number" ||
      !Number.isFinite(options.threshold) ||
      options.threshold <= 0
    ) {
      hasInvalidOption = true;
      warnings.push({
        code: "invalid-option",
        message: "threshold must be a finite positive number.",
      });
    } else {
      threshold = options.threshold;
    }
  }

  if (options.deltaThreshold !== undefined) {
    if (
      typeof options.deltaThreshold !== "number" ||
      !Number.isFinite(options.deltaThreshold) ||
      options.deltaThreshold <= 0
    ) {
      hasInvalidOption = true;
      warnings.push({
        code: "invalid-option",
        message: "deltaThreshold must be a finite positive number.",
      });
    } else {
      deltaThreshold = options.deltaThreshold;
    }
  } else {
    deltaThreshold = threshold;
  }

  if (options.seasonLength !== undefined) {
    if (
      typeof options.seasonLength !== "number" ||
      !Number.isInteger(options.seasonLength) ||
      options.seasonLength < MIN_SEASON_LENGTH ||
      options.seasonLength > MAX_SEASON_LENGTH
    ) {
      hasInvalidOption = true;
      warnings.push({
        code: "invalid-option",
        message: `seasonLength must be an integer between ${MIN_SEASON_LENGTH} and ${MAX_SEASON_LENGTH}.`,
      });
    } else {
      seasonLength = options.seasonLength;
    }
  }

  const detectPeriodDelta = options.detectPeriodDelta ?? false;

  const emptyResult = (nullGapCount = 0): DetectAnomaliesResult => ({
    schemaVersion: "1",
    datasetId: dataset.id,
    measureId: options.measure,
    ...(options.timeField !== undefined ? { timeFieldId: options.timeField } : {}),
    ...(options.seriesField !== undefined ? { seriesFieldId: options.seriesField } : {}),
    windowSize,
    threshold,
    evaluatedPoints: 0,
    nullGapCount,
    anomalies: [],
    modelSummary: {
      anomalyCount: 0,
      directions: [],
      hasNullGaps: nullGapCount > 0,
      isPartialData,
    },
    warnings,
  });

  if (hasInvalidOption) {
    return emptyResult();
  }

  const fields = fieldMap(dataset);
  const measureField = fields.get(options.measure);
  const timeField = options.timeField !== undefined ? fields.get(options.timeField) : undefined;
  const seriesField =
    options.seriesField !== undefined ? fields.get(options.seriesField) : undefined;

  if (!measureField) {
    warnings.push({
      code: "unknown-field",
      fieldId: options.measure,
      message: `Measure field "${options.measure}" does not exist in dataset "${dataset.id}".`,
    });
    return emptyResult();
  }

  if (!canBeMeasure(measureField)) {
    warnings.push({
      code: "incompatible-field",
      fieldId: measureField.id,
      message: `Field "${measureField.id}" is not a numeric measure.`,
    });
    return emptyResult();
  }

  if (options.timeField !== undefined && !timeField) {
    warnings.push({
      code: "unknown-field",
      fieldId: options.timeField,
      message: `Time field "${options.timeField}" does not exist in dataset "${dataset.id}".`,
    });
    return emptyResult();
  }

  if (options.seriesField !== undefined && (!seriesField || !canBeDimension(seriesField))) {
    warnings.push({
      code: !seriesField ? "unknown-field" : "incompatible-field",
      fieldId: options.seriesField,
      message: `Series field "${options.seriesField}" is not a valid dimension in dataset "${dataset.id}".`,
    });
    return emptyResult();
  }

  if (dataset.rows.length === 0) {
    return emptyResult();
  }

  // Group rows into one sequence per series while retaining explicit discontinuity markers for
  // missing/unparseable timestamps so period-over-period deltas never bridge across dropped rows.
  const groups = new Map<string, OrderedSlot[]>();
  const temporalOrdering = timeField !== undefined && isTemporal(timeField);
  let nullGapCount = 0;

  const pushSlot = (groupKey: string, slot: OrderedSlot) => {
    let list = groups.get(groupKey);
    if (!list) {
      list = [];
      groups.set(groupKey, list);
    }
    list.push(slot);
  };

  for (let rowIndex = 0; rowIndex < dataset.rows.length; rowIndex++) {
    const row = dataset.rows[rowIndex]!;
    let groupKey = "__all__";
    let seriesLabel: string | undefined;

    if (seriesField) {
      const sRaw = row[seriesField.id];
      if (sRaw === null || sRaw === undefined) {
        nullGapCount++;
        continue;
      }
      groupKey = `${typeof sRaw}:${String(sRaw)}`;
      seriesLabel = formatValue(seriesField, sRaw, formatOpts);
    }

    let tKey: number | null = rowIndex;
    let label = `Row ${rowIndex + 1}`;
    if (timeField) {
      const tRaw = row[timeField.id];
      if (tRaw === null || tRaw === undefined) {
        nullGapCount++;
        pushSlot(groupKey, {
          rowIndex,
          value: null,
          rawValue: undefined,
          timeKey: null,
          label,
          ...(seriesLabel !== undefined ? { seriesLabel } : {}),
        });
        continue;
      }
      if (temporalOrdering) {
        const parsedTime = temporalKey(tRaw);
        if (Number.isNaN(parsedTime)) {
          nullGapCount++;
          pushSlot(groupKey, {
            rowIndex,
            value: null,
            rawValue: undefined,
            timeKey: null,
            label,
            ...(seriesLabel !== undefined ? { seriesLabel } : {}),
          });
          continue;
        }
        tKey = parsedTime;
      }
      label = formatValue(timeField, tRaw, formatOpts);
    }

    const rawM = row[measureField.id];
    const parsedM = toPlotNumber(measureField, rawM);
    const value = parsedM !== null && Number.isFinite(parsedM) ? parsedM : null;
    if (value === null) {
      nullGapCount++;
    }

    pushSlot(groupKey, {
      rowIndex,
      value,
      rawValue: rawM,
      timeKey: tKey,
      label,
      ...(seriesLabel !== undefined ? { seriesLabel } : {}),
    });
  }

  if (nullGapCount > 0) {
    const countText = formatCount(nullGapCount, locale);
    const noun = nullGapCount === 1 ? "missing value" : "missing values";
    warnings.push({
      code: "null-gaps-preserved",
      fieldId: measureField.id,
      message: `${countText} ${noun} preserved as gaps without imputing zero.`,
    });
  }

  const anomalies: AnomalyPoint[] = [];
  let evaluatedPoints = 0;
  let warnedSeasonal = false;
  let warnedUnorderable = false;

  // Symmetric neighbor split: halfNeighbors left + halfNeighbors right (always even >= 2),
  // e.g. windowSize=3 -> 2 neighbors (1 left + 1 right), windowSize=7 -> 6 neighbors (3 + 3).
  const halfNeighbors = Math.floor(windowSize / 2);
  const maxNeighbors = halfNeighbors * 2;
  const minNeighborsRequired = Math.min(maxNeighbors, 2);

  for (const rawSlots of groups.values()) {
    const { slots, suppressPeriodDelta } = orderGroupSlots(rawSlots, temporalOrdering);
    if (suppressPeriodDelta && detectPeriodDelta && !warnedUnorderable) {
      warnedUnorderable = true;
      warnings.push({
        code: "unorderable-timestamp-discontinuity",
        ...(timeField ? { fieldId: timeField.id } : {}),
        message:
          "Unorderable timestamps were present in an unsorted series; period-over-period delta checks were skipped to avoid bridging unknown gaps.",
      });
    }

    const nonNullValues: number[] = [];
    for (const s of slots) {
      if (s.value !== null) nonNullValues.push(s.value);
    }
    evaluatedPoints += nonNullValues.length;

    if (nonNullValues.length < MIN_POINTS_FOR_DETECTION) {
      continue;
    }

    // Optional seasonal offset decomposition (requires >= 2 observations per active phase).
    let seasonalOffsets: number[] | null = null;
    if (seasonLength !== undefined) {
      const computed = computeSeasonalOffsets(slots, seasonLength);
      if (computed) {
        seasonalOffsets = computed;
      } else if (!warnedSeasonal) {
        warnedSeasonal = true;
        warnings.push({
          code: "insufficient-seasonal-cycles",
          message: `Need at least 2 full cycles for seasonLength=${seasonLength}; running unadjusted rolling MAD.`,
        });
      }
    }

    const adjustedValues: (number | null)[] = slots.map((s, idx) =>
      s.value !== null
        ? seasonalOffsets
          ? s.value - seasonalOffsets[idx % seasonLength!]!
          : s.value
        : null,
    );

    const sortedAdjustedNonNull = adjustedValues
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);
    const seriesMadScale = computeMadScaleSorted(sortedAdjustedNonNull);
    const flaggedRowIndices = new Set<number>();

    // Pass 1: Rolling-window median + MAD (with safe fallback to rolling std-dev).
    for (let pos = 0; pos < slots.length; pos++) {
      const slot = slots[pos]!;
      const adjVal = adjustedValues[pos]!;
      if (slot.value === null || adjVal === null) continue;

      const neighbors = collectSymmetricNeighbors(adjustedValues, pos, halfNeighbors);
      if (neighbors.length < minNeighborsRequired) continue;

      const sortedNeighbors = neighbors.sort((a, b) => a - b);
      const expectedAdj = median(sortedNeighbors);
      const residual = adjVal - expectedAdj;

      const evalResult = evaluateRobustScore(
        residual,
        expectedAdj,
        sortedNeighbors,
        sortedAdjustedNonNull,
        adjVal,
        seriesMadScale,
      );

      if (evalResult && evalResult.score >= threshold) {
        const seasonalAdjust = seasonalOffsets ? seasonalOffsets[pos % seasonLength!]! : 0;
        const expected = normalizeZero(expectedAdj + seasonalAdjust);
        const deviation = normalizeZero(slot.value - expected);
        const direction: AnomalyDirection = deviation >= 0 ? "spike" : "drop";

        flaggedRowIndices.add(slot.rowIndex);
        anomalies.push({
          rowIndex: slot.rowIndex,
          label: slot.label,
          ...(slot.seriesLabel !== undefined ? { seriesLabel: slot.seriesLabel } : {}),
          value: slot.value,
          expected,
          deviation,
          score: normalizeZero(evalResult.score),
          direction,
          method: evalResult.method,
          formattedValue: formatValue(measureField, slot.rawValue ?? slot.value, formatOpts),
          formattedExpected: formatValue(measureField, expected, formatOpts),
        });
      }
    }

    // Pass 2 (optional): Period-over-period delta anomalies (strictly skipping null & timestamp gaps).
    if (detectPeriodDelta && !suppressPeriodDelta) {
      const deltaSlots: (number | null)[] = slots.map((_, pos) => {
        if (pos === 0) return null;
        const curr = adjustedValues[pos]!;
        const prev = adjustedValues[pos - 1]!;
        if (curr === null || prev === null) return null;
        return curr - prev;
      });
      const sortedValidDeltas = deltaSlots
        .filter((v): v is number => v !== null)
        .sort((a, b) => a - b);
      if (sortedValidDeltas.length >= MIN_POINTS_FOR_DETECTION) {
        const deltaSeriesMadScale = computeMadScaleSorted(sortedValidDeltas);

        for (let pos = 1; pos < slots.length; pos++) {
          const slot = slots[pos]!;
          const deltaVal = deltaSlots[pos]!;
          if (slot.value === null || deltaVal === null || flaggedRowIndices.has(slot.rowIndex)) {
            continue;
          }

          const neighborDeltas = collectSymmetricNeighbors(deltaSlots, pos, halfNeighbors);
          if (neighborDeltas.length < minNeighborsRequired) continue;

          const sortedDeltaNeighbors = neighborDeltas.sort((a, b) => a - b);
          const expectedDelta = median(sortedDeltaNeighbors);
          const residual = deltaVal - expectedDelta;
          const prevRaw = slots[pos - 1]!.value!;

          const evalResult = evaluateRobustScore(
            residual,
            expectedDelta,
            sortedDeltaNeighbors,
            sortedValidDeltas,
            deltaVal,
            deltaSeriesMadScale,
            Math.abs(prevRaw),
          );

          if (evalResult && evalResult.score >= deltaThreshold) {
            const seasonalShift = seasonalOffsets
              ? seasonalOffsets[pos % seasonLength!]! - seasonalOffsets[(pos - 1) % seasonLength!]!
              : 0;
            const expected = normalizeZero(prevRaw + expectedDelta + seasonalShift);
            const deviation = normalizeZero(slot.value - expected);
            const direction: AnomalyDirection = deviation >= 0 ? "spike" : "drop";

            flaggedRowIndices.add(slot.rowIndex);
            anomalies.push({
              rowIndex: slot.rowIndex,
              label: slot.label,
              ...(slot.seriesLabel !== undefined ? { seriesLabel: slot.seriesLabel } : {}),
              value: slot.value,
              expected,
              deviation,
              score: normalizeZero(evalResult.score),
              direction,
              method: "period-delta",
              formattedValue: formatValue(measureField, slot.rawValue ?? slot.value, formatOpts),
              formattedExpected: formatValue(measureField, expected, formatOpts),
            });
          }
        }
      }
    }
  }

  anomalies.sort((a, b) => a.rowIndex - b.rowIndex);
  const directionSet = new Set<AnomalyDirection>();
  for (const a of anomalies) directionSet.add(a.direction);
  const directions = [...directionSet].sort();

  return {
    schemaVersion: "1",
    datasetId: dataset.id,
    measureId: measureField.id,
    ...(timeField ? { timeFieldId: timeField.id } : {}),
    ...(seriesField ? { seriesFieldId: seriesField.id } : {}),
    windowSize,
    threshold,
    evaluatedPoints,
    nullGapCount,
    anomalies,
    modelSummary: {
      anomalyCount: anomalies.length,
      directions,
      hasNullGaps: nullGapCount > 0,
      isPartialData,
    },
    warnings,
  };
}

/**
 * Order slots chronologically while preserving discontinuities from dropped unorderable rows.
 * - If valid timestamps are monotonically non-decreasing (ascending), preserves exact input
 *   positions of all discontinuity markers.
 * - If valid timestamps are monotonically non-increasing (descending), reverses the series
 *   (canonicalizing any tied timestamps by ascending `rowIndex`) while preserving exact
 *   discontinuity positions.
 * - If input timestamps are neither ascending nor descending and unorderable rows were dropped,
 *   the missing timestamps' chronological slots are mathematically unknowable; sorts valid slots
 *   for rolling-window evaluation and suppresses period-over-period delta checks instead of
 *   heuristically guessing a cadence gap.
 */
function orderGroupSlots(
  rawSlots: readonly OrderedSlot[],
  temporalOrdering: boolean,
): { slots: OrderedSlot[]; suppressPeriodDelta: boolean } {
  if (!temporalOrdering) {
    return { slots: [...rawSlots], suppressPeriodDelta: false };
  }

  let isAscending = true;
  let isDescending = true;
  let prevTimeKey: number | null = null;
  let unorderableCount = 0;

  for (const s of rawSlots) {
    if (s.timeKey === null) {
      unorderableCount++;
      continue;
    }
    if (prevTimeKey !== null) {
      if (s.timeKey < prevTimeKey) isAscending = false;
      if (s.timeKey > prevTimeKey) isDescending = false;
    }
    prevTimeKey = s.timeKey;
  }

  if (isAscending) {
    return { slots: [...rawSlots], suppressPeriodDelta: false };
  }

  if (isDescending) {
    const reversed = [...rawSlots].reverse();
    // Canonicalize any adjacent runs of identical valid timestamps by ascending rowIndex.
    let i = 0;
    while (i < reversed.length) {
      const tk = reversed[i]!.timeKey;
      if (tk === null) {
        i++;
        continue;
      }
      let j = i + 1;
      while (j < reversed.length && reversed[j]!.timeKey === tk) {
        j++;
      }
      if (j - i > 1) {
        const tieRun = reversed.slice(i, j).sort((a, b) => a.rowIndex - b.rowIndex);
        for (let k = 0; k < tieRun.length; k++) {
          reversed[i + k] = tieRun[k]!;
        }
      }
      i = j;
    }
    return { slots: reversed, suppressPeriodDelta: false };
  }

  const ordered = rawSlots
    .filter((s) => s.timeKey !== null)
    .sort((a, b) => a.timeKey! - b.timeKey! || a.rowIndex - b.rowIndex);

  return {
    slots: ordered,
    suppressPeriodDelta: unorderableCount > 0,
  };
}

/**
 * Collect up to `2 * halfNeighbors` non-null neighbors around `pos` with strict reversal
 * invariance: takes `halfNeighbors` from each side whenever available, and only borrows extra
 * neighbors from the opposite side when one side has fewer than `halfNeighbors` non-null points.
 */
function collectSymmetricNeighbors(
  values: readonly (number | null)[],
  pos: number,
  halfNeighbors: number,
): number[] {
  const maxNeighbors = halfNeighbors * 2;
  const left: number[] = [];
  for (let i = pos - 1; i >= 0 && left.length < maxNeighbors; i--) {
    const lv = values[i]!;
    if (lv !== null) left.push(lv);
  }

  const right: number[] = [];
  for (let i = pos + 1; i < values.length && right.length < maxNeighbors; i++) {
    const rv = values[i]!;
    if (rv !== null) right.push(rv);
  }

  const takeLeft = Math.min(left.length, Math.max(halfNeighbors, maxNeighbors - right.length));
  const takeRight = Math.min(right.length, Math.max(halfNeighbors, maxNeighbors - left.length));

  const neighbors: number[] = [];
  for (let i = 0; i < takeLeft; i++) neighbors.push(left[i]!);
  for (let i = 0; i < takeRight; i++) neighbors.push(right[i]!);
  return neighbors;
}

/**
 * Compute a finite, threshold-independent robust deviation score using rolling MAD
 * (`1.4826 * MAD`), safely falling back to rolling sample standard deviation when `MAD === 0`,
 * and using a scale-invariant relative departure score (`1% departure = 1.0`, capped at `999`)
 * when every other point in the series is strictly constant.
 */
function evaluateRobustScore(
  residual: number,
  expected: number,
  sortedNeighbors: readonly number[],
  sortedSeriesValues: readonly number[],
  currentValue: number,
  seriesMadScale: number,
  fallbackReferenceScale?: number,
): ScaleEvaluation | null {
  const absResidual = Math.abs(residual);
  const scaleRef = Math.max(
    Math.abs(expected),
    Math.abs(currentValue),
    Math.abs(fallbackReferenceScale ?? 0),
  );
  const zeroTol = scaleRef > 0 ? scaleRef * EPS : EPS;
  if (absResidual === 0 || absResidual <= zeroTol) return null;

  const madScale = computeMadScaleSorted(sortedNeighbors);
  if (madScale > zeroTol && Number.isFinite(madScale)) {
    return {
      score: Math.min(MAX_FINITE_SCORE, absResidual / madScale),
      method: "rolling-mad",
    };
  }

  // MAD is 0 (at least half of the window equals the median): fall back to rolling sample std-dev.
  const rollingStd = computeSampleStdDev(sortedNeighbors);
  if (rollingStd > zeroTol && Number.isFinite(rollingStd)) {
    return {
      score: Math.min(MAX_FINITE_SCORE, absResidual / rollingStd),
      method: "rolling-stddev",
    };
  }

  // All local neighbors are identical (both MAD and rolling std-dev are 0).
  if (seriesMadScale > zeroTol && Number.isFinite(seriesMadScale)) {
    return {
      score: Math.min(MAX_FINITE_SCORE, absResidual / seriesMadScale),
      method: "rolling-mad",
    };
  }

  // Check if remaining series excluding one occurrence of currentValue has positive std-dev.
  const othersStd = computeSeriesStdExcludingOne(sortedSeriesValues, currentValue);
  if (othersStd > zeroTol && Number.isFinite(othersStd)) {
    return {
      score: Math.min(MAX_FINITE_SCORE, absResidual / othersStd),
      method: "rolling-stddev",
    };
  }

  // Every other point in the entire series is strictly constant: compute a finite,
  // threshold-independent relative departure score (each 1% departure = 1.0 score unit).
  const baseMag = Math.max(Math.abs(expected), Math.abs(fallbackReferenceScale ?? 0));
  if (baseMag > 0) {
    const score = Math.min(MAX_FINITE_SCORE, (absResidual / baseMag) * 100);
    return { score, method: "rolling-mad" };
  }

  return { score: MAX_FINITE_SCORE, method: "rolling-mad" };
}

function computeSeasonalOffsets(
  slots: readonly OrderedSlot[],
  seasonLength: number,
): number[] | null {
  if (
    !Number.isInteger(seasonLength) ||
    seasonLength < MIN_SEASON_LENGTH ||
    seasonLength > Math.floor(slots.length / 2)
  ) {
    return null;
  }

  const phaseCounts = new Array<number>(seasonLength).fill(0);
  let totalNonNull = 0;

  for (let i = 0; i < slots.length; i++) {
    if (slots[i]!.value === null) continue;
    phaseCounts[i % seasonLength] = phaseCounts[i % seasonLength]! + 1;
    totalNonNull++;
  }

  if (totalNonNull < seasonLength * 2) return null;
  for (const count of phaseCounts) {
    if (count > 0 && count < 2) return null;
  }

  // Estimate each cycle's local level using its cycle median so trends do not bleed into phase offsets.
  const numCycles = Math.ceil(slots.length / seasonLength);
  const cycleMedians: (number | null)[] = new Array(numCycles).fill(null);
  for (let c = 0; c < numCycles; c++) {
    const start = c * seasonLength;
    const end = Math.min(slots.length, start + seasonLength);
    const cycleVals: number[] = [];
    for (let i = start; i < end; i++) {
      const v = slots[i]!.value;
      if (v !== null) cycleVals.push(v);
    }
    if (cycleVals.length > 0) {
      cycleMedians[c] = median(cycleVals.sort((a, b) => a - b));
    }
  }

  const phases: number[][] = Array.from({ length: seasonLength }, () => []);
  for (let i = 0; i < slots.length; i++) {
    const v = slots[i]!.value;
    const cMed = cycleMedians[Math.floor(i / seasonLength)]!;
    if (v === null || cMed === null) continue;
    phases[i % seasonLength]!.push(v - cMed);
  }

  const rawOffsets = phases.map((phase) =>
    phase.length > 0 ? median(phase.sort((a, b) => a - b)) : 0,
  );
  const offsetCenter = median([...rawOffsets].sort((a, b) => a - b));
  return rawOffsets.map((o) => o - offsetCenter);
}

function median(sorted: readonly number[]): number {
  const len = sorted.length;
  const mid = Math.floor(len / 2);
  if (len % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function computeMadScaleSorted(sorted: readonly number[]): number {
  if (sorted.length === 0) return 0;
  const med = median(sorted);
  const absDevs = sorted.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
  return MAD_SCALE_FACTOR * median(absDevs);
}

function computeSampleStdDev(values: readonly number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / n;
  let sq = 0;
  for (const v of values) {
    const d = v - mean;
    sq += d * d;
  }
  return Math.sqrt(sq / (n - 1));
}

function computeSeriesStdExcludingOne(sortedValues: readonly number[], target: number): number {
  let removed = false;
  const rest: number[] = [];
  for (const v of sortedValues) {
    if (!removed && v === target) {
      removed = true;
      continue;
    }
    rest.push(v);
  }
  return computeSampleStdDev(rest);
}

function normalizeZero(v: number): number {
  return Object.is(v, -0) ? 0 : v;
}
