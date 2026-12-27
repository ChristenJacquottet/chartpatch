import type { Issue } from "../errors.js";
import { issue } from "../errors.js";
import { LIMITS } from "../limits.js";
import type { DataWarning, Field, FieldType, Scalar } from "../schemas/dataset.js";
import {
  allocateColumns,
  assembleAndValidate,
  buildField,
  buildRowsFromColumns,
  fail,
  inferAndNormalizeColumn,
  inferRole,
  isDeclaredIdName,
  isPlainObject,
  isUnsafeName,
  resolveFieldOverride,
  resolvePrimaryKey,
  validateAdapterOptions,
} from "./shared.js";
import type { AdapterOptions, AdapterResult, ColumnarColumn } from "./types.js";

function isArrayLikeValues(value: unknown): value is readonly unknown[] | ArrayLike<unknown> {
  if (Array.isArray(value)) return true;
  if (ArrayBuffer.isView(value)) return !(value instanceof DataView);
  if (typeof value === "object" && value !== null && "length" in value) {
    const len = (value as { length: unknown }).length;
    return typeof len === "number" && Number.isInteger(len) && len >= 0;
  }
  return false;
}

function isBigIntTypedArray(value: unknown): boolean {
  return value instanceof BigInt64Array || value instanceof BigUint64Array;
}

/**
 * Map common SQL, Apache Arrow, DuckDB, ClickHouse, and Snowflake type strings
 * to Chartpatch `FieldType`. Returns `undefined` for unrecognized types so value
 * inference can run conservatively.
 */
function mapColumnarType(
  rawType: unknown,
  values: readonly unknown[] | ArrayLike<unknown>,
): { type?: FieldType; nullableHint: boolean } {
  if (typeof rawType !== "string" || !rawType) {
    return {
      type: isBigIntTypedArray(values) ? "decimal" : undefined,
      nullableHint: false,
    };
  }

  let s = rawType.trim().toLowerCase();
  let nullableHint = false;

  // Unwrap ClickHouse-style Nullable(...) and LowCardinality(...) wrappers.
  for (let depth = 0; depth < 4; depth++) {
    const nullMatch = /^nullable\((.+)\)$/.exec(s);
    if (nullMatch?.[1]) {
      nullableHint = true;
      s = nullMatch[1].trim();
      continue;
    }
    const lowCardMatch = /^lowcardinality\((.+)\)$/.exec(s);
    if (lowCardMatch?.[1]) {
      s = lowCardMatch[1].trim();
      continue;
    }
    break;
  }

  // Exact Chartpatch types.
  if (
    s === "string" ||
    s === "number" ||
    s === "decimal" ||
    s === "boolean" ||
    s === "date" ||
    s === "datetime"
  ) {
    return { type: s, nullableHint };
  }

  // Snowflake NUMBER(p, s): treat high precision (>15) or nonzero scale as decimal.
  const numberParams = /^number\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)$/.exec(s);
  if (numberParams) {
    const precision = Number.parseInt(numberParams[1]!, 10);
    const scale = numberParams[2] ? Number.parseInt(numberParams[2], 10) : 0;
    return {
      type: precision > 15 || scale > 0 || isBigIntTypedArray(values) ? "decimal" : "number",
      nullableHint,
    };
  }

  // Strip parenthesized / bracketed parameters and SQL qualifiers for base-name matching.
  const base = s
    .replace(/\([^)]*\)/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\b(?:with|without)\s+(?:local\s+)?time\s+zone\b/g, "")
    .replace(/\b(?:unsigned|signed|not\s+null|null)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

  // Exact decimal types.
  if (
    base === "decimal" ||
    base === "decimal32" ||
    base === "decimal64" ||
    base === "decimal128" ||
    base === "decimal256" ||
    base === "numeric" ||
    base === "dec" ||
    base === "fixed" ||
    base === "money" ||
    base === "hugeint" ||
    base === "uhugeint" ||
    base === "int128" ||
    base === "uint128" ||
    base === "int256" ||
    base === "uint256" ||
    base === "largeint"
  ) {
    return { type: "decimal", nullableHint };
  }

  // 64-bit integer types: decimal when backed by BigInt TypedArray, otherwise number (auto-promoted if bigint/high-precision values appear).
  if (base === "int64" || base === "uint64" || base === "bigint") {
    return { type: isBigIntTypedArray(values) ? "decimal" : "number", nullableHint };
  }

  // Standard integer & floating-point types.
  if (
    base === "int" ||
    base === "int8" ||
    base === "int16" ||
    base === "int32" ||
    base === "uint8" ||
    base === "uint16" ||
    base === "uint32" ||
    base === "tinyint" ||
    base === "smallint" ||
    base === "mediumint" ||
    base === "integer" ||
    base === "float" ||
    base === "float16" ||
    base === "float32" ||
    base === "float64" ||
    base === "double" ||
    base === "double precision" ||
    base === "real" ||
    base === "real4" ||
    base === "real8" ||
    base === "half_float"
  ) {
    return { type: isBigIntTypedArray(values) ? "decimal" : "number", nullableHint };
  }

  // Booleans.
  if (base === "bool" || base === "boolean" || base === "bit") {
    return { type: "boolean", nullableHint };
  }

  // Calendar dates.
  if (base === "date" || base === "date32" || base === "date64") {
    return { type: "date", nullableHint };
  }

  // Timestamps / datetimes.
  if (
    base === "timestamp" ||
    base === "timestamptz" ||
    base === "timestamp_tz" ||
    base === "timestamp_ltz" ||
    base === "timestamp_ntz" ||
    base === "timestamp_s" ||
    base === "timestamp_ms" ||
    base === "timestamp_us" ||
    base === "timestamp_ns" ||
    base === "datetime" ||
    base === "datetime64" ||
    base === "smalldatetime"
  ) {
    return { type: "datetime", nullableHint };
  }

  // Strings / text.
  if (
    base === "utf8" ||
    base === "large_utf8" ||
    base === "utf8_view" ||
    base === "varchar" ||
    base === "nvarchar" ||
    base === "char" ||
    base === "nchar" ||
    base === "character" ||
    base === "character varying" ||
    base === "text" ||
    base === "clob" ||
    base === "uuid" ||
    base === "fixedstring" ||
    base === "enum" ||
    base === "enum8" ||
    base === "enum16" ||
    base === "json" ||
    base === "jsonb" ||
    base === "variant"
  ) {
    return { type: "string", nullableHint };
  }

  return { type: undefined, nullableHint };
}

/**
 * Normalize columnar payloads (Apache Arrow, DuckDB, ClickHouse, Snowflake) into a validated
 * `ChartDataset`. Supports both plain JS arrays and TypedArrays (`Float64Array`, `Int32Array`,
 * `BigInt64Array`, etc.).
 */
export function fromColumnar(
  columns: readonly ColumnarColumn[],
  options: AdapterOptions = {},
): AdapterResult {
  if (!Array.isArray(columns)) {
    return fail([
      issue("invalid-input", "Columns must be an array of column objects.", { path: ["columns"] }),
    ]);
  }
  if (columns.length === 0) {
    return fail([
      issue("empty-schema", "Columnar input must contain at least one column.", {
        path: ["columns"],
      }),
    ]);
  }
  if (columns.length > LIMITS.fields) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${columns.length} fields; the limit is ${LIMITS.fields}.`,
        { path: ["columns"] },
      ),
    ]);
  }

  const optsResult = validateAdapterOptions(options);
  if (!optsResult.ok) return fail(optsResult.issues);
  const overrides = optsResult.overrides;

  // Validate column shapes, metadata types, unsafe names, and equal column lengths.
  const COLUMN_STRING_PROPS = [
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
  const shapeIssues: Issue[] = [];
  for (let c = 0; c < columns.length; c++) {
    const col = columns[c];
    if (!isPlainObject(col) || typeof col.name !== "string") {
      shapeIssues.push(
        issue("invalid-input", `Column ${c} must be an object with a string \`name\`.`, {
          path: ["columns", c],
        }),
      );
      continue;
    }
    if (isUnsafeName(col.name)) {
      shapeIssues.push(
        issue("unsafe-key", `Column name "${col.name}" is reserved and cannot be used.`, {
          path: ["columns", c, "name"],
        }),
      );
    }
    if (!isArrayLikeValues(col.values)) {
      shapeIssues.push(
        issue(
          "invalid-input",
          `Column "${col.name}" must provide an array or TypedArray of values.`,
          {
            path: ["columns", c, "values"],
          },
        ),
      );
    }
    for (const prop of COLUMN_STRING_PROPS) {
      const val = (col as Record<string, unknown>)[prop];
      if (val !== undefined && typeof val !== "string") {
        shapeIssues.push(
          issue("invalid-metadata", `Column ${c} \`${prop}\` must be a string.`, {
            path: ["columns", c, prop],
          }),
        );
      }
    }
    const nullableVal = (col as Record<string, unknown>).nullable;
    if (nullableVal !== undefined && typeof nullableVal !== "boolean") {
      shapeIssues.push(
        issue("invalid-metadata", `Column ${c} \`nullable\` must be a boolean.`, {
          path: ["columns", c, "nullable"],
        }),
      );
    }
  }
  if (shapeIssues.length > 0) return fail(shapeIssues);

  const rowCount = columns[0]!.values.length;
  const raggedIssues: Issue[] = [];
  for (let c = 1; c < columns.length; c++) {
    const col = columns[c]!;
    if (col.values.length !== rowCount) {
      raggedIssues.push(
        issue(
          "ragged-columns",
          `Column "${col.name}" has ${col.values.length} values, expected ${rowCount} to match "${columns[0]!.name}".`,
          { path: ["columns", c, "values"] },
        ),
      );
    }
  }
  if (raggedIssues.length > 0) return fail(raggedIssues);

  if (rowCount > LIMITS.rows) {
    return fail([
      issue("result-too-large", `The dataset has ${rowCount} rows; the limit is ${LIMITS.rows}.`, {
        path: ["columns"],
      }),
    ]);
  }

  const descriptors = columns.map((col) => ({
    rawName: col.name,
    defaultLabel: col.label ?? col.name,
  }));
  const allocated = allocateColumns(descriptors);
  const { resolved: primaryKey, keyIds } = resolvePrimaryKey(options.primaryKey, allocated);

  const fields: Field[] = [];
  const columnValues: Scalar[][] = [];
  const adapterWarnings: DataWarning[] = [];
  const normIssues: Issue[] = [];

  for (let c = 0; c < columns.length; c++) {
    const meta = columns[c]!;
    const col = allocated[c]!;
    const override = resolveFieldOverride(overrides, col);
    const { type: mappedType, nullableHint } = mapColumnarType(meta.type, meta.values);

    const isId = keyIds.has(col.id) || (meta.role === undefined && isDeclaredIdName(col.rawName));

    const effectiveTimeZone = override?.timeZone ?? meta.timeZone;

    const norm = inferAndNormalizeColumn({
      id: col.id,
      values: meta.values,
      declaredType: override?.type ?? mappedType,
      strictType: override?.type !== undefined,
      preferNumberForSmallDecimals: false,
      isIdColumn: isId,
      timeZone: effectiveTimeZone,
      coerceSqlTimestampSpace: (override?.type ?? mappedType) === "datetime",
    });

    if (!norm.ok) {
      normIssues.push(...norm.issues);
      continue;
    }

    adapterWarnings.push(...norm.warnings);

    const role = inferRole({
      type: norm.type,
      isId,
      upstreamRole: meta.role,
      override,
    });

    fields.push(
      buildField({
        id: col.id,
        label: col.label,
        type: norm.type,
        role,
        nullable: meta.nullable ?? (norm.hasNull || nullableHint),
        originalColumnId:
          meta.originalColumnId ?? (col.id !== col.rawName ? col.rawName : undefined),
        unit: meta.unit,
        currency: meta.currency,
        percentScale: meta.percentScale,
        timeZone: effectiveTimeZone,
        timeGrain: meta.timeGrain,
        aggregation: meta.aggregation,
        override,
      }),
    );
    columnValues.push(norm.values);
  }

  if (normIssues.length > 0) return fail(normIssues);

  const normalizedRows = buildRowsFromColumns(fields, columnValues, rowCount);
  return assembleAndValidate({
    fields,
    rows: normalizedRows,
    defaultGrain: "unknown",
    defaultCompleteness: {
      status: "complete",
      returnedRows: rowCount,
      totalRows: rowCount,
    },
    primaryKey,
    adapterWarnings,
    options,
  });
}
