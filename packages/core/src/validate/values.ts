import type { Field, Scalar } from "../schemas/dataset.js";

const DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_PARTS =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|([+-])(\d{2}):(\d{2}))?$/;

function isValidTimeParts(hour: string, minute: string, second?: string): boolean {
  const h = Number(hour);
  const mi = Number(minute);
  const s = second !== undefined ? Number(second) : 0;
  return h >= 0 && h <= 23 && mi >= 0 && mi <= 59 && s >= 0 && s <= 59;
}

const DAYS_IN_MONTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function daysInGregorianMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  return DAYS_IN_MONTH[month] ?? 0;
}

export function isCalendarDate(value: string): boolean {
  const m = DATE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInGregorianMonth(y, mo);
}

export function isIsoOffsetDatetime(value: string): boolean {
  const m = DATETIME_PARTS.exec(value);
  if (!m?.[1] || !m[2] || !m[3] || !m[5]) return false;
  if (!isCalendarDate(m[1]) || !isValidTimeParts(m[2], m[3], m[4])) return false;
  if (m[5] !== "Z") {
    const oh = Number(m[7]);
    const om = Number(m[8]);
    if (oh > 23 || om > 59) return false;
  }
  return !Number.isNaN(Date.parse(value));
}

export function isIsoNaiveDatetime(value: string): boolean {
  const m = DATETIME_PARTS.exec(value);
  if (!m?.[1] || !m[2] || !m[3] || m[5] !== undefined) return false;
  return isCalendarDate(m[1]) && isValidTimeParts(m[2], m[3], m[4]);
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
      if (isIsoOffsetDatetime(value)) return null;
      if (isIsoNaiveDatetime(value)) {
        return field.timeZone
          ? null
          : "has no offset; add an ISO offset or set the field `timeZone`";
      }
      return "must be an ISO datetime string";
    }
  }
}
