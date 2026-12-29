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

function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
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
 * - If any non-null value in a measure cannot be represented safely as a plottable number (such as
 *   a >15-significant-digit decimal), dataset-relative metrics (`index`, `sharePct`, `rank`) are
 *   suppressed for that measure so omitted values never distort denominators or rankings.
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
      const num = toPlotNumber(field, raw);
      if (num !== null && Number.isFinite(num)) {
        values[i] = num;
        validEntries.push({ rowIndex: i, value: num });
        absSum += Math.abs(num);
        signedSum += num;
        if (num < 0) allNonNegative = false;
      } else {
        hasUnrepresentableValue = true;
      }
    }

    const meanAbs =
      !hasUnrepresentableValue && validEntries.length > 0 ? absSum / validEntries.length : 0;
    const canComputeShare =
      !hasUnrepresentableValue &&
      dataset.completeness.status === "complete" &&
      isAdditiveInDataset(dataset, field) &&
      allNonNegative &&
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
    if (timeField) {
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
            deltas.set(currIndex, round2(((currVal - prevVal) / Math.abs(prevVal)) * 100));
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
        index: !hasUnrepresentableValue && meanAbs > 0 ? round2((val / meanAbs) * 100) : null,
        rank: hasUnrepresentableValue ? null : (ranks[i] ?? null),
      };
      if (canComputeShare) {
        metric.sharePct = round2((val / signedSum) * 100);
      }
      if (timeField) {
        metric.deltaPct = deltas.get(i) ?? null;
      }
      perRow[i] = metric;
    }

    result.set(field.id, perRow);
  }

  return result;
}
