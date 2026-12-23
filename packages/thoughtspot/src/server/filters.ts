import { isCalendarDate, LIMITS } from "@chartpatch/core";
import type { AllowedFilter, ApplicationFilter, EndpointCategory } from "../types.js";
import { ThoughtSpotError } from "./errors.js";

export const MAX_FILTERS = 10;
const DEFAULT_MAX_VALUES = 100;

/**
 * Compile allowlisted application filters to the documented `runtime_filter` object
 * (`col1`/`op1`/`val1`, `col2`/…; docs/research/thoughtspot-api-notes.md §1).
 *
 * - `in` → `IN` with the values as an array; `between` → `BW_INC` with `[min, max]`.
 * - Column names come only from the server-side allowlist, never from the caller.
 * - Values travel as JSON values; nothing is concatenated into a search expression.
 * - Date values are calendar dates sent as epoch seconds at 00:00 UTC. The runtime-filter
 *   date value format is unverified against a tenant.
 */
export function compileRuntimeFilter(
  filters: readonly ApplicationFilter[] | undefined,
  allowed: readonly AllowedFilter[] | undefined,
  endpoint: EndpointCategory,
): Record<string, string | number | (string | number)[]> | undefined {
  if (!filters || filters.length === 0) return undefined;
  if (filters.length > MAX_FILTERS) {
    throw invalid(endpoint, `At most ${MAX_FILTERS} filters are allowed.`);
  }
  const out: Record<string, string | number | (string | number)[]> = {};
  filters.forEach((filter, i) => {
    const rule = allowed?.find((a) => a.fieldId === filter?.fieldId);
    if (!rule) throw invalid(endpoint, "This field cannot be filtered.");
    if (!rule.ops.includes(filter.op)) {
      throw invalid(endpoint, `Field "${rule.fieldId}" does not allow this filter operator.`);
    }
    if (!Array.isArray(filter.values)) throw invalid(endpoint, "Filter values must be a list.");
    const max = Math.min(rule.maxValues ?? DEFAULT_MAX_VALUES, DEFAULT_MAX_VALUES);
    const values = filter.values.map((v) => checkValue(v, rule, endpoint));
    if (filter.op === "in" && (values.length < 1 || values.length > max)) {
      throw invalid(endpoint, `Field "${rule.fieldId}" takes between 1 and ${max} values.`);
    }
    if (filter.op === "between") {
      const [min, maxValue] = values;
      if (values.length !== 2 || min === undefined || maxValue === undefined || min > maxValue) {
        throw invalid(
          endpoint,
          `A range on "${rule.fieldId}" needs a start no later than its end.`,
        );
      }
    }
    const n = i + 1;
    out[`col${n}`] = rule.column;
    out[`op${n}`] = filter.op === "in" ? "IN" : "BW_INC";
    out[`val${n}`] = values;
  });
  return out;
}

function checkValue(
  value: unknown,
  rule: AllowedFilter,
  endpoint: EndpointCategory,
): string | number {
  switch (rule.valueType) {
    case "number":
      if (typeof value === "number" && Number.isFinite(value)) return value;
      break;
    case "string":
      if (
        typeof value === "string" &&
        value.length <= LIMITS.textMaxLength &&
        !hasControlCharacter(value)
      ) {
        return value;
      }
      break;
    case "date":
      if (typeof value === "string" && isCalendarDate(value)) {
        return Date.parse(`${value}T00:00:00Z`) / 1000;
      }
      break;
  }
  throw invalid(endpoint, `A value for "${rule.fieldId}" is not a valid ${rule.valueType}.`);
}

function invalid(endpoint: EndpointCategory, message: string): ThoughtSpotError {
  return new ThoughtSpotError("DATA_INVALID", { endpoint, reason: "filter-invalid" }, { message });
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
