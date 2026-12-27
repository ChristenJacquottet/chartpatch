import type { Issue } from "../errors.js";
import { issue } from "../errors.js";
import { decimalIsPlottable } from "../fields.js";
import { LIMITS, UNSAFE_KEYS } from "../limits.js";
import type {
  ChartDataset,
  ChartRow,
  DataWarning,
  Field,
  FieldType,
  Scalar,
  SemanticRole,
  TimeGrain,
} from "../schemas/dataset.js";
import { validateDataset } from "../validate/dataset.js";
import { isCalendarDate, isDecimalString } from "../validate/values.js";
import type { AdapterOptions, AdapterResult, FieldOverride } from "./types.js";

const DATETIME_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const DATETIME_NAIVE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/;
const ISO_MIDNIGHT = /^(\d{4}-\d{2}-\d{2})T00:00(?::00(?:\.0{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?$/;
const ISO_CURRENCY = /^[A-Z]{3}$/;

export const TIME_GRAINS = new Set<TimeGrain>(["day", "week", "month", "quarter", "year"]);

export function fail(issues: Issue[], warnings: Issue[] = []): AdapterResult {
  return { ok: false, issues, warnings };
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Own property names (enumerable or not) that could pollute prototypes. */
export function findUnsafeKeys(obj: Record<string, unknown>): string[] {
  return Object.getOwnPropertyNames(obj).filter((k) => UNSAFE_KEYS.has(k));
}

export function isUnsafeName(name: string): boolean {
  return UNSAFE_KEYS.has(name) || UNSAFE_KEYS.has(name.trim());
}

export function isValidIsoCurrency(value: unknown): value is string {
  return typeof value === "string" && ISO_CURRENCY.test(value);
}

export function isValidIanaTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== "string" || timeZone.length === 0 || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function isIsoOffsetDatetime(value: string): boolean {
  return DATETIME_OFFSET.test(value) && !Number.isNaN(Date.parse(value));
}

export function isIsoNaiveDatetime(value: string): boolean {
  return DATETIME_NAIVE.test(value) && isCalendarDate(value.slice(0, 10));
}

export function isIsoMidnightDatetime(value: string): boolean {
  const m = ISO_MIDNIGHT.exec(value);
  return Boolean(m?.[1] && isCalendarDate(m[1]));
}

/**
 * Matches common identifier column names (`id`, `*_id`, `userId`, `accountId`, `order_id`,
 * `*_uuid`, `*_pk`, `*_fk`) without matching ordinary words like `paid`, `valid`, or `grid`.
 */
export function isDeclaredIdName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length === 0) return false;
  if (/^(?:id|uuid|guid|pk|fk)$/i.test(trimmed)) return true;
  if (/(?:^|[\s_.-])(?:id|uuid|guid|pk|fk)$/i.test(trimmed)) return true;
  if (/[a-z](?:Id|ID|Uuid|UUID|Guid|GUID)$/.test(trimmed)) return true;
  return false;
}

const STRING_OVERRIDE_KEYS = [
  "label",
  "type",
  "role",
  "unit",
  "currency",
  "percentScale",
  "timeZone",
  "timeGrain",
  "aggregation",
  "originalColumnId",
] as const;

export function extractFieldOverrides(
  options: AdapterOptions,
): { ok: true; map: Map<string, FieldOverride> } | { ok: false; issues: Issue[] } {
  if (options.fields === undefined) return { ok: true, map: new Map() };
  if (!isPlainObject(options.fields)) {
    return {
      ok: false,
      issues: [
        issue("invalid-metadata", "`options.fields` must be a plain object.", { path: ["fields"] }),
      ],
    };
  }
  const unsafe = findUnsafeKeys(options.fields);
  if (unsafe.length > 0) {
    return {
      ok: false,
      issues: unsafe.map((k) =>
        issue("unsafe-key", `Field override key "${k}" is reserved and cannot be used.`, {
          path: ["fields", k],
        }),
      ),
    };
  }
  const issues: Issue[] = [];
  const entries = Object.entries(options.fields);
  for (const [fieldKey, overrideVal] of entries) {
    if (!isPlainObject(overrideVal)) {
      issues.push(
        issue("invalid-metadata", `Field override for "${fieldKey}" must be a plain object.`, {
          path: ["fields", fieldKey],
        }),
      );
      continue;
    }
    const unsafeInner = findUnsafeKeys(overrideVal);
    if (unsafeInner.length > 0) {
      for (const k of unsafeInner) {
        issues.push(
          issue("unsafe-key", `Field override "${fieldKey}" contains reserved key "${k}".`, {
            path: ["fields", fieldKey, k],
          }),
        );
      }
      continue;
    }
    for (const prop of STRING_OVERRIDE_KEYS) {
      const val = (overrideVal as Record<string, unknown>)[prop];
      if (val !== undefined && typeof val !== "string") {
        issues.push(
          issue("invalid-metadata", `Field override "${fieldKey}.${prop}" must be a string.`, {
            path: ["fields", fieldKey, prop],
          }),
        );
      }
    }
    const nullableVal = (overrideVal as Record<string, unknown>).nullable;
    if (nullableVal !== undefined && typeof nullableVal !== "boolean") {
      issues.push(
        issue("invalid-metadata", `Field override "${fieldKey}.nullable" must be a boolean.`, {
          path: ["fields", fieldKey, "nullable"],
        }),
      );
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, map: new Map(entries) };
}

export function validateAdapterOptions(
  options: unknown,
): { ok: true; overrides: Map<string, FieldOverride> } | { ok: false; issues: Issue[] } {
  if (!isPlainObject(options)) {
    return {
      ok: false,
      issues: [issue("invalid-metadata", "Adapter options must be a plain object.")],
    };
  }
  const opts = options as Record<string, unknown>;
  const issues: Issue[] = [];

  if (opts.id !== undefined && typeof opts.id !== "string") {
    issues.push(issue("invalid-metadata", "`options.id` must be a string.", { path: ["id"] }));
  }
  if (opts.grain !== undefined && typeof opts.grain !== "string") {
    issues.push(
      issue("invalid-metadata", "`options.grain` must be a string.", { path: ["grain"] }),
    );
  }
  if (opts.retrievedAt !== undefined && typeof opts.retrievedAt !== "string") {
    issues.push(
      issue("invalid-metadata", "`options.retrievedAt` must be a string.", {
        path: ["retrievedAt"],
      }),
    );
  }
  if (opts.primaryKey !== undefined) {
    if (!Array.isArray(opts.primaryKey) || !opts.primaryKey.every((k) => typeof k === "string")) {
      issues.push(
        issue("invalid-metadata", "`options.primaryKey` must be an array of strings.", {
          path: ["primaryKey"],
        }),
      );
    }
  }
  if (opts.completeness !== undefined && !isPlainObject(opts.completeness)) {
    issues.push(
      issue("invalid-metadata", "`options.completeness` must be a plain object.", {
        path: ["completeness"],
      }),
    );
  }
  if (opts.source !== undefined && !isPlainObject(opts.source)) {
    issues.push(
      issue("invalid-metadata", "`options.source` must be a plain object.", { path: ["source"] }),
    );
  }
  if (opts.warnings !== undefined) {
    if (!Array.isArray(opts.warnings)) {
      issues.push(
        issue("invalid-metadata", "`options.warnings` must be an array of warning objects.", {
          path: ["warnings"],
        }),
      );
    } else {
      for (let i = 0; i < opts.warnings.length; i++) {
        const w = opts.warnings[i];
        if (
          !isPlainObject(w) ||
          typeof w.code !== "string" ||
          typeof w.message !== "string" ||
          (w.fieldId !== undefined && typeof w.fieldId !== "string")
        ) {
          issues.push(
            issue(
              "invalid-metadata",
              `Warning at index ${i} must have string \`code\` and \`message\`.`,
              { path: ["warnings", i] },
            ),
          );
        }
      }
    }
  }

  const overridesRes = extractFieldOverrides(options as AdapterOptions);
  if (!overridesRes.ok) {
    issues.push(...overridesRes.issues);
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    overrides: (overridesRes as { ok: true; map: Map<string, FieldOverride> }).map,
  };
}

export interface AllocatedColumn {
  index: number;
  rawName: string;
  id: string;
  label: string;
  rawNameCount: number;
}

export interface ColumnDescriptor {
  rawName: string;
  defaultLabel?: string;
}

/**
 * Allocate unique valid field ids without whitespace and disambiguate duplicate labels.
 * Never drops columns.
 */
export function allocateColumns(
  descriptors: readonly ColumnDescriptor[],
  separatorPattern: RegExp = /\s+/g,
): AllocatedColumn[] {
  const rawCounts = new Map<string, number>();
  for (const d of descriptors) {
    rawCounts.set(d.rawName, (rawCounts.get(d.rawName) ?? 0) + 1);
  }

  const usedIds = new Set<string>();
  const baseLabels: string[] = [];
  const labelTotals = new Map<string, number>();

  const prelim = descriptors.map((d, index) => {
    const trimmed = d.rawName.trim();
    let base = trimmed.replace(separatorPattern, "_").slice(0, LIMITS.idMaxLength);
    if (base.length === 0 || UNSAFE_KEYS.has(base)) {
      base = `col_${index + 1}`;
    }
    let id = base;
    for (let n = 2; usedIds.has(id); n++) {
      const suffix = `_${n}`;
      id = `${base.slice(0, LIMITS.idMaxLength - suffix.length)}${suffix}`;
    }
    usedIds.add(id);

    const rawLabel = (d.defaultLabel ?? d.rawName).trim();
    const label = clipText(rawLabel.length > 0 ? rawLabel : `Column ${index + 1}`);
    baseLabels.push(label);
    labelTotals.set(label, (labelTotals.get(label) ?? 0) + 1);

    return { index, rawName: d.rawName, id, rawNameCount: rawCounts.get(d.rawName) ?? 1 };
  });

  const labelSeen = new Map<string, number>();
  return prelim.map((col, index) => {
    const baseLabel = baseLabels[index]!;
    const count = (labelSeen.get(baseLabel) ?? 0) + 1;
    labelSeen.set(baseLabel, count);
    const label =
      (labelTotals.get(baseLabel) ?? 0) > 1 && count > 1
        ? clipText(`${baseLabel} (${count})`)
        : baseLabel;
    return { ...col, label };
  });
}

export function resolveFieldOverride(
  overrides: ReadonlyMap<string, FieldOverride>,
  column: AllocatedColumn,
): FieldOverride | undefined {
  const byId = overrides.get(column.id);
  if (byId !== undefined) return byId;
  if (column.rawNameCount === 1) {
    return overrides.get(column.rawName);
  }
  return undefined;
}

/** Resolve primaryKey entries against allocated field ids or unique original column names. */
export function resolvePrimaryKey(
  primaryKey: readonly string[] | undefined,
  columns: readonly AllocatedColumn[],
): { resolved: string[] | undefined; keyIds: Set<string> } {
  if (primaryKey === undefined) return { resolved: undefined, keyIds: new Set() };
  const idSet = new Set(columns.map((c) => c.id));
  const uniqueRawToId = new Map<string, string>();
  for (const col of columns) {
    if (col.rawNameCount === 1) uniqueRawToId.set(col.rawName, col.id);
  }
  const resolved = primaryKey.map((key) => {
    if (idSet.has(key)) return key;
    return uniqueRawToId.get(key) ?? key;
  });
  return { resolved, keyIds: new Set(resolved) };
}

/** Convert a finite JS number to a non-scientific decimal string accepted by `isDecimalString`. */
export function numberToDecimalString(n: number): string {
  if (n === 0) return "0";
  const str = String(n);
  if (!str.includes("e") && !str.includes("E")) return str;

  const negative = str.startsWith("-");
  const unsigned = negative ? str.slice(1) : str;
  const [mantissa = "", expPart = "0"] = unsigned.toLowerCase().split("e");
  const exp = Number.parseInt(expPart, 10);
  const dotIdx = mantissa.indexOf(".");
  const digits = dotIdx === -1 ? mantissa : mantissa.slice(0, dotIdx) + mantissa.slice(dotIdx + 1);
  const fracLen = dotIdx === -1 ? 0 : mantissa.length - dotIdx - 1;
  const shift = exp - fracLen;

  let result: string;
  if (shift >= 0) {
    result = digits + "0".repeat(shift);
  } else {
    const pos = digits.length + shift;
    if (pos > 0) {
      result = `${digits.slice(0, pos)}.${digits.slice(pos)}`;
    } else {
      result = `0.${"0".repeat(-pos)}${digits}`;
    }
  }
  return negative ? `-${result}` : result;
}

/** Extract exact decimal string from Decimal-like objects (e.g. Prisma Decimal / decimal.js). */
export function extractDecimalLikeString(value: unknown): string | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    value instanceof Date
  ) {
    return null;
  }
  const candidate = value as { toFixed?: unknown };
  if (typeof candidate.toFixed !== "function") return null;
  try {
    const formatted = candidate.toFixed();
    return typeof formatted === "string" && isDecimalString(formatted) ? formatted : null;
  } catch {
    return null;
  }
}

export function isSafeNumericDecimal(str: string): boolean {
  if (!isDecimalString(str) || !decimalIsPlottable(str)) return false;
  const n = Number(str);
  if (!Number.isFinite(n)) return false;
  if (Number.isInteger(n) && !Number.isSafeInteger(n)) return false;
  return true;
}

export function extractCalendarDateFromDate(date: Date, timeZone?: string): string {
  if (timeZone && isValidIanaTimeZone(timeZone)) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const get = (part: string) => parts.find((p) => p.type === part)?.value;
    const year = get("year");
    const month = get("month");
    const day = get("day");
    if (year && month && day && /^\d{4}$/.test(year)) {
      return `${year}-${month}-${day}`;
    }
  }
  return date.toISOString().slice(0, 10);
}

export interface ColumnNormalizationOptions {
  id: string;
  values: readonly unknown[] | ArrayLike<unknown>;
  declaredType?: FieldType;
  /** True when the caller explicitly requested a type via `options.fields` override. */
  strictType?: boolean;
  /** True for BI layers (Cube/Metabase) that encode regular numbers as decimal strings. */
  preferNumberForSmallDecimals?: boolean;
  /** True when the column is a declared ID (prevents string IDs becoming decimals). */
  isIdColumn?: boolean;
  timeZone?: string;
  coerceSqlTimestampSpace?: boolean;
  coerceMidnightIsoToDate?: boolean;
}

export type ColumnNormalizationResult =
  | {
      ok: true;
      type: FieldType;
      hasNull: boolean;
      values: Scalar[];
      warnings: DataWarning[];
    }
  | { ok: false; issues: Issue[] };

const MAX_COLUMN_ISSUES = 10;

export function inferAndNormalizeColumn(
  opts: ColumnNormalizationOptions,
): ColumnNormalizationResult {
  const { id, values, declaredType, timeZone } = opts;
  const strictType = opts.strictType ?? false;
  const preferNumberForSmallDecimals = opts.preferNumberForSmallDecimals ?? false;
  const isIdColumn = opts.isIdColumn ?? false;
  const coerceSqlTimestampSpace = opts.coerceSqlTimestampSpace ?? false;
  const coerceMidnightIsoToDate = opts.coerceMidnightIsoToDate ?? false;

  const length = values.length;
  const issues: Issue[] = [];
  const warnings: DataWarning[] = [];

  let hasNull = false;
  let nonNullCount = 0;
  let sawNumber = false;
  let sawBigInt = false;
  let sawDecimalObj = false;
  let sawBoolean = false;
  let sawDateObj = false;
  let sawString = false;
  let allStringsCalendarDate = true;
  let allStringsOffsetDatetime = true;
  let allStringsNaiveDatetime = true;
  let allStringsDecimal = true;
  let allStringsSafeNumericDecimal = true;
  let sawHighPrecisionDecimal = false;

  // Pass 1: validate cell shapes & classify primitive kinds.
  for (let r = 0; r < length; r++) {
    const v = values[r];
    if (v === null || v === undefined) {
      hasNull = true;
      continue;
    }
    nonNullCount++;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) {
        if (issues.length < MAX_COLUMN_ISSUES) {
          issues.push(
            issue(
              "non-finite-number",
              `Row ${r}, field "${id}" has a non-finite number (${String(v)}); numbers must be finite.`,
              { path: ["rows", r, id], fieldId: id },
            ),
          );
        }
        continue;
      }
      if (Number.isInteger(v) && !Number.isSafeInteger(v)) {
        if (issues.length < MAX_COLUMN_ISSUES) {
          issues.push(
            issue(
              "unsafe-integer",
              `Row ${r}, field "${id}" is an unsafe JS integer whose digits are already rounded; pass a string or bigint.`,
              { path: ["rows", r, id], fieldId: id },
            ),
          );
        }
        continue;
      }
      sawNumber = true;
    } else if (typeof v === "bigint") {
      sawBigInt = true;
    } else if (typeof v === "boolean") {
      sawBoolean = true;
    } else if (v instanceof Date) {
      if (Number.isNaN(v.getTime())) {
        if (issues.length < MAX_COLUMN_ISSUES) {
          issues.push(
            issue("invalid-value", `Row ${r}, field "${id}" has an invalid Date.`, {
              path: ["rows", r, id],
              fieldId: id,
            }),
          );
        }
        continue;
      }
      sawDateObj = true;
    } else if (typeof v === "string") {
      sawString = true;
      if (allStringsCalendarDate && !isCalendarDate(v)) allStringsCalendarDate = false;
      if (allStringsOffsetDatetime && !isIsoOffsetDatetime(v)) allStringsOffsetDatetime = false;
      if (allStringsNaiveDatetime && !isIsoNaiveDatetime(v)) allStringsNaiveDatetime = false;
      if (allStringsDecimal) {
        if (!isDecimalString(v)) {
          allStringsDecimal = false;
          allStringsSafeNumericDecimal = false;
        } else {
          if (!decimalIsPlottable(v)) sawHighPrecisionDecimal = true;
          if (allStringsSafeNumericDecimal && !isSafeNumericDecimal(v)) {
            allStringsSafeNumericDecimal = false;
          }
        }
      }
    } else {
      const decStr = extractDecimalLikeString(v);
      if (decStr !== null) {
        sawDecimalObj = true;
        if (!decimalIsPlottable(decStr)) sawHighPrecisionDecimal = true;
      } else if (issues.length < MAX_COLUMN_ISSUES) {
        issues.push(
          issue(
            "invalid-value",
            `Row ${r}, field "${id}" has an unsupported non-scalar value; cells must be scalar values.`,
            { path: ["rows", r, id], fieldId: id },
          ),
        );
      }
    }
  }

  if (issues.length > 0) return { ok: false, issues };

  // Resolve target FieldType.
  let type: FieldType;
  let mixedFallback = false;

  if (declaredType !== undefined) {
    if (
      declaredType === "number" &&
      !strictType &&
      (sawBigInt ||
        sawDecimalObj ||
        sawHighPrecisionDecimal ||
        (sawString &&
          allStringsDecimal &&
          (!preferNumberForSmallDecimals || !allStringsSafeNumericDecimal)))
    ) {
      type = "decimal";
    } else {
      type = declaredType;
    }
  } else if (nonNullCount === 0) {
    type = "string";
  } else if (sawBigInt || sawDecimalObj) {
    if (!sawBoolean && !sawDateObj && (!sawString || allStringsDecimal)) {
      type = "decimal";
    } else {
      type = "string";
      mixedFallback = true;
    }
  } else if (sawNumber && !sawString && !sawBoolean && !sawDateObj) {
    type = "number";
  } else if (sawNumber && sawString && allStringsDecimal && !sawBoolean && !sawDateObj) {
    type = "decimal";
  } else if (sawBoolean && !sawNumber && !sawString && !sawDateObj) {
    type = "boolean";
  } else if (sawDateObj && !sawNumber && !sawBoolean && (!sawString || allStringsOffsetDatetime)) {
    type = "datetime";
  } else if (sawString && !sawNumber && !sawBoolean && !sawDateObj) {
    if (allStringsCalendarDate) {
      type = "date";
    } else if (allStringsOffsetDatetime) {
      type = "datetime";
    } else if (allStringsNaiveDatetime && timeZone) {
      type = "datetime";
    } else if (allStringsDecimal && !isIdColumn) {
      type = preferNumberForSmallDecimals && allStringsSafeNumericDecimal ? "number" : "decimal";
    } else {
      type = "string";
    }
  } else {
    type = "string";
    mixedFallback = true;
  }

  if (mixedFallback) {
    warnings.push({
      code: "mixed-column-types",
      message: `Field "${id}" has mixed value types and was normalized as string.`,
      fieldId: id,
    });
  }

  // Pass 2: normalize every cell to match `type`.
  const normalized: Scalar[] = new Array(length);
  for (let r = 0; r < length; r++) {
    const v = values[r];
    if (v === null || v === undefined) {
      normalized[r] = null;
      continue;
    }
    const cell = normalizeCell(v, type, {
      strictType,
      mixedFallback,
      timeZone,
      coerceSqlTimestampSpace,
      coerceMidnightIsoToDate,
    });
    if (!cell.ok) {
      if (issues.length < MAX_COLUMN_ISSUES) {
        issues.push(
          issue("invalid-value", `Row ${r}, field "${id}" ${cell.reason}.`, {
            path: ["rows", r, id],
            fieldId: id,
          }),
        );
      }
    } else {
      normalized[r] = cell.value;
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, type, hasNull, values: normalized, warnings };
}

function normalizeCell(
  v: unknown,
  type: FieldType,
  opts: {
    strictType: boolean;
    mixedFallback: boolean;
    timeZone?: string;
    coerceSqlTimestampSpace: boolean;
    coerceMidnightIsoToDate: boolean;
  },
): { ok: true; value: Scalar } | { ok: false; reason: string } {
  switch (type) {
    case "number": {
      if (typeof v === "number") {
        if (Number.isInteger(v) && !Number.isSafeInteger(v)) {
          return {
            ok: false,
            reason:
              "is an integer beyond the exact range; use type `decimal` with a string or bigint value",
          };
        }
        return { ok: true, value: v === 0 ? 0 : v };
      }
      if (typeof v === "string" && isDecimalString(v)) {
        if (!isSafeNumericDecimal(v)) {
          return {
            ok: false,
            reason: "exceeds exact JS number precision; use type `decimal` instead",
          };
        }
        const n = Number(v);
        return { ok: true, value: n === 0 ? 0 : n };
      }
      if (typeof v === "bigint") {
        return {
          ok: false,
          reason: "is a bigint; use type `decimal` to preserve exact precision",
        };
      }
      return { ok: false, reason: "must be a finite number" };
    }
    case "decimal": {
      if (typeof v === "string") {
        return isDecimalString(v)
          ? { ok: true, value: v }
          : { ok: false, reason: 'must be a decimal string such as "12345.67"' };
      }
      if (typeof v === "bigint") {
        return { ok: true, value: v.toString() };
      }
      if (typeof v === "number") {
        if (Number.isInteger(v) && !Number.isSafeInteger(v)) {
          return {
            ok: false,
            reason:
              "is an unsafe JS integer whose digits are already rounded; pass a string or bigint",
          };
        }
        return { ok: true, value: numberToDecimalString(v) };
      }
      const decStr = extractDecimalLikeString(v);
      if (decStr !== null) return { ok: true, value: decStr };
      return { ok: false, reason: 'must be a decimal string such as "12345.67"' };
    }
    case "boolean": {
      return typeof v === "boolean"
        ? { ok: true, value: v }
        : { ok: false, reason: "must be a boolean" };
    }
    case "date": {
      if (typeof v === "string") {
        if (isCalendarDate(v)) return { ok: true, value: v };
        if (opts.coerceMidnightIsoToDate) {
          const m = ISO_MIDNIGHT.exec(v);
          if (m?.[1] && isCalendarDate(m[1])) return { ok: true, value: m[1] };
        }
        return { ok: false, reason: "must be a calendar date (YYYY-MM-DD)" };
      }
      if (v instanceof Date) {
        return { ok: true, value: extractCalendarDateFromDate(v, opts.timeZone) };
      }
      return { ok: false, reason: "must be a calendar date (YYYY-MM-DD)" };
    }
    case "datetime": {
      if (v instanceof Date) return { ok: true, value: v.toISOString() };
      if (typeof v === "string") {
        const s = opts.coerceSqlTimestampSpace
          ? v.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, "$1T$2")
          : v;
        return { ok: true, value: s };
      }
      return { ok: false, reason: "must be an ISO datetime string or Date" };
    }
    case "string": {
      if (typeof v === "string") return { ok: true, value: v };
      if (!opts.mixedFallback && opts.strictType) {
        return { ok: false, reason: "must be a string" };
      }
      if (typeof v === "number") return { ok: true, value: String(v === 0 ? 0 : v) };
      if (typeof v === "bigint") return { ok: true, value: v.toString() };
      if (typeof v === "boolean") return { ok: true, value: String(v) };
      if (v instanceof Date) return { ok: true, value: v.toISOString() };
      const decStr = extractDecimalLikeString(v);
      if (decStr !== null) return { ok: true, value: decStr };
      return { ok: false, reason: "must be a string" };
    }
  }
}

export function inferRole(opts: {
  type: FieldType;
  isId: boolean;
  upstreamRole?: SemanticRole;
  override?: FieldOverride;
}): SemanticRole {
  if (opts.override?.role !== undefined) return opts.override.role;
  if (opts.isId) return "dimension";
  if (opts.upstreamRole !== undefined) return opts.upstreamRole;
  if (opts.type === "number" || opts.type === "decimal") {
    return "measure";
  }
  return "dimension";
}

export function buildField(opts: {
  id: string;
  label: string;
  type: FieldType;
  role: SemanticRole;
  nullable: boolean;
  originalColumnId?: string;
  unit?: Field["unit"];
  currency?: string;
  percentScale?: Field["percentScale"];
  timeZone?: string;
  timeGrain?: TimeGrain;
  aggregation?: Field["aggregation"];
  override?: FieldOverride;
}): Field {
  const ov = opts.override;
  const label = clipText(ov?.label ?? opts.label);
  const nullable = ov?.nullable ?? opts.nullable;

  // Apply explicit overrides cleanly; never guess missing currency or percentScale.
  let unit = ov && "unit" in ov ? ov.unit : opts.unit;
  const currency = ov && "currency" in ov ? ov.currency : opts.currency;
  const percentScale = ov && "percentScale" in ov ? ov.percentScale : opts.percentScale;
  if (unit === undefined && currency !== undefined) {
    unit = "currency";
  }
  if (unit === undefined && percentScale !== undefined) {
    unit = "percent";
  }

  const timeZone = ov && "timeZone" in ov ? ov.timeZone : opts.timeZone;
  const timeGrain = ov && "timeGrain" in ov ? ov.timeGrain : opts.timeGrain;
  const aggregation = ov && "aggregation" in ov ? ov.aggregation : opts.aggregation;
  const originalColumnId =
    ov && "originalColumnId" in ov ? ov.originalColumnId : opts.originalColumnId;

  const field: Field = {
    id: opts.id,
    label,
    type: opts.type,
    role: opts.role,
    nullable,
  };
  if (unit !== undefined) field.unit = unit;
  if (currency !== undefined) field.currency = currency;
  if (percentScale !== undefined) field.percentScale = percentScale;
  if (timeZone !== undefined) field.timeZone = timeZone;
  if (timeGrain !== undefined) field.timeGrain = timeGrain;
  if (aggregation !== undefined) field.aggregation = aggregation;
  if (
    originalColumnId !== undefined &&
    originalColumnId.length > 0 &&
    originalColumnId.length <= LIMITS.idMaxLength
  ) {
    field.originalColumnId = originalColumnId;
  }
  return field;
}

export function buildRowsFromColumns(
  fields: readonly Field[],
  columnValues: readonly (readonly Scalar[])[],
  rowCount: number,
): ChartRow[] {
  const rows: ChartRow[] = new Array(rowCount);
  for (let r = 0; r < rowCount; r++) {
    const entries: [string, Scalar][] = new Array(fields.length);
    for (let c = 0; c < fields.length; c++) {
      entries[c] = [fields[c]!.id, columnValues[c]![r]!];
    }
    rows[r] = Object.fromEntries(entries);
  }
  return rows;
}

export interface AssembleOptions {
  fields: Field[];
  rows: ChartRow[];
  defaultGrain: ChartDataset["grain"];
  defaultCompleteness: ChartDataset["completeness"];
  primaryKey?: string[];
  adapterWarnings: DataWarning[];
  options: AdapterOptions;
}

export function assembleAndValidate(input: AssembleOptions): AdapterResult {
  const { options, fields, rows, defaultCompleteness, adapterWarnings } = input;
  const compOverride = options.completeness;
  const completeness = mergeCompleteness(defaultCompleteness, compOverride, rows.length);

  const retrievedAt =
    options.retrievedAt ?? options.source?.retrievedAt ?? new Date().toISOString();
  const source: ChartDataset["source"] = {
    provider: options.source?.provider ?? "custom",
    retrievedAt,
    ...(options.source?.resourceLabel !== undefined
      ? { resourceLabel: options.source.resourceLabel }
      : {}),
    ...(options.source?.resourceRef !== undefined
      ? { resourceRef: options.source.resourceRef }
      : {}),
    ...(options.source?.dataAsOf !== undefined ? { dataAsOf: options.source.dataAsOf } : {}),
    ...(options.source?.modelLabel !== undefined ? { modelLabel: options.source.modelLabel } : {}),
  };

  const warnings = dedupeWarnings([...adapterWarnings, ...(options.warnings ?? [])]).map(
    clipWarning,
  );

  const candidate: ChartDataset = {
    schemaVersion: "1",
    id: options.id ?? "dataset",
    fields,
    rows,
    grain: options.grain ?? input.defaultGrain,
    ...(input.primaryKey !== undefined ? { primaryKey: input.primaryKey } : {}),
    completeness,
    source,
    warnings,
  };

  return validateDataset(candidate);
}

function mergeCompleteness(
  defaults: ChartDataset["completeness"],
  override: Partial<ChartDataset["completeness"]> | undefined,
  rowCount: number,
): ChartDataset["completeness"] {
  if (override === undefined) return defaults;
  const status = override.status ?? defaults.status;
  const returnedRows = override.returnedRows ?? rowCount;
  let totalRows: number | undefined;
  if ("totalRows" in override) {
    totalRows = override.totalRows;
  } else if (status === "complete") {
    totalRows = returnedRows;
  } else if (override.status === undefined) {
    totalRows = defaults.totalRows;
  }
  const reason =
    "reason" in override
      ? override.reason
      : status === defaults.status
        ? defaults.reason
        : undefined;

  return {
    status,
    returnedRows,
    ...(totalRows !== undefined ? { totalRows } : {}),
    ...(reason !== undefined ? { reason } : {}),
  };
}

export function clipText(text: string): string {
  return text.length > LIMITS.textMaxLength ? text.slice(0, LIMITS.textMaxLength) : text;
}

function dedupeWarnings(warnings: DataWarning[]): DataWarning[] {
  const seen = new Set<string>();
  return warnings.filter((w) => {
    const key = `${w.code}\u0000${w.fieldId ?? ""}\u0000${w.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function clipWarning(w: DataWarning): DataWarning {
  return w.message.length > LIMITS.textMaxLength
    ? { ...w, message: `${w.message.slice(0, LIMITS.textMaxLength - 1)}…` }
    : w;
}
