import {
  type ChartDataset,
  canBeDimension,
  type Field,
  isAdditive,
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

function findGroupingDimensions(dataset: ChartDataset, timeField: Field): Field[] {
  const explicit = dataset.fields.filter(
    (f) => f.id !== timeField.id && f.role === "dimension" && !isTemporal(f),
  );
  if (explicit.length > 0) return explicit;
  return dataset.fields.filter(
    (f) => f.id !== timeField.id && f.type === "string" && f.role !== "measure",
  );
}

/**
 * Compute per-row relative analytical metrics (`index`, optional `sharePct`, optional `deltaPct`,
 * and `rank`) across the full dataset so capped outputs never fabricate distorted shares or ranks
 * and exact raw measure magnitudes never leave the server.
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

  // Pre-group row indices chronologically once for all measures when a temporal field exists.
  const temporalGroups: { rowIndex: number; timeKey: number }[][] = [];
  if (timeField) {
    const byGroup = new Map<string, { rowIndex: number; timeKey: number }[]>();
    for (let i = 0; i < rowCount; i += 1) {
      const row = dataset.rows[i];
      if (!row) continue;
      const tKey = temporalKey(row[timeField.id]);
      if (!Number.isFinite(tKey)) continue;
      const groupKey =
        groupDims.length === 0 ? "" : JSON.stringify(groupDims.map((dim) => row[dim.id] ?? null));
      let list = byGroup.get(groupKey);
      if (!list) {
        list = [];
        byGroup.set(groupKey, list);
      }
      list.push({ rowIndex: i, timeKey: tKey });
    }
    for (const group of byGroup.values()) {
      group.sort((a, b) => a.timeKey - b.timeKey || a.rowIndex - b.rowIndex);
      temporalGroups.push(group);
    }
  }

  for (const field of measureFields) {
    const values: (number | null)[] = new Array(rowCount).fill(null);
    const validEntries: { rowIndex: number; value: number }[] = [];
    let absSum = 0;
    let signedSum = 0;
    let allNonNegative = true;

    for (let i = 0; i < rowCount; i += 1) {
      const row = dataset.rows[i];
      const raw = row && Object.hasOwn(row, field.id) ? row[field.id] : null;
      const num = toPlotNumber(field, raw);
      if (num !== null && Number.isFinite(num)) {
        values[i] = num;
        validEntries.push({ rowIndex: i, value: num });
        absSum += Math.abs(num);
        signedSum += num;
        if (num < 0) allNonNegative = false;
      }
    }

    const meanAbs = validEntries.length > 0 ? absSum / validEntries.length : 0;
    const canComputeShare =
      dataset.completeness.status === "complete" &&
      isAdditiveInDataset(dataset, field) &&
      allNonNegative &&
      signedSum > 0;

    // 1-based descending competition ranking (ties receive equal rank).
    const ranks = new Array<number | null>(rowCount).fill(null);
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

    // Period-over-period deltaPct within each chronological group.
    const deltas = new Map<number, number | null>();
    if (timeField) {
      for (const group of temporalGroups) {
        for (let pos = 0; pos < group.length; pos += 1) {
          const curr = group[pos]!;
          if (pos === 0) {
            deltas.set(curr.rowIndex, null);
            continue;
          }
          const prev = group[pos - 1]!;
          if (curr.timeKey === prev.timeKey) {
            deltas.set(curr.rowIndex, null);
            continue;
          }
          const currVal = values[curr.rowIndex] ?? null;
          const prevVal = values[prev.rowIndex] ?? null;
          if (currVal !== null && prevVal !== null && prevVal !== 0) {
            deltas.set(curr.rowIndex, round2(((currVal - prevVal) / Math.abs(prevVal)) * 100));
          } else {
            deltas.set(curr.rowIndex, null);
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
        index: meanAbs > 0 ? round2((val / meanAbs) * 100) : null,
        rank: ranks[i] ?? null,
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
