import type { ChartDataset, Field } from "./schemas/dataset.js";

export function isTemporal(field: Field): boolean {
  return field.type === "date" || field.type === "datetime";
}

export function isNumeric(field: Field): boolean {
  return field.type === "number" || field.type === "decimal";
}

/** A field that can be plotted as a quantity. Metadata wins over type: ids stay dimensions. */
export function canBeMeasure(field: Field): boolean {
  return isNumeric(field) && field.role !== "dimension";
}

/** A field that can label categories, x positions, or series. */
export function canBeDimension(field: Field): boolean {
  if (field.role === "measure") return false;
  return true;
}

export function fieldMap(dataset: ChartDataset): Map<string, Field> {
  return new Map(dataset.fields.map((f) => [f.id, f]));
}

/** Additive aggregations can be stacked or shown as parts of a whole. */
export function isAdditive(field: Field): boolean {
  if (field.unit === "percent") return false;
  return (
    field.aggregation === undefined || field.aggregation === "sum" || field.aggregation === "count"
  );
}

/**
 * Warning codes indicating that a field's unit/scale semantics are unresolved or conflicting
 * (such as a percentage without a proven scale, or conflicting percent + currency metadata),
 * which forbids treating the field as additive even if upstream metadata omitted a unit.
 */
export const NON_ADDITIVE_WARNING_CODES: ReadonlySet<string> = new Set([
  "unresolved-percent-scale",
  "percent-scale-missing",
  "conflicting-field-metadata",
]);

/**
 * Dataset-aware additivity check: rejects percent fields, non-additive aggregations, and
 * fields flagged with unresolved-percent or conflicting-metadata warnings.
 */
export function isAdditiveInDataset(dataset: ChartDataset, field: Field): boolean {
  if (!isAdditive(field)) return false;
  return !dataset.warnings.some(
    (w) => w.fieldId === field.id && NON_ADDITIVE_WARNING_CODES.has(w.code),
  );
}

/**
 * Canonical unit signature including currency and percentScale so incompatible scales
 * (such as fraction vs. whole percentages) are never treated as matching units.
 */
export function unitSignature(field: Field): string {
  return `${field.unit ?? "number"}:${field.currency ?? ""}:${field.unit === "percent" ? (field.percentScale ?? "unspecified") : ""}`;
}

export const WATERFALL_ROLES: ReadonlySet<string> = new Set([
  "start",
  "delta",
  "subtotal",
  "total",
]);

const WATERFALL_ANCHOR_ROLES: ReadonlySet<string> = new Set(["start", "subtotal", "total"]);

/**
 * Find a string dimension column whose row values classify waterfall step roles
 * (`start`, `delta`, `subtotal`, `total`). When `requireAnchor` is true (default),
 * requires at least one `start`, `subtotal`, or `total` row.
 */
export function findWaterfallRoleField(
  dataset: ChartDataset,
  options: { excludeFieldId?: string; requireAnchor?: boolean } = {},
): Field | undefined {
  if (dataset.rows.length === 0) return undefined;
  const requireAnchor = options.requireAnchor ?? true;
  return dataset.fields.find((f) => {
    if (f.id === options.excludeFieldId) return false;
    if (!canBeDimension(f) || f.type !== "string") return false;
    let sawAnchor = false;
    for (const r of dataset.rows) {
      const v = r[f.id];
      if (typeof v !== "string" || !WATERFALL_ROLES.has(v)) return false;
      if (WATERFALL_ANCHOR_ROLES.has(v)) sawAnchor = true;
    }
    return !requireAnchor || sawAnchor;
  });
}

/**
 * Decimal conversion policy (SPEC.md §7.1): a decimal string may be plotted only when it
 * has at most 15 significant digits, so the JS number keeps every digit. Otherwise the
 * chart is refused and the exact-value table is shown.
 */
export function decimalIsPlottable(value: string): boolean {
  const digits = value.replace(/^-/, "").replace(".", "").replace(/^0+/, "");
  return digits.length <= 15;
}

export function toPlotNumber(field: Field, value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (field.type === "number" && typeof value === "number") return value;
  if (field.type === "decimal" && typeof value === "string" && decimalIsPlottable(value)) {
    return Number(value);
  }
  return null;
}

/** Sort key for temporal values without timezone conversion. */
export function temporalKey(value: unknown): number {
  if (typeof value !== "string") return Number.NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return Date.parse(`${value}T00:00:00Z`);
  return Date.parse(value);
}
