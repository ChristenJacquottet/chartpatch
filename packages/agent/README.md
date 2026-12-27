# @chartpatch/agent

Provider-neutral agent contracts for Chartpatch: the portable chart tool result, the tool input, the conversation event protocol, JSON Schemas, and generated model instructions.

```bash
pnpm add @chartpatch/agent @chartpatch/core
```

## Build a tool result

```ts
import { buildChartToolResult, summarizeChartToolResult } from "@chartpatch/agent";

// `dataset` comes from your application (after your own authorization), never from a model.
const result = buildChartToolResult(dataset, { resultId: "answer-1", spec: modelProposedSpec });

switch (result.status) {
  case "complete":      // render result.spec over result.dataset; result.warnings holds lint findings
  case "needs-mapping": // offer result.suggestions and the table; ask which fields to use
  case "error":         // result.error.code, message, retryable, and issues (for CHART_INVALID)
}

// Send a model only the row-free summary: field metadata, counts, specs, findings.
const forModel = summarizeChartToolResult(result);
```

Without a spec, `buildChartToolResult` ranks suggestions with `suggestCharts`. It returns `needs-mapping` when the top suggestion needs confirmation or when the table ranks first only because field roles are ambiguous.

## Schemas

| Export | Purpose |
| --- | --- |
| `ChartToolResultSchema` | `complete` / `needs-mapping` / `error`, discriminated on `status` |
| `ChartToolInputSchema` | `{ datasetId, spec?, preferredType? }`, strict |
| `ConversationEventSchema` | `status`, `text-delta`, `chart-ready`, `mapping-required`, `error`, `cancelled`, `complete` |
| `ChartSuggestionSchema` | Runtime schema for core's `ChartSuggestion` |
| `ChartEditSchema` | Re-exported from `@chartpatch/core` |

## JSON Schemas

`toJsonSchemas()` returns `chart-spec`, `chart-edit`, `chart-tool-result`, `chart-tool-input`, `chart-dataset`, and `conversation-event`. The generated files are committed in `schemas/v1/` and exported as `@chartpatch/agent/schemas/v1/<name>.json`. The Chartpatch web app serves them at `/schema/v1/<name>.json`. The files carry no `$id` yet.

JSON Schema cannot express every runtime rule (for example, no markup or URLs in titles, and field references that must exist in the dataset). Always validate with `buildChartToolResult` or core's validators as well.

## Model instructions

`chartToolDescription()` and `chartSystemPrompt({ toolName })` are generated from core's chart types, variants, palettes, lint codes, and limits, so prompts cannot drift from validation.

## Use with any LLM SDK (OpenAI, Anthropic, Gemini, AI SDK v6)

`@chartpatch/agent` has no dependency on `ai`. Use the same zero-row validation loop with any provider SDK:

```ts
import {
  buildChartToolResult,
  chartSystemPrompt,
  chartToolDescription,
  summarizeChartToolResult,
  toJsonSchema,
} from "@chartpatch/agent";

// Register the schema + description on your OpenAI, Anthropic, Gemini, or AI SDK v6 tool.
const parameters = toJsonSchema("chart-tool-input", { target: "draft-7", refs: false });
const description = chartToolDescription();
const system = chartSystemPrompt({ toolName: "chart" });

// On tool call: resolve `datasetId` with your own authorization, build the full result for your
// UI, and send ONLY the row-free summary back to the model's conversation history.
const result = buildChartToolResult(authorizedDataset, {
  resultId: `chart-${toolCallId}`,
  spec: args.spec,
  preferredType: args.preferredType,
});
const forModel = summarizeChartToolResult(result);
```

See `@chartpatch/ai-sdk` for a ready-made Vercel AI SDK (`ai@7`) tool. MIT licensed.
