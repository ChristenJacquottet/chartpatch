import type { Issue, Result } from "../errors.js";
import { ChartpatchError, issue } from "../errors.js";
import { LIMITS, UNSAFE_KEYS } from "../limits.js";
import { type ChartDataset, ChartDatasetSchema, type ChartRow } from "../schemas/dataset.js";
import { checkValue } from "./values.js";
import { fromZodError } from "./zod-issues.js";

const MAX_ROW_ISSUES = 20;

/**
 * Validate an untrusted dataset. On success returns a safely reconstructed copy whose rows
 * contain exactly the declared fields, in field order. Never mutates the input.
 */
export function validateDataset(input: unknown): Result<ChartDataset> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return fail([issue("not-an-object", "A dataset must be a JSON object.")]);
  }
  const version = (input as { schemaVersion?: unknown }).schemaVersion;
  if (version !== undefined && version !== "1") {
    return fail([
      issue(
        "unsupported-version",
        `Dataset schemaVersion ${JSON.stringify(version)} is not supported; expected "1".`,
        { path: ["schemaVersion"] },
      ),
    ]);
  }
  const rawRows = (input as { rows?: unknown }).rows;
  if (Array.isArray(rawRows) && rawRows.length > LIMITS.rows) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${rawRows.length} rows; the limit is ${LIMITS.rows}.`,
        { path: ["rows"] },
      ),
    ]);
  }

  const parsed = ChartDatasetSchema.safeParse(input);
  if (!parsed.success) return fail(fromZodError(parsed.error));
  const data = parsed.data;
  const issues: Issue[] = [];

  const ids = new Set<string>();
  data.fields.forEach((field, i) => {
    if (ids.has(field.id)) {
      issues.push(
        issue("duplicate-field-id", `Field id "${field.id}" is used more than once.`, {
          path: ["fields", i, "id"],
        }),
      );
    }
    ids.add(field.id);
  });

  data.primaryKey?.forEach((key, i) => {
    if (!ids.has(key)) {
      issues.push(
        issue("unknown-field", `Primary key "${key}" is not a field.`, {
          path: ["primaryKey", i],
        }),
      );
    }
  });

  if (data.completeness.returnedRows !== data.rows.length) {
    issues.push(
      issue(
        "row-count-mismatch",
        `completeness.returnedRows is ${data.completeness.returnedRows} but ${data.rows.length} rows were supplied.`,
        { path: ["completeness", "returnedRows"] },
      ),
    );
  }

  const rows: ChartRow[] = [];
  let rowIssues = 0;
  // Read rows from the original input: zod's record parsing may drop unsafe own keys.
  const sourceRows = (input as { rows: unknown[] }).rows;
  for (let r = 0; r < data.rows.length && rowIssues < MAX_ROW_ISSUES; r++) {
    const row = sourceRows[r] as Record<string, unknown>;
    for (const key of Object.keys(row)) {
      if (UNSAFE_KEYS.has(key) || !ids.has(key)) {
        issues.push(
          issue("unknown-row-key", `Row ${r} has key "${key}", which is not a declared field.`, {
            path: ["rows", r, key],
          }),
        );
        rowIssues++;
      }
    }
    const safe: [string, ChartRow[string]][] = [];
    for (const field of data.fields) {
      const has = Object.hasOwn(row, field.id);
      const value = has ? (row[field.id] as ChartRow[string]) : undefined;
      const problem = checkValue(field, value);
      if (problem) {
        issues.push(
          issue("invalid-value", `Row ${r}, field "${field.id}" ${problem}.`, {
            path: ["rows", r, field.id],
            fieldId: field.id,
          }),
        );
        rowIssues++;
      } else {
        safe.push([field.id, value as ChartRow[string]]);
      }
    }
    rows.push(Object.fromEntries(safe));
  }

  if (issues.length > 0) return fail(issues);
  return { ok: true, value: { ...data, rows }, warnings: [] };
}

function fail(issues: Issue[]): Result<never> {
  return { ok: false, issues, warnings: [] };
}

/** Validate or throw a `DATA_INVALID` ChartpatchError carrying the structured issues. */
export function parseDataset(input: unknown): ChartDataset {
  const result = validateDataset(input);
  if (!result.ok) {
    const tooLarge = result.issues.some((i) => i.code === "result-too-large");
    throw new ChartpatchError(tooLarge ? "RESULT_TOO_LARGE" : "DATA_INVALID", {
      issues: result.issues,
    });
  }
  return result.value;
}
