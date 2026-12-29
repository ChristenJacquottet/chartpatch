import type { ChartDataset, Scalar } from "@chartpatch/core";
import { redactInlinePii, shouldStripFieldInAggregatedMode } from "./heuristics.js";
import {
  type AggregatedDatasetOptions,
  type AggregatedDatasetSummary,
  DEFAULT_PRIVACY_MAX_ROWS,
} from "./types.js";

function normalizeMaxRows(value: number | undefined): number {
  if (value === undefined) return DEFAULT_PRIVACY_MAX_ROWS;
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError("maxRows must be a finite non-negative integer.");
  }
  return Math.floor(value);
}

/**
 * Build a bounded, PII-stripped summary for `"aggregated-only"` (enterprise ZDR / VPC) mode:
 * - Enforces a strict row cap (`maxRows`, default `50`).
 * - Refuses row inclusion when `dataset.grain === "raw"` unless `allowRawGrain: true`.
 * - Drops columns matching `sensitiveFields` or the PII/entity column blocklist.
 * - Redacts residual inline email/SSN patterns in retained string cells as defense-in-depth.
 */
export function summarizeAggregatedDataset(
  dataset: ChartDataset,
  options: AggregatedDatasetOptions = {},
): AggregatedDatasetSummary {
  const maxRows = normalizeMaxRows(options.maxRows);
  const totalRows = dataset.rows.length;

  if (dataset.grain === "raw" && !options.allowRawGrain) {
    return {
      privacyMode: "aggregated-only",
      rowsIncluded: false,
      refusalReason: "raw-grain-blocked",
      rows: [],
      includedRows: 0,
      totalRows,
      maxRows,
      truncated: totalRows > 0,
      strippedFields: [],
    };
  }

  const sensitiveSet = new Set(options.sensitiveFields ?? []);
  const strippedFields: string[] = [];
  const retainedFields = dataset.fields.filter((field) => {
    if (shouldStripFieldInAggregatedMode(field, sensitiveSet)) {
      strippedFields.push(field.id);
      return false;
    }
    return true;
  });

  const slice = dataset.rows.slice(0, maxRows);
  const rows: Record<string, Scalar>[] = slice.map((sourceRow) => {
    const cleanRow: Record<string, Scalar> = {};
    for (const field of retainedFields) {
      const value = Object.hasOwn(sourceRow, field.id) ? sourceRow[field.id] : null;
      if (value === undefined || value === null) {
        cleanRow[field.id] = null;
      } else if (typeof value === "string") {
        cleanRow[field.id] = redactInlinePii(value);
      } else {
        cleanRow[field.id] = value;
      }
    }
    return cleanRow;
  });

  return {
    privacyMode: "aggregated-only",
    rowsIncluded: true,
    rows,
    includedRows: rows.length,
    totalRows,
    maxRows,
    truncated: totalRows > rows.length,
    strippedFields,
  };
}
