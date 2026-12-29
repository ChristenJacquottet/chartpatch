import {
  buildChartToolResult,
  type ChartToolInputEnvelope,
  ChartToolInputEnvelopeSchema,
  type ChartToolResult,
  chartToolDescription,
  createPrivacyVault,
  type PrivacyMode,
  type PrivacyVault,
  type SummarizeChartToolResultOptions,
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
  /**
   * Privacy posture enforced by `toModelOutput` on every turn and conversation replay
   * (`convertToModelMessages(..., { tools })`). Defaults to `"strict-zero-row"` (0 cell values sent;
   * 100% backward-compatible).
   */
  privacyMode?: PrivacyMode;
  /**
   * Server-side ephemeral PII token vault used when `privacyMode` is `"pseudonymized-vault"`.
   * Pass a session-scoped vault from `createPrivacyVault()` so you can also sanitize follow-up
   * user prompts (`vault.sanitizeUserPrompt`) and re-hydrate streamed LLM responses
   * (`vault.createRehydrationStream`). If omitted in `"pseudonymized-vault"` mode, a dedicated
   * server-side vault is created per `chartTool()` instance.
   */
  vault?: PrivacyVault;
  /** Maximum rows included in `"pseudonymized-vault"` or `"aggregated-only"` model summaries. Defaults to `50`. */
  maxRows?: number;
  /**
   * In `"pseudonymized-vault"` mode, replace raw numeric/decimal measure magnitudes with relative
   * analytical metrics (`index`, `sharePct`, `deltaPct`, `rank`). Defaults to `true` (or the vault's
   * default when `vault` is passed and this option is omitted).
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
 * `toModelOutput` enforces the configured `privacyMode` on every turn and replay (defaulting to
 * `"strict-zero-row"`, where zero row values ever reach the model); the full result stays in the
 * tool part for your UI.
 */
export function chartTool(options: ChartToolOptions): ChartTool {
  const makeResultId = options.resultId ?? defaultResultId;
  const privacyMode: PrivacyMode = options.privacyMode ?? "strict-zero-row";
  const summaryOptions = buildSummaryOptions(privacyMode, options);

  return tool<ChartToolInputEnvelope, ChartToolResult, NoContext>({
    description:
      options.description ??
      chartToolDescription({
        privacyMode,
        ...(summaryOptions.vault ? { tokenPrefix: summaryOptions.vault.tokenPrefix } : {}),
      }),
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
      value: summarizeChartToolResult(output, summaryOptions) as unknown as JSONValue,
    }),
  });
}

function buildSummaryOptions(
  privacyMode: PrivacyMode,
  options: ChartToolOptions,
): SummarizeChartToolResultOptions {
  if (privacyMode === "pseudonymized-vault") {
    const vault = options.vault ?? createPrivacyVault();
    return {
      privacyMode,
      vault,
      ...(options.maxRows !== undefined ? { maxRows: options.maxRows } : {}),
      ...(options.normalizeMagnitudes !== undefined
        ? { normalizeMagnitudes: options.normalizeMagnitudes }
        : {}),
      ...(options.sensitiveFields !== undefined
        ? { sensitiveFields: options.sensitiveFields }
        : {}),
      ...(options.preserveFields !== undefined ? { preserveFields: options.preserveFields } : {}),
    };
  }
  if (privacyMode === "aggregated-only") {
    return {
      privacyMode,
      ...(options.maxRows !== undefined ? { maxRows: options.maxRows } : {}),
      ...(options.sensitiveFields !== undefined
        ? { sensitiveFields: options.sensitiveFields }
        : {}),
      ...(options.allowRawGrain !== undefined ? { allowRawGrain: options.allowRawGrain } : {}),
    };
  }
  return {};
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
