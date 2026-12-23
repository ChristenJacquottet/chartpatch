import {
  ChartDatasetSchema,
  ChartEditSchema,
  ChartSpecSchema,
  FieldSchema,
  IdSchema,
  PresentationSchema,
} from "@chartpatch/core";
import * as z from "zod/mini";
import { ConversationEventSchema } from "./events/conversation.js";
import {
  ChartSuggestionSchema,
  ChartToolInputSchema,
  ChartToolResultSchema,
} from "./schemas/result.js";

/** Published schema names. The web app serves each at `/schema/v1/<name>.json`. */
export const JSON_SCHEMA_NAMES = [
  "chart-spec",
  "chart-edit",
  "chart-tool-result",
  "chart-tool-input",
  "chart-dataset",
  "conversation-event",
] as const;
export type JsonSchemaName = (typeof JSON_SCHEMA_NAMES)[number];

const SOURCES = {
  "chart-spec": ChartSpecSchema,
  "chart-edit": ChartEditSchema,
  "chart-tool-result": ChartToolResultSchema,
  "chart-tool-input": ChartToolInputSchema,
  "chart-dataset": ChartDatasetSchema,
  "conversation-event": ConversationEventSchema,
} as const;

const TITLES: Record<JsonSchemaName, string> = {
  "chart-spec": "Chartpatch ChartSpec v1",
  "chart-edit": "Chartpatch ChartEdit v1",
  "chart-tool-result": "Chartpatch ChartToolResult v1",
  "chart-tool-input": "Chartpatch chart tool input v1",
  "chart-dataset": "Chartpatch ChartDataset v1",
  "conversation-event": "Chartpatch conversation event v1",
};

export type JsonSchema = Record<string, unknown>;
export interface JsonSchemaOptions {
  /** JSON Schema dialect. Default `draft-2020-12`; some model providers expect `draft-7`. */
  target?: "draft-2020-12" | "draft-7";
  /**
   * `true` (default) moves named shared subschemas (`Id`, `ChartSpec`, `ChartDataset`, …) into
   * `$defs`; `false` inlines everything, for consumers that cannot resolve `$ref`.
   */
  refs?: boolean;
}

/** Shared subschemas that get a readable `$defs` name. */
const NAMED: readonly [z.core.$ZodType, string][] = [
  [IdSchema, "Id"],
  [PresentationSchema, "Presentation"],
  [ChartSpecSchema, "ChartSpec"],
  [ChartDatasetSchema, "ChartDataset"],
  [FieldSchema, "Field"],
  [ChartSuggestionSchema, "ChartSuggestion"],
];

/**
 * Generate one JSON Schema from its runtime schema. Refinements that JSON Schema cannot express
 * (markup and URL checks, cross-field rules) are enforced only by the runtime validators, so
 * always validate with core or this package as well.
 */
export function toJsonSchema(name: JsonSchemaName, options: JsonSchemaOptions = {}): JsonSchema {
  const root = SOURCES[name];
  const metadata = z.registry<{ id: string }>();
  if (options.refs !== false) {
    // The root itself is never registered, so it stays at the top level instead of a `$ref`.
    for (const [schema, id] of NAMED) if (schema !== root) metadata.add(schema, { id });
  }
  const schema = z.toJSONSchema(root, {
    target: options.target ?? "draft-2020-12",
    io: "input",
    reused: "inline",
    metadata,
  }) as JsonSchema;
  const { $schema, ...rest } = schema;
  return { $schema, title: TITLES[name], ...rest };
}

/** Every published JSON Schema keyed by name (SPEC.md §8, §14.6, §16.1). */
export function toJsonSchemas(options: JsonSchemaOptions = {}): Record<JsonSchemaName, JsonSchema> {
  return Object.fromEntries(
    JSON_SCHEMA_NAMES.map((name) => [name, toJsonSchema(name, options)]),
  ) as Record<JsonSchemaName, JsonSchema>;
}

/** Stable file serialization used for the committed `schemas/v1/*.json` files. */
export function serializeJsonSchema(schema: JsonSchema): string {
  return `${JSON.stringify(schema, null, 2)}\n`;
}
