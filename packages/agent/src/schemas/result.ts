import {
  CHART_TYPES,
  ChartDatasetSchema,
  ChartSpecSchema,
  type ChartSuggestion,
  ERROR_CODES,
  IdSchema,
  LIMITS,
} from "@chartpatch/core";
import * as z from "zod/mini";

/** Upper bound for error and issue messages carried in a tool result or event. */
export const MESSAGE_MAX_LENGTH = 2000;
/** Upper bound for structured issues attached to one error. */
export const MAX_ERROR_ISSUES = 50;

const Message = z.string().check(z.minLength(1), z.maxLength(MESSAGE_MAX_LENGTH));
const Note = z.string().check(z.maxLength(MESSAGE_MAX_LENGTH));
const Notes = z.array(Note).check(z.maxLength(MAX_ERROR_ISSUES));

/** Mirrors core's `ChartSuggestion` interface as a runtime schema. */
export const ChartSuggestionSchema = z.strictObject({
  spec: ChartSpecSchema,
  score: z.number(),
  reasons: Notes,
  warnings: Notes,
  requiresConfirmation: z.boolean(),
});
// Compile-time guard: the schema and core's interface must stay identical.
type _SuggestionMatchesCore = [z.infer<typeof ChartSuggestionSchema>] extends [ChartSuggestion]
  ? [ChartSuggestion] extends [z.infer<typeof ChartSuggestionSchema>]
    ? true
    : never
  : never;
const _suggestionCheck: _SuggestionMatchesCore = true;
void _suggestionCheck;

export const ErrorCodeSchema = z.enum(ERROR_CODES);

/** A validation finding a model can act on: stable code, message, and the path that failed. */
export const ToolIssueSchema = z.strictObject({
  code: z.string().check(z.minLength(1), z.maxLength(100)),
  message: Message,
  path: z.optional(
    z
      .array(z.union([z.string().check(z.maxLength(LIMITS.idMaxLength)), z.int()]))
      .check(z.maxLength(20)),
  ),
  fieldId: z.optional(z.string().check(z.maxLength(LIMITS.idMaxLength))),
});
export type ToolIssue = z.infer<typeof ToolIssueSchema>;

/** Lint finding attached to a complete result: a warning, never a failure. */
export const ToolWarningSchema = ToolIssueSchema;

export const ChartToolErrorSchema = z.strictObject({
  code: ErrorCodeSchema,
  message: Message,
  retryable: z.boolean(),
  /** Structured findings so a model can repair its input. Present for validation errors. */
  issues: z.optional(z.array(ToolIssueSchema).check(z.maxLength(MAX_ERROR_ISSUES))),
});
export type ChartToolError = z.infer<typeof ChartToolErrorSchema>;

const common = { schemaVersion: z.literal("1"), resultId: IdSchema };
const suggestions = z.array(ChartSuggestionSchema).check(z.maxLength(20));

export const CompleteChartToolResultSchema = z.strictObject({
  ...common,
  status: z.literal("complete"),
  dataset: ChartDatasetSchema,
  spec: ChartSpecSchema,
  suggestions: z.optional(suggestions),
  /** Design lint warnings for `spec` (codes from core `LINT_CODES`). */
  warnings: z.optional(z.array(ToolWarningSchema).check(z.maxLength(MAX_ERROR_ISSUES))),
});

export const NeedsMappingChartToolResultSchema = z.strictObject({
  ...common,
  status: z.literal("needs-mapping"),
  dataset: ChartDatasetSchema,
  suggestions: suggestions.check(z.minLength(1)),
});

/** Strict: an error result cannot carry a dataset or spec. */
export const ErrorChartToolResultSchema = z.strictObject({
  ...common,
  status: z.literal("error"),
  error: ChartToolErrorSchema,
});

/** SPEC.md §14.2. Discriminated on `status`; impossible mixed states fail validation. */
export const ChartToolResultSchema = z.discriminatedUnion("status", [
  CompleteChartToolResultSchema,
  NeedsMappingChartToolResultSchema,
  ErrorChartToolResultSchema,
]);
export type ChartToolResult = z.infer<typeof ChartToolResultSchema>;
export type CompleteChartToolResult = z.infer<typeof CompleteChartToolResultSchema>;
export type NeedsMappingChartToolResult = z.infer<typeof NeedsMappingChartToolResultSchema>;
export type ErrorChartToolResult = z.infer<typeof ErrorChartToolResultSchema>;

export const PreferredTypeSchema = z.enum(["auto", ...CHART_TYPES]);
export type PreferredType = z.infer<typeof PreferredTypeSchema>;

/**
 * Tool input (SPEC.md §14.6). The model names an application dataset by id and may propose a
 * spec; it never supplies rows. Strict: unknown keys fail.
 */
export const ChartToolInputSchema = z.strictObject({
  datasetId: IdSchema,
  spec: z.optional(ChartSpecSchema),
  preferredType: z.optional(PreferredTypeSchema),
});
export type ChartToolInput = z.infer<typeof ChartToolInputSchema>;

/**
 * The tool input envelope: same keys as `ChartToolInputSchema`, but `spec` is left unchecked so
 * that `buildChartToolResult` can validate it and return structured, repairable issues instead
 * of a transport-level schema failure. Use it only in front of `buildChartToolResult`.
 */
export const ChartToolInputEnvelopeSchema = z.strictObject({
  datasetId: IdSchema,
  spec: z.optional(z.unknown()),
  preferredType: z.optional(PreferredTypeSchema),
});
export type ChartToolInputEnvelope = z.infer<typeof ChartToolInputEnvelopeSchema>;
