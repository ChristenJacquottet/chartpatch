import type { Scalar } from "../schemas/dataset.js";

/**
 * Exact base-10 decimal (`coeff * 10^exp`) backed by `BigInt` for order-independent,
 * rounding-free accumulation across totals, dimension buckets, and high-precision decimals.
 */
export interface ExactDecimal {
  readonly coeff: bigint;
  readonly exp: number;
}

/**
 * Canonical reduced exact rational (`num / den`, `den > 0n`, `gcd(|num|, den) === 1n`)
 * backed by `BigInt` for exact PVM ratio arithmetic without intermediate floating-point loss.
 */
export interface ExactRational {
  readonly num: bigint;
  readonly den: bigint;
}

export const ZERO_DECIMAL: ExactDecimal = { coeff: 0n, exp: 0 };
export const ZERO_RAT: ExactRational = { num: 0n, den: 1n };

const DECIMAL_RE = /^([+-])?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;
const MAX_ABS_EXP = 1000;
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

export function signDecimal(d: ExactDecimal): -1 | 0 | 1 {
  return d.coeff > 0n ? 1 : d.coeff < 0n ? -1 : 0;
}

export function equalsDecimal(a: ExactDecimal, b: ExactDecimal): boolean {
  return a.coeff === b.coeff && a.exp === b.exp;
}

/** Exact magnitude comparison `|a| <=> |b|` without floating-point tolerance distortion. */
export function compareAbsDecimal(a: ExactDecimal, b: ExactDecimal): number {
  const absA = a.coeff < 0n ? -a.coeff : a.coeff;
  const absB = b.coeff < 0n ? -b.coeff : b.coeff;
  if (absA === 0n && absB === 0n) return 0;
  if (absA === 0n) return -1;
  if (absB === 0n) return 1;

  const magA = absA.toString().length + a.exp;
  const magB = absB.toString().length + b.exp;
  if (magA !== magB) return magA < magB ? -1 : 1;

  if (a.exp === b.exp) return absA < absB ? -1 : absA > absB ? 1 : 0;
  if (a.exp > b.exp) {
    const scaledA = absA * 10n ** BigInt(a.exp - b.exp);
    return scaledA < absB ? -1 : scaledA > absB ? 1 : 0;
  }
  const scaledB = absB * 10n ** BigInt(b.exp - a.exp);
  return absA < scaledB ? -1 : absA > scaledB ? 1 : 0;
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

// ---------------------------------------------------------------------------
// Exact BigInt Rational Arithmetic (for PVM Ratio Decomposition)
// ---------------------------------------------------------------------------

function bigintGcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function makeRational(num: bigint, den: bigint): ExactRational {
  if (num === 0n) return ZERO_RAT;
  const normalizedNum = den < 0n ? -num : num;
  const normalizedDen = den < 0n ? -den : den;
  const g = bigintGcd(normalizedNum, normalizedDen);
  return g === 1n
    ? { num: normalizedNum, den: normalizedDen }
    : { num: normalizedNum / g, den: normalizedDen / g };
}

export function decimalToRational(d: ExactDecimal): ExactRational {
  if (d.coeff === 0n) return ZERO_RAT;
  if (d.exp >= 0) {
    return { num: d.coeff * 10n ** BigInt(d.exp), den: 1n };
  }
  return makeRational(d.coeff, 10n ** BigInt(-d.exp));
}

export function isZeroRat(r: ExactRational): boolean {
  return r.num === 0n;
}

export function signRat(r: ExactRational): -1 | 0 | 1 {
  return r.num > 0n ? 1 : r.num < 0n ? -1 : 0;
}

export function negRat(r: ExactRational): ExactRational {
  return r.num === 0n ? ZERO_RAT : { num: -r.num, den: r.den };
}

export function addRat(a: ExactRational, b: ExactRational): ExactRational {
  if (a.num === 0n) return b;
  if (b.num === 0n) return a;
  if (a.den === b.den) {
    return makeRational(a.num + b.num, a.den);
  }
  const g = bigintGcd(a.den, b.den);
  const aDenG = a.den / g;
  const bDenG = b.den / g;
  return makeRational(a.num * bDenG + b.num * aDenG, aDenG * b.den);
}

export function subRat(a: ExactRational, b: ExactRational): ExactRational {
  if (b.num === 0n) return a;
  return addRat(a, { num: -b.num, den: b.den });
}

export function mulRat(a: ExactRational, b: ExactRational): ExactRational {
  if (a.num === 0n || b.num === 0n) return ZERO_RAT;
  const g1 = bigintGcd(a.num, b.den);
  const g2 = bigintGcd(b.num, a.den);
  return {
    num: (a.num / g1) * (b.num / g2),
    den: (a.den / g2) * (b.den / g1),
  };
}

export function divRat(a: ExactRational, b: ExactRational): ExactRational {
  if (a.num === 0n) return ZERO_RAT;
  const invB: ExactRational =
    b.num < 0n ? { num: -b.den, den: -b.num } : { num: b.den, den: b.num };
  return mulRat(a, invB);
}

/** Pairwise binary-tree summation keeping rational denominators bounded across many segments. */
export function sumRationals(items: readonly ExactRational[]): ExactRational {
  let layer: ExactRational[] = items.filter((r) => r.num !== 0n);
  if (layer.length === 0) return ZERO_RAT;
  while (layer.length > 1) {
    const next: ExactRational[] = [];
    for (let i = 0; i < layer.length; i += 2) {
      if (i + 1 < layer.length) {
        next.push(addRat(layer[i]!, layer[i + 1]!));
      } else {
        next.push(layer[i]!);
      }
    }
    layer = next;
  }
  return layer[0]!;
}

/** Exact magnitude comparison `|a| <=> |b|` for rational contributions. */
export function compareAbsRat(a: ExactRational, b: ExactRational): number {
  const absA = a.num < 0n ? -a.num : a.num;
  const absB = b.num < 0n ? -b.num : b.num;
  if (absA === 0n && absB === 0n) return 0;
  if (absA === 0n) return -1;
  if (absB === 0n) return 1;
  const lhs = absA * b.den;
  const rhs = absB * a.den;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
}

/** Convert an exact rational directly to its nearest IEEE-754 double without -0. */
export function rationalToNumber(r: ExactRational): number {
  if (r.den === 0n) return Number.NaN;
  if (r.num === 0n) return 0;

  const negative = r.num < 0n;
  const a = negative ? -r.num : r.num;
  const b = r.den;

  const aDigits = a.toString().length;
  const bDigits = b.toString().length;
  const shift = Math.max(0, DIV_SIGNIFICANT_DIGITS + bDigits - aDigits);
  const scaledA = shift > 0 ? a * 10n ** BigInt(shift) : a;
  const quotient = scaledA / b;
  const remainder = scaledA % b;

  const finalCoeff = remainder !== 0n ? quotient * 10n + 1n : quotient;
  const finalExp = -shift - (remainder !== 0n ? 1 : 0);

  const str = `${negative ? "-" : ""}${finalCoeff.toString()}e${finalExp}`;
  const n = Number(str);
  return Object.is(n, -0) ? 0 : n;
}
