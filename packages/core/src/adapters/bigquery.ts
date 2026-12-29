import type { Issue } from "../errors.js";
import { issue } from "../errors.js";
import { LIMITS } from "../limits.js";
import type { ChartDataset, DataWarning, Field, FieldType, Scalar } from "../schemas/dataset.js";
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
  BigQueryAdapterOptions,
  BigQueryFieldSchema,
  BigQueryQueryResultsPayload,
  BigQueryTimestampFormat,
} from "./types.js";

const MIN_EPOCH_SEC = -62_167_219_200n; // 0000-01-01T00:00:00Z
const MAX_EPOCH_SEC = 253_402_300_799n; // 9999-12-31T23:59:59Z
const NS_PER_SEC = 1_000_000_000n;
const MAX_SAFE_INT_BIG = BigInt(Number.MAX_SAFE_INTEGER);
const VALID_TIMESTAMP_FORMATS = new Set<BigQueryTimestampFormat>([
  "FLOAT64",
  "INT64",
  "ISO8601_STRING",
]);

type BigQueryKind =
  | "numeric"
  | "int64"
  | "float64"
  | "boolean"
  | "date"
  | "datetime"
  | "timestamp"
  | "string"
  | "record"
  | "unknown";

function classifyBigQueryType(rawType: string): BigQueryKind {
  switch (rawType.trim().toUpperCase()) {
    case "NUMERIC":
    case "BIGNUMERIC":
      return "numeric";
    case "INT64":
    case "INTEGER":
      return "int64";
    case "FLOAT64":
    case "FLOAT":
      return "float64";
    case "BOOL":
    case "BOOLEAN":
      return "boolean";
    case "DATE":
      return "date";
    case "DATETIME":
      return "datetime";
    case "TIMESTAMP":
      return "timestamp";
    case "STRING":
    case "BYTES":
    case "TIME":
    case "GEOGRAPHY":
    case "JSON":
    case "INTERVAL":
    case "RANGE":
      return "string";
    case "RECORD":
    case "STRUCT":
      return "record";
    default:
      return "unknown";
  }
}

function mappedFieldType(kind: BigQueryKind): FieldType | undefined {
  switch (kind) {
    case "numeric":
      return "decimal";
    case "int64":
    case "float64":
      return "number";
    case "boolean":
      return "boolean";
    case "date":
      return "date";
    case "datetime":
    case "timestamp":
      return "datetime";
    case "string":
      return "string";
    case "record":
    case "unknown":
      return undefined;
  }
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

function formatUtcIsoFromNs(ns: bigint): string | null {
  let floorSec = ns / NS_PER_SEC;
  let remNs = ns % NS_PER_SEC;
  if (remNs < 0n) {
    floorSec -= 1n;
    remNs += NS_PER_SEC;
  }

  if (floorSec < MIN_EPOCH_SEC || floorSec > MAX_EPOCH_SEC) return null;

  const date = new Date(Number(floorSec) * 1000);
  if (Number.isNaN(date.getTime())) return null;

  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  const second = String(date.getUTCSeconds()).padStart(2, "0");

  const fracRaw = remNs === 0n ? "" : String(remNs).padStart(9, "0").replace(/0+$/, "");
  const fracPart = fracRaw.length > 0 ? `.${fracRaw}` : "";

  return `${year}-${month}-${day}T${hour}:${minute}:${second}${fracPart}Z`;
}

function normalizeSqlSpaceDatetime(raw: string): string {
  const withT = raw.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, "$1T$2");
  return withT.replace(/\s+UTC$/i, "Z");
}

function convertBigQueryTimestamp(
  value: unknown,
  timestampFormat: BigQueryTimestampFormat,
): unknown {
  if (timestampFormat === "INT64") {
    // Explicit `useInt64Timestamp: true` / `timestampOutputFormat: "INT64"`:
    // decode every integer timestamp consistently as microseconds since the Unix epoch.
    if (typeof value === "number" && Number.isSafeInteger(value)) {
      return formatUtcIsoFromNs(BigInt(value) * 1000n) ?? value;
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (/^[+-]?\d+$/.test(trimmed)) {
        return formatUtcIsoFromNs(BigInt(trimmed) * 1000n) ?? value;
      }
    }
    return value;
  }

  if (timestampFormat === "ISO8601_STRING") {
    if (typeof value !== "string") return value;
    const isoCandidate = normalizeSqlSpaceDatetime(value.trim());
    if (isIsoOffsetDatetime(isoCandidate)) return isoCandidate;
    return value;
  }

  // Default `"FLOAT64"` mode: epoch-seconds float/scientific strings (or ISO offset/UTC strings).
  if (typeof value === "number" && Number.isFinite(value)) {
    const ns = parseEpochSecondsToNs(String(value));
    return ns !== null ? (formatUtcIsoFromNs(ns) ?? value) : value;
  }
  if (typeof value !== "string") return value;

  const trimmed = value.trim();
  const isoCandidate = normalizeSqlSpaceDatetime(trimmed);
  if (isIsoOffsetDatetime(isoCandidate)) return isoCandidate;
  if (isIsoNaiveDatetime(isoCandidate)) {
    // Do not fabricate UTC for a naive timestamp string without an offset or "UTC" suffix.
    return isoCandidate;
  }

  const ns = parseEpochSecondsToNs(trimmed);
  if (ns !== null) {
    return formatUtcIsoFromNs(ns) ?? value;
  }
  return value;
}

function convertBigQueryCell(
  value: unknown,
  kind: BigQueryKind,
  targetType: FieldType | undefined,
  timestampFormat: BigQueryTimestampFormat,
  isStrictInteger: boolean,
): unknown {
  if (value === null || value === undefined) return null;

  if (isStrictInteger) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      const normalized = /^\+(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed) ? trimmed.slice(1) : trimmed;
      if (normalized.includes(".")) {
        return { __invalidInteger: true };
      }
      if (targetType === "decimal" || targetType === "number") {
        return normalized;
      }
      return value;
    }
    if (typeof value === "number" && Number.isFinite(value) && !Number.isInteger(value)) {
      return { __invalidInteger: true };
    }
  }

  if (
    (kind === "numeric" || kind === "int64") &&
    (targetType === "decimal" || targetType === "number")
  ) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      return /^\+(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed) ? trimmed.slice(1) : trimmed;
    }
    return value;
  }

  if (kind === "float64" && targetType === "number") {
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
      if (lower === "true") return true;
      if (lower === "false") return false;
    }
    return value;
  }

  if (kind === "timestamp" && targetType === "datetime") {
    return convertBigQueryTimestamp(value, timestampFormat);
  }

  if (kind === "datetime" && targetType === "datetime") {
    if (typeof value !== "string") return value;
    const normalized = normalizeSqlSpaceDatetime(value.trim());
    if (isIsoOffsetDatetime(normalized)) return normalized;
    if (isIsoNaiveDatetime(normalized)) {
      // BigQuery DATETIME is civil wall-clock time without a time zone; never fabricate "Z".
      // Callers must supply an explicit field `timeZone` per SPEC §7.1.
      return normalized;
    }
    return value;
  }

  return value;
}

function parseTotalRowsBigInt(
  raw: unknown,
): { ok: true; value: bigint | undefined } | { ok: false; issue: Issue } {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      return { ok: true, value: BigInt(trimmed) };
    }
    return {
      ok: false,
      issue: issue(
        "invalid-metadata",
        "BigQuery `totalRows` must be a nonnegative integer string.",
        {
          path: ["totalRows"],
        },
      ),
    };
  }
  if (typeof raw === "number") {
    if (Number.isSafeInteger(raw) && raw >= 0) {
      return { ok: true, value: BigInt(raw) };
    }
    return {
      ok: false,
      issue: issue("invalid-metadata", "BigQuery `totalRows` must be a nonnegative safe integer.", {
        path: ["totalRows"],
      }),
    };
  }
  return {
    ok: false,
    issue: issue(
      "invalid-metadata",
      "BigQuery `totalRows` must be a nonnegative integer string or number.",
      { path: ["totalRows"] },
    ),
  };
}

function clipId(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > LIMITS.idMaxLength ? trimmed.slice(0, LIMITS.idMaxLength) : trimmed;
}

/**
 * Normalize a Google BigQuery REST API (`jobs.getQueryResults` / `tabledata.list`) payload
 * into a validated `ChartDataset`.
 *
 * Because `tabledata.list` omits `schema` on the wire, supply the table schema via
 * `options.schema` when normalizing `tabledata.list` responses. When querying with
 * `formatOptions.useInt64Timestamp: true` or `formatOptions.timestampOutputFormat`, pass the
 * matching option in `options` so every integer `TIMESTAMP` is decoded consistently.
 */
export function fromBigQueryResult(
  payload: BigQueryQueryResultsPayload,
  options: BigQueryAdapterOptions = {},
): AdapterResult {
  if (!isPlainObject(payload)) {
    return fail([issue("invalid-input", "BigQuery payload must be a JSON object.", { path: [] })]);
  }

  const metaIssues: Issue[] = [];
  if (
    payload.jobComplete !== undefined &&
    payload.jobComplete !== null &&
    typeof payload.jobComplete !== "boolean"
  ) {
    metaIssues.push(
      issue("invalid-metadata", "BigQuery `jobComplete` must be a boolean.", {
        path: ["jobComplete"],
      }),
    );
  }
  if (
    payload.pageToken !== undefined &&
    payload.pageToken !== null &&
    typeof payload.pageToken !== "string"
  ) {
    metaIssues.push(
      issue("invalid-metadata", "BigQuery `pageToken` must be a string.", {
        path: ["pageToken"],
      }),
    );
  }
  if (payload.kind !== undefined && payload.kind !== null && typeof payload.kind !== "string") {
    metaIssues.push(
      issue("invalid-metadata", "BigQuery `kind` must be a string.", { path: ["kind"] }),
    );
  }
  if (payload.errors !== undefined && payload.errors !== null && !Array.isArray(payload.errors)) {
    metaIssues.push(
      issue("invalid-metadata", "BigQuery `errors` must be an array.", { path: ["errors"] }),
    );
  }
  if (payload.jobReference !== undefined && payload.jobReference !== null) {
    const rawJobRef: unknown = payload.jobReference;
    if (!isPlainObject(rawJobRef)) {
      metaIssues.push(
        issue("invalid-metadata", "BigQuery `jobReference` must be a plain object.", {
          path: ["jobReference"],
        }),
      );
    } else {
      for (const prop of ["projectId", "jobId", "location"] as const) {
        const val = rawJobRef[prop];
        if (val !== undefined && val !== null && typeof val !== "string") {
          metaIssues.push(
            issue("invalid-metadata", `BigQuery \`jobReference.${prop}\` must be a string.`, {
              path: ["jobReference", prop],
            }),
          );
        }
      }
    }
  }
  const totalRowsParsed = parseTotalRowsBigInt(payload.totalRows);
  if (!totalRowsParsed.ok) {
    metaIssues.push(totalRowsParsed.issue);
  }
  if (metaIssues.length > 0) return fail(metaIssues);

  // Reject incomplete BigQuery jobs and upstream failure envelopes BEFORE options.schema fallback.
  if (payload.jobComplete === false) {
    return fail([
      issue("upstream-pending", "BigQuery query job is not complete (`jobComplete: false`).", {
        path: ["jobComplete"],
      }),
    ]);
  }
  if (payload.error !== undefined && payload.error !== null) {
    return fail([
      issue("upstream-error", "BigQuery returned an error response.", { path: ["error"] }),
    ]);
  }
  if (
    isPlainObject(payload.status) &&
    payload.status.errorResult !== undefined &&
    payload.status.errorResult !== null
  ) {
    return fail([
      issue("upstream-error", "BigQuery job status reported an errorResult.", {
        path: ["status", "errorResult"],
      }),
    ]);
  }
  if (payload.schema === undefined && Array.isArray(payload.errors) && payload.errors.length > 0) {
    return fail([
      issue("upstream-error", "BigQuery query returned errors without a schema.", {
        path: ["errors"],
      }),
    ]);
  }

  const optsResult = validateAdapterOptions(options);
  if (!optsResult.ok) return fail(optsResult.issues);
  const overrides = optsResult.overrides;

  // Validate BigQuery-specific options (`useInt64Timestamp`, `timestampOutputFormat`, `schema`).
  const bqOptIssues: Issue[] = [];
  if (options.useInt64Timestamp !== undefined && typeof options.useInt64Timestamp !== "boolean") {
    bqOptIssues.push(
      issue("invalid-metadata", "`options.useInt64Timestamp` must be a boolean.", {
        path: ["useInt64Timestamp"],
      }),
    );
  }
  if (
    options.timestampOutputFormat !== undefined &&
    (typeof options.timestampOutputFormat !== "string" ||
      !VALID_TIMESTAMP_FORMATS.has(options.timestampOutputFormat))
  ) {
    bqOptIssues.push(
      issue(
        "invalid-metadata",
        '`options.timestampOutputFormat` must be "FLOAT64", "INT64", or "ISO8601_STRING".',
        { path: ["timestampOutputFormat"] },
      ),
    );
  }
  if (
    options.useInt64Timestamp === true &&
    options.timestampOutputFormat !== undefined &&
    options.timestampOutputFormat !== "INT64"
  ) {
    bqOptIssues.push(
      issue(
        "invalid-metadata",
        "`options.useInt64Timestamp: true` conflicts with `options.timestampOutputFormat`.",
        { path: ["timestampOutputFormat"] },
      ),
    );
  }
  if (options.useInt64Timestamp === false && options.timestampOutputFormat === "INT64") {
    bqOptIssues.push(
      issue(
        "invalid-metadata",
        '`options.useInt64Timestamp: false` conflicts with `options.timestampOutputFormat: "INT64"`.',
        { path: ["timestampOutputFormat"] },
      ),
    );
  }

  let optionSchemaFields: readonly BigQueryFieldSchema[] | undefined;
  if (options.schema !== undefined) {
    if (Array.isArray(options.schema)) {
      optionSchemaFields = options.schema;
    } else if (isPlainObject(options.schema) && Array.isArray(options.schema.fields)) {
      optionSchemaFields = options.schema.fields;
    } else {
      bqOptIssues.push(
        issue(
          "invalid-metadata",
          "`options.schema` must be a `{ fields: [...] }` object or an array of BigQuery field descriptors.",
          { path: ["schema"] },
        ),
      );
    }
  }
  if (bqOptIssues.length > 0) return fail(bqOptIssues);

  const timestampFormat: BigQueryTimestampFormat =
    options.timestampOutputFormat ?? (options.useInt64Timestamp ? "INT64" : "FLOAT64");

  let schemaFields: readonly BigQueryFieldSchema[];
  if (payload.schema !== undefined) {
    if (!isPlainObject(payload.schema) || !Array.isArray(payload.schema.fields)) {
      return fail([
        issue("invalid-input", "BigQuery `schema.fields` must be an array.", {
          path: ["schema", "fields"],
        }),
      ]);
    }
    schemaFields = payload.schema.fields;
  } else if (optionSchemaFields !== undefined) {
    schemaFields = optionSchemaFields;
  } else {
    return fail([
      issue(
        "invalid-input",
        "BigQuery payload must include a `schema` object (or pass `options.schema` for `tabledata.list` responses).",
        { path: ["schema"] },
      ),
    ]);
  }

  if (schemaFields.length === 0) {
    return fail([
      issue("empty-schema", "BigQuery `schema.fields` contains no columns.", {
        path: ["schema", "fields"],
      }),
    ]);
  }
  if (schemaFields.length > LIMITS.fields) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${schemaFields.length} fields; the limit is ${LIMITS.fields}.`,
        { path: ["schema", "fields"] },
      ),
    ]);
  }

  // BigQuery REST omits `rows` when 0 rows match.
  let rows: readonly { f: readonly { v: unknown }[] }[];
  if (payload.rows === undefined || payload.rows === null) {
    rows = [];
  } else if (!Array.isArray(payload.rows)) {
    return fail([issue("invalid-input", "BigQuery `rows` must be an array.", { path: ["rows"] })]);
  } else {
    rows = payload.rows;
  }

  if (rows.length > LIMITS.rows) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${rows.length} rows; the limit is ${LIMITS.rows}.`,
        { path: ["rows"] },
      ),
    ]);
  }

  // Validate schema fields strictly.
  const fieldIssues: Issue[] = [];
  for (let c = 0; c < schemaFields.length; c++) {
    const col = schemaFields[c];
    if (!isPlainObject(col) || typeof col.name !== "string") {
      fieldIssues.push(
        issue("invalid-input", `BigQuery field ${c} must be an object with a string \`name\`.`, {
          path: ["schema", "fields", c],
        }),
      );
      continue;
    }
    if (isUnsafeName(col.name)) {
      fieldIssues.push(
        issue("unsafe-key", `BigQuery field name "${col.name}" is reserved and cannot be used.`, {
          path: ["schema", "fields", c, "name"],
        }),
      );
    }
    if (typeof col.type !== "string" || col.type.trim().length === 0) {
      fieldIssues.push(
        issue("invalid-metadata", `BigQuery field ${c} \`type\` must be a non-empty string.`, {
          path: ["schema", "fields", c, "type"],
        }),
      );
    }
    if (col.mode !== undefined && col.mode !== null && typeof col.mode !== "string") {
      fieldIssues.push(
        issue("invalid-metadata", `BigQuery field ${c} \`mode\` must be a string.`, {
          path: ["schema", "fields", c, "mode"],
        }),
      );
    }
  }
  if (fieldIssues.length > 0) return fail(fieldIssues);

  // Validate `{ f: [{ v }] }` row structure.
  const rowShapeIssues: Issue[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!isPlainObject(row) || !Array.isArray(row.f)) {
      rowShapeIssues.push(
        issue("invalid-input", `BigQuery row ${r} must be an object with an \`f\` array.`, {
          path: ["rows", r],
        }),
      );
    } else if (row.f.length !== schemaFields.length) {
      rowShapeIssues.push(
        issue(
          "ragged-columns",
          `BigQuery row ${r} has ${row.f.length} cells, expected ${schemaFields.length} to match \`schema.fields\`.`,
          { path: ["rows", r, "f"] },
        ),
      );
    } else {
      for (let c = 0; c < row.f.length; c++) {
        const cell = row.f[c];
        if (!isPlainObject(cell) || !Object.hasOwn(cell, "v")) {
          rowShapeIssues.push(
            issue(
              "invalid-input",
              `BigQuery row ${r}, cell ${c} must be an object with a \`v\` property.`,
              {
                path: ["rows", r, "f", c],
              },
            ),
          );
          if (rowShapeIssues.length >= 20) break;
        }
      }
    }
    if (rowShapeIssues.length >= 20) break;
  }
  if (rowShapeIssues.length > 0) return fail(rowShapeIssues);

  const allocated = allocateColumns(schemaFields.map((f) => ({ rawName: f.name })));
  const { resolved: primaryKey, keyIds } = resolvePrimaryKey(options.primaryKey, allocated);

  // Reject nested RECORD/STRUCT or REPEATED fields unless the caller explicitly overrode the type.
  const nestedIssues: Issue[] = [];
  for (let c = 0; c < schemaFields.length; c++) {
    const meta = schemaFields[c]!;
    const col = allocated[c]!;
    const override = resolveFieldOverride(overrides, col);
    if (override?.type !== undefined) continue;
    const mode = typeof meta.mode === "string" ? meta.mode.trim().toUpperCase() : "NULLABLE";
    const kind = classifyBigQueryType(meta.type);
    if (mode === "REPEATED" || kind === "record") {
      nestedIssues.push(
        issue(
          "unsupported-type",
          `BigQuery field "${col.id}" uses nested or repeated type (${meta.type}/${mode}); unnest or flatten it in SQL before charting.`,
          { path: ["schema", "fields", c], fieldId: col.id },
        ),
      );
    }
  }
  if (nestedIssues.length > 0) return fail(nestedIssues);

  const fields: Field[] = [];
  const columnValues: Scalar[][] = [];
  const adapterWarnings: DataWarning[] = [];
  const normIssues: Issue[] = [];

  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    adapterWarnings.push({
      code: "upstream-warnings",
      message: `BigQuery reported ${payload.errors.length} upstream warning/error entry(ies) alongside the result set.`,
    });
  }

  for (let c = 0; c < schemaFields.length; c++) {
    const colMeta: BigQueryFieldSchema = schemaFields[c]!;
    const col = allocated[c]!;
    const override = resolveFieldOverride(overrides, col);
    const kind = classifyBigQueryType(colMeta.type);
    const declaredType = override?.type ?? mappedFieldType(kind);
    const effectiveTimeZone = override?.timeZone;

    // Enforce wire-level integer strictness before any options.fields type override.
    const isStrictInteger = kind === "int64";
    const rawValues: unknown[] = new Array(rows.length);
    let colIntegerIssues = 0;
    for (let r = 0; r < rows.length; r++) {
      const converted = convertBigQueryCell(
        rows[r]!.f[c]!.v,
        kind,
        declaredType,
        timestampFormat,
        isStrictInteger,
      );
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

    const isId = keyIds.has(col.id) || isDeclaredIdName(col.rawName);

    const norm = inferAndNormalizeColumn({
      id: col.id,
      values: rawValues,
      declaredType,
      strictType: override?.type !== undefined,
      preferNumberForSmallDecimals: kind === "int64",
      isIdColumn: isId,
      timeZone: effectiveTimeZone,
      coerceSqlTimestampSpace: declaredType === "datetime",
      coerceMidnightIsoToDate: kind === "date",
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

    const mode = typeof colMeta.mode === "string" ? colMeta.mode.trim().toUpperCase() : "NULLABLE";
    const nullable = mode === "REQUIRED" ? norm.hasNull : true;

    fields.push(
      buildField({
        id: col.id,
        label: col.label,
        type: norm.type,
        role,
        nullable,
        originalColumnId: col.rawName,
        timeZone: norm.type === "datetime" ? effectiveTimeZone : undefined,
        override,
      }),
    );
    columnValues.push(norm.values);
  }

  if (normIssues.length > 0) return fail(normIssues);

  // Detect completeness via `pageToken` and exact BigInt comparison against `totalRows`.
  const returnedRows = rows.length;
  const returnedRowsBig = BigInt(returnedRows);
  const totalRowsBig = totalRowsParsed.ok ? totalRowsParsed.value : undefined;

  if (totalRowsBig !== undefined && totalRowsBig < returnedRowsBig) {
    return fail([
      issue(
        "invalid-metadata",
        `BigQuery \`totalRows\` (${totalRowsBig.toString()}) cannot be smaller than returned rows (${returnedRows}).`,
        { path: ["totalRows"] },
      ),
    ]);
  }

  const totalRowsSafeNumber =
    totalRowsBig !== undefined && totalRowsBig <= MAX_SAFE_INT_BIG
      ? Number(totalRowsBig)
      : undefined;
  const hasPageToken = typeof payload.pageToken === "string" && payload.pageToken.length > 0;

  let defaultCompleteness: ChartDataset["completeness"];
  if (hasPageToken || (totalRowsBig !== undefined && totalRowsBig > returnedRowsBig)) {
    defaultCompleteness = {
      status: "partial",
      returnedRows,
      ...(totalRowsSafeNumber !== undefined ? { totalRows: totalRowsSafeNumber } : {}),
      reason: "limit",
    };
  } else if (totalRowsBig !== undefined && totalRowsBig === returnedRowsBig) {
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

  const jobRef = isPlainObject(payload.jobReference) ? payload.jobReference : undefined;
  const resourceRef =
    typeof jobRef?.jobId === "string" && jobRef.jobId.trim().length > 0
      ? clipId(
          typeof jobRef.projectId === "string" && jobRef.projectId.trim().length > 0
            ? `${jobRef.projectId.trim()}:${jobRef.jobId.trim()}`
            : jobRef.jobId.trim(),
        )
      : undefined;

  const defaultSource: Partial<ChartDataset["source"]> = {
    modelLabel: payload.kind === "bigquery#tableDataList" ? "BigQuery TableData" : "BigQuery SQL",
    ...(resourceRef !== undefined ? { resourceRef } : {}),
  };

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
