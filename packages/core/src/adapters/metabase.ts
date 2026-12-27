import type { Issue } from "../errors.js";
import { issue } from "../errors.js";
import { LIMITS } from "../limits.js";
import type {
  ChartDataset,
  DataWarning,
  Field,
  FieldType,
  Scalar,
  SemanticRole,
  TimeGrain,
} from "../schemas/dataset.js";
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
  isPlainObject,
  isUnsafeName,
  isValidIanaTimeZone,
  isValidIsoCurrency,
  resolveFieldOverride,
  resolvePrimaryKey,
  TIME_GRAINS,
  validateAdapterOptions,
} from "./shared.js";
import type {
  AdapterOptions,
  AdapterResult,
  MetabaseColumn,
  MetabaseDatasetPayload,
} from "./types.js";

const DIMENSION_SEMANTIC_TYPES = new Set([
  "type/PK",
  "type/FK",
  "type/EntityKey",
  "type/ForeignKey",
  "type/Category",
  "type/Name",
  "type/Title",
  "type/Description",
  "type/Comment",
  "type/City",
  "type/State",
  "type/Country",
  "type/ZipCode",
  "type/Email",
  "type/URL",
  "type/AvatarURL",
  "type/ImageURL",
  "type/Enum",
  "type/Latitude",
  "type/Longitude",
  "type/SerializedJSON",
  "type/Owner",
  "type/Source",
  "type/Product",
]);

const MEASURE_SEMANTIC_TYPES = new Set([
  "type/Currency",
  "type/Percentage",
  "type/Quantity",
  "type/Score",
  "type/Cost",
  "type/Income",
  "type/GrossMargin",
  "type/Discount",
  "type/Share",
  "type/Duration",
  "type/Number",
]);

function mapMetabaseType(col: MetabaseColumn): {
  type?: FieldType;
  coerceMidnightIsoToDate?: boolean;
} {
  const raw = col.effective_type ?? col.base_type;
  if (typeof raw !== "string" || !raw) return {};
  if (raw === "type/Date") return { type: "date", coerceMidnightIsoToDate: true };
  if (raw === "type/DateTime" || raw.startsWith("type/DateTime") || raw === "type/Instant") {
    return { type: "datetime" };
  }
  if (raw === "type/Boolean") return { type: "boolean" };
  if (raw === "type/Decimal") return { type: "number" };
  if (
    raw === "type/BigInteger" ||
    raw === "type/Integer" ||
    raw === "type/Float" ||
    raw === "type/Number" ||
    raw === "type/Double"
  ) {
    return { type: "number" };
  }
  if (
    raw === "type/Text" ||
    raw === "type/TextLike" ||
    raw === "type/UUID" ||
    raw === "type/Time" ||
    raw.startsWith("type/Text")
  ) {
    return { type: "string" };
  }
  return {};
}

function mapMetabaseTimeGrain(unit: unknown): TimeGrain | undefined {
  if (typeof unit !== "string" || !unit) return undefined;
  const normalized = unit.toLowerCase() as TimeGrain;
  return TIME_GRAINS.has(normalized) ? normalized : undefined;
}

function isAggregationFieldRef(fieldRef: unknown): boolean {
  return Array.isArray(fieldRef) && fieldRef[0] === "aggregation";
}

/**
 * Normalize a Metabase `/api/dataset` JSON payload into a validated `ChartDataset`.
 */
export function fromMetabaseDataset(
  payload: MetabaseDatasetPayload,
  options: AdapterOptions = {},
): AdapterResult {
  if (!isPlainObject(payload) || !isPlainObject(payload.data)) {
    return fail([
      issue("invalid-input", "Metabase payload must be an object with a `data` object.", {
        path: ["data"],
      }),
    ]);
  }
  if (
    payload.status !== undefined &&
    payload.status !== null &&
    typeof payload.status !== "string"
  ) {
    return fail([
      issue("invalid-metadata", "Metabase `status` must be a string.", { path: ["status"] }),
    ]);
  }
  if (payload.status === "failed") {
    return fail([
      issue("upstream-error", "Metabase query status is failed.", { path: ["status"] }),
    ]);
  }
  if (
    payload.row_count !== undefined &&
    payload.row_count !== null &&
    (typeof payload.row_count !== "number" ||
      !Number.isInteger(payload.row_count) ||
      payload.row_count < 0)
  ) {
    return fail([
      issue("invalid-metadata", "Metabase `row_count` must be a nonnegative integer.", {
        path: ["row_count"],
      }),
    ]);
  }
  if (
    payload.data.results_timezone !== undefined &&
    payload.data.results_timezone !== null &&
    typeof payload.data.results_timezone !== "string"
  ) {
    return fail([
      issue("invalid-metadata", "Metabase `data.results_timezone` must be a string.", {
        path: ["data", "results_timezone"],
      }),
    ]);
  }
  if (
    payload.data.rows_truncated !== undefined &&
    payload.data.rows_truncated !== null &&
    typeof payload.data.rows_truncated !== "number" &&
    typeof payload.data.rows_truncated !== "boolean"
  ) {
    return fail([
      issue("invalid-metadata", "Metabase `data.rows_truncated` must be a number or boolean.", {
        path: ["data", "rows_truncated"],
      }),
    ]);
  }

  const { cols, rows } = payload.data;
  if (!Array.isArray(cols) || !Array.isArray(rows)) {
    return fail([
      issue("invalid-input", "Metabase `data.cols` and `data.rows` must be arrays.", {
        path: ["data"],
      }),
    ]);
  }
  if (cols.length === 0) {
    return fail([
      issue("empty-schema", "Metabase dataset contains no columns.", { path: ["data", "cols"] }),
    ]);
  }
  if (cols.length > LIMITS.fields) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${cols.length} fields; the limit is ${LIMITS.fields}.`,
        { path: ["data", "cols"] },
      ),
    ]);
  }
  if (rows.length > LIMITS.rows) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${rows.length} rows; the limit is ${LIMITS.rows}.`,
        {
          path: ["data", "rows"],
        },
      ),
    ]);
  }

  const optsResult = validateAdapterOptions(options);
  if (!optsResult.ok) return fail(optsResult.issues);
  const overrides = optsResult.overrides;

  const METABASE_NULLABLE_STRING_PROPS = [
    "display_name",
    "base_type",
    "effective_type",
    "semantic_type",
    "unit",
  ] as const;
  const colIssues: Issue[] = [];
  for (let c = 0; c < cols.length; c++) {
    const col = cols[c];
    if (!isPlainObject(col) || typeof col.name !== "string") {
      colIssues.push(
        issue("invalid-input", `Metabase column ${c} must be an object with a string \`name\`.`, {
          path: ["data", "cols", c],
        }),
      );
      continue;
    }
    if (isUnsafeName(col.name)) {
      colIssues.push(
        issue("unsafe-key", `Metabase column name "${col.name}" is reserved and cannot be used.`, {
          path: ["data", "cols", c, "name"],
        }),
      );
    }
    for (const prop of METABASE_NULLABLE_STRING_PROPS) {
      const val = (col as Record<string, unknown>)[prop];
      if (val !== undefined && val !== null && typeof val !== "string") {
        colIssues.push(
          issue("invalid-metadata", `Metabase column ${c} \`${prop}\` must be a string.`, {
            path: ["data", "cols", c, prop],
          }),
        );
      }
    }
    const rawSettings = (col as Record<string, unknown>).settings;
    if (rawSettings !== undefined && rawSettings !== null) {
      if (!isPlainObject(rawSettings)) {
        colIssues.push(
          issue("invalid-metadata", `Metabase column ${c} \`settings\` must be a plain object.`, {
            path: ["data", "cols", c, "settings"],
          }),
        );
      } else {
        if (
          rawSettings.currency !== undefined &&
          rawSettings.currency !== null &&
          typeof rawSettings.currency !== "string"
        ) {
          colIssues.push(
            issue(
              "invalid-metadata",
              `Metabase column ${c} \`settings.currency\` must be a string.`,
              { path: ["data", "cols", c, "settings", "currency"] },
            ),
          );
        }
        if (
          rawSettings.number_style !== undefined &&
          rawSettings.number_style !== null &&
          typeof rawSettings.number_style !== "string"
        ) {
          colIssues.push(
            issue(
              "invalid-metadata",
              `Metabase column ${c} \`settings.number_style\` must be a string.`,
              { path: ["data", "cols", c, "settings", "number_style"] },
            ),
          );
        }
      }
    }
  }
  if (colIssues.length > 0) return fail(colIssues);

  // Verify every row is an array matching column count.
  const rowShapeIssues: Issue[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) {
      rowShapeIssues.push(
        issue("invalid-input", `Metabase row ${r} must be an array.`, {
          path: ["data", "rows", r],
        }),
      );
    } else if (row.length !== cols.length) {
      rowShapeIssues.push(
        issue(
          "ragged-columns",
          `Metabase row ${r} has ${row.length} values, expected ${cols.length} to match \`data.cols\`.`,
          { path: ["data", "rows", r] },
        ),
      );
    }
    if (rowShapeIssues.length >= 20) break;
  }
  if (rowShapeIssues.length > 0) return fail(rowShapeIssues);

  const descriptors = cols.map((col) => ({
    rawName: col.name,
    defaultLabel:
      typeof col.display_name === "string" && col.display_name.trim().length > 0
        ? col.display_name
        : col.name,
  }));
  const allocated = allocateColumns(descriptors);
  const { resolved: primaryKey, keyIds } = resolvePrimaryKey(options.primaryKey, allocated);

  const resultsTimeZone =
    typeof payload.data.results_timezone === "string" &&
    isValidIanaTimeZone(payload.data.results_timezone)
      ? payload.data.results_timezone
      : undefined;

  const fields: Field[] = [];
  const columnValues: Scalar[][] = [];
  const adapterWarnings: DataWarning[] = [];
  const normIssues: Issue[] = [];
  let hasAggregation = false;

  for (let c = 0; c < cols.length; c++) {
    const meta = cols[c]!;
    const col = allocated[c]!;
    const override = resolveFieldOverride(overrides, col);

    const rawValues: unknown[] = new Array(rows.length);
    for (let r = 0; r < rows.length; r++) {
      rawValues[r] = rows[r]![c];
    }

    const mapped = mapMetabaseType(meta);
    const timeGrain = mapMetabaseTimeGrain(meta.unit);
    const effectiveTimeZone = override?.timeZone ?? resultsTimeZone;
    const semanticType = meta.semantic_type ?? undefined;

    let declaredType = override?.type ?? mapped.type;
    if (override?.type === undefined && declaredType === "datetime") {
      const nonNull = rawValues.filter((v) => v !== null && v !== undefined);
      if (nonNull.length > 0 && nonNull.every((v) => typeof v === "string" && isCalendarDate(v))) {
        declaredType = "date";
      }
    }

    const isSemanticKey =
      semanticType === "type/PK" ||
      semanticType === "type/FK" ||
      semanticType === "type/EntityKey" ||
      semanticType === "type/ForeignKey";
    const isAgg = isAggregationFieldRef(meta.field_ref);
    if (isAgg) hasAggregation = true;

    const isId =
      keyIds.has(col.id) ||
      isSemanticKey ||
      (!isAgg &&
        (!semanticType || !MEASURE_SEMANTIC_TYPES.has(semanticType)) &&
        isDeclaredIdName(col.rawName));

    const norm = inferAndNormalizeColumn({
      id: col.id,
      values: rawValues,
      declaredType,
      strictType: override?.type !== undefined,
      preferNumberForSmallDecimals: true,
      isIdColumn: isId,
      timeZone: effectiveTimeZone,
      coerceMidnightIsoToDate: mapped.coerceMidnightIsoToDate ?? false,
    });

    if (!norm.ok) {
      normIssues.push(...norm.issues);
      continue;
    }

    adapterWarnings.push(...norm.warnings);

    const numeric = norm.type === "number" || norm.type === "decimal";
    let upstreamRole: SemanticRole | undefined;
    if (isSemanticKey || (semanticType && DIMENSION_SEMANTIC_TYPES.has(semanticType))) {
      upstreamRole = "dimension";
    } else if (numeric && (isAgg || (semanticType && MEASURE_SEMANTIC_TYPES.has(semanticType)))) {
      upstreamRole = "measure";
    }

    const role = inferRole({
      type: norm.type,
      isId,
      upstreamRole,
      override,
    });

    // Units from semantic_type / settings: never guess missing ISO currency or percentScale,
    // never degrade a percentage column to an additive number or currency on conflicting metadata.
    let unit: Field["unit"];
    let currency: string | undefined;
    let aggregation: Field["aggregation"] | undefined;
    const settingsCurrency = meta.settings?.currency;
    const isCurrency =
      semanticType === "type/Currency" ||
      meta.settings?.number_style === "currency" ||
      isValidIsoCurrency(settingsCurrency);
    const isPercent =
      semanticType === "type/Percentage" || meta.settings?.number_style === "percent";

    if (numeric && isPercent && isCurrency) {
      if (override?.percentScale !== undefined) {
        unit = "percent";
        aggregation = "none";
      } else if (override?.unit === "currency" || override?.currency !== undefined) {
        const explicitCurrency = override?.currency ?? settingsCurrency;
        if (isValidIsoCurrency(explicitCurrency)) {
          unit = "currency";
          currency = explicitCurrency;
        }
      } else if (override?.unit === undefined) {
        aggregation = "unknown";
        adapterWarnings.push({
          code: "conflicting-field-metadata",
          message: `Metabase marked "${col.label}" as both percent and currency; kept non-additive (aggregation: "unknown"). Set options.fields["${col.id}"] explicitly to resolve.`,
          fieldId: col.id,
        });
      }
    } else if (numeric && isPercent) {
      if (override?.percentScale !== undefined) {
        unit = "percent";
        aggregation = "none";
      } else if (override?.unit === undefined) {
        aggregation = "unknown";
        adapterWarnings.push({
          code: "unresolved-percent-scale",
          message: `Metabase marked "${col.label}" as percent without a scale; marked non-additive (aggregation: "unknown"). Set options.fields["${col.id}"].percentScale ("fraction" or "whole") to format as percent.`,
          fieldId: col.id,
        });
      }
    } else if (numeric && isCurrency) {
      const explicitCurrency = override?.currency ?? settingsCurrency;
      if (isValidIsoCurrency(explicitCurrency)) {
        unit = "currency";
        currency = explicitCurrency;
      } else if (override?.unit === undefined && override?.currency === undefined) {
        adapterWarnings.push({
          code: "currency-code-missing",
          message: `Metabase marked "${col.label}" as currency without an ISO 4217 currency code; set options.fields["${col.id}"].currency to format as currency.`,
          fieldId: col.id,
        });
      }
    } else if (
      numeric &&
      semanticType === "type/Quantity" &&
      override?.unit === undefined &&
      override?.currency === undefined &&
      override?.percentScale === undefined
    ) {
      unit = "count";
    } else if (
      numeric &&
      semanticType === "type/Duration" &&
      override?.unit === undefined &&
      override?.currency === undefined &&
      override?.percentScale === undefined
    ) {
      unit = "duration";
    }

    fields.push(
      buildField({
        id: col.id,
        label: col.label,
        type: norm.type,
        role,
        nullable: norm.hasNull,
        originalColumnId: col.rawName,
        unit,
        currency,
        timeZone: norm.type === "datetime" ? effectiveTimeZone : undefined,
        timeGrain: norm.type === "date" || norm.type === "datetime" ? timeGrain : undefined,
        aggregation,
        override,
      }),
    );
    columnValues.push(norm.values);
  }

  if (normIssues.length > 0) return fail(normIssues);

  // Detect truncation from `rows_truncated` or `row_count > rows.length`.
  const returnedRows = rows.length;
  const rowsTruncated = payload.data.rows_truncated;
  const truncatedFlag =
    typeof rowsTruncated === "number" ? rowsTruncated > 0 : Boolean(rowsTruncated);
  const rowCount = payload.row_count;

  let defaultCompleteness: ChartDataset["completeness"];
  if (typeof rowCount === "number" && Number.isInteger(rowCount) && rowCount > returnedRows) {
    defaultCompleteness = {
      status: "partial",
      returnedRows,
      totalRows: rowCount,
      reason: "limit",
    };
  } else if (truncatedFlag) {
    defaultCompleteness = {
      status: "partial",
      returnedRows,
      reason: "limit",
    };
  } else if (
    typeof rowCount === "number" &&
    Number.isInteger(rowCount) &&
    rowCount < returnedRows
  ) {
    defaultCompleteness = {
      status: "partial",
      returnedRows,
      totalRows: rowCount,
      reason: "upstream",
    };
  } else {
    defaultCompleteness = {
      status: "complete",
      returnedRows,
      totalRows: returnedRows,
    };
  }

  const normalizedRows = buildRowsFromColumns(fields, columnValues, returnedRows);
  return assembleAndValidate({
    fields,
    rows: normalizedRows,
    defaultGrain: hasAggregation ? "aggregated" : "unknown",
    defaultCompleteness,
    primaryKey,
    adapterWarnings,
    options,
  });
}
