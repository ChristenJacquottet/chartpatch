import {
  ChartToolInputEnvelopeSchema,
  chartToolDescription,
  PreferredTypeSchema,
  toJsonSchema,
} from "@chartpatch/agent";
import { CHART_TYPES, IdSchema } from "@chartpatch/core";
import * as z from "zod/mini";
import { MCP_APP_VIEW_URI, type McpToolDefinition } from "./types.js";

export const ChartProposeInputSchema = ChartToolInputEnvelopeSchema;
export type ChartProposeInput = z.infer<typeof ChartProposeInputSchema>;

export const ChartSuggestInputSchema = z.strictObject({
  datasetId: IdSchema,
  preferredType: z.optional(PreferredTypeSchema),
  maxSuggestions: z.optional(z.int().check(z.gte(1), z.lte(20))),
});
export type ChartSuggestInput = z.infer<typeof ChartSuggestInputSchema>;

export const ChartEditInputSchema = z.strictObject({
  resultId: IdSchema,
  edit: z.unknown(),
});
export type ChartEditInput = z.infer<typeof ChartEditInputSchema>;

export const ChartInsightsByResultSchema = z.strictObject({
  resultId: IdSchema,
});

export const ChartInsightsBySpecSchema = z.strictObject({
  datasetId: IdSchema,
  spec: z.unknown(),
});

export const ChartInsightsInputSchema = z.union([
  ChartInsightsByResultSchema,
  ChartInsightsBySpecSchema,
]);
export type ChartInsightsInput = z.infer<typeof ChartInsightsInputSchema>;

function stripSchemaMeta(schema: Record<string, unknown>): Record<string, unknown> {
  const { $schema: _s, title: _t, ...rest } = schema;
  return rest;
}

/** Build the MCP `tools/list` definitions dynamically from core and agent schemas. */
export function buildToolDefinitions(): McpToolDefinition[] {
  const proposeSchema = stripSchemaMeta(
    toJsonSchema("chart-tool-input", { target: "draft-7", refs: false }),
  );
  const editSchema = stripSchemaMeta(
    toJsonSchema("chart-edit", { target: "draft-7", refs: false }),
  );
  const specSchema = stripSchemaMeta(
    toJsonSchema("chart-spec", { target: "draft-7", refs: false }),
  );

  return [
    {
      name: "chart_propose",
      description: `${chartToolDescription()}\n\nReturns a strictly row-free, model-safe summary, structural modelDescriptors, and a ui://chartpatch/chart/<resultId> MCP Apps resource URI when complete.`,
      inputSchema: proposeSchema,
      annotations: {
        title: "Propose or suggest a chart",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          resourceUri: MCP_APP_VIEW_URI,
        },
      },
    },
    {
      name: "chart_suggest",
      description:
        "Inspect a server-held dataset by id and return strictly row-free, model-safe field metadata plus ranked structural ChartSpec candidates, warningCodes, and requiresConfirmation flags. Never returns rows, cell values, or free-text labels.",
      inputSchema: {
        type: "object",
        properties: {
          datasetId: {
            type: "string",
            minLength: 1,
            description: "Application dataset identifier resolved on the server.",
          },
          preferredType: {
            type: "string",
            enum: ["auto", ...CHART_TYPES],
            description: 'Optional preferred chart type to rank first, or "auto".',
          },
          maxSuggestions: {
            type: "integer",
            minimum: 1,
            maximum: 20,
            description: "Maximum number of ranked suggestions to return (default 5).",
          },
        },
        required: ["datasetId"],
        additionalProperties: false,
      },
      annotations: {
        title: "Suggest charts for a dataset",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: "chart_edit",
      description:
        "Apply a presentation edit (setTitle, setLegend, setPalette, setVariant, setSort, replaceSpec) in place on a principal-owned chart resultId after reauthorizing dataset access. Invalid edits leave the previous spec intact and return repairable CHART_INVALID issues. Never returns rows or cell values.",
      inputSchema: {
        type: "object",
        properties: {
          resultId: {
            type: "string",
            minLength: 1,
            description: "Result id returned by a previous chart_propose call.",
          },
          edit: editSchema,
        },
        required: ["resultId", "edit"],
        additionalProperties: false,
      },
      annotations: {
        title: "Edit chart presentation",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          resourceUri: MCP_APP_VIEW_URI,
        },
      },
    },
    {
      name: "chart_insights",
      description:
        "Compute strictly row-free structural insight tags (modelDescriptors) for a principal-owned resultId or a (datasetId, spec) pair after dataset authorization. Never returns formatted UI callouts, cell text, or row numbers.",
      inputSchema: {
        type: "object",
        properties: {
          resultId: {
            type: "string",
            minLength: 1,
            description: "Existing chart resultId to inspect (mutually exclusive with datasetId).",
          },
          datasetId: {
            type: "string",
            minLength: 1,
            description: "Dataset id resolved on the server (requires spec).",
          },
          spec: specSchema,
        },
        additionalProperties: false,
      },
      annotations: {
        title: "Get row-free chart insights",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
  ];
}
