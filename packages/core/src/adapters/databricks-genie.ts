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
  DatabricksColumnInfo,
  DatabricksGenieQueryResult,
  DatabricksStatementResponse,
} from "./types.js";

type DatabricksKind =
  | "decimal"
  | "integer"
  | "float"
  | "boolean"
  | "date"
  | "timestamp"
  | "timestamp_ntz"
  | "string"
  | "unknown";

function classifyDatabricksType(col: DatabricksColumnInfo): DatabricksKind {
  const raw = (col.type_name ?? col.type_text ?? "").trim().toUpperCase();
  if (!raw) return "unknown";
  const base = raw.replace(/\([^)]*\)/g, "").trim();
  switch (base) {
    case "DECIMAL":
    case "DEC":
    case "NUMERIC":
      return "decimal";
    case "INT":
    case "INTEGER":
    case "LONG":
    case "BIGINT":
    case "SHORT":
    case "SMALLINT":
    case "BYTE":
    case "TINYINT":
      return "integer";
    case "DOUBLE":
    case "FLOAT":
      return "float";
    case "BOOLEAN":
    case "BOOL":
      return "boolean";
    case "DATE":
      return "date";
    case "TIMESTAMP":
      return "timestamp";
    case "TIMESTAMP_NTZ":
      return "timestamp_ntz";
    case "STRING":
    case "VARCHAR":
    case "CHAR":
    case "BINARY":
    case "INTERVAL":
    case "ARRAY":
    case "MAP":
    case "STRUCT":
    case "VARIANT":
    case "USER_DEFINED_TYPE":
    case "NULL":
      return "string";
    default:
      return "unknown";
  }
}

function mappedFieldType(kind: DatabricksKind): FieldType | undefined {
  switch (kind) {
    case "decimal":
      return "decimal";
    case "integer":
    case "float":
      return "number";
    case "boolean":
      return "boolean";
    case "date":
      return "date";
    case "timestamp":
    case "timestamp_ntz":
      return "datetime";
    case "string":
      return "string";
    case "unknown":
      return undefined;
  }
}

function normalizeSqlSpaceDatetime(raw: string): string {
  return raw.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, "$1T$2");
}

function convertDatabricksCell(
  value: unknown,
  kind: DatabricksKind,
  targetType: FieldType | undefined,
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
    (kind === "decimal" || kind === "integer") &&
    (targetType === "decimal" || targetType === "number")
  ) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      return /^\+(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed) ? trimmed.slice(1) : trimmed;
    }
    return value;
  }

  if (kind === "float" && targetType === "number") {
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

  if ((kind === "timestamp" || kind === "timestamp_ntz") && targetType === "datetime") {
    if (typeof value !== "string") return value;
    const normalized = normalizeSqlSpaceDatetime(value.trim());
    if (isIsoOffsetDatetime(normalized)) return normalized;
    if (isIsoNaiveDatetime(normalized)) {
      // Never fabricate UTC ("Z") for timezone-naive wall-clock timestamps;
      // callers must provide an explicit field `timeZone` per SPEC §7.1.
      return normalized;
    }
    return value;
  }

  return value;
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

function clipId(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > LIMITS.idMaxLength ? trimmed.slice(0, LIMITS.idMaxLength) : trimmed;
}

/**
 * Normalize a Databricks AI/BI Genie attachment query-result (`{ statement_response }`)
 * or direct Databricks SQL Statement Execution API v2 response (`{ status?, manifest, result }`)
 * into a validated `ChartDataset`.
 */
export function fromDatabricksGenieResult(
  payload: DatabricksGenieQueryResult,
  options: AdapterOptions = {},
): AdapterResult {
  if (!isPlainObject(payload)) {
    return fail([
      issue("invalid-input", "Databricks payload must be a JSON object.", { path: [] }),
    ]);
  }

  const isGenieEnvelope = Object.hasOwn(payload, "statement_response");
  let stmt: DatabricksStatementResponse;
  let pathPrefix: string[];

  if (isGenieEnvelope) {
    const rawStmt = (payload as Record<string, unknown>).statement_response;
    if (!isPlainObject(rawStmt)) {
      return fail([
        issue("invalid-input", "Databricks `statement_response` must be a plain object.", {
          path: ["statement_response"],
        }),
      ]);
    }
    stmt = rawStmt as DatabricksStatementResponse;
    pathPrefix = ["statement_response"];
  } else {
    stmt = payload as DatabricksStatementResponse;
    pathPrefix = [];
  }

  if (
    stmt.statement_id !== undefined &&
    stmt.statement_id !== null &&
    typeof stmt.statement_id !== "string"
  ) {
    return fail([
      issue("invalid-metadata", "Databricks `statement_id` must be a string.", {
        path: [...pathPrefix, "statement_id"],
      }),
    ]);
  }

  // Validate statement execution status before reading manifest/result.
  if (stmt.status !== undefined && stmt.status !== null) {
    if (!isPlainObject(stmt.status) || typeof stmt.status.state !== "string") {
      return fail([
        issue("invalid-metadata", "Databricks `status` must be an object with a string `state`.", {
          path: [...pathPrefix, "status"],
        }),
      ]);
    }
    const state = stmt.status.state.trim().toUpperCase();
    if (state !== "SUCCEEDED") {
      const code =
        state === "PENDING" || state === "RUNNING" ? "upstream-pending" : "upstream-error";
      return fail([
        issue(code, `Databricks statement state is "${stmt.status.state}"; expected "SUCCEEDED".`, {
          path: [...pathPrefix, "status", "state"],
        }),
      ]);
    }
  }

  if (!isPlainObject(stmt.manifest)) {
    return fail([
      issue("invalid-input", "Databricks response must include a `manifest` object.", {
        path: [...pathPrefix, "manifest"],
      }),
    ]);
  }
  const manifest = stmt.manifest;

  const manifestIssues: Issue[] = [];
  if (
    manifest.truncated !== undefined &&
    manifest.truncated !== null &&
    typeof manifest.truncated !== "boolean"
  ) {
    manifestIssues.push(
      issue("invalid-metadata", "Databricks `manifest.truncated` must be a boolean.", {
        path: [...pathPrefix, "manifest", "truncated"],
      }),
    );
  }
  const totalRowErr = validateNonNegativeInt(
    manifest.total_row_count,
    [...pathPrefix, "manifest", "total_row_count"],
    "Databricks `manifest.total_row_count`",
  );
  if (totalRowErr) manifestIssues.push(totalRowErr);

  const totalChunkErr = validateNonNegativeInt(
    manifest.total_chunk_count,
    [...pathPrefix, "manifest", "total_chunk_count"],
    "Databricks `manifest.total_chunk_count`",
  );
  if (totalChunkErr) manifestIssues.push(totalChunkErr);

  if (manifest.chunks !== undefined && manifest.chunks !== null) {
    if (!Array.isArray(manifest.chunks)) {
      manifestIssues.push(
        issue("invalid-metadata", "Databricks `manifest.chunks` must be an array.", {
          path: [...pathPrefix, "manifest", "chunks"],
        }),
      );
    } else {
      for (let i = 0; i < manifest.chunks.length; i++) {
        const chunk = manifest.chunks[i];
        if (!isPlainObject(chunk)) {
          manifestIssues.push(
            issue(
              "invalid-metadata",
              `Databricks \`manifest.chunks[${i}]\` must be a plain object.`,
              {
                path: [...pathPrefix, "manifest", "chunks", i],
              },
            ),
          );
          continue;
        }
        const chunkIdxErr = validateNonNegativeInt(
          chunk.chunk_index,
          [...pathPrefix, "manifest", "chunks", i, "chunk_index"],
          `Databricks \`manifest.chunks[${i}].chunk_index\``,
        );
        if (chunkIdxErr) manifestIssues.push(chunkIdxErr);
        const chunkOffsetErr = validateNonNegativeInt(
          chunk.row_offset,
          [...pathPrefix, "manifest", "chunks", i, "row_offset"],
          `Databricks \`manifest.chunks[${i}].row_offset\``,
        );
        if (chunkOffsetErr) manifestIssues.push(chunkOffsetErr);
        const chunkRowErr = validateNonNegativeInt(
          chunk.row_count,
          [...pathPrefix, "manifest", "chunks", i, "row_count"],
          `Databricks \`manifest.chunks[${i}].row_count\``,
        );
        if (chunkRowErr) manifestIssues.push(chunkRowErr);
      }
    }
  }
  if (manifestIssues.length > 0) return fail(manifestIssues);

  if (!isPlainObject(manifest.schema) || !Array.isArray(manifest.schema.columns)) {
    return fail([
      issue("invalid-input", "Databricks `manifest.schema.columns` must be an array.", {
        path: [...pathPrefix, "manifest", "schema", "columns"],
      }),
    ]);
  }
  const rawColumns = manifest.schema.columns;
  if (rawColumns.length === 0) {
    return fail([
      issue("empty-schema", "Databricks `manifest.schema.columns` contains no columns.", {
        path: [...pathPrefix, "manifest", "schema", "columns"],
      }),
    ]);
  }
  if (rawColumns.length > LIMITS.fields) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${rawColumns.length} fields; the limit is ${LIMITS.fields}.`,
        { path: [...pathPrefix, "manifest", "schema", "columns"] },
      ),
    ]);
  }

  // Validate columns and normalize column order when explicit `position` is supplied.
  const colIssues: Issue[] = [];
  let allHavePosition = true;
  let anyHavePosition = false;
  const seenPositions = new Set<number>();

  for (let c = 0; c < rawColumns.length; c++) {
    const col = rawColumns[c];
    if (!isPlainObject(col) || typeof col.name !== "string") {
      colIssues.push(
        issue("invalid-input", `Databricks column ${c} must be an object with a string \`name\`.`, {
          path: [...pathPrefix, "manifest", "schema", "columns", c],
        }),
      );
      allHavePosition = false;
      continue;
    }
    if (isUnsafeName(col.name)) {
      colIssues.push(
        issue(
          "unsafe-key",
          `Databricks column name "${col.name}" is reserved and cannot be used.`,
          {
            path: [...pathPrefix, "manifest", "schema", "columns", c, "name"],
          },
        ),
      );
    }
    for (const strProp of ["type_name", "type_text"] as const) {
      const val = (col as Record<string, unknown>)[strProp];
      if (val !== undefined && val !== null && typeof val !== "string") {
        colIssues.push(
          issue("invalid-metadata", `Databricks column ${c} \`${strProp}\` must be a string.`, {
            path: [...pathPrefix, "manifest", "schema", "columns", c, strProp],
          }),
        );
      }
    }
    if (col.position === undefined || col.position === null) {
      allHavePosition = false;
    } else if (
      typeof col.position !== "number" ||
      !Number.isSafeInteger(col.position) ||
      col.position < 0 ||
      col.position >= rawColumns.length
    ) {
      anyHavePosition = true;
      colIssues.push(
        issue(
          "invalid-metadata",
          `Databricks column ${c} \`position\` must be an integer between 0 and ${rawColumns.length - 1}.`,
          { path: [...pathPrefix, "manifest", "schema", "columns", c, "position"] },
        ),
      );
      allHavePosition = false;
    } else if (seenPositions.has(col.position)) {
      anyHavePosition = true;
      colIssues.push(
        issue("invalid-metadata", `Databricks column \`position\` ${col.position} is duplicated.`, {
          path: [...pathPrefix, "manifest", "schema", "columns", c, "position"],
        }),
      );
      allHavePosition = false;
    } else {
      anyHavePosition = true;
      seenPositions.add(col.position);
    }
  }
  if (colIssues.length > 0) return fail(colIssues);
  if (anyHavePosition && !allHavePosition) {
    return fail([
      issue(
        "invalid-metadata",
        "Databricks `manifest.schema.columns` must either specify `position` on every column or omit it on all columns.",
        { path: [...pathPrefix, "manifest", "schema", "columns"] },
      ),
    ]);
  }

  const columns: DatabricksColumnInfo[] = allHavePosition
    ? [...rawColumns].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    : [...rawColumns];

  // Validate result / data_array (Databricks may omit `data_array` when 0 rows match).
  let rows: readonly (readonly unknown[])[];
  let chunkIndex = 0;
  let rowOffset = 0;
  let declaredInlineRowCount: number | undefined;
  let hasNextChunk = false;
  let hasNextChunkLink = false;

  if (stmt.result === undefined || stmt.result === null) {
    if (manifest.total_row_count === 0) {
      rows = [];
    } else {
      return fail([
        issue("invalid-input", "Databricks response must include a `result` object.", {
          path: [...pathPrefix, "result"],
        }),
      ]);
    }
  } else if (!isPlainObject(stmt.result)) {
    return fail([
      issue("invalid-input", "Databricks `result` must be a plain object.", {
        path: [...pathPrefix, "result"],
      }),
    ]);
  } else {
    const resObj = stmt.result;
    const resultMetaIssues: Issue[] = [];
    const chunkIdxErr = validateNonNegativeInt(
      resObj.chunk_index,
      [...pathPrefix, "result", "chunk_index"],
      "Databricks `result.chunk_index`",
    );
    if (chunkIdxErr) resultMetaIssues.push(chunkIdxErr);
    if (typeof resObj.chunk_index === "number") chunkIndex = resObj.chunk_index;

    const offsetErr = validateNonNegativeInt(
      resObj.row_offset,
      [...pathPrefix, "result", "row_offset"],
      "Databricks `result.row_offset`",
    );
    if (offsetErr) resultMetaIssues.push(offsetErr);
    if (typeof resObj.row_offset === "number") rowOffset = resObj.row_offset;

    const rowCountErr = validateNonNegativeInt(
      resObj.row_count,
      [...pathPrefix, "result", "row_count"],
      "Databricks `result.row_count`",
    );
    if (rowCountErr) resultMetaIssues.push(rowCountErr);
    if (typeof resObj.row_count === "number") declaredInlineRowCount = resObj.row_count;

    const nextChunkErr = validateNonNegativeInt(
      resObj.next_chunk_index,
      [...pathPrefix, "result", "next_chunk_index"],
      "Databricks `result.next_chunk_index`",
    );
    if (nextChunkErr) resultMetaIssues.push(nextChunkErr);
    if (typeof resObj.next_chunk_index === "number") hasNextChunk = true;

    if (resObj.next_chunk_internal_link !== undefined && resObj.next_chunk_internal_link !== null) {
      if (typeof resObj.next_chunk_internal_link !== "string") {
        resultMetaIssues.push(
          issue(
            "invalid-metadata",
            "Databricks `result.next_chunk_internal_link` must be a string.",
            {
              path: [...pathPrefix, "result", "next_chunk_internal_link"],
            },
          ),
        );
      } else if (resObj.next_chunk_internal_link.trim().length > 0) {
        hasNextChunkLink = true;
      }
    }

    if (resObj.external_links !== undefined && resObj.external_links !== null) {
      if (!Array.isArray(resObj.external_links)) {
        resultMetaIssues.push(
          issue("invalid-metadata", "Databricks `result.external_links` must be an array.", {
            path: [...pathPrefix, "result", "external_links"],
          }),
        );
      }
    }

    if (resultMetaIssues.length > 0) return fail(resultMetaIssues);

    const hasExternalLinks =
      Array.isArray(resObj.external_links) && resObj.external_links.length > 0;
    if (hasExternalLinks) {
      const hasInlineData = resObj.data_array !== undefined && resObj.data_array !== null;
      return fail([
        issue(
          "unsupported-disposition",
          hasInlineData
            ? "Databricks result mixes inline `data_array` with non-empty `external_links`; fetch a single consistent disposition."
            : "Databricks result uses EXTERNAL_LINKS without inline `data_array`; fetch inline JSON_ARRAY data first.",
          { path: [...pathPrefix, "result", "external_links"] },
        ),
      ]);
    }

    if (resObj.data_array === undefined || resObj.data_array === null) {
      if (resObj.row_count === 0 || manifest.total_row_count === 0) {
        rows = [];
      } else {
        return fail([
          issue("invalid-input", "Databricks `result.data_array` must be an array.", {
            path: [...pathPrefix, "result", "data_array"],
          }),
        ]);
      }
    } else if (!Array.isArray(resObj.data_array)) {
      return fail([
        issue("invalid-input", "Databricks `result.data_array` must be an array.", {
          path: [...pathPrefix, "result", "data_array"],
        }),
      ]);
    } else {
      rows = resObj.data_array;
    }
  }

  if (declaredInlineRowCount !== undefined && declaredInlineRowCount !== rows.length) {
    return fail([
      issue(
        "invalid-metadata",
        `Databricks \`result.row_count\` (${declaredInlineRowCount}) does not match \`result.data_array.length\` (${rows.length}).`,
        { path: [...pathPrefix, "result", "row_count"] },
      ),
    ]);
  }

  if (rows.length > LIMITS.rows) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${rows.length} rows; the limit is ${LIMITS.rows}.`,
        { path: [...pathPrefix, "result", "data_array"] },
      ),
    ]);
  }

  const optsResult = validateAdapterOptions(options);
  if (!optsResult.ok) return fail(optsResult.issues);
  const overrides = optsResult.overrides;

  // Verify every row is an array matching column count.
  const rowShapeIssues: Issue[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) {
      rowShapeIssues.push(
        issue("invalid-input", `Databricks row ${r} must be an array.`, {
          path: [...pathPrefix, "result", "data_array", r],
        }),
      );
    } else if (row.length !== columns.length) {
      rowShapeIssues.push(
        issue(
          "ragged-columns",
          `Databricks row ${r} has ${row.length} values, expected ${columns.length} to match \`manifest.schema.columns\`.`,
          { path: [...pathPrefix, "result", "data_array", r] },
        ),
      );
    }
    if (rowShapeIssues.length >= 20) break;
  }
  if (rowShapeIssues.length > 0) return fail(rowShapeIssues);

  const allocated = allocateColumns(columns.map((c) => ({ rawName: c.name })));
  const { resolved: primaryKey, keyIds } = resolvePrimaryKey(options.primaryKey, allocated);

  const fields: Field[] = [];
  const columnValues: Scalar[][] = [];
  const adapterWarnings: DataWarning[] = [];
  const normIssues: Issue[] = [];

  for (let c = 0; c < columns.length; c++) {
    const colMeta = columns[c]!;
    const col = allocated[c]!;
    const override = resolveFieldOverride(overrides, col);
    const kind = classifyDatabricksType(colMeta);
    const declaredType = override?.type ?? mappedFieldType(kind);
    const effectiveTimeZone = override?.timeZone;

    // Enforce wire-level integer strictness before any options.fields type override.
    const isStrictInteger = kind === "integer";
    const rawValues: unknown[] = new Array(rows.length);
    let colIntegerIssues = 0;
    for (let r = 0; r < rows.length; r++) {
      const converted = convertDatabricksCell(rows[r]![c], kind, declaredType, isStrictInteger);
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
      preferNumberForSmallDecimals: kind === "integer",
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

    fields.push(
      buildField({
        id: col.id,
        label: col.label,
        type: norm.type,
        role,
        nullable: norm.hasNull,
        originalColumnId: col.rawName,
        timeZone: norm.type === "datetime" ? effectiveTimeZone : undefined,
        override,
      }),
    );
    columnValues.push(norm.values);
  }

  if (normIssues.length > 0) return fail(normIssues);

  // Detect truncation / multi-chunk completeness honestly and reject contradictions.
  const returnedRows = rows.length;
  const totalRowCount = manifest.total_row_count;
  if (typeof totalRowCount === "number" && totalRowCount < returnedRows) {
    return fail([
      issue(
        "invalid-metadata",
        `Databricks \`manifest.total_row_count\` (${totalRowCount}) cannot be smaller than returned rows (${returnedRows}).`,
        { path: [...pathPrefix, "manifest", "total_row_count"] },
      ),
    ]);
  }
  if (typeof manifest.total_chunk_count === "number") {
    if (manifest.total_chunk_count === 0 && returnedRows > 0) {
      return fail([
        issue(
          "invalid-metadata",
          `Databricks \`manifest.total_chunk_count\` is 0 but ${returnedRows} row(s) were returned.`,
          { path: [...pathPrefix, "manifest", "total_chunk_count"] },
        ),
      ]);
    }
    if (Array.isArray(manifest.chunks) && manifest.total_chunk_count < manifest.chunks.length) {
      return fail([
        issue(
          "invalid-metadata",
          `Databricks \`manifest.total_chunk_count\` (${manifest.total_chunk_count}) cannot be smaller than \`manifest.chunks.length\` (${manifest.chunks.length}).`,
          { path: [...pathPrefix, "manifest", "total_chunk_count"] },
        ),
      ]);
    }
  }

  let hasMidStreamManifestChunk = false;
  let manifestChunksRowSum: number | undefined;
  let singleChunkValidComplete = false;

  if (Array.isArray(manifest.chunks)) {
    if (manifest.chunks.length === 0 && returnedRows > 0) {
      return fail([
        issue(
          "invalid-metadata",
          `Databricks \`manifest.chunks\` is empty but ${returnedRows} row(s) were returned.`,
          { path: [...pathPrefix, "manifest", "chunks"] },
        ),
      ]);
    }
    if (manifest.chunks.length > 0) {
      const allChunksHaveRowCount = manifest.chunks.every((ch) => typeof ch.row_count === "number");
      if (allChunksHaveRowCount) {
        const sum = manifest.chunks.reduce((acc, ch) => acc + (ch.row_count ?? 0), 0);
        manifestChunksRowSum = sum;
        if (typeof totalRowCount === "number" && totalRowCount !== sum) {
          return fail([
            issue(
              "invalid-metadata",
              `Databricks \`manifest.total_row_count\` (${totalRowCount}) disagrees with \`manifest.chunks\` row counts (${sum}).`,
              { path: [...pathPrefix, "manifest", "chunks"] },
            ),
          ]);
        }
        if (sum < returnedRows) {
          return fail([
            issue(
              "invalid-metadata",
              `Databricks \`manifest.chunks\` total row_count (${sum}) cannot be smaller than returned rows (${returnedRows}).`,
              { path: [...pathPrefix, "manifest", "chunks"] },
            ),
          ]);
        }
      }

      if (manifest.chunks.length === 1) {
        const only = manifest.chunks[0]!;
        const onlyIdx = only.chunk_index ?? 0;
        const onlyOffset = only.row_offset ?? 0;
        if (onlyIdx > 0 || onlyOffset > 0) {
          hasMidStreamManifestChunk = true;
        }
        if (
          typeof totalRowCount === "number" &&
          onlyOffset + (only.row_count ?? returnedRows) > totalRowCount
        ) {
          return fail([
            issue(
              "invalid-metadata",
              `Databricks \`manifest.chunks[0]\` offset + row_count exceeds \`manifest.total_row_count\` (${totalRowCount}).`,
              { path: [...pathPrefix, "manifest", "chunks", 0] },
            ),
          ]);
        }
        if (
          typeof only.row_count === "number" &&
          only.row_count !== returnedRows &&
          !hasMidStreamManifestChunk
        ) {
          return fail([
            issue(
              "invalid-metadata",
              `Databricks \`manifest.chunks[0].row_count\` (${only.row_count}) disagrees with returned rows (${returnedRows}).`,
              { path: [...pathPrefix, "manifest", "chunks", 0, "row_count"] },
            ),
          ]);
        }
        if (
          !hasMidStreamManifestChunk &&
          typeof only.row_count === "number" &&
          only.row_count === returnedRows
        ) {
          singleChunkValidComplete = true;
        }
      } else {
        const matchingChunk = manifest.chunks.find((ch) => (ch.chunk_index ?? -1) === chunkIndex);
        if (
          matchingChunk &&
          typeof matchingChunk.row_count === "number" &&
          matchingChunk.row_count !== returnedRows
        ) {
          return fail([
            issue(
              "invalid-metadata",
              `Databricks chunk ${chunkIndex} \`row_count\` (${matchingChunk.row_count}) disagrees with returned rows (${returnedRows}).`,
              { path: [...pathPrefix, "manifest", "chunks"] },
            ),
          ]);
        }
      }
    }
  }

  const truncated = manifest.truncated === true;
  const hasMoreChunks =
    hasNextChunk ||
    hasNextChunkLink ||
    hasMidStreamManifestChunk ||
    chunkIndex > 0 ||
    rowOffset > 0 ||
    (typeof manifest.total_chunk_count === "number" && manifest.total_chunk_count > 1) ||
    (Array.isArray(manifest.chunks) && manifest.chunks.length > 1);
  const declaredTotal = totalRowCount ?? manifestChunksRowSum;
  const hasCompleteEvidence =
    (typeof totalRowCount === "number" && totalRowCount === returnedRows) ||
    (manifest.truncated === false &&
      ((manifest.total_chunk_count === 1 && !hasMidStreamManifestChunk) ||
        singleChunkValidComplete));

  let defaultCompleteness: ChartDataset["completeness"];
  if (
    truncated ||
    (typeof declaredTotal === "number" && declaredTotal > returnedRows) ||
    hasMoreChunks
  ) {
    const includeTotal = typeof declaredTotal === "number" && declaredTotal > returnedRows;
    const reason =
      truncated || (typeof declaredTotal === "number" && declaredTotal > returnedRows)
        ? "limit"
        : "pagination";
    defaultCompleteness = {
      status: "partial",
      returnedRows,
      ...(includeTotal ? { totalRows: declaredTotal } : {}),
      reason,
    };
  } else if (hasCompleteEvidence) {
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

  const defaultSource: Partial<ChartDataset["source"]> = {
    modelLabel: isGenieEnvelope ? "Databricks AI/BI Genie" : "Databricks SQL",
    ...(typeof stmt.statement_id === "string" && stmt.statement_id.trim().length > 0
      ? { resourceRef: clipId(stmt.statement_id) }
      : {}),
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
