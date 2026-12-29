import type { Issue } from "../errors.js";
import { issue } from "../errors.js";
import { LIMITS } from "../limits.js";
import type { ChartDataset, DataWarning, Field, FieldType, Scalar } from "../schemas/dataset.js";
import { isCalendarDate } from "../validate/values.js";
import {
  allocateColumns,
  assembleAndValidate,
  buildField,
  buildRowsFromColumns,
  fail,
  inferAndNormalizeColumn,
  inferRole,
  isDeclaredIdName,
  isIsoNaiveDatetime,
  isIsoOffsetDatetime,
  isPlainObject,
  isUnsafeName,
  resolveFieldOverride,
  resolvePrimaryKey,
  validateAdapterOptions,
} from "./shared.js";
import type {
  AdapterOptions,
  AdapterResult,
  SnowflakeRowType,
  SnowflakeSqlResult,
} from "./types.js";

const MS_PER_DAY = 86_400_000;
const MIN_EPOCH_DAYS = -719_528; // 0000-01-01
const MAX_EPOCH_DAYS = 2_932_896; // 9999-12-31
const MIN_EPOCH_SEC = -62_167_219_200n; // 0000-01-01T00:00:00Z
const MAX_EPOCH_SEC = 253_402_300_799n; // 9999-12-31T23:59:59Z
const NS_PER_SEC = 1_000_000_000n;

const SNOWFLAKE_EPOCH_TZ_OFFSET_BASE = 1440;
/**
 * Snowflake SQL REST API documents TIMESTAMP_TZ encoded offsets in [720, 2160]
 * (-12:00 to +12:00, computed as offsetMinutes + 1440).
 */
const SNOWFLAKE_MIN_TZ_OFFSET = 720;
const SNOWFLAKE_MAX_TZ_OFFSET = 2160;
const MAX_TZ_OFFSET_MINUTES = 720;

const SAFE_OPAQUE_REF = /^[A-Za-z0-9._:-]+$/;
/**
 * Conservative allowlist for untrusted upstream column names: letters, digits,
 * spaces, underscores, dots, and hyphens starting with a letter or underscore
 * (forbids parentheses, quotes, commas, comparison/math operators, `@`, etc.).
 */
const SAFE_COLUMN_NAME = /^[A-Za-z_][A-Za-z0-9_ .-]{0,127}$/;
const SQL_CLAUSE_PATTERN =
  /\b(?:CASE\s+WHEN\b|SELECT\s+\S|FROM\s+\S|WHERE\s+\S|HAVING\s+\S|GROUP\s+BY\b|ORDER\s+BY\b|UNION\s+\S)/i;

function isSafeColumnName(name: string): boolean {
  const trimmed = name.trim();
  if (!SAFE_COLUMN_NAME.test(trimmed)) return false;
  if (trimmed.includes("--")) return false;
  if (SQL_CLAUSE_PATTERN.test(trimmed)) return false;
  return true;
}

type SnowflakeKind =
  | "fixed"
  | "real"
  | "boolean"
  | "date"
  | "timestamp_ntz"
  | "timestamp_ltz"
  | "timestamp_tz"
  | "string"
  | "unknown";

function classifySnowflakeType(rawType: string): SnowflakeKind {
  switch (rawType.trim().toLowerCase()) {
    case "fixed":
      return "fixed";
    case "real":
      return "real";
    case "boolean":
      return "boolean";
    case "date":
      return "date";
    case "timestamp_ntz":
      return "timestamp_ntz";
    case "timestamp_ltz":
      return "timestamp_ltz";
    case "timestamp_tz":
      return "timestamp_tz";
    case "text":
    case "time":
    case "binary":
    case "variant":
    case "object":
    case "array":
    case "geography":
    case "geometry":
      return "string";
    default:
      return "unknown";
  }
}

function mappedFieldType(kind: SnowflakeKind, col: SnowflakeRowType): FieldType | undefined {
  switch (kind) {
    case "fixed": {
      const scale = typeof col.scale === "number" ? col.scale : 0;
      return scale > 0 ? "decimal" : "number";
    }
    case "real":
      return "number";
    case "boolean":
      return "boolean";
    case "date":
      return "date";
    case "timestamp_ntz":
    case "timestamp_ltz":
    case "timestamp_tz":
      return "datetime";
    case "string":
      return "string";
    case "unknown":
      return undefined;
  }
}

function epochDaysToIsoDate(days: number): string | null {
  if (!Number.isSafeInteger(days) || days < MIN_EPOCH_DAYS || days > MAX_EPOCH_DAYS) {
    return null;
  }
  const date = new Date(days * MS_PER_DAY);
  if (Number.isNaN(date.getTime())) return null;
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const iso = `${year}-${month}-${day}`;
  return isCalendarDate(iso) ? iso : null;
}

function parseEpochSecondsToNs(raw: string): bigint | null {
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(raw.trim());
  if (!match) return null;
  const negative = match[1] === "-";
  const intPart = match[2] ?? "";
  const fracPart = match[3] ?? match[4] ?? "";
  const exp = match[5] ? Number.parseInt(match[5], 10) : 0;
  if (!Number.isSafeInteger(exp) || exp < -30 || exp > 30) return null;

  const digits = `${intPart}${fracPart}`;
  if (digits.length === 0) return null;

  const shift = exp - fracPart.length + 9;
  let ns: bigint;
  if (shift >= 0) {
    ns = BigInt(digits) * 10n ** BigInt(shift);
  } else {
    ns = BigInt(digits) / 10n ** BigInt(-shift);
  }
  return negative ? -ns : ns;
}

function formatIsoFromNs(ns: bigint, offsetMinutes: number | null): string | null {
  if (
    offsetMinutes !== null &&
    (!Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > MAX_TZ_OFFSET_MINUTES)
  ) {
    return null;
  }
  let floorSec = ns / NS_PER_SEC;
  let remNs = ns % NS_PER_SEC;
  if (remNs < 0n) {
    floorSec -= 1n;
    remNs += NS_PER_SEC;
  }

  const localSec = offsetMinutes !== null ? floorSec + BigInt(offsetMinutes) * 60n : floorSec;
  if (localSec < MIN_EPOCH_SEC || localSec > MAX_EPOCH_SEC) return null;

  const date = new Date(Number(localSec) * 1000);
  if (Number.isNaN(date.getTime())) return null;

  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  const second = String(date.getUTCSeconds()).padStart(2, "0");

  const fracRaw = remNs === 0n ? "" : String(remNs).padStart(9, "0").replace(/0+$/, "");
  const fracPart = fracRaw.length > 0 ? `.${fracRaw}` : "";

  let suffix = "";
  if (offsetMinutes === 0) {
    suffix = "Z";
  } else if (offsetMinutes !== null) {
    const sign = offsetMinutes > 0 ? "+" : "-";
    const abs = Math.abs(offsetMinutes);
    const oh = String(Math.floor(abs / 60)).padStart(2, "0");
    const om = String(abs % 60).padStart(2, "0");
    suffix = `${sign}${oh}:${om}`;
  }

  return `${year}-${month}-${day}T${hour}:${minute}:${second}${fracPart}${suffix}`;
}

function normalizeSqlSpaceDatetime(raw: string): string {
  return raw.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, "$1T$2");
}

function convertSnowflakeCell(
  value: unknown,
  kind: SnowflakeKind,
  targetType: FieldType | undefined,
  isStrictInteger: boolean,
): unknown {
  if (value === null || value === undefined) return null;

  if (isStrictInteger) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      const normalized = /^\+(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed) ? trimmed.slice(1) : trimmed;
      if (normalized.includes(".")) {
        // Reject fractional strings (e.g. "1.5") on integer wire columns (scale === 0)
        // regardless of options.fields type overrides.
        return { __invalidInteger: true };
      }
      if (targetType === "number" || targetType === "decimal") {
        return normalized;
      }
      return value;
    }
    if (typeof value === "number" && Number.isFinite(value) && !Number.isInteger(value)) {
      return { __invalidInteger: true };
    }
  }

  if (kind === "fixed" && (targetType === "number" || targetType === "decimal")) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      return /^\+(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed) ? trimmed.slice(1) : trimmed;
    }
    return value;
  }

  if (kind === "real" && targetType === "number") {
    if (typeof value === "string") {
      const trimmed = value.trim();
      const lower = trimmed.toLowerCase();
      if (lower === "nan") return Number.NaN;
      if (lower === "infinity" || lower === "+infinity" || lower === "inf" || lower === "+inf") {
        return Number.POSITIVE_INFINITY;
      }
      if (lower === "-infinity" || lower === "-inf") {
        return Number.NEGATIVE_INFINITY;
      }
      if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
        return Number(trimmed);
      }
    }
    return value;
  }

  if (kind === "boolean" && targetType === "boolean") {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const lower = value.trim().toLowerCase();
      if (lower === "true" || lower === "1") return true;
      if (lower === "false" || lower === "0") return false;
    }
    return value;
  }

  if (kind === "date" && targetType === "date") {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (isCalendarDate(trimmed)) return trimmed;
      if (/^-?\d+$/.test(trimmed)) {
        const days = Number(trimmed);
        return epochDaysToIsoDate(days) ?? value;
      }
      return value;
    }
    if (typeof value === "number" && Number.isSafeInteger(value)) {
      return epochDaysToIsoDate(value) ?? value;
    }
    return value;
  }

  if (
    (kind === "timestamp_ntz" || kind === "timestamp_ltz" || kind === "timestamp_tz") &&
    targetType === "datetime"
  ) {
    if (typeof value === "number" && Number.isFinite(value)) {
      if (kind === "timestamp_tz") return value;
      const ns = parseEpochSecondsToNs(String(value));
      if (ns === null) return value;
      // TIMESTAMP_NTZ is timezone-naive wall-clock time; never fabricate UTC ("Z").
      // TIMESTAMP_LTZ is a genuine UTC epoch instant.
      const offset = kind === "timestamp_ntz" ? null : 0;
      return formatIsoFromNs(ns, offset) ?? value;
    }
    if (typeof value !== "string") return value;

    const trimmed = value.trim();
    const spaceNormalized = normalizeSqlSpaceDatetime(trimmed);
    if (isIsoOffsetDatetime(spaceNormalized)) return spaceNormalized;
    if (isIsoNaiveDatetime(spaceNormalized)) {
      // Preserve wall-clock datetime verbatim without fabricating an offset;
      // callers must set an explicit field `timeZone` per SPEC §7.1.
      return spaceNormalized;
    }

    if (kind === "timestamp_tz") {
      // Snowflake SQL API encodes TIMESTAMP_TZ as "<epochSec>[.<frac>] <offsetMinutes + 1440>"
      // with encoded offsets in [720, 2160] (-12:00 to +12:00).
      const tzMatch = /^(-?\d+(?:\.\d{1,9})?)\s+(\d+)$/.exec(trimmed);
      if (tzMatch?.[1] && tzMatch[2]) {
        const ns = parseEpochSecondsToNs(tzMatch[1]);
        const rawOffset = Number.parseInt(tzMatch[2], 10);
        if (
          ns !== null &&
          Number.isSafeInteger(rawOffset) &&
          rawOffset >= SNOWFLAKE_MIN_TZ_OFFSET &&
          rawOffset <= SNOWFLAKE_MAX_TZ_OFFSET
        ) {
          const offsetMinutes = rawOffset - SNOWFLAKE_EPOCH_TZ_OFFSET_BASE;
          const formatted = formatIsoFromNs(ns, offsetMinutes);
          if (formatted !== null) return formatted;
        }
      }
      return value;
    }

    const ns = parseEpochSecondsToNs(trimmed);
    if (ns !== null) {
      // TIMESTAMP_NTZ preserves wall-clock time without an offset (requires explicit field `timeZone`);
      // TIMESTAMP_LTZ represents a genuine UTC epoch instant.
      const offset = kind === "timestamp_ntz" ? null : 0;
      const formatted = formatIsoFromNs(ns, offset);
      if (formatted !== null) return formatted;
    }
    return value;
  }

  return value;
}

function clipId(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > LIMITS.idMaxLength ? trimmed.slice(0, LIMITS.idMaxLength) : trimmed;
}

function buildSnowflakeDefaultSource(payload: SnowflakeSqlResult): Partial<ChartDataset["source"]> {
  const source: Partial<ChartDataset["source"]> = {};
  const requestId =
    typeof payload.requestId === "string" && payload.requestId.trim().length > 0
      ? payload.requestId.trim()
      : typeof payload.request_id === "string" && payload.request_id.trim().length > 0
        ? payload.request_id.trim()
        : undefined;
  const statementHandle =
    typeof payload.statementHandle === "string" && payload.statementHandle.trim().length > 0
      ? payload.statementHandle.trim()
      : undefined;

  const ref = requestId ?? statementHandle;
  if (ref && SAFE_OPAQUE_REF.test(ref)) {
    source.resourceRef = clipId(ref);
  }

  const verifiedQuery = payload.verifiedQueryUsed ?? payload.verified_query_used;
  const hasCortexContext =
    payload.sql !== undefined || requestId !== undefined || verifiedQuery !== undefined;
  const hasVerifiedQuery =
    verifiedQuery === true ||
    (typeof verifiedQuery === "string" && verifiedQuery.trim().length > 0) ||
    isPlainObject(verifiedQuery);

  // Use closed constant provenance labels so untrusted Cortex metadata (raw SQL,
  // `verifiedQueryUsed` string, or `verifiedQueryUsed.name`) can never inject PII/SQL
  // into client-facing labels. Callers may supply authorized labels via `options.source`.
  if (hasVerifiedQuery) {
    source.modelLabel = "Snowflake Cortex Analyst (verified)";
  } else if (hasCortexContext) {
    source.modelLabel = "Snowflake Cortex Analyst";
  } else {
    source.modelLabel = "Snowflake SQL";
  }

  source.resourceLabel = hasCortexContext ? "Snowflake Cortex Analyst" : "Snowflake query";

  return source;
}

function validateNonNegativeInt(
  value: unknown,
  path: (string | number)[],
  label: string,
): Issue | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    return issue("invalid-metadata", `${label} must be a nonnegative safe integer.`, { path });
  }
  return null;
}

/**
 * Normalize a Snowflake SQL REST API v2 (`POST /api/v2/statements`) result into a validated
 * `ChartDataset`.
 *
 * When pairing with Cortex Analyst (`POST /api/v2/cortex/analyst/message`), execute the SQL from
 * `message.content[].statement` via the SQL API and attach top-level `requestId` (from
 * `request_id`) and `verifiedQueryUsed` (from `message.content[].confidence.verified_query_used`)
 * to the payload. Raw `sql` is never copied to client-facing `dataset.source.resourceLabel`; pass
 * an explicitly authorized display label via `options.source.resourceLabel` when desired.
 */
export function fromSnowflakeResult(
  payload: SnowflakeSqlResult,
  options: AdapterOptions = {},
): AdapterResult {
  if (!isPlainObject(payload)) {
    return fail([issue("invalid-input", "Snowflake payload must be a JSON object.", { path: [] })]);
  }

  const metaIssues: Issue[] = [];
  const TOP_STRING_PROPS = [
    "code",
    "sqlState",
    "statementHandle",
    "statementStatusUrl",
    "message",
    "sql",
    "requestId",
    "request_id",
  ] as const;
  for (const prop of TOP_STRING_PROPS) {
    const val = (payload as Record<string, unknown>)[prop];
    if (val !== undefined && val !== null && typeof val !== "string") {
      metaIssues.push(
        issue("invalid-metadata", `Snowflake \`${prop}\` must be a string.`, { path: [prop] }),
      );
    }
  }
  if (
    payload.createdOn !== undefined &&
    payload.createdOn !== null &&
    (typeof payload.createdOn !== "number" || !Number.isFinite(payload.createdOn))
  ) {
    metaIssues.push(
      issue("invalid-metadata", "Snowflake `createdOn` must be a finite number.", {
        path: ["createdOn"],
      }),
    );
  }
  for (const vqKey of ["verifiedQueryUsed", "verified_query_used"] as const) {
    const vq = (payload as Record<string, unknown>)[vqKey];
    if (vq !== undefined && vq !== null) {
      if (typeof vq !== "boolean" && typeof vq !== "string" && !isPlainObject(vq)) {
        metaIssues.push(
          issue(
            "invalid-metadata",
            `Snowflake \`${vqKey}\` must be a boolean, string, or plain object.`,
            { path: [vqKey] },
          ),
        );
      } else if (isPlainObject(vq)) {
        for (const key of ["name", "question", "sql", "verifiedBy", "verified_by"] as const) {
          const v = vq[key];
          if (v !== undefined && v !== null && typeof v !== "string") {
            metaIssues.push(
              issue("invalid-metadata", `Snowflake \`${vqKey}.${key}\` must be a string.`, {
                path: [vqKey, key],
              }),
            );
          }
        }
      }
    }
  }
  if (metaIssues.length > 0) return fail(metaIssues);

  // Detect Snowflake async-in-progress (HTTP 202 / code 333334) and execution errors before parsing rows.
  if (payload.code === "333334") {
    return fail([
      issue(
        "upstream-pending",
        "Snowflake statement execution is still in progress (code 333334).",
        { path: ["code"] },
      ),
    ]);
  }
  if (
    typeof payload.sqlState === "string" &&
    payload.sqlState.length > 0 &&
    payload.sqlState !== "00000"
  ) {
    return fail([
      issue("upstream-error", "Snowflake statement execution failed.", { path: ["sqlState"] }),
    ]);
  }

  if (payload.resultSetMetaData === undefined) {
    if (typeof payload.code === "string" && payload.code.length > 0 && payload.code !== "090001") {
      return fail([
        issue("upstream-error", "Snowflake statement did not return a result set.", {
          path: ["code"],
        }),
      ]);
    }
    return fail([
      issue("invalid-input", "Snowflake payload must include a `resultSetMetaData` object.", {
        path: ["resultSetMetaData"],
      }),
    ]);
  }
  if (!isPlainObject(payload.resultSetMetaData)) {
    return fail([
      issue("invalid-input", "Snowflake `resultSetMetaData` must be a plain object.", {
        path: ["resultSetMetaData"],
      }),
    ]);
  }

  const meta = payload.resultSetMetaData;
  const numRowsIssue = validateNonNegativeInt(
    meta.numRows,
    ["resultSetMetaData", "numRows"],
    "Snowflake `resultSetMetaData.numRows`",
  );
  if (numRowsIssue) return fail([numRowsIssue]);

  if (meta.partitionInfo !== undefined && meta.partitionInfo !== null) {
    if (!Array.isArray(meta.partitionInfo)) {
      return fail([
        issue("invalid-metadata", "Snowflake `resultSetMetaData.partitionInfo` must be an array.", {
          path: ["resultSetMetaData", "partitionInfo"],
        }),
      ]);
    }
    for (let p = 0; p < meta.partitionInfo.length; p++) {
      const part = meta.partitionInfo[p];
      if (!isPlainObject(part)) {
        return fail([
          issue(
            "invalid-metadata",
            `Snowflake \`resultSetMetaData.partitionInfo[${p}]\` must be a plain object.`,
            { path: ["resultSetMetaData", "partitionInfo", p] },
          ),
        ]);
      }
      if (
        typeof part.rowCount !== "number" ||
        !Number.isSafeInteger(part.rowCount) ||
        part.rowCount < 0
      ) {
        return fail([
          issue(
            "invalid-metadata",
            `Snowflake \`resultSetMetaData.partitionInfo[${p}].rowCount\` must be a nonnegative safe integer.`,
            { path: ["resultSetMetaData", "partitionInfo", p, "rowCount"] },
          ),
        ]);
      }
    }
  }

  const rowType = meta.rowType;
  if (!Array.isArray(rowType)) {
    return fail([
      issue("invalid-input", "Snowflake `resultSetMetaData.rowType` must be an array.", {
        path: ["resultSetMetaData", "rowType"],
      }),
    ]);
  }
  if (rowType.length === 0) {
    return fail([
      issue("empty-schema", "Snowflake `resultSetMetaData.rowType` contains no columns.", {
        path: ["resultSetMetaData", "rowType"],
      }),
    ]);
  }
  if (rowType.length > LIMITS.fields) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${rowType.length} fields; the limit is ${LIMITS.fields}.`,
        { path: ["resultSetMetaData", "rowType"] },
      ),
    ]);
  }

  const rawData = payload.data === undefined && meta.numRows === 0 ? [] : payload.data;
  if (!Array.isArray(rawData)) {
    return fail([
      issue("invalid-input", "Snowflake `data` must be an array of row arrays.", {
        path: ["data"],
      }),
    ]);
  }
  if (rawData.length > LIMITS.rows) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${rawData.length} rows; the limit is ${LIMITS.rows}.`,
        { path: ["data"] },
      ),
    ]);
  }

  const optsResult = validateAdapterOptions(options);
  if (!optsResult.ok) return fail(optsResult.issues);
  const overrides = optsResult.overrides;

  // Validate column descriptors strictly.
  const colIssues: Issue[] = [];
  for (let c = 0; c < rowType.length; c++) {
    const col = rowType[c];
    if (!isPlainObject(col) || typeof col.name !== "string") {
      colIssues.push(
        issue("invalid-input", `Snowflake column ${c} must be an object with a string \`name\`.`, {
          path: ["resultSetMetaData", "rowType", c],
        }),
      );
      continue;
    }
    if (isUnsafeName(col.name)) {
      colIssues.push(
        issue("unsafe-key", `Snowflake column name "${col.name}" is reserved and cannot be used.`, {
          path: ["resultSetMetaData", "rowType", c, "name"],
        }),
      );
    }
    if (typeof col.type !== "string" || col.type.trim().length === 0) {
      colIssues.push(
        issue("invalid-metadata", `Snowflake column ${c} \`type\` must be a non-empty string.`, {
          path: ["resultSetMetaData", "rowType", c, "type"],
        }),
      );
    }
    if (col.nullable !== undefined && col.nullable !== null && typeof col.nullable !== "boolean") {
      colIssues.push(
        issue("invalid-metadata", `Snowflake column ${c} \`nullable\` must be a boolean.`, {
          path: ["resultSetMetaData", "rowType", c, "nullable"],
        }),
      );
    }
    for (const intProp of ["precision", "scale", "length"] as const) {
      const err = validateNonNegativeInt(
        (col as Record<string, unknown>)[intProp],
        ["resultSetMetaData", "rowType", c, intProp],
        `Snowflake column ${c} \`${intProp}\``,
      );
      if (err) colIssues.push(err);
    }
    for (const strProp of ["database", "schema", "table"] as const) {
      const val = (col as Record<string, unknown>)[strProp];
      if (val !== undefined && val !== null && typeof val !== "string") {
        colIssues.push(
          issue("invalid-metadata", `Snowflake column ${c} \`${strProp}\` must be a string.`, {
            path: ["resultSetMetaData", "rowType", c, strProp],
          }),
        );
      }
    }
  }
  if (colIssues.length > 0) return fail(colIssues);

  // Verify every row is an array matching column count.
  const rowShapeIssues: Issue[] = [];
  for (let r = 0; r < rawData.length; r++) {
    const row = rawData[r];
    if (!Array.isArray(row)) {
      rowShapeIssues.push(
        issue("invalid-input", `Snowflake row ${r} must be an array.`, { path: ["data", r] }),
      );
    } else if (row.length !== rowType.length) {
      rowShapeIssues.push(
        issue(
          "ragged-columns",
          `Snowflake row ${r} has ${row.length} values, expected ${rowType.length} to match \`resultSetMetaData.rowType\`.`,
          { path: ["data", r] },
        ),
      );
    }
    if (rowShapeIssues.length >= 20) break;
  }
  if (rowShapeIssues.length > 0) return fail(rowShapeIssues);

  const isExpressionCol = rowType.map((c) => !isSafeColumnName(c.name));
  const allocated = allocateColumns(
    rowType.map((c, idx) =>
      isExpressionCol[idx]
        ? { rawName: `col_${idx + 1}`, defaultLabel: `Column ${idx + 1}` }
        : { rawName: c.name },
    ),
  );
  const { resolved: primaryKey, keyIds } = resolvePrimaryKey(options.primaryKey, allocated);

  const fields: Field[] = [];
  const columnValues: Scalar[][] = [];
  const adapterWarnings: DataWarning[] = [];
  const normIssues: Issue[] = [];

  for (let c = 0; c < rowType.length; c++) {
    const colMeta = rowType[c]!;
    const col = allocated[c]!;
    const sanitizedExpr = isExpressionCol[c] === true;
    const override =
      resolveFieldOverride(overrides, col) ??
      (sanitizedExpr ? overrides.get(colMeta.name) : undefined);
    const kind = classifySnowflakeType(colMeta.type);
    const mapped = mappedFieldType(kind, colMeta);
    const declaredType = override?.type ?? mapped;
    const effectiveTimeZone = override?.timeZone;
    // Enforce wire-level integer strictness on FIXED(scale === 0) before any options.fields type override.
    const isStrictInteger = kind === "fixed" && colMeta.scale === 0;

    if (sanitizedExpr) {
      adapterWarnings.push({
        code: "sanitized-expression-column",
        message: `Column ${c + 1} had an unaliased expression name and was assigned positional id "${col.id}"; alias the column in SQL or set options.fields["${col.id}"].label.`,
        fieldId: col.id,
      });
    }

    const rawValues: unknown[] = new Array(rawData.length);
    let colIntegerIssues = 0;
    for (let r = 0; r < rawData.length; r++) {
      const converted = convertSnowflakeCell(rawData[r]![c], kind, declaredType, isStrictInteger);
      if (typeof converted === "object" && converted !== null && "__invalidInteger" in converted) {
        if (colIntegerIssues < 10) {
          normIssues.push(
            issue("invalid-value", `Row ${r}, field "${col.id}" must be an integer value.`, {
              path: ["rows", r, col.id],
              fieldId: col.id,
            }),
          );
          colIntegerIssues++;
        }
        rawValues[r] = null;
      } else {
        rawValues[r] = converted;
      }
    }
    if (colIntegerIssues > 0) continue;

    const isId = keyIds.has(col.id) || (!sanitizedExpr && isDeclaredIdName(col.rawName));

    const norm = inferAndNormalizeColumn({
      id: col.id,
      values: rawValues,
      declaredType,
      strictType: override?.type !== undefined,
      preferNumberForSmallDecimals: kind === "fixed" && (colMeta.scale ?? 0) === 0,
      isIdColumn: isId,
      timeZone: effectiveTimeZone,
      coerceSqlTimestampSpace: declaredType === "datetime",
    });

    if (!norm.ok) {
      normIssues.push(...norm.issues);
      continue;
    }

    adapterWarnings.push(...norm.warnings);

    const role = inferRole({
      type: norm.type,
      isId,
      override,
    });

    fields.push(
      buildField({
        id: col.id,
        label: col.label,
        type: norm.type,
        role,
        nullable: Boolean(colMeta.nullable) || norm.hasNull,
        originalColumnId: sanitizedExpr ? undefined : col.rawName,
        timeZone: norm.type === "datetime" ? effectiveTimeZone : undefined,
        override,
      }),
    );
    columnValues.push(norm.values);
  }

  if (normIssues.length > 0) return fail(normIssues);

  // Detect completeness from multi-partition responses and `resultSetMetaData.numRows`.
  const returnedRows = rawData.length;
  const partitionInfo = meta.partitionInfo;
  if (Array.isArray(partitionInfo) && partitionInfo.length === 0 && returnedRows > 0) {
    return fail([
      issue(
        "invalid-metadata",
        `Snowflake \`resultSetMetaData.partitionInfo\` is empty but ${returnedRows} row(s) were returned.`,
        { path: ["resultSetMetaData", "partitionInfo"] },
      ),
    ]);
  }
  const partitionRowSum =
    Array.isArray(partitionInfo) && partitionInfo.length > 0
      ? partitionInfo.reduce((acc, p) => acc + p.rowCount, 0)
      : undefined;

  if (typeof meta.numRows === "number" && meta.numRows < returnedRows) {
    return fail([
      issue(
        "invalid-metadata",
        `Snowflake \`resultSetMetaData.numRows\` (${meta.numRows}) cannot be smaller than returned rows (${returnedRows}).`,
        { path: ["resultSetMetaData", "numRows"] },
      ),
    ]);
  }
  if (typeof partitionRowSum === "number" && partitionRowSum < returnedRows) {
    return fail([
      issue(
        "invalid-metadata",
        `Snowflake \`resultSetMetaData.partitionInfo\` total rowCount (${partitionRowSum}) cannot be smaller than returned rows (${returnedRows}).`,
        { path: ["resultSetMetaData", "partitionInfo"] },
      ),
    ]);
  }
  if (
    typeof meta.numRows === "number" &&
    typeof partitionRowSum === "number" &&
    meta.numRows !== partitionRowSum
  ) {
    return fail([
      issue(
        "invalid-metadata",
        `Snowflake \`resultSetMetaData.numRows\` (${meta.numRows}) disagrees with \`resultSetMetaData.partitionInfo\` total rowCount (${partitionRowSum}).`,
        { path: ["resultSetMetaData", "partitionInfo"] },
      ),
    ]);
  }
  if (
    Array.isArray(partitionInfo) &&
    partitionInfo.length > 0 &&
    partitionInfo[0]!.rowCount !== returnedRows
  ) {
    if (partitionInfo.length === 1 && partitionInfo[0]!.rowCount > returnedRows) {
      // Single partition declares more rows than returned in `data`; mark partial below.
    } else {
      return fail([
        issue(
          "invalid-metadata",
          `Snowflake \`resultSetMetaData.partitionInfo[0].rowCount\` (${partitionInfo[0]!.rowCount}) disagrees with returned rows (${returnedRows}).`,
          { path: ["resultSetMetaData", "partitionInfo", 0, "rowCount"] },
        ),
      ]);
    }
  }

  const declaredTotalRows = typeof meta.numRows === "number" ? meta.numRows : partitionRowSum;
  const isMultiPartition = Array.isArray(partitionInfo) && partitionInfo.length > 1;
  const hasSinglePartitionMatch =
    Array.isArray(partitionInfo) && partitionInfo.length === 1 && partitionRowSum === returnedRows;
  const hasNumRowsMatch = typeof meta.numRows === "number" && meta.numRows === returnedRows;

  let defaultCompleteness: ChartDataset["completeness"];
  if (
    isMultiPartition ||
    (typeof declaredTotalRows === "number" && declaredTotalRows > returnedRows)
  ) {
    defaultCompleteness = {
      status: "partial",
      returnedRows,
      ...(typeof declaredTotalRows === "number" ? { totalRows: declaredTotalRows } : {}),
      reason: "limit",
    };
  } else if (hasNumRowsMatch || hasSinglePartitionMatch) {
    defaultCompleteness = {
      status: "complete",
      returnedRows,
      totalRows: returnedRows,
    };
  } else {
    defaultCompleteness = {
      status: "unknown",
      returnedRows,
    };
  }

  const defaultSource = buildSnowflakeDefaultSource(payload);
  const mergedOptions: AdapterOptions = {
    ...options,
    source: {
      ...defaultSource,
      ...options.source,
    },
  };

  const normalizedRows = buildRowsFromColumns(fields, columnValues, returnedRows);
  return assembleAndValidate({
    fields,
    rows: normalizedRows,
    defaultGrain: "unknown",
    defaultCompleteness,
    primaryKey,
    adapterWarnings,
    options: mergedOptions,
  });
}
