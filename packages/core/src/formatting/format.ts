import type { Field, Scalar } from "../schemas/dataset.js";
import { isDecimalString } from "../validate/values.js";

export interface FormatOptions {
  /** Explicit BCP 47 locale. The demo default is en-US; never inferred from data. */
  locale?: string;
  /** IANA zone for datetimes without their own `timeZone`. Defaults to UTC. */
  timeZone?: string;
  /** Short axis form, for example "$125K". Never used for exact values. */
  compact?: boolean;
}

export const DEFAULT_LOCALE = "en-US";
export const NULL_DISPLAY = "—";

const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `n|${locale}|${JSON.stringify(options)}`;
  let f = cache.get(key) as Intl.NumberFormat | undefined;
  if (!f) {
    f = new Intl.NumberFormat(locale, options);
    cache.set(key, f);
  }
  return f;
}
function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `d|${locale}|${JSON.stringify(options)}`;
  let f = cache.get(key) as Intl.DateTimeFormat | undefined;
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    cache.set(key, f);
  }
  return f;
}

function decimals(value: number | string): number {
  const s = typeof value === "number" ? String(value) : value;
  if (/e/i.test(s)) return 20;
  const dot = s.indexOf(".");
  return dot === -1 ? 0 : s.length - dot - 1;
}

const DURATION_UNITS = [
  [86400, "d"],
  [3600, "h"],
  [60, "m"],
] as const;

function compactDuration(seconds: number, locale: string): string {
  const [scale, unit] = DURATION_UNITS.find(([size]) => Math.abs(seconds) >= size) ?? [1, "s"];
  const value = seconds / scale;
  const magnitude = Math.abs(value);
  if ((magnitude > 0 && magnitude < 0.0001) || magnitude >= 1e6) {
    const scientific = numberFormat(locale, {
      notation: "scientific",
      maximumSignificantDigits: 2,
    });
    return scientific.format(value) + unit;
  }
  const digits = magnitude < 1 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 1 };
  return numberFormat(locale, digits).format(value) + unit;
}

function exactDuration(value: number | string, locale: string): string {
  // Expand scientific notation for numbers, but never round decimal strings through Number.
  const decimal =
    typeof value === "number"
      ? numberFormat(DEFAULT_LOCALE, { useGrouping: false, maximumSignificantDigits: 21 }).format(
          value,
        )
      : value;
  if (!isDecimalString(decimal)) return decimal;
  const [whole = "0", fraction] = decimal.replace(/^-/, "").split(".");
  let seconds = BigInt(whole);
  const parts: string[] = [];
  function component(amount: bigint): string {
    return numberFormat(locale, {
      useGrouping: false,
      minimumIntegerDigits: parts.length ? 2 : 1,
    }).format(amount);
  }
  for (const [size, unit] of DURATION_UNITS) {
    const count = seconds / BigInt(size);
    if (count > 0n) parts.push(component(count) + unit);
    seconds %= BigInt(size);
  }
  if (seconds > 0n || fraction || parts.length === 0) {
    let tail = component(seconds);
    if (fraction) {
      const digits = numberFormat(locale, { useGrouping: false });
      const separator = digits.formatToParts(1.1).find((part) => part.type === "decimal")?.value;
      const localized = fraction.replace(/\d/g, (digit) => digits.format(Number(digit)));
      tail = `${tail}${separator ?? "."}${localized}`;
    }
    parts.push(`${tail}s`);
  }
  const sign = decimal.startsWith("-") && /[1-9]/.test(decimal) ? "-" : "";
  return sign + parts.join(" ");
}

/** Exact numeric formatting: never drops digits the value has (SPEC.md §7.1). */
export function formatNumberValue(
  field: Field,
  value: number | string,
  options: FormatOptions = {},
): string {
  const locale = options.locale ?? DEFAULT_LOCALE;
  const exactDigits = Math.min(decimals(value), 20);
  // Intl formats decimal strings exactly (ECMA-402 string input), so decimals never pass through floats.
  const input = value as unknown as number;
  if (options.compact) {
    const n = typeof value === "number" ? value : Number(value);
    if (field.unit === "duration") return compactDuration(n, locale);
    if (field.unit === "currency" && field.currency) {
      return numberFormat(locale, {
        style: "currency",
        currency: field.currency,
        notation: "compact",
        minimumFractionDigits: 0,
        maximumFractionDigits: 1,
      }).format(n);
    }
    if (field.unit === "percent") {
      return field.percentScale === "fraction"
        ? numberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(n)
        : numberFormat(locale, { style: "unit", unit: "percent", maximumFractionDigits: 1 }).format(
            n,
          );
    }
    return numberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);
  }
  switch (field.unit) {
    case "duration":
      return exactDuration(value, locale);
    case "currency": {
      if (!field.currency) break;
      return numberFormat(locale, {
        style: "currency",
        currency: field.currency,
        minimumFractionDigits: exactDigits === 0 ? 0 : currencyDigits(locale, field.currency),
        maximumFractionDigits: Math.max(
          exactDigits,
          exactDigits === 0 ? 0 : currencyDigits(locale, field.currency),
        ),
      }).format(input);
    }
    case "percent":
      if (field.percentScale === "fraction") {
        return numberFormat(locale, {
          style: "percent",
          maximumFractionDigits: Math.max(0, Math.min(20, exactDigits - 2)),
        }).format(input);
      }
      return numberFormat(locale, {
        style: "unit",
        unit: "percent",
        maximumFractionDigits: exactDigits,
      }).format(input);
    default:
      break;
  }
  return numberFormat(locale, { maximumFractionDigits: exactDigits }).format(input);
}

function currencyDigits(locale: string, currency: string): number {
  return (
    numberFormat(locale, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ??
    2
  );
}

// `dateStyle` cannot be combined with `timeZoneName`, so spell out the components.
const INSTANT: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
};

const QUARTER = (month: number) => Math.floor((month - 1) / 3) + 1;

/** Calendar dates are formatted without timezone conversion. */
export function formatTemporalValue(
  field: Field,
  value: string,
  options: FormatOptions = {},
): string {
  const locale = options.locale ?? DEFAULT_LOCALE;
  if (field.type === "date" || /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    const date = new Date(Date.UTC(y, m - 1, d));
    switch (field.timeGrain) {
      case "year":
        return String(y);
      case "quarter":
        return `Q${QUARTER(m)} ${y}`;
      case "month":
        return dateFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
          date,
        );
      case "week":
        return `Week of ${dateFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(date)}`;
      default:
        return dateFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(date);
    }
  }
  const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/.test(value);
  if (!hasOffset) {
    // Wall-clock time in the field's declared zone: show it as written, labelled with the zone.
    const date = new Date(`${value}Z`);
    const text = dateFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(date);
    return field.timeZone ? `${text} (${field.timeZone})` : text;
  }
  const timeZone = field.timeZone ?? options.timeZone ?? "UTC";
  return dateFormat(locale, { ...INSTANT, timeZone }).format(new Date(value));
}

/** Format any validated cell for display. Output is plain text; render it escaped. */
export function formatValue(
  field: Field,
  value: Scalar | undefined,
  options: FormatOptions = {},
): string {
  if (value === null || value === undefined) return NULL_DISPLAY;
  switch (field.type) {
    case "number":
    case "decimal":
      return typeof value === "number" || typeof value === "string"
        ? formatNumberValue(field, value, options)
        : String(value);
    case "date":
    case "datetime":
      return typeof value === "string" ? formatTemporalValue(field, value, options) : String(value);
    case "boolean":
      return value ? "Yes" : "No";
    default:
      return String(value);
  }
}

export function createFieldFormatter(field: Field, options: FormatOptions = {}) {
  return (value: Scalar | undefined) => formatValue(field, value, options);
}

/** "Oct 31, 2026, 12:00 PM UTC" — the retrieval instant, not a warehouse refresh time. */
export function formatInstant(iso: string, options: FormatOptions = {}): string {
  return dateFormat(options.locale ?? DEFAULT_LOCALE, {
    ...INSTANT,
    timeZone: options.timeZone ?? "UTC",
  }).format(new Date(iso));
}
