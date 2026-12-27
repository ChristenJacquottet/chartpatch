import type { Issue } from "../errors.js";
import { issue } from "../errors.js";
import { LIMITS } from "../limits.js";
import type { DataWarning, Field, Scalar } from "../schemas/dataset.js";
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
  isPlainObject,
  isUnsafeName,
  resolveFieldOverride,
  resolvePrimaryKey,
  validateAdapterOptions,
} from "./shared.js";
import type { AdapterOptions, AdapterResult } from "./types.js";

/**
 * Normalize an array of plain row objects (Postgres `pg`, Drizzle, Prisma, DuckDB, SQLite,
 * Supabase, REST JSON) into a validated `ChartDataset`.
 */
export function fromRows(
  rows: readonly Record<string, unknown>[],
  options: AdapterOptions = {},
): AdapterResult {
  if (!Array.isArray(rows)) {
    return fail([issue("invalid-input", "Rows must be an array of objects.", { path: ["rows"] })]);
  }
  if (rows.length > LIMITS.rows) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${rows.length} rows; the limit is ${LIMITS.rows}.`,
        {
          path: ["rows"],
        },
      ),
    ]);
  }

  const optsResult = validateAdapterOptions(options);
  if (!optsResult.ok) return fail(optsResult.issues);
  const overrides = optsResult.overrides;

  // Validate every row object and collect own enumerable keys in first-seen order.
  const keyOrder: string[] = [];
  const seenKeys = new Set<string>();
  const rowIssues: Issue[] = [];

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!isPlainObject(row)) {
      rowIssues.push(
        issue("invalid-input", `Row ${r} must be a plain object.`, { path: ["rows", r] }),
      );
      if (rowIssues.length >= 20) break;
      continue;
    }
    const unsafe = findUnsafeKeys(row);
    if (unsafe.length > 0) {
      for (const key of unsafe) {
        rowIssues.push(
          issue("unsafe-key", `Row ${r} contains reserved key "${key}".`, {
            path: ["rows", r, key],
          }),
        );
      }
      if (rowIssues.length >= 20) break;
      continue;
    }
    for (const key of Object.keys(row)) {
      if (isUnsafeName(key)) {
        rowIssues.push(
          issue("unsafe-key", `Row ${r} contains reserved key "${key}".`, {
            path: ["rows", r, key],
          }),
        );
        if (rowIssues.length >= 20) break;
        continue;
      }
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        keyOrder.push(key);
      }
    }
  }

  if (rowIssues.length > 0) return fail(rowIssues);

  // Empty row arrays are valid when `options.fields` declares the schema.
  if (keyOrder.length === 0) {
    if (rows.length === 0 && overrides.size > 0) {
      for (const key of overrides.keys()) {
        if (isUnsafeName(key)) {
          return fail([
            issue("unsafe-key", `Field override key "${key}" is reserved and cannot be used.`, {
              path: ["fields", key],
            }),
          ]);
        }
        keyOrder.push(key);
      }
    } else {
      return fail([
        issue(
          "empty-schema",
          rows.length === 0
            ? "Cannot infer fields from an empty row array without `options.fields`."
            : "Rows contain no columns to infer fields from.",
          { path: ["fields"] },
        ),
      ]);
    }
  }

  if (keyOrder.length > LIMITS.fields) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${keyOrder.length} fields; the limit is ${LIMITS.fields}.`,
        { path: ["fields"] },
      ),
    ]);
  }

  const allocated = allocateColumns(keyOrder.map((rawName) => ({ rawName })));
  const { resolved: primaryKey, keyIds } = resolvePrimaryKey(options.primaryKey, allocated);

  const fields: Field[] = [];
  const columnValues: Scalar[][] = [];
  const adapterWarnings: DataWarning[] = [];
  const normIssues: Issue[] = [];

  for (const col of allocated) {
    const override = resolveFieldOverride(overrides, col);
    const isId = keyIds.has(col.id) || isDeclaredIdName(col.rawName);

    const rawValues: unknown[] = new Array(rows.length);
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]!;
      rawValues[r] = Object.hasOwn(row, col.rawName) ? row[col.rawName] : undefined;
    }

    const declaredType =
      override?.type ??
      (rows.length === 0 &&
      (override?.unit !== undefined ||
        override?.currency !== undefined ||
        override?.percentScale !== undefined)
        ? "number"
        : undefined);

    const norm = inferAndNormalizeColumn({
      id: col.id,
      values: rawValues,
      declaredType,
      strictType: override?.type !== undefined,
      preferNumberForSmallDecimals: false,
      isIdColumn: isId,
      timeZone: override?.timeZone,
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
        originalColumnId: col.id !== col.rawName ? col.rawName : undefined,
        override,
      }),
    );
    columnValues.push(norm.values);
  }

  if (normIssues.length > 0) return fail(normIssues);

  const normalizedRows = buildRowsFromColumns(fields, columnValues, rows.length);
  return assembleAndValidate({
    fields,
    rows: normalizedRows,
    defaultGrain: "unknown",
    defaultCompleteness: {
      status: "complete",
      returnedRows: rows.length,
      totalRows: rows.length,
    },
    primaryKey,
    adapterWarnings,
    options,
  });
}
