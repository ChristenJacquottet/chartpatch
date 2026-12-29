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
const MAX_ABS_EXP = 10_000;
const MAX_IEEE754_EXP = 1023;
const MIN_SUBNORMAL_EXP = -1074;
const ONE_SHIFT_52 = 1n << 52n;
const ONE_SHIFT_53 = 1n << 53n;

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

export type ParseDecimalResult =
  | { status: "ok"; value: ExactDecimal }
  | { status: "invalid" }
  | { status: "precision-limit" };

/**
 * Parse a finite number or decimal/scientific string into a canonical exact decimal,
 * distinguishing malformed/null input from valid decimals that exceed the safety cap.
 */
export function parseExactDecimalChecked(input: number | string): ParseDecimalResult {
  let str: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return { status: "invalid" };
    if (input === 0) return { status: "ok", value: ZERO_DECIMAL };
    str = String(input);
  } else {
    str = input.trim();
  }

  const match = DECIMAL_RE.exec(str);
  if (!match) return { status: "invalid" };
  const sign = match[1] === "-" ? -1n : 1n;
  const intPart = match[2]!;
  const fracPart = match[3] ?? "";
  const expPart = match[4] ? Number.parseInt(match[4], 10) : 0;
  if (!Number.isSafeInteger(expPart)) return { status: "precision-limit" };

  const coeff = BigInt(intPart + fracPart) * sign;
  const exp = expPart - fracPart.length;
  const normalized = normalizeDecimal(coeff, exp);
  if (normalized.coeff !== 0n && Math.abs(normalized.exp) > MAX_ABS_EXP) {
    return { status: "precision-limit" };
  }
  return { status: "ok", value: normalized };
}

/** Parse a finite number or decimal/scientific string into a canonical exact decimal. */
export function parseExactDecimal(input: number | string): ExactDecimal | null {
  const res = parseExactDecimalChecked(input);
  return res.status === "ok" ? res.value : null;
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

/** Convert an exact decimal to its exact IEEE-754 binary64 round-half-to-even double without -0. */
export function decimalToNumber(d: ExactDecimal): number {
  if (d.coeff === 0n) return 0;
  const negative = d.coeff < 0n;
  const absCoeff = negative ? -d.coeff : d.coeff;
  const decDigits = absCoeff.toString().length;
  const topDecPower = decDigits + d.exp;

  if (topDecPower > 310) {
    return negative ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  }
  if (topDecPower < -325) {
    return 0;
  }

  if (d.exp >= 0) {
    return ratioToNumber(d.coeff * 10n ** BigInt(d.exp), 1n);
  }
  return ratioToNumber(d.coeff, 10n ** BigInt(-d.exp));
}

/**
 * Divide two exact decimals directly to their exact IEEE-754 binary64 round-half-to-even double.
 */
export function divDecimalToNumber(num: ExactDecimal, denom: ExactDecimal): number {
  if (denom.coeff === 0n) return Number.NaN;
  if (num.coeff === 0n) return 0;

  const netExp = num.exp - denom.exp;
  const numNeg = num.coeff < 0n;
  const denNeg = denom.coeff < 0n;
  const sign = numNeg !== denNeg ? -1n : 1n;
  const a = numNeg ? -num.coeff : num.coeff;
  const b = denNeg ? -denom.coeff : denom.coeff;

  if (netExp >= 0) {
    return ratioToNumber(sign * a * 10n ** BigInt(netExp), b);
  }
  return ratioToNumber(sign * a, b * 10n ** BigInt(-netExp));
}

// ---------------------------------------------------------------------------
// Exact BigInt Rational Arithmetic & IEEE-754 Binary64 Conversion
// ---------------------------------------------------------------------------

function bitLength(n: bigint): number {
  if (n === 0n) return 0;
  const hex = n.toString(16);
  const firstNibble = Number.parseInt(hex[0]!, 16);
  const topBits = 32 - Math.clz32(firstNibble);
  return (hex.length - 1) * 4 + topBits;
}

/**
 * Convert any exact integer ratio `num / den` (`den > 0n`) to its exact nearest IEEE-754
 * binary64 double using round-half-to-even, handling subnormals down to `2^-1074` and
 * overflow to `±Infinity` with zero double-rounding.
 */
function ratioToNumber(num: bigint, den: bigint): number {
  if (den === 0n) return Number.NaN;
  if (num === 0n) return 0;

  const negative = num < 0n !== den < 0n;
  const a = num < 0n ? -num : num;
  const b = den < 0n ? -den : den;

  // Find exact binary exponent e such that 2^e <= a / b < 2^(e + 1).
  // Since e is guaranteed to be either e0 or e0 - 1, reject extreme exponents before shifting.
  const e0 = bitLength(a) - bitLength(b);
  if (e0 > MAX_IEEE754_EXP + 1) {
    return negative ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  }
  if (e0 < MIN_SUBNORMAL_EXP - 1) {
    return 0;
  }

  let e = e0;
  if (e >= 0) {
    if (a < b << BigInt(e)) e--;
  } else if (a << BigInt(-e) < b) {
    e--;
  }

  if (e > MAX_IEEE754_EXP) {
    return negative ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  }
  // Values strictly below 2^-1075 always round to 0; exact 2^-1075 is an even tie to 0.
  if (e < MIN_SUBNORMAL_EXP - 1) {
    return 0;
  }

  // Target LSB exponent p: normal uses 53-bit significand [2^52, 2^53), subnormal fixes p = -1074.
  let p = Math.max(e - 52, MIN_SUBNORMAL_EXP);
  const scaledNum = p < 0 ? a << BigInt(-p) : a;
  const scaledDen = p > 0 ? b << BigInt(p) : b;

  let q = scaledNum / scaledDen;
  const rem = scaledNum % scaledDen;
  const twiceRem = rem << 1n;
  if (twiceRem > scaledDen || (twiceRem === scaledDen && (q & 1n) === 1n)) {
    q += 1n;
  }

  if (q === 0n) return 0;

  if (q === ONE_SHIFT_53) {
    q = ONE_SHIFT_52;
    p += 1;
  }

  if (p > MAX_IEEE754_EXP - 52) {
    return negative ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  }

  // Number(q) is exact (< 2^53) and powers of 2 in [-1022, 971] / [-52, 0] are exact in IEEE-754.
  const mag = p < -1022 ? Number(q) * 2 ** -52 * 2 ** (p + 52) : Number(q) * 2 ** p;
  if (mag === 0) return 0;
  return negative ? -mag : mag;
}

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

export function equalsRat(a: ExactRational, b: ExactRational): boolean {
  return a.num === b.num && a.den === b.den;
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

/** Convert an exact rational directly to its exact IEEE-754 binary64 double without -0. */
export function rationalToNumber(r: ExactRational): number {
  return ratioToNumber(r.num, r.den);
}
