import {
  canBeDimension,
  canBeMeasure,
  fieldMap,
  isTemporal,
  temporalKey,
  toPlotNumber,
} from "../fields.js";
import { type FormatOptions, formatValue } from "../formatting/format.js";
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
const MIN_POINTS_FOR_DETECTION = 4;
const CONSTANT_RELATIVE_JUMP_MIN = 0.05;
const MAX_FINITE_SCORE = 999;
const EPS = 1e-12;

interface OrderedSlot {
  rowIndex: number;
  value: number | null;
  rawValue: Scalar | undefined;
  timeKey: number;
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
 * - Never imputes `null` values as `0`; preserves null gaps honestly.
 * - Reports exact original 0-based `rowIndex` in `dataset.rows` even when sorting temporally.
 * - Emits a strictly zero-row-safe `modelSummary` (`{ anomalyCount, directions, hasNullGaps, isPartialData }`).
 */
export function detectAnomalies(
  dataset: ChartDataset,
  options: DetectAnomaliesOptions,
): DetectAnomaliesResult {
  const windowSize = Math.max(
    MIN_WINDOW_SIZE,
    Math.floor(options.windowSize ?? DEFAULT_WINDOW_SIZE),
  );
  const threshold =
    options.threshold !== undefined && Number.isFinite(options.threshold) && options.threshold > 0
      ? options.threshold
      : DEFAULT_THRESHOLD;
  const deltaThreshold =
    options.deltaThreshold !== undefined &&
    Number.isFinite(options.deltaThreshold) &&
    options.deltaThreshold > 0
      ? options.deltaThreshold
      : threshold;
  const seasonLength =
    options.seasonLength !== undefined &&
    Number.isFinite(options.seasonLength) &&
    options.seasonLength >= 2
      ? Math.floor(options.seasonLength)
      : undefined;
  const detectPeriodDelta = options.detectPeriodDelta ?? false;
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

  const fields = fieldMap(dataset);
  const measureField = fields.get(options.measure);
  const timeField = options.timeField !== undefined ? fields.get(options.timeField) : undefined;
  const seriesField =
    options.seriesField !== undefined ? fields.get(options.seriesField) : undefined;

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

  // Group rows into one sequence per series (or a single default group) while tracking exact rowIndex.
  const groups = new Map<string, OrderedSlot[]>();
  const temporalOrdering = timeField !== undefined && isTemporal(timeField);
  let nullGapCount = 0;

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

    let tKey = rowIndex;
    let label = `Row ${rowIndex + 1}`;
    if (timeField) {
      const tRaw = row[timeField.id];
      if (tRaw === null || tRaw === undefined) {
        nullGapCount++;
        continue;
      }
      if (temporalOrdering) {
        const parsedTime = temporalKey(tRaw);
        if (Number.isNaN(parsedTime)) {
          nullGapCount++;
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

    let list = groups.get(groupKey);
    if (!list) {
      list = [];
      groups.set(groupKey, list);
    }
    list.push({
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

  // Symmetric neighbor count: for odd windowSize (e.g. 7), use windowSize - 1 = 6 symmetric neighbors
  // (3 left + 3 right) so linear trends stay centered on interior points with zero lag bias.
  const maxNeighbors =
    windowSize % 2 === 1
      ? Math.max(MIN_WINDOW_SIZE, windowSize - 1)
      : Math.max(MIN_WINDOW_SIZE, windowSize);

  for (const slots of groups.values()) {
    if (temporalOrdering) {
      slots.sort((a, b) => a.timeKey - b.timeKey || a.rowIndex - b.rowIndex);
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

    const adjustedNonNull = adjustedValues.filter((v): v is number => v !== null);
    const seriesMadScale = computeMadScale(adjustedNonNull);
    const flaggedRowIndices = new Set<number>();

    // Pass 1: Rolling-window median + MAD (with safe fallback to rolling std-dev).
    for (let pos = 0; pos < slots.length; pos++) {
      const slot = slots[pos]!;
      const adjVal = adjustedValues[pos]!;
      if (slot.value === null || adjVal === null) continue;

      const neighbors = collectSymmetricNeighbors(adjustedValues, pos, maxNeighbors);
      if (neighbors.length < MIN_WINDOW_SIZE) continue;

      const sortedNeighbors = [...neighbors].sort((a, b) => a - b);
      const expectedAdj = median(sortedNeighbors);
      const residual = adjVal - expectedAdj;

      const evalResult = evaluateRobustScore(
        residual,
        expectedAdj,
        neighbors,
        adjustedNonNull,
        adjVal,
        seriesMadScale,
        threshold,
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

    // Pass 2 (optional): Period-over-period delta anomalies (strictly skipping null gaps).
    if (detectPeriodDelta) {
      const deltaSlots: (number | null)[] = slots.map((_, pos) => {
        if (pos === 0) return null;
        const curr = adjustedValues[pos]!;
        const prev = adjustedValues[pos - 1]!;
        if (curr === null || prev === null) return null;
        return curr - prev;
      });
      const validDeltas = deltaSlots.filter((v): v is number => v !== null);
      if (validDeltas.length >= MIN_POINTS_FOR_DETECTION) {
        const deltaSeriesMadScale = computeMadScale(validDeltas);

        for (let pos = 1; pos < slots.length; pos++) {
          const slot = slots[pos]!;
          const deltaVal = deltaSlots[pos]!;
          if (slot.value === null || deltaVal === null || flaggedRowIndices.has(slot.rowIndex)) {
            continue;
          }

          const neighborDeltas = collectSymmetricNeighbors(deltaSlots, pos, maxNeighbors);
          if (neighborDeltas.length < MIN_WINDOW_SIZE) continue;

          const sortedDeltaNeighbors = [...neighborDeltas].sort((a, b) => a - b);
          const expectedDelta = median(sortedDeltaNeighbors);
          const residual = deltaVal - expectedDelta;

          const evalResult = evaluateRobustScore(
            residual,
            expectedDelta,
            neighborDeltas,
            validDeltas,
            deltaVal,
            deltaSeriesMadScale,
            deltaThreshold,
          );

          if (evalResult && evalResult.score >= deltaThreshold) {
            const prevRaw = slots[pos - 1]!.value!;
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
 * Collect up to `maxNeighbors` nearest non-null observations around `pos`, expanding
 * symmetrically left/right so interior points on linear trends have balanced windows.
 */
function collectSymmetricNeighbors(
  values: readonly (number | null)[],
  pos: number,
  maxNeighbors: number,
): number[] {
  const neighbors: number[] = [];
  const n = values.length;
  let dist = 1;

  while (neighbors.length < maxNeighbors && (pos - dist >= 0 || pos + dist < n)) {
    const leftIdx = pos - dist;
    if (leftIdx >= 0) {
      const lv = values[leftIdx]!;
      if (lv !== null) neighbors.push(lv);
    }
    if (neighbors.length >= maxNeighbors) break;

    const rightIdx = pos + dist;
    if (rightIdx < n) {
      const rv = values[rightIdx]!;
      if (rv !== null) neighbors.push(rv);
    }
    dist++;
  }

  return neighbors;
}

/**
 * Compute robust deviation score using rolling MAD (`1.4826 * MAD`), safely falling back to
 * rolling sample standard deviation when `MAD === 0`, and handling strictly constant baselines
 * without `NaN` or `Infinity`.
 */
function evaluateRobustScore(
  residual: number,
  expected: number,
  neighbors: readonly number[],
  allSeriesValues: readonly number[],
  currentValue: number,
  seriesMadScale: number,
  threshold: number,
): ScaleEvaluation | null {
  const absResidual = Math.abs(residual);
  if (absResidual <= EPS) return null;

  const madScale = computeMadScale(neighbors);
  if (madScale > EPS && Number.isFinite(madScale)) {
    return {
      score: Math.min(MAX_FINITE_SCORE, absResidual / madScale),
      method: "rolling-mad",
    };
  }

  // MAD is 0 (at least half of the window equals the median): fall back to rolling sample std-dev.
  const rollingStd = computeSampleStdDev(neighbors);
  if (rollingStd > EPS && Number.isFinite(rollingStd)) {
    return {
      score: Math.min(MAX_FINITE_SCORE, absResidual / rollingStd),
      method: "rolling-stddev",
    };
  }

  // All local neighbors are identical (both MAD and rolling std-dev are 0).
  if (seriesMadScale > EPS && Number.isFinite(seriesMadScale)) {
    return {
      score: Math.min(MAX_FINITE_SCORE, absResidual / seriesMadScale),
      method: "rolling-mad",
    };
  }

  // Check if remaining series excluding one occurrence of currentValue has positive std-dev.
  const othersStd = computeSeriesStdExcludingOne(allSeriesValues, currentValue);
  if (othersStd > EPS && Number.isFinite(othersStd)) {
    return {
      score: Math.min(MAX_FINITE_SCORE, absResidual / othersStd),
      method: "rolling-stddev",
    };
  }

  // Every other point in the entire series is strictly constant: flag material departures safely.
  const baseMag = Math.abs(expected);
  const relJump = baseMag > EPS ? absResidual / baseMag : Number.POSITIVE_INFINITY;
  if (relJump >= CONSTANT_RELATIVE_JUMP_MIN) {
    const score = Math.min(
      MAX_FINITE_SCORE,
      Math.max(threshold * 2, absResidual / Math.max(baseMag * 0.01, EPS)),
    );
    return { score, method: "rolling-mad" };
  }

  return null;
}

function computeSeasonalOffsets(
  slots: readonly OrderedSlot[],
  seasonLength: number,
): number[] | null {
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

function computeMadScale(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const med = median(sorted);
  const absDevs = values.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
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

function computeSeriesStdExcludingOne(values: readonly number[], target: number): number {
  let removed = false;
  const rest: number[] = [];
  for (const v of values) {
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
