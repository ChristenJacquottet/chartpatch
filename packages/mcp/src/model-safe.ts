import {
  type ChartToolError,
  type ChartToolResult,
  MAX_ERROR_ISSUES,
  sanitizeModelIssueCode,
  sanitizeModelWarningCode,
  type ToolIssue,
} from "@chartpatch/agent";
import {
  type ChartDataset,
  type ChartSpec,
  type ChartSuggestion,
  errorShape,
  type Issue,
  LINT_CODES,
  validateChart,
} from "@chartpatch/core";
import type {
  ChartProposePayload,
  ModelSafeChartSpec,
  ModelSafeDatasetSummary,
  ModelSafeDatasetWarning,
  ModelSafeFieldSummary,
  ModelSafeIssue,
  ModelSafePresentation,
  ModelSafeSuggestion,
  ModelSafeToolError,
} from "./types.js";

/** Allowlisted schema path segments; dynamic map keys (e.g. presentation.series keys) are stripped. */
const ALLOWED_PATH_SEGMENTS = new Set<string>([
  "schemaVersion",
  "id",
  "datasetId",
  "type",
  "title",
  "description",
  "presentation",
  "palette",
  "variant",
  "legend",
  "height",
  "showGrid",
  "showLabels",
  "sort",
  "by",
  "direction",
  "series",
  "category",
  "measures",
  "orientation",
  "stacking",
  "x",
  "y",
  "value",
  "color",
  "label",
  "trend",
  "columns",
  "barMeasures",
  "lineMeasures",
  "dualAxis",
  "barAxisLabel",
  "lineAxisLabel",
  "connectNulls",
  "stage",
  "showConversion",
  "roleField",
  "scale",
  "fields",
  "rows",
  "grain",
  "primaryKey",
  "completeness",
  "status",
  "returnedRows",
  "totalRows",
  "reason",
  "source",
  "warnings",
  "resultId",
  "edit",
  "op",
  "spec",
  "preferredType",
  "maxSuggestions",
  "unit",
  "currency",
  "percentScale",
  "timeZone",
  "timeGrain",
  "aggregation",
  "nullable",
  "role",
]);

/**
 * Fixed, model-safe templates for every known core/agent/zod issue and lint code.
 * Never interpolates field labels, dataset warning messages, spec titles, or cell values.
 */
const FIXED_ISSUE_MESSAGES: Readonly<Record<string, string>> = {
  // Core schema / validation issues
  "not-an-object": "Expected a JSON object.",
  "unsupported-version": 'Unsupported schemaVersion; expected "1".',
  "unknown-key": "An unrecognized property was provided.",
  schema: "A property failed schema validation.",
  "dataset-mismatch": "The spec datasetId does not match the resolved dataset.",
  "unsupported-variant": "The requested presentation variant is not supported for this chart type.",
  "unknown-field": "Referenced field does not exist in the dataset.",
  "incompatible-field":
    "Referenced field has an incompatible type or semantic role for this channel.",
  "decimal-precision":
    "Referenced decimal field exceeds safe numeric precision; use a table instead.",
  "duplicate-keys":
    "Duplicate category or key rows were detected; aggregate upstream or use a table.",
  "too-many-series": "Too many distinct series for this chart type; choose a narrower mapping.",
  "series-needs-one-measure": "Using `series` requires exactly one measure.",
  "stack-mixed-units": "Stacked measures must share one unit.",
  "stack-not-additive": "Stacked measures must be additive.",
  "stack-negative": "Stacking requires nonnegative values.",
  "too-many-points": "Plotted point count exceeds the chart limit.",
  "donut-incomplete": "A donut chart requires a complete result.",
  "donut-not-additive": "A donut chart requires an additive measure.",
  "donut-null-value": "A donut chart cannot include missing values.",
  "donut-negative": "A donut chart cannot show negative values.",
  "donut-zero-total": "A donut chart requires a positive total.",
  "donut-too-many-slices": "Too many slices for a donut chart; use bars instead.",
  "kpi-needs-one-row": "A KPI without a trend requires at most one row.",
  "kpi-trend-not-temporal": "A KPI trend requires a temporal x field.",
  "kpi-trend-value-mismatch": "A KPI trend must use the same field for value and trend.value.",
  "combo-duplicate-measure": "A measure cannot appear more than once in a combo chart.",
  "combo-bar-mixed-units": "Bar measures in a combo chart must share one unit.",
  "combo-line-mixed-units": "Line measures in a combo chart must share one unit.",
  "combo-dual-axis-unlabeled":
    "A dual-axis combo chart requires both barAxisLabel and lineAxisLabel.",
  "combo-dual-axis-same-unit":
    "Dual axes are not allowed when bar and line measures share one unit.",
  "combo-dual-axis-required":
    "Bar and line measures use different units; set dualAxis: true with axis labels or split charts.",
  "funnel-not-additive": "A funnel chart requires an additive measure.",
  "funnel-incomplete": "A funnel chart requires a complete result.",
  "funnel-null-value": "A funnel chart cannot include missing stage values.",
  "funnel-negative": "A funnel chart cannot show negative values.",
  "funnel-too-few-stages": "A funnel chart requires at least 2 stages.",
  "funnel-too-many-stages": "Too many stages for a funnel chart; use bars instead.",
  "funnel-zero-start": "The first funnel stage must be greater than zero.",
  "waterfall-invalid-role-field": "A waterfall roleField must be a string dimension.",
  "waterfall-not-additive": "A waterfall chart requires an additive measure.",
  "waterfall-too-many-steps": "Too many steps for a waterfall chart; use a table instead.",
  "waterfall-null-value": "A waterfall chart cannot include missing step values.",
  "waterfall-invalid-step-role":
    'Waterfall step roles must be "start", "delta", "subtotal", or "total".',
  "waterfall-start-not-first": 'A waterfall "start" step is only allowed as the first row.',
  "waterfall-total-mismatch": "A waterfall subtotal or total does not match the running sum.",
  "waterfall-role-required":
    "This dataset includes a step-role field; specify roleField to separate totals from deltas.",
  "waterfall-unmarked-total":
    "A category row looks like a total; provide roleField to separate totals from deltas.",
  "scatter-same-axes": "A scatter plot requires two distinct measures for x and y.",
  "heatmap-same-axes": "A heatmap requires two distinct dimensions for x and y.",
  "heatmap-too-many-cells": "Too many cells for a heatmap; aggregate or filter upstream.",
  "data-scope-change":
    "A replacement spec must target the same dataset; changing data requires a new query.",

  // Dataset validation & adapter issues
  "result-too-large": "The dataset exceeds the maximum allowed size.",
  "duplicate-field-id": "Duplicate field id detected in dataset.",
  "row-count-mismatch": "Dataset completeness.returnedRows does not match the row count.",
  "unknown-row-key": "A dataset row contains an undeclared key.",
  "invalid-value": "A dataset value failed type validation.",
  "invalid-input": "Input payload failed structural validation.",
  "empty-schema": "Input dataset contains no columns.",
  "unsafe-key": "Input contains a reserved key.",
  "invalid-metadata": "Input metadata failed validation.",
  "ragged-columns": "Input rows or columns have inconsistent lengths.",
  "non-finite-number": "Input contains a non-finite numeric value.",
  "unsafe-integer": "Input integer exceeds safe numeric precision.",
  "upstream-error": "The upstream data source reported an error.",
  "conflicting-field-metadata": "Upstream field metadata contains conflicting unit semantics.",
  "conflicting-unit-metadata": "Upstream field metadata contains conflicting unit semantics.",

  // Dataset & adapter warnings
  "currency-code-missing": "Currency field is missing an explicit ISO 4217 currency code.",
  "percent-scale-missing": "Percent field is missing an explicit percentScale.",
  "unresolved-percent-scale": "Percent field scale is unresolved and treated as non-additive.",
  "mixed-column-types": "Column mixes value types and was normalized as string.",
  "date-timezone-assumed": "UTC was assumed when converting epoch dates to calendar dates.",
  "mapped-column-missing": "A mapped column was not present in the upstream result.",
  "ambiguous-column-mapping": "A column mapping matched multiple upstream columns.",
  "unparsed-values": "Some upstream values could not be parsed safely.",
  "row-limit": "Result rows were truncated at the row limit.",
  "row-count-inconsistent": "Upstream reported fewer available rows than returned.",
  sampled: "Result contains a sample of rows.",
  "repeated-page": "Upstream pagination repeated a page; result may be incomplete.",
  "pagination-incomplete": "Upstream pagination stopped before all rows were fetched.",
  "upstream-partial": "Upstream returned fewer rows than reported as available.",
  truncated: "Result rows were truncated.",
  partial: "Result is partial and does not include all rows.",
  sampling: "Result is sampled and does not include all rows.",
  "empty-dataset": "No rows were returned.",
  DATA_WARNING: "Data warning.",

  // Warnings & design lints
  "excluded-null-dimension": "Rows with null dimension values are omitted from the chart.",
  "too-many-categories": "Categories exceed the chart display limit; the table contains all rows.",
  "area-not-additive":
    "Overlapping areas of non-additive measures may mislead; consider a line chart.",
  "donut-zero-slices": "Zero-valued categories are omitted from the donut chart.",
  "lint/line-unordered-x": "The x field is not temporal; consider bars instead.",
  "lint/line-single-point":
    "Only one point is plotted, so there is no trend; consider a KPI card or a bar chart.",
  "lint/dual-unit":
    "Measures use different units on one axis; consider separate charts or a dual-axis combo.",
  "lint/many-series": "Many series may be hard to distinguish; consider fewer series.",
  [LINT_CODES.donutManySlices]: "More than seven slices are hard to compare. Consider a bar chart.",
  "lint/partial-data": "This result is partial or sampled; the chart does not show every row.",
  "lint/unknown-completeness": "The source did not confirm that this result is complete.",
  "lint/sampled-data": "This result is sampled; the chart does not show every row.",
  "lint/unknown-aggregation": "Measure aggregation is unknown; read values with care.",
  "lint/possible-total-row":
    "A category row may represent a total; separate totals before plotting.",
  "lint/funnel-non-monotonic":
    "A later funnel stage exceeds a preceding stage; verify ordering or use bars.",
  "lint/heatmap-diverging-recommended":
    'Measure contains negative and positive values; consider scale: "diverging".',

  // Tool / Zod argument issues
  invalid_arguments: "Invalid tool arguments.",
  invalid_type: "Invalid argument type.",
  invalid_value: "Invalid argument value.",
  invalid_format: "Invalid argument format.",
  unrecognized_keys: "Unrecognized argument key.",
  too_small: "Value is below the minimum allowed.",
  too_big: "Value exceeds the maximum allowed.",
  invalid_union: "Value does not match any supported schema.",
  not_multiple_of: "Value does not match the required step.",
  invalid_key: "Invalid object key.",
  invalid_element: "Invalid collection element.",
  custom: "Value failed validation.",
  VALIDATION_ISSUE: "Validation issue.",
};

function sanitizePath(path: readonly PropertyKey[] | undefined): (string | number)[] | undefined {
  if (!path || path.length === 0) return undefined;
  // Always truncate `rows` paths immediately after the numeric row index so row keys never leak.
  if (path[0] === "rows") {
    const idx = path[1];
    return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? ["rows", idx] : ["rows"];
  }
  if (path[0] === "presentation" && path[1] === "series") {
    return ["presentation", "series"];
  }
  const out: (string | number)[] = [];
  for (const segment of path.slice(0, 20)) {
    if (typeof segment === "number" && Number.isInteger(segment) && segment >= 0) {
      out.push(segment);
      continue;
    }
    if (typeof segment === "string" && ALLOWED_PATH_SEGMENTS.has(segment)) {
      out.push(segment);
      continue;
    }
    // Stop before dynamic user/data keys (e.g. presentation.series.<arbitraryKey> or rows.0.<key>).
    break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeDeclaredFieldId(
  fieldId: string | undefined,
  declaredFieldIds: ReadonlySet<string> | undefined,
): string | undefined {
  if (!fieldId || !declaredFieldIds) return undefined;
  return declaredFieldIds.has(fieldId) ? fieldId : undefined;
}

function fixedMessageForCode(code: string, kind: "error" | "warning"): string {
  return (
    FIXED_ISSUE_MESSAGES[code] ?? (kind === "warning" ? "Chart warning." : "Validation issue.")
  );
}

/**
 * Strict model-safe allowlist for `ChartDataset`:
 * emits ONLY structural field metadata, counts, grain, completeness, and allowlisted warning codes.
 * Strips `field.label`, `originalColumnId`, `warnings[].message`, undeclared `warnings[].fieldId`,
 * `source`, and `rows`.
 */
export function toModelSafeDataset(dataset: ChartDataset): ModelSafeDatasetSummary {
  const declaredFieldIds = new Set(dataset.fields.map((f) => f.id));
  const fields: ModelSafeFieldSummary[] = dataset.fields.map((f) => ({
    id: f.id,
    type: f.type,
    role: f.role,
    nullable: f.nullable,
    ...(f.unit !== undefined ? { unit: f.unit } : {}),
    ...(f.currency !== undefined ? { currency: f.currency } : {}),
    ...(f.percentScale !== undefined ? { percentScale: f.percentScale } : {}),
    ...(f.timeZone !== undefined ? { timeZone: f.timeZone } : {}),
    ...(f.timeGrain !== undefined ? { timeGrain: f.timeGrain } : {}),
    ...(f.aggregation !== undefined ? { aggregation: f.aggregation } : {}),
  }));

  const warnings: ModelSafeDatasetWarning[] = dataset.warnings
    .slice(0, MAX_ERROR_ISSUES)
    .map((w) => {
      const fieldId = sanitizeDeclaredFieldId(w.fieldId, declaredFieldIds);
      return {
        code: sanitizeModelWarningCode(w.code),
        ...(fieldId !== undefined ? { fieldId } : {}),
      };
    });

  return {
    id: dataset.id,
    fields,
    rowCount: dataset.rows.length,
    grain: dataset.grain,
    completeness: {
      status: dataset.completeness.status,
      returnedRows: dataset.completeness.returnedRows,
      ...(dataset.completeness.totalRows !== undefined
        ? { totalRows: dataset.completeness.totalRows }
        : {}),
      ...(dataset.completeness.reason !== undefined ? { reason: dataset.completeness.reason } : {}),
    },
    warnings,
  };
}

function toModelSafePresentation(
  presentation: ChartSpec["presentation"],
): ModelSafePresentation | undefined {
  if (!presentation) return undefined;
  const safe: ModelSafePresentation = {
    ...(presentation.palette !== undefined ? { palette: presentation.palette } : {}),
    ...(presentation.variant !== undefined ? { variant: presentation.variant } : {}),
    ...(presentation.legend !== undefined ? { legend: presentation.legend } : {}),
    ...(presentation.height !== undefined ? { height: presentation.height } : {}),
    ...(presentation.showGrid !== undefined ? { showGrid: presentation.showGrid } : {}),
    ...(presentation.showLabels !== undefined ? { showLabels: presentation.showLabels } : {}),
    ...(presentation.sort !== undefined
      ? { sort: { by: presentation.sort.by, direction: presentation.sort.direction } }
      : {}),
  };
  return Object.keys(safe).length > 0 ? safe : undefined;
}

/**
 * Strict model-safe allowlist for `ChartSpec`:
 * keeps structural encoding fields and enum presentation properties while stripping
 * free-text `title`, `description`, `barAxisLabel`, `lineAxisLabel`, and `presentation.series`.
 */
export function toModelSafeSpec(spec: ChartSpec): ModelSafeChartSpec {
  const presentation = toModelSafePresentation(spec.presentation);
  const head = {
    schemaVersion: spec.schemaVersion,
    id: spec.id,
    datasetId: spec.datasetId,
    ...(presentation ? { presentation } : {}),
  };

  switch (spec.type) {
    case "bar":
      return {
        ...head,
        type: "bar",
        category: spec.category,
        measures: [...spec.measures],
        ...(spec.series !== undefined ? { series: spec.series } : {}),
        orientation: spec.orientation,
        stacking: spec.stacking,
      };
    case "line":
      return {
        ...head,
        type: "line",
        x: spec.x,
        measures: [...spec.measures],
        ...(spec.series !== undefined ? { series: spec.series } : {}),
        ...(spec.connectNulls !== undefined ? { connectNulls: spec.connectNulls } : {}),
      };
    case "area":
      return {
        ...head,
        type: "area",
        x: spec.x,
        measures: [...spec.measures],
        ...(spec.series !== undefined ? { series: spec.series } : {}),
        ...(spec.connectNulls !== undefined ? { connectNulls: spec.connectNulls } : {}),
      };
    case "donut":
      return {
        ...head,
        type: "donut",
        category: spec.category,
        value: spec.value,
      };
    case "scatter":
      return {
        ...head,
        type: "scatter",
        x: spec.x,
        y: spec.y,
        ...(spec.color !== undefined ? { color: spec.color } : {}),
        ...(spec.label !== undefined ? { label: spec.label } : {}),
      };
    case "kpi":
      return {
        ...head,
        type: "kpi",
        value: spec.value,
        ...(spec.trend !== undefined
          ? { trend: { x: spec.trend.x, value: spec.trend.value } }
          : {}),
      };
    case "table":
      return {
        ...head,
        type: "table",
        columns: [...spec.columns],
      };
    case "combo":
      return {
        ...head,
        type: "combo",
        category: spec.category,
        barMeasures: [...spec.barMeasures],
        lineMeasures: [...spec.lineMeasures],
        ...(spec.dualAxis !== undefined ? { dualAxis: spec.dualAxis } : {}),
        ...(spec.connectNulls !== undefined ? { connectNulls: spec.connectNulls } : {}),
      };
    case "funnel":
      return {
        ...head,
        type: "funnel",
        stage: spec.stage,
        value: spec.value,
        ...(spec.showConversion !== undefined ? { showConversion: spec.showConversion } : {}),
      };
    case "waterfall":
      return {
        ...head,
        type: "waterfall",
        category: spec.category,
        value: spec.value,
        ...(spec.roleField !== undefined ? { roleField: spec.roleField } : {}),
      };
    case "heatmap":
      return {
        ...head,
        type: "heatmap",
        x: spec.x,
        y: spec.y,
        value: spec.value,
        ...(spec.scale !== undefined ? { scale: spec.scale } : {}),
      };
  }
}

export interface IssueLike {
  code: string;
  path?: readonly PropertyKey[];
  fieldId?: string;
}

/**
 * Convert raw core/agent/Zod issues or warnings into strictly model-safe issues with closed
 * allowlisted codes, fixed template messages, allowlisted paths, and declared-only `fieldId`s
 * (never echoing free-text labels, undeclared field IDs, or row values).
 */
export function toModelSafeIssues(
  issues: readonly (Issue | ToolIssue | IssueLike)[],
  kind: "error" | "warning" = "error",
  declaredFieldIds?: ReadonlySet<string>,
): ModelSafeIssue[] {
  return issues.slice(0, MAX_ERROR_ISSUES).map((item) => {
    const code =
      kind === "warning" ? sanitizeModelWarningCode(item.code) : sanitizeModelIssueCode(item.code);
    const path = sanitizePath(item.path);
    const fieldId = sanitizeDeclaredFieldId(item.fieldId, declaredFieldIds);
    return {
      code,
      message: fixedMessageForCode(code, kind),
      ...(path ? { path } : {}),
      ...(fieldId !== undefined ? { fieldId } : {}),
    };
  });
}

function buildSafeSuggestionReasons(spec: ChartSpec, dataset: ChartDataset): string[] {
  if (dataset.rows.length === 0) {
    return ["No rows returned; showing exact-value table."];
  }
  switch (spec.type) {
    case "bar":
      if (spec.stacking === "normal") {
        return ["Additive measure stacked across categories."];
      }
      if (spec.series) {
        return ["Categorical comparison grouped across series."];
      }
      return ["Categorical bar comparison from a zero baseline."];
    case "line":
      return [
        spec.series
          ? "Multi-series line trend over an ordered dimension."
          : "Line trend over an ordered dimension.",
      ];
    case "area":
      return ["Additive area trend from a zero baseline."];
    case "donut":
      return ["Part-to-whole share over a complete additive result."];
    case "scatter":
      return ["Two-measure scatter relationship."];
    case "kpi":
      return [spec.trend ? "Single KPI with temporal trend." : "Single-row KPI value."];
    case "combo":
      return [
        spec.dualAxis
          ? "Dual-axis combo chart for measures with distinct units."
          : "Single-axis combo chart comparing bar and line measures.",
      ];
    case "funnel":
      return ["Ordered conversion funnel over a complete additive result."];
    case "waterfall":
      return [
        spec.roleField
          ? "Additive waterfall bridge with explicit step roles."
          : "Additive waterfall bridge.",
      ];
    case "heatmap":
      return ["Two-dimensional heatmap matrix."];
    case "table":
      return ["Exact-value table alternative."];
  }
}

/**
 * Strictly model-safe suggestion summary:
 * - strips display text from `spec`
 * - replaces label-interpolated `reasons` and `warnings` with fixed structural templates
 * - exposes structured `warningCodes` from `validateChart(dataset, suggestion.spec)`
 */
export function toModelSafeSuggestion(
  suggestion: ChartSuggestion,
  dataset: ChartDataset,
): ModelSafeSuggestion {
  const checked = validateChart(dataset, suggestion.spec);
  const declaredFieldIds = new Set(dataset.fields.map((f) => f.id));
  const safeWarnings = checked.ok
    ? toModelSafeIssues(checked.warnings, "warning", declaredFieldIds)
    : [];
  const warningCodes = [...new Set(safeWarnings.map((w) => w.code))];
  const warnings = safeWarnings.map((w) => w.message);
  return {
    spec: toModelSafeSpec(suggestion.spec),
    reasons: buildSafeSuggestionReasons(suggestion.spec, dataset),
    warningCodes,
    warnings,
    requiresConfirmation: Boolean(suggestion.requiresConfirmation),
  };
}

/** Convert a `ChartToolError` into a model-safe error with fixed template messages. */
export function toModelSafeError(
  error: ChartToolError,
  declaredFieldIds?: ReadonlySet<string>,
): ModelSafeToolError {
  const safe = errorShape(error.code);
  const issues = error.issues
    ? toModelSafeIssues(error.issues, "error", declaredFieldIds)
    : undefined;
  return {
    code: safe.code,
    message: safe.message,
    retryable: safe.retryable,
    ...(issues && issues.length > 0 ? { issues } : {}),
  };
}

/** Convert any `ChartToolResult` into a strictly model-safe MCP tool payload. */
export function toModelSafeToolResult(
  result: ChartToolResult,
  declaredFieldIds?: ReadonlySet<string>,
): ChartProposePayload {
  const head = {
    schemaVersion: "1" as const,
    resultId: result.resultId,
    status: result.status,
  };
  switch (result.status) {
    case "error":
      return {
        ...head,
        error: toModelSafeError(result.error, declaredFieldIds),
      };
    case "needs-mapping":
      return {
        ...head,
        dataset: toModelSafeDataset(result.dataset),
        suggestions: result.suggestions.map((s) => toModelSafeSuggestion(s, result.dataset)),
      };
    case "complete": {
      const fields = new Set(result.dataset.fields.map((f) => f.id));
      const safeWarnings = result.warnings
        ? toModelSafeIssues(result.warnings, "warning", fields)
        : undefined;
      return {
        ...head,
        dataset: toModelSafeDataset(result.dataset),
        spec: toModelSafeSpec(result.spec),
        ...(safeWarnings && safeWarnings.length > 0 ? { warnings: safeWarnings } : {}),
        ...(result.suggestions
          ? {
              suggestions: result.suggestions.map((s) => toModelSafeSuggestion(s, result.dataset)),
            }
          : {}),
      };
    }
  }
}
