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
