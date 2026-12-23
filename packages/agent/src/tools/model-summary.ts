import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import type { ChartToolError, ChartToolResult, ToolIssue } from "../schemas/result.js";

/** What a model may see about a dataset: field metadata and counts, never row values. */
export interface DatasetSummary {
  id: string;
  fields: ChartDataset["fields"];
  rowCount: number;
  grain: ChartDataset["grain"];
  completeness: ChartDataset["completeness"];
  warnings: ChartDataset["warnings"];
}

export interface ChartToolResultSummary {
  schemaVersion: "1";
  resultId: string;
  status: ChartToolResult["status"];
  dataset?: DatasetSummary;
  spec?: ChartSpec;
  warnings?: ToolIssue[];
  suggestions?: {
    spec: ChartSpec;
    reasons: string[];
    warnings: string[];
    requiresConfirmation: boolean;
  }[];
  error?: ChartToolError;
}

/**
 * The model-facing view of a ChartToolResult (SPEC.md §14.2, §14.6). Rows are removed: the
 * model gets field metadata, counts, specs, and findings. The full result, with rows, stays
 * with the application and its UI.
 */
export function summarizeChartToolResult(result: ChartToolResult): ChartToolResultSummary {
  const head = { schemaVersion: "1" as const, resultId: result.resultId, status: result.status };
  switch (result.status) {
    case "error":
      return { ...head, error: result.error };
    case "needs-mapping":
      return {
        ...head,
        dataset: summarizeDataset(result.dataset),
        suggestions: result.suggestions.map(summarizeSuggestion),
      };
    case "complete":
      return {
        ...head,
        dataset: summarizeDataset(result.dataset),
        spec: result.spec,
        ...(result.warnings ? { warnings: result.warnings } : {}),
        ...(result.suggestions ? { suggestions: result.suggestions.map(summarizeSuggestion) } : {}),
      };
  }
}

export function summarizeDataset(dataset: ChartDataset): DatasetSummary {
  return {
    id: dataset.id,
    fields: dataset.fields,
    rowCount: dataset.rows.length,
    grain: dataset.grain,
    completeness: dataset.completeness,
    warnings: dataset.warnings,
  };
}

function summarizeSuggestion(s: {
  spec: ChartSpec;
  reasons: string[];
  warnings: string[];
  requiresConfirmation: boolean;
}) {
  return {
    spec: s.spec,
    reasons: s.reasons,
    warnings: s.warnings,
    requiresConfirmation: s.requiresConfirmation,
  };
}
