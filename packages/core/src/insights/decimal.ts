import type { Scalar } from "../schemas/dataset.js";

/**
 * Exact base-10 decimal (`coeff * 10^exp`) backed by `BigInt` for order-independent,
 * rounding-free accumulation across totals, dimension buckets, and ratios.
 */
export interface ExactDecimal {
  readonly coeff: bigint;
  readonly exp: number;
}

export const ZERO_DECIMAL: ExactDecimal = { coeff: 0n, exp: 0 };

const DECIMAL_RE = /^([+-])?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;
const MAX_ABS_EXP = 400;
const DIV_SIGNIFICANT_DIGITS = 30;

function normalizeDecimal(coeff: bigint, exp: number): ExactDecimal {
  if (coeff === 0n) return ZERO_DECIMAL;
  const negative = coeff < 0n;
  const absStr = (negative ? -coeff : coeff).toString();
  let end = absStr.length;
  while (end > 1 && absStr.charCodeAt(end - 1) === 48) {
    end--;
  }
  if (end === absStr.length) {
    return { coeff, exp };
  }
  const trimmed = BigInt(absStr.slice(0, end));
  return {
    coeff: negative ? -trimmed : trimmed,
    exp: exp + (absStr.length - end),
  };
}

/** Parse a finite number or decimal/scientific string into a canonical exact decimal. */
export function parseExactDecimal(input: number | string): ExactDecimal | null {
  let str: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null;
    if (input === 0) return ZERO_DECIMAL;
    str = String(input);
  } else {
    str = input.trim();
  }

  const match = DECIMAL_RE.exec(str);
  if (!match) return null;
  const sign = match[1] === "-" ? -1n : 1n;
  const intPart = match[2]!;
  const fracPart = match[3] ?? "";
  const expPart = match[4] ? Number.parseInt(match[4], 10) : 0;
  if (!Number.isSafeInteger(expPart)) return null;

  const coeff = BigInt(intPart + fracPart) * sign;
  const exp = expPart - fracPart.length;
  const normalized = normalizeDecimal(coeff, exp);
  if (normalized.coeff !== 0n && Math.abs(normalized.exp) > MAX_ABS_EXP) {
    return null;
  }
  return normalized;
}

/**
 * Parse a validated scalar together with its plotted float64 value into an exact decimal.
 * Preserves exact decimal strings directly when within bounded exponent range; falls back
 * to the finite IEEE-754 shortest decimal form otherwise.
 */
export function scalarToExactDecimal(
  raw: Scalar | undefined,
  plotNumber: number,
): ExactDecimal | null {
  if (!Number.isFinite(plotNumber)) return null;
  if (typeof raw === "string") {
    const parsed = parseExactDecimal(raw);
    if (parsed !== null) return parsed;
  }
  return parseExactDecimal(plotNumber);
}

export function isZeroDecimal(d: ExactDecimal): boolean {
  return d.coeff === 0n;
}

export function equalsDecimal(a: ExactDecimal, b: ExactDecimal): boolean {
  return a.coeff === b.coeff && a.exp === b.exp;
}

export function addDecimal(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  if (a.coeff === 0n) return b;
  if (b.coeff === 0n) return a;
  if (a.exp === b.exp) {
    return normalizeDecimal(a.coeff + b.coeff, a.exp);
  }
  if (a.exp > b.exp) {
    const scale = 10n ** BigInt(a.exp - b.exp);
    return normalizeDecimal(a.coeff * scale + b.coeff, b.exp);
  }
  const scale = 10n ** BigInt(b.exp - a.exp);
  return normalizeDecimal(a.coeff + b.coeff * scale, a.exp);
}

export function subDecimal(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  if (b.coeff === 0n) return a;
  return addDecimal(a, { coeff: -b.coeff, exp: b.exp });
}

export function mulDecimal(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  if (a.coeff === 0n || b.coeff === 0n) return ZERO_DECIMAL;
  return normalizeDecimal(a.coeff * b.coeff, a.exp + b.exp);
}

/** Convert an exact decimal to its nearest IEEE-754 double without -0. */
export function decimalToNumber(d: ExactDecimal): number {
  if (d.coeff === 0n) return 0;
  const n = Number(`${d.coeff.toString()}e${d.exp}`);
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Divide two exact decimals directly to an IEEE-754 double without intermediate overflow
 * or underflow on subnormal/large scales (e.g. `1 / 5e-324` or `1e-320 / 5e-324`).
 */
export function divDecimalToNumber(num: ExactDecimal, denom: ExactDecimal): number {
  if (denom.coeff === 0n) return Number.NaN;
  if (num.coeff === 0n) return 0;

  const negative = num.coeff < 0n !== denom.coeff < 0n;
  const a = num.coeff < 0n ? -num.coeff : num.coeff;
  const b = denom.coeff < 0n ? -denom.coeff : denom.coeff;

  const aDigits = a.toString().length;
  const bDigits = b.toString().length;
  const shift = Math.max(0, DIV_SIGNIFICANT_DIGITS + bDigits - aDigits);
  const scaledA = shift > 0 ? a * 10n ** BigInt(shift) : a;
  const quotient = scaledA / b;
  const remainder = scaledA % b;

  // Append a nonzero sticky digit when division is inexact so Number() rounds accurately.
  const finalCoeff = remainder !== 0n ? quotient * 10n + 1n : quotient;
  const finalExp = num.exp - denom.exp - shift - (remainder !== 0n ? 1 : 0);

  const str = `${negative ? "-" : ""}${finalCoeff.toString()}e${finalExp}`;
  const n = Number(str);
  return Object.is(n, -0) ? 0 : n;
}
