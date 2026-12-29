import {
  type AreaSpec,
  type BarSpec,
  type ChartDataset,
  type ChartSpec,
  type ComboSpec,
  type DataWarning,
  type DonutSpec,
  type ErrorCode,
  errorShape,
  type Field,
  type FunnelSpec,
  type HeatmapSpec,
  type KpiSpec,
  LINT_CODES,
  type LineSpec,
  type Presentation,
  type ScatterSpec,
  type SortSpec,
  type TableSpec,
  validateChart,
  type WaterfallSpec,
} from "@chartpatch/core";
import { summarizeAggregatedDataset } from "../privacy/aggregated.js";
import type {
  AggregatedDatasetSummary,
  PrivacyMode,
  PrivacyVault,
  TokenizedDatasetSummary,
} from "../privacy/types.js";
import { createPrivacyVault } from "../privacy/vault.js";
import type { ChartToolError, ChartToolResult, ToolIssue } from "../schemas/result.js";

/**
 * Closed allowlist of Chartpatch warning and design-lint codes safe to expose to models.
 * Any arbitrary or synthetic `warning.code` outside this set is collapsed to `"DATA_WARNING"`.
 */
export const MODEL_SAFE_WARNING_CODES: ReadonlySet<string> = new Set([
  // Core adapter warnings
  "currency-code-missing",
  "percent-scale-missing",
  "unresolved-percent-scale",
  "conflicting-field-metadata",
  "conflicting-unit-metadata",
  "mixed-column-types",
  // ThoughtSpot / upstream normalization & pagination warnings
  "date-timezone-assumed",
  "mapped-column-missing",
  "ambiguous-column-mapping",
  "unparsed-values",
  "row-limit",
  "row-count-inconsistent",
  "sampled",
  "repeated-page",
  "pagination-incomplete",
  "upstream-partial",
  // Completeness / truncation / empty-dataset warnings
  "truncated",
  "partial",
  "sampling",
  "empty-dataset",
  // Core chart validation warnings
  "excluded-null-dimension",
  "too-many-categories",
  "area-not-additive",
  "donut-zero-slices",
  // Core design lints
  "lint/line-unordered-x",
  "lint/line-single-point",
  "lint/dual-unit",
  "lint/many-series",
  LINT_CODES.donutManySlices,
  "lint/partial-data",
  "lint/unknown-completeness",
  "lint/sampled-data",
  "lint/unknown-aggregation",
  "lint/possible-total-row",
  "lint/funnel-non-monotonic",
  "lint/heatmap-diverging-recommended",
  // Closed fallback code
  "DATA_WARNING",
]);

/**
 * Closed allowlist of Chartpatch validation, adapter, and Zod issue codes safe to expose to models.
 * Any unrecognized issue code is collapsed to `"VALIDATION_ISSUE"`.
 */
export const MODEL_SAFE_ISSUE_CODES: ReadonlySet<string> = new Set([
  // Core schema / dataset / chart / edit validation issues
  "not-an-object",
  "unsupported-version",
  "unknown-key",
  "schema",
  "dataset-mismatch",
  "unsupported-variant",
  "unknown-field",
  "incompatible-field",
  "decimal-precision",
  "duplicate-keys",
  "too-many-series",
  "series-needs-one-measure",
  "stack-mixed-units",
  "stack-not-additive",
  "stack-negative",
  "too-many-points",
  "donut-incomplete",
  "donut-not-additive",
  "donut-null-value",
  "donut-negative",
  "donut-zero-total",
  "donut-too-many-slices",
  "kpi-needs-one-row",
  "kpi-trend-not-temporal",
  "kpi-trend-value-mismatch",
  "combo-duplicate-measure",
  "combo-bar-mixed-units",
  "combo-line-mixed-units",
  "combo-dual-axis-unlabeled",
  "combo-dual-axis-same-unit",
  "combo-dual-axis-required",
  "funnel-not-additive",
  "funnel-incomplete",
  "funnel-null-value",
  "funnel-negative",
  "funnel-too-few-stages",
  "funnel-too-many-stages",
  "funnel-zero-start",
  "waterfall-invalid-role-field",
  "waterfall-not-additive",
  "waterfall-too-many-steps",
  "waterfall-null-value",
  "waterfall-invalid-step-role",
  "waterfall-start-not-first",
  "waterfall-total-mismatch",
  "waterfall-role-required",
  "waterfall-unmarked-total",
  "scatter-same-axes",
  "heatmap-same-axes",
  "heatmap-too-many-cells",
  "result-too-large",
  "duplicate-field-id",
  "row-count-mismatch",
  "unknown-row-key",
  "invalid-value",
  "data-scope-change",
  // Core adapter issues
  "invalid-input",
  "empty-schema",
  "unsafe-key",
  "invalid-metadata",
  "ragged-columns",
  "non-finite-number",
  "unsafe-integer",
  "upstream-error",
  "conflicting-field-metadata",
  "conflicting-unit-metadata",
  // Tool / Zod argument issues
  "invalid_arguments",
  "invalid_type",
  "invalid_value",
  "invalid_format",
  "unrecognized_keys",
  "too_small",
  "too_big",
  "invalid_union",
  "not_multiple_of",
  "custom",
  "invalid_key",
  "invalid_element",
  // Closed fallback code
  "VALIDATION_ISSUE",
]);

/** Map any warning/lint code to an allowlisted code, collapsing unknown codes to `"DATA_WARNING"`. */
export function sanitizeModelWarningCode(code: string): string {
  return MODEL_SAFE_WARNING_CODES.has(code) ? code : "DATA_WARNING";
}

/** Map any validation/tool issue code to an allowlisted code, collapsing unknown codes to `"VALIDATION_ISSUE"`. */
export function sanitizeModelIssueCode(code: string): string {
  return MODEL_SAFE_ISSUE_CODES.has(code) ? code : "VALIDATION_ISSUE";
}

/** Strict model-safe field metadata: structural schema properties only (omits label and originalColumnId). */
export interface ModelSafeField {
  id: string;
  type: Field["type"];
  role: Field["role"];
  nullable: boolean;
  unit?: Field["unit"];
  currency?: string;
  percentScale?: Field["percentScale"];
  timeZone?: string;
  timeGrain?: Field["timeGrain"];
  aggregation?: Field["aggregation"];
}

/** Strict model-safe dataset warning: structured code and field reference only (omits free-text message). */
export interface ModelSafeWarning {
  code: string;
  fieldId?: string;
}

/** Strict model-safe tool lint warning: structured code, path, and field reference only (omits free-text message). */
export interface ModelSafeToolWarning {
  code: string;
  path?: (string | number)[];
  fieldId?: string;
}

/** What a model may see about a dataset: structural field metadata, counts, and warning codes — never rows, labels, or upstream text. */
export interface DatasetSummary {
  id: string;
  fields: ModelSafeField[];
  rowCount: number;
  grain: ChartDataset["grain"];
  completeness: ChartDataset["completeness"];
  warnings: ModelSafeWarning[];
}

/** Strict model-safe presentation subset (omits `series` display overrides). */
export interface ModelSafePresentation {
  palette?: Presentation["palette"];
  variant?: Presentation["variant"];
  legend?: Presentation["legend"];
  height?: number;
  showGrid?: boolean;
  showLabels?: boolean;
  sort?: SortSpec;
}

type StripSpecText<T extends ChartSpec> = Omit<
  T,
  "title" | "description" | "presentation" | "barAxisLabel" | "lineAxisLabel"
> & {
  presentation?: ModelSafePresentation;
};

/**
 * Strict model-safe ChartSpec: structural chart type, field references, layout enums, and safe
 * presentation keys only. Strips free-text `title`, `description`, `barAxisLabel`, `lineAxisLabel`,
 * and `presentation.series`.
 */
export type ModelSafeSpec =
  | StripSpecText<BarSpec>
  | StripSpecText<LineSpec>
  | StripSpecText<AreaSpec>
  | StripSpecText<DonutSpec>
  | StripSpecText<ScatterSpec>
  | StripSpecText<KpiSpec>
  | StripSpecText<TableSpec>
  | StripSpecText<ComboSpec>
  | StripSpecText<FunnelSpec>
  | StripSpecText<WaterfallSpec>
  | StripSpecText<HeatmapSpec>;

/** Strict model-safe suggestion: sanitized spec, structured warning codes, and confirmation flag only. */
export interface ModelSafeSuggestion {
  spec: ModelSafeSpec;
  warningCodes?: string[];
  requiresConfirmation: boolean;
}

export interface SummarizeChartToolResultOptions {
  /**
   * Privacy posture controlling what data summary is exposed to the LLM.
   * Defaults to `"strict-zero-row"` (100% backward-compatible: 0 cell values sent).
   */
  privacyMode?: PrivacyMode;
  /**
   * Server-side ephemeral PII token vault used when `privacyMode` is `"pseudonymized-vault"`.
   * Pass a session-scoped vault from `createPrivacyVault()` to correlate tokens across turns,
   * sanitize follow-up prompts, and re-hydrate streamed LLM output. If omitted in
   * `"pseudonymized-vault"` mode, a fresh per-call vault is created automatically.
   */
  vault?: PrivacyVault;
  /** Maximum rows included in `"pseudonymized-vault"` or `"aggregated-only"` summaries. Defaults to `50`. */
  maxRows?: number;
  /**
   * In `"pseudonymized-vault"` mode, replace exact numeric/decimal measure magnitudes with
   * relative metrics (`index`, `sharePct`, `deltaPct`, `rank`). Defaults to `true` (or the vault's
   * configured default when `vault` is supplied and this option is omitted).
   */
  normalizeMagnitudes?: boolean;
  /** Additional field IDs treated as sensitive/PII (tokenized in vault mode, stripped in aggregated-only mode). */
  sensitiveFields?: readonly string[];
  /** Field IDs excluded from entity tokenization in `"pseudonymized-vault"` mode. */
  preserveFields?: readonly string[];
  /**
   * In `"aggregated-only"` mode, allow datasets with `grain: "raw"` to include capped rows.
   * Defaults to `false` (raw-grain datasets refuse row inclusion).
   */
  allowRawGrain?: boolean;
}

export interface ChartToolResultSummary {
  schemaVersion: "1";
  resultId: string;
  status: ChartToolResult["status"];
  /** Present when a non-default privacy mode (`"pseudonymized-vault"` or `"aggregated-only"`) is active. */
  privacyMode?: PrivacyMode;
  dataset?: DatasetSummary;
  spec?: ModelSafeSpec;
  warnings?: ModelSafeToolWarning[];
  suggestions?: ModelSafeSuggestion[];
  error?: ChartToolError;
  /** Bounded, schema-driven pseudonymized summary (present only in `"pseudonymized-vault"` mode). */
  tokenizedData?: TokenizedDatasetSummary;
  /** Bounded, PII-stripped aggregated rows (present only in `"aggregated-only"` mode). */
  aggregatedData?: AggregatedDatasetSummary;
}

/**
 * The model-facing view of a ChartToolResult (SPEC.md §14.2, §14.6).
 *
 * - `"strict-zero-row"` (default): strips all rows, arbitrary labels, upstream warning prose,
 *   source labels, and free-text spec overrides through a strict allowlist (0 cell values sent).
 * - `"pseudonymized-vault"`: keeps the same strict metadata allowlist and adds a bounded
 *   `tokenizedData` summary with deterministic entity tokens (`[[E01]]`, `[[E02]]`) and optional
 *   relative magnitude normalization (zero real names and zero exact amounts by default).
 * - `"aggregated-only"`: keeps the same strict metadata allowlist and adds bounded `aggregatedData`
 *   rows (`<= maxRows`), blocking `grain: "raw"` by default and dropping PII/sensitive columns.
 */
export function summarizeChartToolResult(result: ChartToolResult): ChartToolResultSummary;
export function summarizeChartToolResult(
  result: ChartToolResult,
  options?: SummarizeChartToolResultOptions,
): ChartToolResultSummary;
export function summarizeChartToolResult(
  result: ChartToolResult,
  options?: SummarizeChartToolResultOptions,
): ChartToolResultSummary {
  const opts: SummarizeChartToolResultOptions =
    options !== null && typeof options === "object" ? options : {};
  const mode = opts.privacyMode ?? "strict-zero-row";
  const privacyMeta =
    mode === "pseudonymized-vault" || mode === "aggregated-only" ? { privacyMode: mode } : {};
  const head = {
    schemaVersion: "1" as const,
    resultId: result.resultId,
    status: result.status,
    ...privacyMeta,
  };

  switch (result.status) {
    case "error":
      return { ...head, error: sanitizeError(result.error) };
    case "needs-mapping":
      return {
        ...head,
        dataset: summarizeDataset(result.dataset),
        suggestions: result.suggestions.map((s) => summarizeSuggestion(result.dataset, s)),
        ...buildPrivacyDataAttachment(result.dataset, opts),
      };
    case "complete": {
      const declaredFieldIds = new Set(result.dataset.fields.map((f) => f.id));
      return {
        ...head,
        dataset: summarizeDataset(result.dataset),
        spec: sanitizeSpec(result.spec),
        ...(result.warnings
          ? { warnings: result.warnings.map((w) => sanitizeToolWarning(w, declaredFieldIds)) }
          : {}),
        ...(result.suggestions
          ? { suggestions: result.suggestions.map((s) => summarizeSuggestion(result.dataset, s)) }
          : {}),
        ...buildPrivacyDataAttachment(result.dataset, opts),
      };
    }
  }
}

function buildPrivacyDataAttachment(
  dataset: ChartDataset,
  options: SummarizeChartToolResultOptions,
): Pick<ChartToolResultSummary, "tokenizedData" | "aggregatedData"> {
  if (options.privacyMode === "pseudonymized-vault") {
    const vault = options.vault ?? createPrivacyVault();
    return {
      tokenizedData: vault.tokenizeDataset(dataset, {
        ...(options.maxRows !== undefined ? { maxRows: options.maxRows } : {}),
        ...(options.normalizeMagnitudes !== undefined
          ? { normalizeMagnitudes: options.normalizeMagnitudes }
          : {}),
        ...(options.sensitiveFields !== undefined
          ? { sensitiveFields: options.sensitiveFields }
          : {}),
        ...(options.preserveFields !== undefined ? { preserveFields: options.preserveFields } : {}),
      }),
    };
  }
  if (options.privacyMode === "aggregated-only") {
    return {
      aggregatedData: summarizeAggregatedDataset(dataset, {
        ...(options.maxRows !== undefined ? { maxRows: options.maxRows } : {}),
        ...(options.sensitiveFields !== undefined
          ? { sensitiveFields: options.sensitiveFields }
          : {}),
        ...(options.allowRawGrain !== undefined ? { allowRawGrain: options.allowRawGrain } : {}),
      }),
    };
  }
  // Fail-closed: strict-zero-row (and any unrecognized mode) exposes zero cell values.
  return {};
}

export function summarizeDataset(dataset: ChartDataset): DatasetSummary {
  const declaredFieldIds = new Set(dataset.fields.map((f) => f.id));
  return {
    id: dataset.id,
    fields: dataset.fields.map(sanitizeField),
    rowCount: dataset.rows.length,
    grain: dataset.grain,
    completeness: sanitizeCompleteness(dataset.completeness),
    warnings: dataset.warnings.map((w) => sanitizeDatasetWarning(w, declaredFieldIds)),
  };
}

function sanitizeField(field: Field): ModelSafeField {
  const out: ModelSafeField = {
    id: field.id,
    type: field.type,
    role: field.role,
    nullable: field.nullable,
  };
  if (field.unit !== undefined) out.unit = field.unit;
  if (field.currency !== undefined) out.currency = field.currency;
  if (field.percentScale !== undefined) out.percentScale = field.percentScale;
  if (field.timeZone !== undefined) out.timeZone = field.timeZone;
  if (field.timeGrain !== undefined) out.timeGrain = field.timeGrain;
  if (field.aggregation !== undefined) out.aggregation = field.aggregation;
  return out;
}

function sanitizeCompleteness(c: ChartDataset["completeness"]): ChartDataset["completeness"] {
  return {
    status: c.status,
    returnedRows: c.returnedRows,
    ...(c.totalRows !== undefined ? { totalRows: c.totalRows } : {}),
    ...(c.reason !== undefined ? { reason: c.reason } : {}),
  };
}

function sanitizeDatasetWarning(
  w: DataWarning,
  declaredFieldIds: ReadonlySet<string>,
): ModelSafeWarning {
  return {
    code: sanitizeModelWarningCode(w.code),
    ...(w.fieldId !== undefined && declaredFieldIds.has(w.fieldId) ? { fieldId: w.fieldId } : {}),
  };
}

function sanitizeToolWarning(
  w: ToolIssue,
  declaredFieldIds: ReadonlySet<string>,
): ModelSafeToolWarning {
  const code = sanitizeModelWarningCode(w.code);
  return {
    code,
    ...(w.path !== undefined ? { path: sanitizePath(w.path, code) } : {}),
    ...(w.fieldId !== undefined && declaredFieldIds.has(w.fieldId) ? { fieldId: w.fieldId } : {}),
  };
}

function sanitizePresentation(
  presentation: Presentation | undefined,
): ModelSafePresentation | undefined {
  if (!presentation) return undefined;
  const out: ModelSafePresentation = {};
  if (presentation.palette !== undefined) out.palette = presentation.palette;
  if (presentation.variant !== undefined) out.variant = presentation.variant;
  if (presentation.legend !== undefined) out.legend = presentation.legend;
  if (presentation.height !== undefined) out.height = presentation.height;
  if (presentation.showGrid !== undefined) out.showGrid = presentation.showGrid;
  if (presentation.showLabels !== undefined) out.showLabels = presentation.showLabels;
  if (presentation.sort !== undefined) {
    out.sort = { by: presentation.sort.by, direction: presentation.sort.direction };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeSpec(spec: ChartSpec): ModelSafeSpec {
  const presentation = sanitizePresentation(spec.presentation);
  const base = {
    schemaVersion: "1" as const,
    id: spec.id,
    datasetId: spec.datasetId,
    ...(presentation ? { presentation } : {}),
  };
  switch (spec.type) {
    case "bar":
      return {
        ...base,
        type: "bar",
        category: spec.category,
        measures: [...spec.measures],
        ...(spec.series !== undefined ? { series: spec.series } : {}),
        orientation: spec.orientation,
        stacking: spec.stacking,
      };
    case "line":
      return {
        ...base,
        type: "line",
        x: spec.x,
        measures: [...spec.measures],
        ...(spec.series !== undefined ? { series: spec.series } : {}),
        ...(spec.connectNulls !== undefined ? { connectNulls: spec.connectNulls } : {}),
      };
    case "area":
      return {
        ...base,
        type: "area",
        x: spec.x,
        measures: [...spec.measures],
        ...(spec.series !== undefined ? { series: spec.series } : {}),
        ...(spec.connectNulls !== undefined ? { connectNulls: spec.connectNulls } : {}),
      };
    case "donut":
      return {
        ...base,
        type: "donut",
        category: spec.category,
        value: spec.value,
      };
    case "scatter":
      return {
        ...base,
        type: "scatter",
        x: spec.x,
        y: spec.y,
        ...(spec.color !== undefined ? { color: spec.color } : {}),
        ...(spec.label !== undefined ? { label: spec.label } : {}),
      };
    case "kpi":
      return {
        ...base,
        type: "kpi",
        value: spec.value,
        ...(spec.trend !== undefined
          ? { trend: { x: spec.trend.x, value: spec.trend.value } }
          : {}),
      };
    case "table":
      return {
        ...base,
        type: "table",
        columns: [...spec.columns],
      };
    case "combo":
      return {
        ...base,
        type: "combo",
        category: spec.category,
        barMeasures: [...spec.barMeasures],
        lineMeasures: [...spec.lineMeasures],
        ...(spec.dualAxis !== undefined ? { dualAxis: spec.dualAxis } : {}),
        ...(spec.connectNulls !== undefined ? { connectNulls: spec.connectNulls } : {}),
      };
    case "funnel":
      return {
        ...base,
        type: "funnel",
        stage: spec.stage,
        value: spec.value,
        ...(spec.showConversion !== undefined ? { showConversion: spec.showConversion } : {}),
      };
    case "waterfall":
      return {
        ...base,
        type: "waterfall",
        category: spec.category,
        value: spec.value,
        ...(spec.roleField !== undefined ? { roleField: spec.roleField } : {}),
      };
    case "heatmap":
      return {
        ...base,
        type: "heatmap",
        x: spec.x,
        y: spec.y,
        value: spec.value,
        ...(spec.scale !== undefined ? { scale: spec.scale } : {}),
      };
    default: {
      const _exhaustive: never = spec;
      return _exhaustive;
    }
  }
}

function summarizeSuggestion(
  dataset: ChartDataset,
  s: {
    spec: ChartSpec;
    warnings: string[];
    requiresConfirmation: boolean;
  },
): ModelSafeSuggestion {
  const warningCodes = extractSuggestionWarningCodes(dataset, s.spec, s.warnings);
  return {
    spec: sanitizeSpec(s.spec),
    ...(warningCodes.length > 0 ? { warningCodes } : {}),
    requiresConfirmation: s.requiresConfirmation,
  };
}

function extractSuggestionWarningCodes(
  dataset: ChartDataset,
  spec: ChartSpec,
  rawWarnings: readonly string[],
): string[] {
  if (dataset.rows.length === 0) {
    return rawWarnings.length > 0 ? ["empty-dataset"] : [];
  }
  const checked = validateChart(dataset, spec);
  if (!checked.ok) return [];
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const w of checked.warnings) {
    const code = sanitizeModelWarningCode(w.code);
    if (!seen.has(code)) {
      seen.add(code);
      codes.push(code);
    }
  }
  return codes;
}

const SAFE_ERROR_MESSAGE_PATTERNS: readonly RegExp[] = [
  /^The chart spec is not valid for dataset "[^\s"]+"\. Fix the listed issues and call the tool again, or omit the spec to get suggestions\.$/,
  /^No dataset with id "[^\s"]+" is available\.$/,
  /^Dataset "[^\s"]+" was not found\.$/,
  /^The chart edit is not valid for result "[^\s"]+"\. The previous spec is unchanged; fix the listed issues and try again\.$/,
  /^Chart result "[^\s"]+" was not found\.$/,
];

const STATIC_SCHEMA_MESSAGES = new Set([
  "Markup is not allowed in chart text.",
  "URLs are not allowed in chart text.",
  "Identifiers cannot contain whitespace.",
  "This identifier is reserved.",
  "Too many series entries.",
  "Use an ISO 4217 currency code such as USD.",
  "`currency` is only valid when `unit` is `currency`.",
  "A currency field needs an explicit ISO currency; it is never guessed.",
  "`percentScale` is only valid when `unit` is `percent`.",
  "A percent field needs `percentScale` (`fraction` or `whole`).",
  "Units apply to numeric fields only.",
  "Unknown IANA time zone.",
  "`totalRows` cannot be smaller than `returnedRows`.",
  "A complete result must return every row.",
  "Invalid input",
]);

const EXPECTED_SCHEMA_RE =
  /^Expected (?:one of )?(?:"[^"\\]{1,64}"(?:, "[^"\\]{1,64}")*|[a-z]+)\.$/;
const ZOD_BOUND_RE =
  /^Too (?:small|big): expected (?:string|number|array|set|bigint) to have [<>]=?\d+(?: [a-z]+)?$/;
const UNKNOWN_KEY_RE = /^Unknown key (?:"[^\s"\\]{1,64}"(?:, "[^\s"\\]{1,64}")*)\. Remove it\.$/;

const ISSUE_ALLOWLIST: Readonly<Record<string, { pattern: RegExp; fallback: string }>> = {
  "not-an-object": {
    pattern: /^A (?:chart spec|dataset) must be a JSON object\.$/,
    fallback: "Input must be a JSON object.",
  },
  "dataset-mismatch": {
    pattern: /^The spec targets dataset "[^\s"]+", not "[^\s"]+"\.$/,
    fallback: "The spec targets a different dataset.",
  },
  "unsupported-variant": {
    pattern: /^A [a-z]+ chart does not support the "[^\s"]+" variant\. Supported: [a-z, ]+\.$/,
    fallback: "Unsupported chart variant.",
  },
  "unknown-field": {
    pattern:
      /^(?:Field "[^\s"]+" does not exist in dataset "[^\s"]+"|Primary key "[^\s"]+" is not a field)\.$/,
    fallback: "Referenced field does not exist.",
  },
  "incompatible-field": {
    pattern:
      /^Field "[^\s"]+" (?:is numeric but its metadata marks it as a dimension, so it cannot be plotted as a measure|is not numeric, so it cannot be plotted as a measure|is a measure and cannot be used as a category)\.$/,
    fallback: "Referenced field is incompatible with this chart role.",
  },
  "decimal-precision": {
    pattern:
      /^Field "[^\s"]+" has values with more than 15 significant digits\. Plotting would round them; use the table\.$/,
    fallback: "Field values exceed 15 significant digits; use the table.",
  },
  "duplicate-keys": {
    pattern:
      /^More than one row has the same [^\s"]+(?: and [^\s"]+)?\. Chartpatch does not sum them silently; aggregate upstream or use the table\.$/,
    fallback: "Duplicate keys found; aggregate upstream or use the table.",
  },
  "too-many-series": {
    pattern:
      /^(?:"[^\s"]+" has \d+ values; a plot shows at most \d+ series\. Choose a narrower mapping\.|A combo chart shows at most \d+ series across bars and lines\.)$/,
    fallback: "Too many series for one plot.",
  },
  "series-needs-one-measure": {
    pattern: /^With `series`, use exactly one measure\.$/,
    fallback: "With `series`, use exactly one measure.",
  },
  "stack-mixed-units": {
    pattern: /^Stacked measures must share one unit\.$/,
    fallback: "Stacked measures must share one unit.",
  },
  "stack-not-additive": {
    pattern:
      /^Percentages, averages, minimums, and maximums are not additive and cannot be stacked\.$/,
    fallback: "Non-additive measures cannot be stacked.",
  },
  "stack-negative": {
    pattern: /^Stacking requires nonnegative values in v0\.1\.$/,
    fallback: "Stacking requires nonnegative values.",
  },
  "too-many-points": {
    pattern: /^\d+ points exceed the \d+-point limit(?:\. Ask for a smaller result)?\.$/,
    fallback: "Too many points for one plot.",
  },
  "donut-incomplete": {
    pattern:
      /^A donut needs a complete result; this result is partial or of unknown completeness\. Use bars or the table\.$/,
    fallback: "A donut requires a complete result; use bars or the table.",
  },
  "donut-not-additive": {
    pattern: /^Field "[^\s"]+" is not additive, so it cannot be shown as parts of a whole\.$/,
    fallback: "Measure is not additive and cannot be shown as a donut.",
  },
  "donut-null-value": {
    pattern: /^A donut cannot include missing values; use bars or the table\.$/,
    fallback: "A donut cannot include missing values; use bars or the table.",
  },
  "donut-negative": {
    pattern: /^A donut cannot show negative values\.$/,
    fallback: "A donut cannot show negative values.",
  },
  "donut-zero-total": {
    pattern: /^A donut needs a positive total\.$/,
    fallback: "A donut needs a positive total.",
  },
  "donut-too-many-slices": {
    pattern: /^A donut shows at most \d+ slices; this result has \d+\. Use bars\.$/,
    fallback: "Too many slices for a donut; use bars.",
  },
  "kpi-needs-one-row": {
    pattern:
      /^A KPI shows one validated value, but the result has \d+ rows\. Chartpatch never sums them implicitly\.$/,
    fallback: "A KPI requires a single validated row.",
  },
  "kpi-trend-not-temporal": {
    pattern: /^A KPI trend needs a date field; "[^\s"]+" is [a-z]+\.$/,
    fallback: "A KPI trend requires a temporal field.",
  },
  "kpi-trend-value-mismatch": {
    pattern:
      /^A trend KPI displays the latest point of its trend; use the same field for `value` and `trend\.value`\.$/,
    fallback: "Use the same field for `value` and `trend.value`.",
  },
  "combo-duplicate-measure": {
    pattern:
      /^Field "[^\s"]+" cannot (?:be plotted more than once in a combo chart|appear in both barMeasures and lineMeasures)\.$/,
    fallback: "A measure cannot be plotted more than once in a combo chart.",
  },
  "combo-bar-mixed-units": {
    pattern: /^Bar measures in a combo chart must share one unit\.$/,
    fallback: "Bar measures in a combo chart must share one unit.",
  },
  "combo-line-mixed-units": {
    pattern: /^Line measures in a combo chart must share one unit\.$/,
    fallback: "Line measures in a combo chart must share one unit.",
  },
  "combo-dual-axis-unlabeled": {
    pattern:
      /^A dual-axis combo chart requires both barAxisLabel and lineAxisLabel so both scales are explicitly labeled\.$/,
    fallback: "A dual-axis combo chart requires both barAxisLabel and lineAxisLabel.",
  },
  "combo-dual-axis-same-unit": {
    pattern:
      /^Dual axes are refused when bar and line measures share the same unit; omit dualAxis to compare them on one shared scale\.$/,
    fallback: "Dual axes are refused when bar and line measures share the same unit.",
  },
  "combo-dual-axis-required": {
    pattern:
      /^Bar and line measures use different (?:units|percentage scales and cannot share one axis)\. Set dualAxis: true with barAxisLabel and lineAxisLabel, or (?:split into separate charts|normalize their percentScale upstream)\.$/,
    fallback:
      "Bar and line measures use different units. Set dualAxis: true with barAxisLabel and lineAxisLabel, or split into separate charts.",
  },
  "funnel-not-additive": {
    pattern: /^Field "[^\s"]+" is not additive, so it cannot be shown as a conversion funnel\.$/,
    fallback: "Measure is not additive and cannot form a funnel.",
  },
  "funnel-incomplete": {
    pattern:
      /^A funnel requires a complete result; this result is partial or of unknown completeness\. Use bars or the table\.$/,
    fallback: "A funnel requires a complete result; use bars or the table.",
  },
  "funnel-null-value": {
    pattern: /^A funnel cannot include missing stage values; filter upstream or use the table\.$/,
    fallback: "A funnel cannot include missing stage values.",
  },
  "funnel-negative": {
    pattern: /^A funnel cannot show negative values\.$/,
    fallback: "A funnel cannot show negative values.",
  },
  "funnel-too-few-stages": {
    pattern: /^A funnel requires at least 2 stages; use a KPI or table for a single value\.$/,
    fallback: "A funnel requires at least 2 stages.",
  },
  "funnel-too-many-stages": {
    pattern: /^A funnel shows at most \d+ stages; this result has \d+\. Use bars\.$/,
    fallback: "Too many stages for a funnel; use bars.",
  },
  "funnel-zero-start": {
    pattern: /^The first funnel stage must be greater than zero so conversion rates are defined\.$/,
    fallback: "The first funnel stage must be greater than zero.",
  },
  "waterfall-invalid-role-field": {
    pattern: /^Field "[^\s"]+" must be a string dimension to classify waterfall steps\.$/,
    fallback: "Waterfall roleField must be a string dimension.",
  },
  "waterfall-not-additive": {
    pattern: /^Field "[^\s"]+" is not additive, so it cannot form a running waterfall bridge\.$/,
    fallback: "Measure is not additive and cannot form a waterfall.",
  },
  "waterfall-too-many-steps": {
    pattern: /^A waterfall shows at most \d+ steps; this result has \d+\. Use the table\.$/,
    fallback: "Too many steps for a waterfall; use the table.",
  },
  "waterfall-null-value": {
    pattern: /^A waterfall cannot include missing step values; filter upstream or use the table\.$/,
    fallback: "A waterfall cannot include missing step values.",
  },
  "waterfall-invalid-step-role": {
    pattern: /^Every row in "[^\s"]+" must be one of "start", "delta", "subtotal", or "total"\.$/,
    fallback: 'Every row in roleField must be one of "start", "delta", "subtotal", or "total".',
  },
  "waterfall-start-not-first": {
    pattern: /^A "start" step is only allowed as the first row of a waterfall\.$/,
    fallback: 'A "start" step is only allowed as the first row of a waterfall.',
  },
  "waterfall-total-mismatch": {
    pattern:
      /^A (?:subtotal|total) step does not match the running sum of preceding steps\. Check upstream aggregation or step roles\.$/,
    fallback: "A subtotal or total step does not match the running sum of preceding steps.",
  },
  "waterfall-role-required": {
    pattern:
      /^This dataset includes a step-role field \("[^\s"]+"\); specify `roleField` so opening, subtotal, and total rows are never double-counted\.$/,
    fallback:
      "This dataset includes a step-role field; specify `roleField` so totals are never double-counted.",
  },
  "waterfall-unmarked-total": {
    pattern:
      /^A row in "[^\s"]+" looks like an opening, subtotal, or total step\. Provide `roleField` to separate totals from deltas so they are never double-counted\.$/,
    fallback:
      "A row looks like an opening, subtotal, or total step; provide `roleField` to separate totals from deltas.",
  },
  "scatter-same-axes": {
    pattern: /^A scatter plot requires two distinct measures for x and y\.$/,
    fallback: "A scatter plot requires two distinct measures for x and y.",
  },
  "heatmap-same-axes": {
    pattern: /^A heatmap requires two distinct dimensions for x and y\.$/,
    fallback: "A heatmap requires two distinct dimensions for x and y.",
  },
  "heatmap-too-many-cells": {
    pattern:
      /^A heatmap supports at most \d+×\d+ bins and \d+ cells; this grid is \d+×\d+ \(\d+ cells\)\. Narrow the dimensions or use the table\.$/,
    fallback: "Heatmap grid exceeds maximum supported size.",
  },
  "result-too-large": {
    pattern: /^The dataset has \d+ (?:rows|fields); the limit is \d+\.$/,
    fallback: "The dataset exceeds the supported size limit.",
  },
  "duplicate-field-id": {
    pattern: /^Field id "[^\s"]+" is used more than once\.$/,
    fallback: "Duplicate field id.",
  },
  "row-count-mismatch": {
    pattern: /^completeness\.returnedRows is \d+ but \d+ rows were supplied\.$/,
    fallback: "completeness.returnedRows does not match the number of rows.",
  },
  "invalid-value": {
    pattern:
      /^Row \d+, field "[^\s"]+" (?:is missing|is null but the field is not nullable|must be a (?:string|boolean|number|finite number|calendar date \(YYYY-MM-DD\)|decimal string such as "12345\.67")|must be an ISO datetime string|is an integer beyond the exact range; use type `decimal` with a string value|has no offset; add an ISO offset or set the field `timeZone`)\.$/,
    fallback: "A row contains an invalid value.",
  },
};

function sanitizeError(error: ChartToolError): ChartToolError {
  const issues = error.issues?.map((i) => sanitizeErrorIssue(i, error.code));
  return {
    code: error.code,
    message: sanitizeErrorMessage(error),
    retryable: error.retryable,
    ...(issues && issues.length > 0 ? { issues } : {}),
  };
}

function sanitizeErrorMessage(error: ChartToolError): string {
  const defaultMsg = errorShape(error.code).message;
  if (error.message === defaultMsg) return error.message;
  if (SAFE_ERROR_MESSAGE_PATTERNS.some((re) => re.test(error.message))) {
    return error.message;
  }
  return defaultMsg;
}

const ALLOWED_PATH_SEGMENTS: ReadonlySet<string> = new Set([
  "schemaVersion",
  "id",
  "datasetId",
  "type",
  "title",
  "description",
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
  "provider",
  "resourceLabel",
  "resourceRef",
  "retrievedAt",
  "dataAsOf",
  "warnings",
  "code",
  "message",
  "fieldId",
  "label",
  "originalColumnId",
  "role",
  "nullable",
  "unit",
  "currency",
  "percentScale",
  "timeZone",
  "timeGrain",
  "aggregation",
  "category",
  "measures",
  "orientation",
  "stacking",
  "x",
  "y",
  "series",
  "value",
  "previousValue",
  "delta",
  "sparkline",
  "columns",
  "barMeasures",
  "lineMeasures",
  "dualAxis",
  "barAxisLabel",
  "lineAxisLabel",
  "stage",
  "roleField",
  "scale",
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
  "color",
  "opacity",
  "format",
  "op",
  "edit",
  "spec",
  "resultId",
  "preferredType",
  "maxSuggestions",
]);

function sanitizePath(path: readonly (string | number)[], _issueCode: string): (string | number)[] {
  // Always truncate `rows` paths immediately after the numeric row index so declared or
  // undeclared row keys (including keys whose values are nested objects) never leak.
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
    // Stop immediately before dynamic/unlisted keys.
    break;
  }
  return out;
}

function sanitizeErrorIssue(issueItem: ToolIssue, errorCode: ErrorCode): ToolIssue {
  const code = sanitizeModelIssueCode(issueItem.code);
  const path = issueItem.path ? sanitizePath(issueItem.path, code) : undefined;
  const message = sanitizeIssueMessage(code, issueItem.message, errorCode);
  return {
    code,
    message,
    ...(path && path.length > 0 ? { path } : {}),
  };
}

function sanitizeIssueMessage(code: string, message: string, errorCode: ErrorCode): string {
  if (code === "unsupported-version") {
    return 'Unsupported schemaVersion; expected "1".';
  }
  if (code === "unknown-row-key") {
    return "A row contains an undeclared key.";
  }
  if (code === "unknown-key") {
    if (errorCode === "DATA_INVALID") return "Unknown key in dataset.";
    return UNKNOWN_KEY_RE.test(message) ? message : "Unknown key. Remove unrecognized properties.";
  }
  if (code === "schema") {
    if (
      STATIC_SCHEMA_MESSAGES.has(message) ||
      EXPECTED_SCHEMA_RE.test(message) ||
      ZOD_BOUND_RE.test(message)
    ) {
      return message;
    }
    return "Value does not match schema.";
  }
  const entry = ISSUE_ALLOWLIST[code];
  if (entry) {
    return entry.pattern.test(message) ? message : entry.fallback;
  }
  return "Validation failed.";
}
