import type { CalendarDateCell } from "../upstream-schemas/data.js";

/*
 * Date cells (DOC, rest-apiv2-getstarted): without Custom Calendar, dates are epoch seconds;
 * with Custom Calendar they are `{v: {s, e}}` objects whose `s` is the period start in epoch
 * seconds. Both shapes are normalized explicitly. A third shape (`"yyyyMMdd HH:mm:ss"`
 * strings) appears only in a secondary MIT example and is not converted.
 */

/** Seconds since the epoch, from a documented date cell, or undefined. */
export function epochSecondsOf(cell: unknown): number | undefined {
  if (typeof cell === "number" && Number.isFinite(cell)) return cell;
  if (isCalendarCell(cell)) return cell.v.s;
  return undefined;
}

export function isCalendarCell(cell: unknown): cell is CalendarDateCell {
  return (
    typeof cell === "object" &&
    cell !== null &&
    !Array.isArray(cell) &&
    typeof (cell as { v?: { s?: unknown } }).v?.s === "number"
  );
}

/** Calendar date (`YYYY-MM-DD`) of an epoch instant in `timeZone`. */
export function toCalendarDate(seconds: number, timeZone: string): string | undefined {
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return undefined;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  const year = get("year");
  const month = get("month");
  const day = get("day");
  if (!year || !month || !day || !/^\d{4}$/.test(year)) return undefined;
  return `${year}-${month}-${day}`;
}

/** ISO instant with a `Z` offset. An epoch value is an instant, so the offset is explicit. */
export function toIsoInstant(seconds: number): string | undefined {
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return undefined;
  const iso = date.toISOString();
  return /^\d{4}-/.test(iso) ? iso : undefined;
}
