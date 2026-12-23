import {
  buildChartToolResult,
  type ChartToolInputEnvelope,
  ChartToolInputEnvelopeSchema,
  type ChartToolResult,
  chartToolDescription,
  summarizeChartToolResult,
  toJsonSchema,
} from "@chartpatch/agent";
import { ChartpatchError, type ErrorCode, errorShape, IdSchema } from "@chartpatch/core";
import { type JSONSchema7, type JSONValue, jsonSchema, type Tool, tool } from "ai";

export interface ResolveDatasetContext {
  toolCallId: string;
  abortSignal?: AbortSignal;
}

export interface ChartToolOptions {
  /**
   * Resolve a dataset id on the server, after your own authorization. Return `undefined` or
   * `null` for an unknown or unauthorized id; the tool answers `RESOURCE_NOT_FOUND`. The returned
   * dataset is validated before use. Throw a `ChartpatchError` to report a specific code.
   */
  resolveDataset: (datasetId: string, context: ResolveDatasetContext) => unknown | Promise<unknown>;
  /** Override the generated tool description. */
  description?: string;
  /** Result id for a tool call. Defaults to `chart-<toolCallId>`. */
  resultId?: (toolCallId: string) => string;
}

/** The tool takes no AI SDK runtime context. */
export type NoContext = Record<string, never>;

export type ChartTool = Tool<ChartToolInputEnvelope, ChartToolResult, NoContext>;

/**
 * A Vercel AI SDK tool that charts an application-held dataset (SPEC.md §14.6).
 *
 * `execute` resolves the dataset through `resolveDataset`, validates the proposed spec or ranks
 * suggestions, runs the design lints, and returns a ChartToolResult. Invalid specs come back as
 * structured `CHART_INVALID` results so the model can repair them; nothing is retried.
 *
 * The model receives a row-free summary (`toModelOutput`); the full result, with rows, stays in
 * the tool part for your UI.
 */
export function chartTool(options: ChartToolOptions): ChartTool {
  const makeResultId = options.resultId ?? defaultResultId;
  return tool<ChartToolInputEnvelope, ChartToolResult, NoContext>({
    description: options.description ?? chartToolDescription(),
    // The model sees the full ChartSpec schema; only the envelope is checked here so that spec
    // problems reach `execute` and return as repairable issues instead of a transport error.
    inputSchema: jsonSchema<ChartToolInputEnvelope>(
      () => toJsonSchema("chart-tool-input", { target: "draft-7", refs: false }) as JSONSchema7,
      {
        validate: (value) => {
          const parsed = ChartToolInputEnvelopeSchema.safeParse(value);
          return parsed.success
            ? { success: true, value: parsed.data }
            : { success: false, error: new Error(parsed.error.message) };
        },
      },
    ),
    execute: async (input, { toolCallId, abortSignal }) => {
      const resultId = makeResultId(toolCallId);
      let dataset: unknown;
      try {
        dataset = await options.resolveDataset(input.datasetId, {
          toolCallId,
          ...(abortSignal ? { abortSignal } : {}),
        });
      } catch (cause) {
        return errorResult(
          resultId,
          cause instanceof ChartpatchError ? cause.code : "INTERNAL_ERROR",
        );
      }
      if (dataset === undefined || dataset === null) {
        return errorResult(resultId, "RESOURCE_NOT_FOUND", {
          message: `No dataset with id "${input.datasetId}" is available.`,
        });
      }
      return buildChartToolResult(dataset, {
        resultId,
        ...(input.spec !== undefined ? { spec: input.spec } : {}),
        ...(input.preferredType ? { preferredType: input.preferredType } : {}),
      });
    },
    toModelOutput: ({ output }) => ({
      type: "json",
      value: summarizeChartToolResult(output) as unknown as JSONValue,
    }),
  });
}

function defaultResultId(toolCallId: string): string {
  const id = `chart-${toolCallId}`.replace(/\s+/g, "_").slice(0, 200);
  return IdSchema.safeParse(id).success ? id : `chart-${globalThis.crypto.randomUUID()}`;
}

/** Safe, default messages only: never echo upstream error text to the model. */
function errorResult(
  resultId: string,
  code: ErrorCode,
  overrides: { message?: string } = {},
): ChartToolResult {
  const { message, retryable } = errorShape(code, overrides);
  return { schemaVersion: "1", resultId, status: "error", error: { code, message, retryable } };
}
