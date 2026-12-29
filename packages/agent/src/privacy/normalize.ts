import {
  type ChartDataset,
  canBeDimension,
  type Field,
  isAdditive,
  isNumeric,
  isTemporal,
  temporalKey,
  toPlotNumber,
} from "@chartpatch/core";
import type { NormalizedMeasureValue } from "./types.js";

const NON_ADDITIVE_WARNING_CODES: ReadonlySet<string> = new Set([
  "unresolved-percent-scale",
  "percent-scale-missing",
  "conflicting-field-metadata",
]);

/**
 * Smallest positive normal IEEE-754 binary64 number (`2^-1022`).
 * Any non-zero number below this magnitude is subnormal and loses mantissa precision.
 */
const MIN_NORMAL_NUMBER = 2.2250738585072014e-308;

function isSubnormal(value: number): boolean {
  return value !== 0 && Math.abs(value) < MIN_NORMAL_NUMBER;
}

function isSafeFiniteNumber(value: number): boolean {
  return Number.isFinite(value) && !isSubnormal(value);
}

/**
 * True when a decimal string's significand contains a non-zero digit, used to detect
 * tiny non-zero decimals (e.g. `1e-325` or `0.000...001`) that underflow to `0` under `Number()`.
 */
function isNonZeroDecimalString(value: string): boolean {
  const significand = value.split(/[eE]/, 1)[0] ?? "";
  return /[1-9]/.test(significand);
}

function toSafePlotNumber(field: Field, raw: unknown): number | null {
  if (field.type === "decimal" && typeof raw === "string" && raw.trim().length === 0) {
    return null;
  }
  const num = toPlotNumber(field, raw);
  if (num === null || !isSafeFiniteNumber(num)) return null;
  if (
    field.type === "decimal" &&
    typeof raw === "string" &&
    num === 0 &&
    isNonZeroDecimalString(raw)
  ) {
    return null;
  }
  return num === 0 ? 0 : num;
}

function safeRound2(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  const scaled = value * 100;
  if (!Number.isFinite(scaled)) return null;
  const rounded = Math.round(scaled) / 100;
  if (!Number.isFinite(rounded)) return null;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function safePercentRatio(numerator: number, denominator: number): number | null {
  if (!isSafeFiniteNumber(numerator) || !isSafeFiniteNumber(denominator) || denominator === 0) {
    return null;
  }
  if (numerator === 0) return 0;
  const ratio = numerator / denominator;
  if (!isSafeFiniteNumber(ratio) || ratio === 0) return null;
  const pct = ratio * 100;
  if (!isSafeFiniteNumber(pct) || pct === 0) return null;
  return safeRound2(pct);
}

function isAdditiveInDataset(dataset: ChartDataset, field: Field): boolean {
  if (!isAdditive(field)) return false;
  return !dataset.warnings.some(
    (w) => w.fieldId === field.id && NON_ADDITIVE_WARNING_CODES.has(w.code),
  );
}

function findTemporalDimension(dataset: ChartDataset): Field | undefined {
  return dataset.fields.find((f) => isTemporal(f) && canBeDimension(f));
}

/**
 * Include all eligible non-temporal categorical/dimension fields consistently in the temporal
 * grouping key (both explicit `role: "dimension"` fields and `role: "unknown"` non-numeric
 * categorical fields) so rows from distinct categories are never compared across periods.
 */
function findGroupingDimensions(dataset: ChartDataset, timeField: Field): Field[] {
  return dataset.fields.filter((f) => {
    if (f.id === timeField.id || isTemporal(f)) return false;
    if (f.role === "dimension") return true;
    return f.role === "unknown" && !isNumeric(f);
  });
}

interface TemporalBucket {
  timeKey: number;
  rowIndices: number[];
}

/**
 * Compute per-row relative analytical metrics (`index`, optional `sharePct`, optional `deltaPct`,
 * and `rank`) across the full dataset so capped outputs never fabricate distorted shares or ranks
 * and exact raw measure magnitudes never leave the server.
 *
 * Integrity guards:
 * - If any non-null value in a measure cannot be represented safely as a normal finite IEEE-754
 *   number (such as a >15-significant-digit decimal, a subnormal `< 2^-1022`, a non-zero decimal
 *   underflowing to `0`, or a non-finite number), dataset-relative metrics (`index`, `sharePct`,
 *   `rank`, `deltaPct`) are suppressed for that measure so imprecise or omitted values never
 *   distort denominators, rankings, or period growth.
 * - Any intermediate sum, mean, ratio, or delta that overflows to non-finite or underflows to
 *   subnormal/zero from non-zero inputs is also suppressed.
 * - Period-over-period `deltaPct` groups by all eligible non-temporal categorical/dimension fields
 *   and suppresses ambiguous deltas whenever the current or preceding temporal bucket contains
 *   multiple rows (avoiding row-order-dependent growth figures).
 */
export function computeMeasureNormalizations(
  dataset: ChartDataset,
  measureFields: readonly Field[],
): Map<string, (NormalizedMeasureValue | null)[]> {
  const result = new Map<string, (NormalizedMeasureValue | null)[]>();
  if (measureFields.length === 0) return result;

  const rowCount = dataset.rows.length;
  const timeField = findTemporalDimension(dataset);
  const groupDims = timeField ? findGroupingDimensions(dataset, timeField) : [];

  // Pre-group rows into distinct sorted temporal buckets per categorical group.
  const temporalGroups: TemporalBucket[][] = [];
  if (timeField) {
    const byGroup = new Map<string, Map<number, number[]>>();
    for (let i = 0; i < rowCount; i += 1) {
      const row = dataset.rows[i];
      if (!row) continue;
      const rawTime = Object.hasOwn(row, timeField.id) ? row[timeField.id] : null;
      const tKey = temporalKey(rawTime);
      if (!Number.isFinite(tKey)) continue;
      const groupKey =
        groupDims.length === 0
          ? ""
          : JSON.stringify(
              groupDims.map((dim) => (Object.hasOwn(row, dim.id) ? (row[dim.id] ?? null) : null)),
            );
      let bucketsByTime = byGroup.get(groupKey);
      if (!bucketsByTime) {
        bucketsByTime = new Map<number, number[]>();
        byGroup.set(groupKey, bucketsByTime);
      }
      let indices = bucketsByTime.get(tKey);
      if (!indices) {
        indices = [];
        bucketsByTime.set(tKey, indices);
      }
      indices.push(i);
    }
    for (const bucketsByTime of byGroup.values()) {
      const buckets: TemporalBucket[] = [...bucketsByTime.entries()]
        .map(([timeKey, rowIndices]) => ({ timeKey, rowIndices }))
        .sort((a, b) => a.timeKey - b.timeKey);
      temporalGroups.push(buckets);
    }
  }

  for (const field of measureFields) {
    const values: (number | null)[] = new Array(rowCount).fill(null);
    const validEntries: { rowIndex: number; value: number }[] = [];
    let absSum = 0;
    let signedSum = 0;
    let allNonNegative = true;
    let hasUnrepresentableValue = false;

    for (let i = 0; i < rowCount; i += 1) {
      const row = dataset.rows[i];
      const raw = row && Object.hasOwn(row, field.id) ? row[field.id] : null;
      if (raw === null || raw === undefined) continue;
      const num = toSafePlotNumber(field, raw);
      if (num !== null) {
        values[i] = num;
        validEntries.push({ rowIndex: i, value: num });
        absSum += Math.abs(num);
        signedSum += num;
        if (num < 0) allNonNegative = false;
      } else {
        hasUnrepresentableValue = true;
      }
    }

    const hasSafeAbsSum =
      !hasUnrepresentableValue &&
      validEntries.length > 0 &&
      Number.isFinite(absSum) &&
      (absSum === 0 || !isSubnormal(absSum));
    const rawMeanAbs = hasSafeAbsSum ? absSum / validEntries.length : 0;
    const meanAbs =
      hasSafeAbsSum && absSum > 0 && isSafeFiniteNumber(rawMeanAbs) && rawMeanAbs > 0
        ? rawMeanAbs
        : 0;
    const canComputeShare =
      !hasUnrepresentableValue &&
      dataset.completeness.status === "complete" &&
      isAdditiveInDataset(dataset, field) &&
      allNonNegative &&
      isSafeFiniteNumber(signedSum) &&
      signedSum > 0;

    // 1-based descending competition ranking (ties receive equal rank); suppressed if any
    // non-null value in the column could not be safely represented.
    const ranks = new Array<number | null>(rowCount).fill(null);
    if (!hasUnrepresentableValue) {
      const sorted = [...validEntries].sort((a, b) => b.value - a.value || a.rowIndex - b.rowIndex);
      let lastValue: number | undefined;
      let currentRank = 0;
      for (let pos = 0; pos < sorted.length; pos += 1) {
        const item = sorted[pos]!;
        if (lastValue === undefined || item.value !== lastValue) {
          currentRank = pos + 1;
          lastValue = item.value;
        }
        ranks[item.rowIndex] = currentRank;
      }
    }

    // Order-independent period-over-period deltaPct across unique consecutive temporal buckets.
    const deltas = new Map<number, number | null>();
    if (timeField && !hasUnrepresentableValue) {
      for (const buckets of temporalGroups) {
        for (let pos = 0; pos < buckets.length; pos += 1) {
          const currBucket = buckets[pos]!;
          if (pos === 0 || currBucket.rowIndices.length !== 1) {
            for (const rowIndex of currBucket.rowIndices) deltas.set(rowIndex, null);
            continue;
          }
          const prevBucket = buckets[pos - 1]!;
          const currIndex = currBucket.rowIndices[0]!;
          if (prevBucket.rowIndices.length !== 1) {
            deltas.set(currIndex, null);
            continue;
          }
          const prevIndex = prevBucket.rowIndices[0]!;
          const currVal = values[currIndex] ?? null;
          const prevVal = values[prevIndex] ?? null;
          if (currVal !== null && prevVal !== null && prevVal !== 0) {
            if (currVal === prevVal) {
              deltas.set(currIndex, 0);
            } else {
              const diff = currVal - prevVal;
              deltas.set(
                currIndex,
                diff !== 0 && isSafeFiniteNumber(diff)
                  ? safePercentRatio(diff, Math.abs(prevVal))
                  : null,
              );
            }
          } else {
            deltas.set(currIndex, null);
          }
        }
      }
    }

    const perRow: (NormalizedMeasureValue | null)[] = new Array(rowCount).fill(null);
    for (let i = 0; i < rowCount; i += 1) {
      const val = values[i] ?? null;
      if (val === null) {
        perRow[i] = null;
        continue;
      }
      const metric: NormalizedMeasureValue = {
        index: !hasUnrepresentableValue && meanAbs > 0 ? safePercentRatio(val, meanAbs) : null,
        rank: hasUnrepresentableValue ? null : (ranks[i] ?? null),
      };
      if (canComputeShare) {
        metric.sharePct = safePercentRatio(val, signedSum);
      }
      if (timeField) {
        metric.deltaPct = hasUnrepresentableValue ? null : (deltas.get(i) ?? null);
      }
      perRow[i] = metric;
    }

    result.set(field.id, perRow);
  }

  return result;
}
