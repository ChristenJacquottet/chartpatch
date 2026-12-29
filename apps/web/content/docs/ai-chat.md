---
title: AI chat
description: Zero-row chart tool architecture, 3-tier privacy dial with streaming PII re-hydration, replay protection, failure handling, and SDK-agnostic recipes.
---

# AI chat

In a Chartpatch chat app, the model chooses *what* to query and *how* to chart it, while your server keeps every data row off the model boundary.

Try the interactive walkthrough at [/examples/ai-sdk-starter](/examples/ai-sdk-starter), inspect the standalone templates in `templates/nextjs-ai-sdk-starter/` and `templates/assistant-ui-chat/`, or test specs against sample or browser-only pasted CSV/JSON data (with shareable spec links) in [Studio](/playground).

## Two-tool architecture

Split data retrieval from chart rendering into two server-side tools:

1. **`query` tool (your backend).** Authorizes the current user, runs the parameterized query, validates and stores the `ChartDataset` server-side under an opaque `datasetId`, and returns **only** `{ datasetId, fields, completeness }` (declared field roles, units, aggregations, and completeness — never rows).
2. **`chart` tool (`chartTool` or `@chartpatch/agent`).** Accepts `{ datasetId, spec?, preferredType? }`. On the server, it rechecks access for the current user (`resolveDataset`), validates the proposed `ChartSpec` or ranks suggestions, runs the design lints, and produces a `ChartToolResult`:
   - **To the UI (`AnswerCard`):** the full `ChartToolResult` (including the validated `dataset` and `spec`).
   - **To the model:** the row-free `summarizeChartToolResult(result)` view (field metadata, row count, spec, warnings, or structured `issues`).

Because the model never supplies rows and never receives rows, it cannot hallucinate cell values or bypass row-level authorization.

## Multi-turn replay protection

With Vercel AI SDK (`ai@7`), `chartTool` implements `toModelOutput` so generation sends only the row-free summary to the model while the UI message part keeps the full `ChartToolResult` for rendering.

**Always pass the same `tools` object on replay:**

```ts
import { chartSystemPrompt } from "@chartpatch/agent";
import { chartTool } from "@chartpatch/ai-sdk";
import { convertToModelMessages, streamText } from "ai";

const tools = {
  query,
  chart: chartTool({ resolveDataset: (id) => lookupForUser(user, id) }),
};

const result = streamText({
  model,
  system: chartSystemPrompt({ toolName: "chart" }),
  tools,
  messages: await convertToModelMessages(uiMessages, { tools }),
});
```

- **Why `tools` is mandatory:** On reload, retry, and follow-up turns, `convertToModelMessages(uiMessages, { tools })` re-applies each tool's `toModelOutput`. Omitting `{ tools }` falls back to serializing the raw UI tool output — exposing every row from earlier turns directly into the model prompt.
- **Load server-owned history:** Restore `uiMessages` from server storage scoped to the authenticated user rather than trusting client-submitted tool outputs.
- **Verify with canary leak testing + a positive control:** Seed your synthetic test dataset with distinctive cell values (canaries) and assert across repair, reload, retry, and follow-up turns that zero cell strings appear in any captured model request payload. Then run an offline **positive control** that intentionally calls `convertToModelMessages(uiMessages)` without `{ tools }` and asserts that every planted cell *is* caught — proving your leak detector actually fires.

## 3-tier privacy dial & streaming re-hydration

By default, `chartTool` runs in `privacyMode: "strict-zero-row"` (0 cell values sent to the model). When your app needs narrative explanations over trends or runs against an enterprise ZDR/VPC model, pass `privacyMode` (`"strict-zero-row"` | `"pseudonymized-vault"` | `"aggregated-only"`) into `chartTool(...)` and `chartSystemPrompt(...)`. `toModelOutput` enforces the same mode on both live turns and `convertToModelMessages(uiMessages, { tools })` replays.

With `"pseudonymized-vault"`, create one ephemeral `PrivacyVault` per server session via `createPrivacyVault()`, pass it into `chartTool(...)`, sanitize follow-up user prompts with `vault.sanitizeUserPrompt(...)`, and pipe the streamed LLM output through `vault.createRehydrationStream()` so tokens like `[[E01]]` re-hydrate to real entity names on the fly without exposing real names or exact dollar amounts to the model:

```ts
import { chartSystemPrompt } from "@chartpatch/agent";
import { chartTool, createPrivacyVault } from "@chartpatch/ai-sdk";
import { convertToModelMessages, streamText } from "ai";

const vault = createPrivacyVault();

const tools = {
  query,
  chart: chartTool({
    resolveDataset: (id) => lookupForUser(user, id),
    privacyMode: "pseudonymized-vault",
    vault,
  }),
};

// On follow-up turns, sanitize user text before converting messages for the model:
// `vault.sanitizeUserPrompt(userText)` maps known entities to `[[E01]]`, `[[E02]]`, ...
const result = streamText({
  model,
  system: chartSystemPrompt({
    toolName: "chart",
    privacyMode: "pseudonymized-vault",
  }),
  tools,
  messages: await convertToModelMessages(uiMessages, { tools }),
});

// Transparently resolves [[E01]], [[E02]], ... across arbitrary stream chunk boundaries.
const rehydratedText = result.textStream.pipeThrough(
  vault.createRehydrationStream(),
);
```

- **Custom stream plumbing:** `@chartpatch/agent` also exports `createTokenRehydrationStream` and `createTokenRehydrator` for custom streaming transports outside `PrivacyVault`.
- **Enterprise ZDR / VPC (`"aggregated-only"`):** Pass `privacyMode: "aggregated-only"` to expose bounded pre-aggregated summary rows (`maxRows`, default `50`) while automatically stripping PII/identifier columns and blocking `grain: "raw"` datasets by default.
- **Full comparison & security boundary:** See [Privacy](/docs/privacy) for the 3-mode comparison table, relative magnitude normalization (`index`, `sharePct`, `deltaPct`, `rank`), unknown-token fail-closed policies, and compliance guidance.

## Strict zero-row narration

Keep model-generated prose scoped to what the model was actually given:

- **Scope and structure only.** Let the model describe the report, grouping, and chart choice. Never ask it to quote numbers from rows it cannot see.
- **Put exact figures in the UI.** The chart and its exact-value table render directly from the validated `ChartDataset`.
- **Deterministic server summaries outside model history.** If you want a headline sentence (for example, `"Highest account average: $254.06"`), compute it deterministically on the server from the validated dataset and render it in the UI alongside the card — never append that string to stored `UIMessage` history or model prompts.

## Repeated-failure handling

Invalid specs (for example, requesting a donut chart over `avg` measures) return `status: "error"` with `error.code === "CHART_INVALID"` and structured `error.issues` so the model can repair the spec:

1. **Cap retries.** Allow a small fixed repair budget (for example, one retry per turn) so the model cannot loop indefinitely. Never retry authorization or not-found denials (`RESOURCE_NOT_FOUND`, `UNAUTHORIZED`, `FORBIDDEN`).
2. **Keep `CHART_INVALID` row-free.** By schema contract (`ErrorChartToolResultSchema`), an error result cannot carry a `dataset` or `spec`.
3. **Reauthorize for a `DataTable` fallback.** If repairs still fail with `CHART_INVALID`, re-run your server-side authorized lookup for the stored `datasetId` and render a separate `DataTable` fallback in the UI. Never attach rows to the error result, and never render a fallback table after an access denial.

## Use with any LLM SDK (`@chartpatch/agent`)

`@chartpatch/agent` has no dependency on `ai`. Teams on **AI SDK v6**, **OpenAI**, **Anthropic**, **Gemini**, or custom orchestrators can run the exact same zero-row validation loop with its exported helpers:

### OpenAI, Anthropic, or Gemini SDKs

Register the generated JSON Schema and description as your tool definition, validate and build the full `ChartToolResult` on the server for your UI, and return only `summarizeChartToolResult(result)` in the model's tool-result turn:

```ts
import {
  buildChartToolResult,
  ChartToolInputEnvelopeSchema,
  chartSystemPrompt,
  chartToolDescription,
  summarizeChartToolResult,
  toJsonSchema,
} from "@chartpatch/agent";

// 1. Tool definition (works with OpenAI `parameters`, Anthropic `input_schema`,
//    or Gemini `parametersJsonSchema`).
const chartToolSchema = toJsonSchema("chart-tool-input", {
  target: "draft-7",
  refs: false,
});
const description = chartToolDescription();
const system = chartSystemPrompt({ toolName: "chart" });

// 2. Server-side tool execution when the model calls `chart`.
export async function executeChartCall(
  user: User,
  toolCallId: string,
  rawArgs: unknown,
) {
  const parsed = ChartToolInputEnvelopeSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      forUi: null,
      forModel: { error: "Invalid chart tool arguments." },
    };
  }

  const dataset = await lookupForUser(user, parsed.data.datasetId);
  if (!dataset) {
    const missing = {
      schemaVersion: "1" as const,
      resultId: `chart-${toolCallId}`,
      status: "error" as const,
      error: {
        code: "RESOURCE_NOT_FOUND" as const,
        message: `No dataset with id "${parsed.data.datasetId}" is available.`,
        retryable: false,
      },
    };
    return { forUi: missing, forModel: summarizeChartToolResult(missing) };
  }

  const result = buildChartToolResult(dataset, {
    resultId: `chart-${toolCallId}`,
    ...(parsed.data.spec !== undefined ? { spec: parsed.data.spec } : {}),
    ...(parsed.data.preferredType
      ? { preferredType: parsed.data.preferredType }
      : {}),
  });

  // Render `forUi` in AnswerCard; append ONLY `forModel` to provider message history.
  // Pass `{ privacyMode, vault }` here (and to `chartToolDescription` / `chartSystemPrompt`)
  // to opt into `"pseudonymized-vault"` or `"aggregated-only"` with any SDK.
  return {
    forUi: result,
    forModel: summarizeChartToolResult(result),
  };
}
```

Because `forUi` never enters the provider's message array, multi-turn replay across OpenAI, Anthropic, or Gemini stays row-free by construction.

### AI SDK v6 or custom tool wrappers

If your app is pinned to AI SDK v6 (while `@chartpatch/ai-sdk` targets `ai@7`), wrap the same `@chartpatch/agent` primitives directly in your v6 `tool(...)` definition:

- Pass `toJsonSchema("chart-tool-input", { target: "draft-7", refs: false })` via `jsonSchema(...)` (or validate the envelope with `ChartToolInputEnvelopeSchema` so spec errors reach `buildChartToolResult` and return structured `CHART_INVALID` issues).
- Pass `chartToolDescription()` as the tool description and `chartSystemPrompt({ toolName: "chart" })` in your system prompt.
- Store or stream the full `ChartToolResult` for `AnswerCard` on your UI channel, and return `summarizeChartToolResult(result)` as the model-visible tool output (or via `toModelOutput` when your SDK version supports it).

## Try it and explore

- [AI SDK starter](/examples/ai-sdk-starter): live interactive demo showing each model request, a `donut-not-additive` refusal and repair, repeated-failure `DataTable` fallback, and a deterministic server summary.
- `templates/nextjs-ai-sdk-starter/`: copyable standalone Next.js App Router starter wiring the two-tool Vercel AI SDK loop, multi-provider adapters, and replay-leak tests.
- `templates/assistant-ui-chat/`: copyable standalone `assistant-ui` conversational analytics starter wired to `@chartpatch/assistant-ui`.
- [Studio](/playground): map fields, test specs against sample datasets or 100% browser-only pasted CSV/JSON data, share validated specs via shareable spec links, and export `ChartSpec` JSON without uploading data to a server.
- [Agent guide](/docs/agents): registry installation, `ChartDataset` recipes, and coding-agent setup.
