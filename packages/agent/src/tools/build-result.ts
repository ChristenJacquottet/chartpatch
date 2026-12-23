import {
  type ChartSuggestion,
  type ErrorCode,
  errorShape,
  type Issue,
  LIMITS,
  suggestCharts,
  validateChart,
  validateDataset,
} from "@chartpatch/core";
import {
  type ChartToolResult,
  type ErrorChartToolResult,
  MAX_ERROR_ISSUES,
  MESSAGE_MAX_LENGTH,
  type PreferredType,
  type ToolIssue,
} from "../schemas/result.js";

export interface BuildChartToolResultOptions {
  /** Stable id so a UI can update one Answer card instead of duplicating it. */
  resultId: string;
  /** A proposed spec (untrusted, for example from a model). Validated against the dataset. */
  spec?: unknown;
  /** Used only when no spec is given, to rank suggestions. */
  preferredType?: PreferredType;
}

/**
 * Build a ChartToolResult (SPEC.md §14.2, §14.6) from an application-supplied dataset.
 *
 * - With a spec: validate it. Valid → `complete` with lint warnings. Invalid → `error`
 *   `CHART_INVALID` with structured issues a model can use to repair the spec.
 * - Without a spec: rank suggestions. If the top one needs confirmation, or the table won only
 *   because field roles are ambiguous → `needs-mapping`; otherwise `complete` with the top spec.
 *
 * Never throws for untrusted input and never retries.
 */
export function buildChartToolResult(
  datasetInput: unknown,
  options: BuildChartToolResultOptions,
): ChartToolResult {
  const { resultId } = options;
  const checked = validateDataset(datasetInput);
  if (!checked.ok) {
    const tooLarge = checked.issues.some((i) => i.code === "result-too-large");
    return errorResult(resultId, tooLarge ? "RESULT_TOO_LARGE" : "DATA_INVALID", checked.issues);
  }
  const dataset = checked.value;

  if (options.spec !== undefined) {
    const result = validateChart(dataset, options.spec);
    if (!result.ok) {
      return errorResult(resultId, "CHART_INVALID", result.issues, {
        message: `The chart spec is not valid for dataset "${dataset.id}". Fix the listed issues and call the tool again, or omit the spec to get suggestions.`,
      });
    }
    return {
      schemaVersion: "1",
      resultId,
      status: "complete",
      dataset,
      spec: result.value,
      ...(result.warnings.length > 0 ? { warnings: toToolIssues(result.warnings) } : {}),
    };
  }

  const suggestions = suggestCharts(dataset, {
    preferredType: options.preferredType ?? "auto",
  }).map(boundSuggestion);
  const top = suggestions[0];
  if (!top) return errorResult(resultId, "MAPPING_REQUIRED", []);

  if (needsMapping(top, suggestions)) {
    return { schemaVersion: "1", resultId, status: "needs-mapping", dataset, suggestions };
  }
  return {
    schemaVersion: "1",
    resultId,
    status: "complete",
    dataset,
    spec: top.spec,
    suggestions,
  };
}

/**
 * The top suggestion needs a person (or the model) to confirm a mapping when it carries a
 * confirmation lint or uncertain roles, or when the table only ranks first because every chart
 * candidate is uncertain.
 */
function needsMapping(top: ChartSuggestion, all: ChartSuggestion[]): boolean {
  if (top.requiresConfirmation) return true;
  return (
    top.spec.type === "table" && all.some((s) => s.spec.type !== "table" && s.requiresConfirmation)
  );
}

function errorResult(
  resultId: string,
  code: ErrorCode,
  issues: readonly Issue[],
  overrides: { message?: string } = {},
): ErrorChartToolResult {
  const { code: c, message, retryable } = errorShape(code, overrides);
  return {
    schemaVersion: "1",
    resultId,
    status: "error",
    error: {
      code: c,
      message: clip(message),
      retryable,
      ...(issues.length > 0 ? { issues: toToolIssues(issues) } : {}),
    },
  };
}

function toToolIssues(issues: readonly Issue[]): ToolIssue[] {
  return issues.slice(0, MAX_ERROR_ISSUES).map((i) => ({
    code: i.code.slice(0, 100) || "issue",
    message: clip(i.message) || "Invalid value.",
    ...(i.path
      ? {
          path: i.path
            .slice(0, 20)
            .map((p) => (typeof p === "string" ? p.slice(0, LIMITS.idMaxLength) : p)),
        }
      : {}),
    ...(i.fieldId ? { fieldId: i.fieldId.slice(0, LIMITS.idMaxLength) } : {}),
  }));
}

function boundSuggestion(s: ChartSuggestion): ChartSuggestion {
  return {
    ...s,
    reasons: s.reasons.slice(0, MAX_ERROR_ISSUES).map(clip),
    warnings: s.warnings.slice(0, MAX_ERROR_ISSUES).map(clip),
  };
}

function clip(text: string): string {
  return text.length > MESSAGE_MAX_LENGTH ? `${text.slice(0, MESSAGE_MAX_LENGTH - 1)}…` : text;
}
