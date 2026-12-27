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
  findUnsafeKeys,
  inferAndNormalizeColumn,
  inferRole,
  isDeclaredIdName,
  isIsoMidnightDatetime,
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
  CubeAnnotationMember,
  CubeResultSet,
} from "./types.js";

const CUBE_GRANULARITY_SUFFIX = /\.(second|minute|hour|day|week|month|quarter|year)$/;

function mapCubeAggType(aggType: unknown): Field["aggregation"] | undefined {
  if (typeof aggType !== "string" || !aggType) return undefined;
  switch (aggType.toLowerCase()) {
    case "sum":
      return "sum";
    case "avg":
      return "avg";
    case "count":
      return "count";
    case "min":
      return "min";
    case "max":
      return "max";
    default:
      // countDistinct, countDistinctApprox, runningTotal, etc. are not additive.
      return "unknown";
  }
}

function mapCubeGranularity(granularity: unknown): TimeGrain | undefined {
  if (typeof granularity !== "string" || !granularity) return undefined;
  const normalized = granularity.toLowerCase() as TimeGrain;
  return TIME_GRAINS.has(normalized) ? normalized : undefined;
}

const CUBE_MEMBER_STRING_KEYS = [
  "title",
  "shortTitle",
  "type",
  "format",
  "aggType",
  "currency",
] as const;

function parseCubeAnnotationSection(
  section: unknown,
  sectionName: "measures" | "dimensions" | "timeDimensions",
  issues: Issue[],
): Map<string, CubeAnnotationMember> {
  if (section === undefined) return new Map();
  if (!isPlainObject(section)) {
    issues.push(
      issue("invalid-metadata", `Cube \`annotation.${sectionName}\` must be a plain object.`, {
        path: ["annotation", sectionName],
      }),
    );
    return new Map();
  }
  const unsafe = findUnsafeKeys(section);
  if (unsafe.length > 0) {
    for (const k of unsafe) {
      issues.push(
        issue("unsafe-key", `Cube ${sectionName} annotation key "${k}" is reserved.`, {
          path: ["annotation", sectionName, k],
        }),
      );
    }
    return new Map();
  }
  const map = new Map<string, CubeAnnotationMember>();
  for (const [key, rawMember] of Object.entries(section)) {
    if (!isPlainObject(rawMember)) {
      issues.push(
        issue(
          "invalid-metadata",
          `Cube \`annotation.${sectionName}["${key}"]\` must be a plain object.`,
          { path: ["annotation", sectionName, key] },
        ),
      );
      continue;
    }
    for (const prop of CUBE_MEMBER_STRING_KEYS) {
      const val = rawMember[prop];
      if (val !== undefined && typeof val !== "string") {
        issues.push(
          issue(
            "invalid-metadata",
            `Cube \`annotation.${sectionName}["${key}"].${prop}\` must be a string.`,
            { path: ["annotation", sectionName, key, prop] },
          ),
        );
      }
    }
    map.set(key, rawMember as CubeAnnotationMember);
  }
  return map;
}

/**
 * Normalize a Cube / Cube.dev semantic layer result set into a validated `ChartDataset`.
 */
export function fromCubeResponse(
  resultSet: CubeResultSet,
  options: AdapterOptions = {},
): AdapterResult {
  if (!isPlainObject(resultSet) || !Array.isArray(resultSet.data)) {
    return fail([
      issue("invalid-input", "Cube resultSet must be an object with a `data` array.", {
        path: ["data"],
      }),
    ]);
  }
  const data = resultSet.data;
  if (data.length > LIMITS.rows) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${data.length} rows; the limit is ${LIMITS.rows}.`,
        {
          path: ["data"],
        },
      ),
    ]);
  }

  const optsResult = validateAdapterOptions(options);
  if (!optsResult.ok) return fail(optsResult.issues);
  const overrides = optsResult.overrides;

  // Validate external Cube metadata strictly so malformed fields never throw TypeError.
  const metadataIssues: Issue[] = [];
  if (resultSet.annotation !== undefined && !isPlainObject(resultSet.annotation)) {
    metadataIssues.push(
      issue("invalid-metadata", "Cube `annotation` must be a plain object.", {
        path: ["annotation"],
      }),
    );
  }
  const annotationObj = isPlainObject(resultSet.annotation) ? resultSet.annotation : undefined;
  const measuresMap = parseCubeAnnotationSection(
    annotationObj?.measures,
    "measures",
    metadataIssues,
  );
  const dimensionsMap = parseCubeAnnotationSection(
    annotationObj?.dimensions,
    "dimensions",
    metadataIssues,
  );
  const timeDimsMap = parseCubeAnnotationSection(
    annotationObj?.timeDimensions,
    "timeDimensions",
    metadataIssues,
  );

  if (resultSet.query !== undefined && !isPlainObject(resultSet.query)) {
    metadataIssues.push(
      issue("invalid-metadata", "Cube `query` must be a plain object.", { path: ["query"] }),
    );
  }
  const queryObj = isPlainObject(resultSet.query)
    ? (resultSet.query as Record<string, unknown>)
    : undefined;
  if (queryObj) {
    if (queryObj.timezone !== undefined && typeof queryObj.timezone !== "string") {
      metadataIssues.push(
        issue("invalid-metadata", "Cube `query.timezone` must be a string.", {
          path: ["query", "timezone"],
        }),
      );
    }
    if (
      queryObj.limit !== undefined &&
      (typeof queryObj.limit !== "number" ||
        !Number.isInteger(queryObj.limit) ||
        queryObj.limit < 0)
    ) {
      metadataIssues.push(
        issue("invalid-metadata", "Cube `query.limit` must be a nonnegative integer.", {
          path: ["query", "limit"],
        }),
      );
    }
    if (
      queryObj.offset !== undefined &&
      (typeof queryObj.offset !== "number" ||
        !Number.isInteger(queryObj.offset) ||
        queryObj.offset < 0)
    ) {
      metadataIssues.push(
        issue("invalid-metadata", "Cube `query.offset` must be a nonnegative integer.", {
          path: ["query", "offset"],
        }),
      );
    }
    if (queryObj.timeDimensions !== undefined) {
      if (!Array.isArray(queryObj.timeDimensions)) {
        metadataIssues.push(
          issue("invalid-metadata", "Cube `query.timeDimensions` must be an array.", {
            path: ["query", "timeDimensions"],
          }),
        );
      } else {
        for (let i = 0; i < queryObj.timeDimensions.length; i++) {
          const td = queryObj.timeDimensions[i];
          if (!isPlainObject(td) || typeof td.dimension !== "string") {
            metadataIssues.push(
              issue(
                "invalid-metadata",
                `Cube \`query.timeDimensions[${i}]\` must be an object with a string \`dimension\`.`,
                { path: ["query", "timeDimensions", i] },
              ),
            );
            continue;
          }
          if (td.granularity !== undefined && typeof td.granularity !== "string") {
            metadataIssues.push(
              issue(
                "invalid-metadata",
                `Cube \`query.timeDimensions[${i}].granularity\` must be a string.`,
                { path: ["query", "timeDimensions", i, "granularity"] },
              ),
            );
          }
        }
      }
    }
  }
  if (
    resultSet.total !== undefined &&
    (typeof resultSet.total !== "number" ||
      !Number.isInteger(resultSet.total) ||
      resultSet.total < 0)
  ) {
    metadataIssues.push(
      issue("invalid-metadata", "Cube `total` must be a nonnegative integer.", {
        path: ["total"],
      }),
    );
  }
  if (metadataIssues.length > 0) return fail(metadataIssues);

  // Map query timeDimensions for granularity lookup.
  const queryGranularity = new Map<string, string>();
  for (const td of resultSet.query?.timeDimensions ?? []) {
    if (!td || typeof td.dimension !== "string") continue;
    if (typeof td.granularity === "string" && td.granularity) {
      queryGranularity.set(td.dimension, td.granularity);
      queryGranularity.set(`${td.dimension}.${td.granularity}`, td.granularity);
    }
  }

  // Validate rows & discover member keys in first-seen order.
  const memberOrder: string[] = [];
  const seenMembers = new Set<string>();
  const rowIssues: Issue[] = [];

  for (let r = 0; r < data.length; r++) {
    const row = data[r];
    if (!isPlainObject(row)) {
      rowIssues.push(
        issue("invalid-input", `Cube data row ${r} must be a plain object.`, { path: ["data", r] }),
      );
      if (rowIssues.length >= 20) break;
      continue;
    }
    const unsafe = findUnsafeKeys(row);
    if (unsafe.length > 0) {
      for (const k of unsafe) {
        rowIssues.push(
          issue("unsafe-key", `Cube data row ${r} contains reserved key "${k}".`, {
            path: ["data", r, k],
          }),
        );
      }
      if (rowIssues.length >= 20) break;
      continue;
    }
    for (const key of Object.keys(row)) {
      if (isUnsafeName(key)) {
        rowIssues.push(
          issue("unsafe-key", `Cube data row ${r} contains reserved key "${key}".`, {
            path: ["data", r, key],
          }),
        );
        if (rowIssues.length >= 20) break;
        continue;
      }
      if (!seenMembers.has(key)) {
        seenMembers.add(key);
        memberOrder.push(key);
      }
    }
  }

  if (rowIssues.length > 0) return fail(rowIssues);

  // If `data` is empty, derive columns from annotations (or `options.fields`).
  if (memberOrder.length === 0) {
    for (const map of [timeDimsMap, dimensionsMap, measuresMap]) {
      for (const key of map.keys()) {
        if (!seenMembers.has(key)) {
          seenMembers.add(key);
          memberOrder.push(key);
        }
      }
    }
    if (memberOrder.length === 0 && overrides.size > 0) {
      for (const key of overrides.keys()) {
        memberOrder.push(key);
      }
    }
  }

  if (memberOrder.length === 0) {
    return fail([
      issue(
        "empty-schema",
        "Cannot infer fields from an empty Cube response without annotations or `options.fields`.",
        { path: ["fields"] },
      ),
    ]);
  }

  if (memberOrder.length > LIMITS.fields) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${memberOrder.length} fields; the limit is ${LIMITS.fields}.`,
        { path: ["fields"] },
      ),
    ]);
  }

  const lookupMember = (key: string) => {
    const m = measuresMap.get(key);
    if (m) return { kind: "measure" as const, meta: m };
    const t = timeDimsMap.get(key);
    if (t) return { kind: "timeDimension" as const, meta: t };
    const d = dimensionsMap.get(key);
    if (d) return { kind: "dimension" as const, meta: d };
    const stripped = key.replace(CUBE_GRANULARITY_SUFFIX, "");
    if (stripped !== key) {
      const tdBase = timeDimsMap.get(stripped) ?? dimensionsMap.get(stripped);
      if (tdBase) return { kind: "timeDimension" as const, meta: tdBase };
    }
    if (queryGranularity.has(key)) return { kind: "timeDimension" as const, meta: undefined };
    return { kind: "unknown" as const, meta: undefined };
  };

  const descriptors = memberOrder.map((rawName) => {
    const { meta } = lookupMember(rawName);
    return {
      rawName,
      defaultLabel: meta?.title ?? meta?.shortTitle ?? rawName,
    };
  });

  // Replace dots and whitespace with underscores for clean Chartpatch field ids.
  const allocated = allocateColumns(descriptors, /[.\s]+/g);
  const { resolved: primaryKey, keyIds } = resolvePrimaryKey(options.primaryKey, allocated);

  const queryTimeZone =
    typeof resultSet.query?.timezone === "string" && isValidIanaTimeZone(resultSet.query.timezone)
      ? resultSet.query.timezone
      : undefined;

  const fields: Field[] = [];
  const columnValues: Scalar[][] = [];
  const adapterWarnings: DataWarning[] = [];
  const normIssues: Issue[] = [];
  let hasAggregatedMeasure = false;

  for (const col of allocated) {
    const override = resolveFieldOverride(overrides, col);
    const { kind, meta } = lookupMember(col.rawName);
    const rawValues: unknown[] = new Array(data.length);
    for (let r = 0; r < data.length; r++) {
      const row = data[r]!;
      rawValues[r] = Object.hasOwn(row, col.rawName) ? row[col.rawName] : undefined;
    }

    const suffixMatch = CUBE_GRANULARITY_SUFFIX.exec(col.rawName);
    const rawGranularity = queryGranularity.get(col.rawName) ?? suffixMatch?.[1];
    const timeGrain = mapCubeGranularity(rawGranularity);

    // Determine Cube-declared type.
    let declaredType: FieldType | undefined = override?.type;
    let coerceMidnightIsoToDate = false;
    if (declaredType === undefined) {
      const cubeType = meta?.type?.toLowerCase();
      if (kind === "timeDimension" || cubeType === "time") {
        const nonNull = rawValues.filter((v) => v !== null && v !== undefined);
        const allCalendarDates =
          nonNull.length > 0 && nonNull.every((v) => typeof v === "string" && isCalendarDate(v));
        const allCalendarOrMidnight = nonNull.every(
          (v) => typeof v === "string" && (isCalendarDate(v) || isIsoMidnightDatetime(v)),
        );
        if (allCalendarDates || (timeGrain !== undefined && allCalendarOrMidnight)) {
          declaredType = "date";
          coerceMidnightIsoToDate = true;
        } else {
          declaredType = "datetime";
        }
      } else if (
        cubeType === "number" ||
        cubeType === "percent" ||
        cubeType === "currency" ||
        kind === "measure"
      ) {
        declaredType = "number";
      } else if (cubeType === "boolean") {
        declaredType = "boolean";
      } else if (cubeType === "string") {
        declaredType = "string";
      }
    }

    const effectiveTimeZone = override?.timeZone ?? queryTimeZone;
    const isId = keyIds.has(col.id) || (kind !== "measure" && isDeclaredIdName(col.rawName));

    const norm = inferAndNormalizeColumn({
      id: col.id,
      values: rawValues,
      declaredType,
      strictType: override?.type !== undefined,
      preferNumberForSmallDecimals: true,
      isIdColumn: isId,
      timeZone: effectiveTimeZone,
      coerceMidnightIsoToDate,
    });

    if (!norm.ok) {
      normIssues.push(...norm.issues);
      continue;
    }

    adapterWarnings.push(...norm.warnings);

    let upstreamRole: SemanticRole | undefined;
    if (kind === "measure") {
      upstreamRole = "measure";
      hasAggregatedMeasure = true;
    } else if (kind === "dimension" || kind === "timeDimension") {
      upstreamRole = "dimension";
    }

    const role = inferRole({
      type: norm.type,
      isId,
      upstreamRole,
      override,
    });

    let aggregation = kind === "measure" ? mapCubeAggType(meta?.aggType) : undefined;
    if (aggregation && aggregation !== "none") hasAggregatedMeasure = true;

    // Currency / percent formats: never guess ISO currency or percentScale,
    // and never treat a percent measure as additive even when Cube reports aggType: "sum".
    let unit: Field["unit"];
    let currency: string | undefined;
    const cubeType = typeof meta?.type === "string" ? meta.type.toLowerCase() : undefined;
    const format = typeof meta?.format === "string" ? meta.format.toLowerCase() : undefined;
    const numeric = norm.type === "number" || norm.type === "decimal";
    const isPercent = format === "percent" || cubeType === "percent";
    const isCurrency =
      format === "currency" || cubeType === "currency" || isValidIsoCurrency(meta?.currency);

    if (numeric && isPercent && isCurrency) {
      if (override?.percentScale !== undefined) {
        unit = "percent";
        if (aggregation === undefined || aggregation === "sum" || aggregation === "count") {
          aggregation = "none";
        }
      } else if (override?.unit === "currency" || override?.currency !== undefined) {
        const explicitCurrency = override?.currency ?? meta?.currency;
        if (isValidIsoCurrency(explicitCurrency)) {
          unit = "currency";
          currency = explicitCurrency;
        }
      } else if (override?.unit === undefined) {
        if (aggregation === undefined || aggregation === "sum" || aggregation === "count") {
          aggregation = "unknown";
        }
        adapterWarnings.push({
          code: "conflicting-field-metadata",
          message: `Cube marked "${col.label}" as both percent and currency; kept non-additive (aggregation: "unknown"). Set options.fields["${col.id}"] explicitly to resolve.`,
          fieldId: col.id,
        });
      }
    } else if (numeric && isPercent) {
      if (override?.percentScale !== undefined) {
        unit = "percent";
        if (aggregation === undefined || aggregation === "sum" || aggregation === "count") {
          aggregation = "none";
        }
      } else if (override?.unit === undefined) {
        if (aggregation === undefined || aggregation === "sum" || aggregation === "count") {
          aggregation = "unknown";
        }
        adapterWarnings.push({
          code: "unresolved-percent-scale",
          message: `Cube marked "${col.label}" as percent without a scale; marked non-additive (aggregation: "unknown"). Set options.fields["${col.id}"].percentScale ("fraction" or "whole") to format as percent.`,
          fieldId: col.id,
        });
      }
    } else if (numeric && isCurrency) {
      const explicitCurrency = override?.currency ?? meta?.currency;
      if (isValidIsoCurrency(explicitCurrency)) {
        unit = "currency";
        currency = explicitCurrency;
      } else if (override?.unit === undefined && override?.currency === undefined) {
        adapterWarnings.push({
          code: "currency-code-missing",
          message: `Cube marked "${col.label}" as currency without an ISO 4217 currency code; set options.fields["${col.id}"].currency to format as currency.`,
          fieldId: col.id,
        });
      }
    } else if (
      numeric &&
      aggregation === "count" &&
      override?.unit === undefined &&
      override?.currency === undefined &&
      override?.percentScale === undefined
    ) {
      unit = "count";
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

  // Detect completeness from `total`, `query.offset`, and `query.limit`.
  // Offset pagination is always partial; without `total`, completeness is proven only by
  // `offset` being 0/omitted AND an explicit `limit` with `returnedRows < limit`.
  const returnedRows = data.length;
  const total = resultSet.total;
  const limit = resultSet.query?.limit;
  const offset = resultSet.query?.offset;
  let defaultCompleteness: ChartDataset["completeness"];

  if (typeof total === "number" && total < returnedRows) {
    // Pass inconsistent totalRows through so validateDataset reports the contract violation.
    defaultCompleteness = {
      status: "partial",
      returnedRows,
      totalRows: total,
      reason: "upstream",
    };
  } else if (typeof offset === "number" && offset > 0) {
    defaultCompleteness = {
      status: "partial",
      returnedRows,
      ...(typeof total === "number" ? { totalRows: total } : {}),
      reason: "pagination",
    };
  } else if (typeof total === "number") {
    defaultCompleteness =
      total > returnedRows
        ? { status: "partial", returnedRows, totalRows: total, reason: "limit" }
        : { status: "complete", returnedRows, totalRows: total };
  } else if (typeof limit === "number") {
    defaultCompleteness =
      returnedRows >= limit
        ? { status: "partial", returnedRows, reason: "limit" }
        : { status: "complete", returnedRows, totalRows: returnedRows };
  } else {
    defaultCompleteness = {
      status: "unknown",
      returnedRows,
    };
  }

  const normalizedRows = buildRowsFromColumns(fields, columnValues, returnedRows);
  return assembleAndValidate({
    fields,
    rows: normalizedRows,
    defaultGrain: hasAggregatedMeasure ? "aggregated" : "unknown",
    defaultCompleteness,
    primaryKey,
    adapterWarnings,
    options,
  });
}
