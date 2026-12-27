import { DEFAULT_LOCALE, type FormatOptions, formatValue } from "../formatting/format.js";
import type { Field, Scalar } from "../schemas/dataset.js";

const countCache = new Map<string, Intl.NumberFormat>();
const percentCache = new Map<string, Intl.NumberFormat>();
const zScoreCache = new Map<string, Intl.NumberFormat>();

function getCountFormat(locale: string): Intl.NumberFormat {
  let fmt = countCache.get(locale);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    countCache.set(locale, fmt);
  }
  return fmt;
}

function getPercentFormat(locale: string, signed: boolean): Intl.NumberFormat {
  const key = `${locale}|${signed ? "s" : "u"}`;
  let fmt = percentCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, {
      style: "percent",
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
      ...(signed ? { signDisplay: "exceptZero" } : {}),
    });
    percentCache.set(key, fmt);
  }
  return fmt;
}

function getZScoreFormat(locale: string): Intl.NumberFormat {
  let fmt = zScoreCache.get(locale);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    zScoreCache.set(locale, fmt);
  }
  return fmt;
}

export function resolveLocale(options: FormatOptions): string {
  return options.locale ?? DEFAULT_LOCALE;
}

export function formatCount(n: number, locale: string): string {
  return getCountFormat(locale).format(n);
}

/**
 * Format a ratio/fraction (e.g. 0.412 -> "41.2%", +0.184 -> "+18.4%") using Intl locale rules.
 * Clamps near-zero rounding artifacts so "+0%" or "-0%" is never emitted.
 */
export function formatPercentFraction(fraction: number, locale: string, signed = false): string {
  const cleaned = Math.abs(fraction) < 0.0005 ? 0 : fraction;
  return getPercentFormat(locale, signed).format(cleaned);
}

export function formatZScore(absZ: number, locale: string): string {
  return getZScoreFormat(locale).format(absZ);
}

/** Count decimal digits in a validated numeric scalar so computed sums/deltas drop float noise. */
export function countScalarDecimals(raw: Scalar): number {
  if (typeof raw === "number") {
    const s = String(raw);
    if (/e/i.test(s)) return 6;
    const dot = s.indexOf(".");
    return dot === -1 ? 0 : s.length - dot - 1;
  }
  if (typeof raw === "string") {
    const dot = raw.indexOf(".");
    return dot === -1 ? 0 : raw.length - dot - 1;
  }
  return 0;
}

/** Strip IEEE-754 binary noise from sums/deltas while preserving exact precision up to `precision`. */
export function cleanFloat(value: number, precision: number): number {
  const digits = Math.min(Math.max(0, precision), 12);
  const rounded = Number(value.toFixed(digits));
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Format a signed delta for a measure field without losing locale or currency rules. */
export function formatSignedMeasure(field: Field, delta: number, options: FormatOptions): string {
  const normalized = Object.is(delta, -0) ? 0 : delta;
  const formatted = formatValue(field, normalized, options);
  return normalized > 0 ? `+${formatted}` : formatted;
}
