import type { Field, Scalar } from "../schemas/dataset.js";

const DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const DATETIME_NAIVE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/;

export function isCalendarDate(value: string): boolean {
  const m = DATE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d <= days;
}

export function isDecimalString(value: string): boolean {
  return DECIMAL.test(value);
}

/** Returns an error message when `value` does not fit `field`, otherwise null. */
export function checkValue(field: Field, value: Scalar | undefined): string | null {
  if (value === undefined) return "is missing";
  if (value === null) return field.nullable ? null : "is null but the field is not nullable";
  switch (field.type) {
    case "string":
      return typeof value === "string" ? null : "must be a string";
    case "boolean":
      return typeof value === "boolean" ? null : "must be a boolean";
    case "number":
      if (typeof value !== "number") return "must be a number";
      if (!Number.isFinite(value)) return "must be a finite number";
      if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
        return "is an integer beyond the exact range; use type `decimal` with a string value";
      }
      return null;
    case "decimal":
      return typeof value === "string" && isDecimalString(value)
        ? null
        : 'must be a decimal string such as "12345.67"';
    case "date":
      return typeof value === "string" && isCalendarDate(value)
        ? null
        : "must be a calendar date (YYYY-MM-DD)";
    case "datetime": {
      if (typeof value !== "string") return "must be an ISO datetime string";
      if (DATETIME_OFFSET.test(value) && !Number.isNaN(Date.parse(value))) return null;
      if (DATETIME_NAIVE.test(value)) {
        return field.timeZone
          ? null
          : "has no offset; add an ISO offset or set the field `timeZone`";
      }
      return "must be an ISO datetime string";
    }
  }
}
