---
title: Why we stopped sending database rows to LLMs for charts
description: Passing raw query rows through LLM tool calls leaks PII, bloats context, and invites number hallucination. Here is the two-tool zero-row boundary, the Vercel AI SDK replay-leak trap, and how to ship deterministic takeaways.
publishedAt: 2026-12-27
author: Christen Jacquottet
readingTime: 8 min read
tags: AI SDK, Zero-Row Architecture, Security, Generative UI
---

# Why we stopped sending database rows to LLMs for charts

Almost every first prototype of conversational analytics works the same way. You wire a SQL or BI tool to an LLM, run the query, return the rows as JSON in the tool response, and ask the model to call a `render_chart` tool with `data: [...]` copied into the arguments.

It looks great in a three-row demo. Then it hits production and four problems show up at once.

1. **PII and compliance scope explode.** Customer names, emails, account IDs, and revenue figures leave your database and land in third-party model payloads, provider logs, and prompt traces.
2. **Token budgets and latency spiral.** A 500-row query result with eight columns consumes thousands of input tokens on the query turn—and then you pay again in output tokens and latency while the model re-emits those exact same numbers to call your chart component.
3. **Silent number hallucination.** When a language model copies 40 rows into a JSON argument, nothing stops it from rounding a 19-digit ledger value into an IEEE-754 float, dropping three rows at the end, flipping a minus sign, or inventing a `Total` row that was never in SQL.
4. **Row-level authorization drifts over time.** Once raw rows sit inside persisted chat history, every reload, retry, and follow-up replays numbers from earlier turns—even if the user's permissions changed or a client tampered with message state.

The fix is structural, not prompt engineering: **the model should choose *what* to query and *how* to chart it, while your server keeps every data row off the model boundary.**

That is the architecture behind Chartpatch's zero-row AI chat loop. Here is how the boundary works, the subtle Vercel AI SDK replay bug that breaks most implementations, how to run the exact same loop on any provider SDK, and how to still give users written takeaways without showing the model a single row.

## The two-tool boundary

Instead of one tool that returns rows and another that accepts rows, split data retrieval from chart rendering into two server-side tools separated by an opaque `datasetId`.

1. **Your `query` tool (application-owned).** Authenticates the caller, executes a parameterized query, normalizes and validates the output into a `ChartDataset` (for example with `fromRows` from `@chartpatch/core`), stores it server-side scoped to that user, and returns **only** `{ datasetId, fields, completeness }`—declared roles, units, aggregations, and row counts, never `rows`.
2. **The `chart` tool (`chartTool` from `@chartpatch/ai-sdk` or `@chartpatch/agent`).** Accepts `{ datasetId, spec?, preferredType? }`. Inside server-side `execute`, it calls your `resolveDataset(datasetId, context)` callback to re-check authorization, validates the proposed `ChartSpec` against the real dataset (or ranks suggestions via `suggestCharts`), runs design lints, and produces a `ChartToolResult`.

One tool call then splits into **two different outputs**:

- **To the UI (`AnswerCard`):** the full `ChartToolResult`, carrying the validated `dataset` and `spec` so Recharts and the exact-value table render numbers directly from your database.
- **To the model:** the output of `summarizeChartToolResult(result)` from `@chartpatch/agent`—a strict allowlist view containing only structural `ModelSafeField` metadata (`id`, `type`, `role`, `nullable`, units, time grain, aggregation), `rowCount`, `grain`, `completeness`, allowlisted warning codes (`MODEL_SAFE_WARNING_CODES`), a sanitized `ModelSafeSpec` (stripping free-text `title`, `description`, axis labels, and `presentation.series`), and allowlisted `CHART_INVALID` issues (`MODEL_SAFE_ISSUE_CODES`).

Even subtle side channels are stripped: `field.label`, `originalColumnId`, `dataset.warnings[].message`, and `source.resourceLabel` are omitted from the model summary because upstream databases sometimes embed customer names or query text inside column titles and warning messages.

Install the `answer-card` block straight into your repo to render the UI half:

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/answer-card.json
```

## The Vercel AI SDK replay-leak trap

With Vercel AI SDK (`ai@7`), `chartTool({ resolveDataset })` implements `toModelOutput`:

```ts
toModelOutput: ({ output }) => ({
  type: "json",
  value: summarizeChartToolResult(output),
});
```

Teams wire `chartTool` into `streamText`, inspect the first turn's outbound request, verify that zero rows left the server, and ship.

Then Turn 2 happens—a follow-up question ("make it horizontal"), a retry, or a page reload.

Your Next.js route loads `uiMessages` (which *must* carry the full `ChartToolResult` so `AnswerCard` can re-render the chart in the browser) and passes them to `convertToModelMessages(uiMessages)`—**without `{ tools }`**:

```ts
// BUG: omitting `{ tools }` re-serializes every raw UI tool output—including all rows—into the prompt.
const leakedMessages = await convertToModelMessages(uiMessages);
```

When `{ tools }` is omitted, `convertToModelMessages` has no reference to `chart.toModelOutput`. It silently falls back to serializing the raw UI tool output straight into the model prompt. Every row from Turn 1 leaks into Turn 2 without throwing an error.

**Always pass the exact same `tools` object into both `convertToModelMessages` and `streamText`:**

```ts
import { chartSystemPrompt } from "@chartpatch/agent";
import { chartTool } from "@chartpatch/ai-sdk";
import { convertToModelMessages, streamText } from "ai";

export async function POST(request: Request) {
  const user = await requireUser(request);
  const uiMessages = await loadServerOwnedHistory(user, threadId);

  const tools = {
    query: createAuthorizedQueryTool(user),
    chart: chartTool({
      resolveDataset: (datasetId) => lookupAuthorizedDataset(user, datasetId),
    }),
  };

  const result = streamText({
    model,
    system: chartSystemPrompt({ toolName: "chart" }),
    tools,
    messages: await convertToModelMessages(uiMessages, { tools }),
  });

  return result.toUIMessageStreamResponse();
}
```

Two additional hardening rules belong in the same route:

- **Load `uiMessages` from server storage scoped to the authenticated user**, rather than trusting tool outputs submitted by the browser.
- **Cap validation repair retries.** When a model proposes an invalid chart (such as a donut over averages), `chartTool` returns `status: "error"` with `error.code: "CHART_INVALID"` and structured `error.issues` (and zero rows). Allow one repair retry per turn; never retry authorization denials (`RESOURCE_NOT_FOUND`, `UNAUTHORIZED`, `FORBIDDEN`). If retries still fail with `CHART_INVALID`, re-authorize the `datasetId` on the server and render a separate `DataTable` fallback in the UI.

### Canary leak testing and the omit-`tools` positive control

Do not trust code review alone for a data-isolation boundary. Write an automated canary test:

1. Seed a synthetic test dataset with unmistakable sentinel cell values (for example `"CANARY_ACCOUNT_7F91"` and `987654.32`).
2. Run a multi-turn flow covering initial generation, a `CHART_INVALID` repair turn, reload, retry, and a follow-up presentation question.
3. Capture every serialized request payload sent to the model adapter and assert that **zero** canary substrings appear anywhere in the prompt, tool definitions, or tool outputs.
4. **Run an offline positive control** that intentionally calls `convertToModelMessages(uiMessages)` *without* `{ tools }` and asserts that every planted canary *is* detected.

Step 4 matters more than it looks. Without a positive control that proves your detector fails loudly when `{ tools }` is missing, a test harness bug (inspecting the wrong field or mocking the wrong layer) can stay green while leaking production rows.

Chartpatch includes an offline scripted harness (`pnpm benchmark`) that runs scripted chart proposals against synthetic datasets to exercise this validation and leak contract deterministically in CI—it verifies the contract rather than claiming live LLM accuracy scores.

## Running the same zero-row loop on any LLM SDK

`@chartpatch/agent` has no dependency on Vercel's `ai` package. If your stack runs AI SDK v6, the OpenAI SDK, the Anthropic SDK, the Gemini SDK, or an internal orchestrator, you can build the exact same boundary with four exports:

```ts
import {
  buildChartToolResult,
  ChartToolInputEnvelopeSchema,
  chartSystemPrompt,
  chartToolDescription,
  summarizeChartToolResult,
  toJsonSchema,
} from "@chartpatch/agent";

// 1. Register this JSON Schema as your tool definition
//    (OpenAI `parameters`, Anthropic `input_schema`, or Gemini `parametersJsonSchema`).
export const chartToolSchema = toJsonSchema("chart-tool-input", {
  target: "draft-7",
  refs: false,
});
export const description = chartToolDescription();
export const system = chartSystemPrompt({ toolName: "chart" });

// 2. Execute server-side when the model invokes `chart`.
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

  const dataset = await lookupAuthorizedDataset(user, parsed.data.datasetId);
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

  // Stream `forUi` to your AnswerCard UI channel.
  // Append ONLY `forModel` to provider message history.
  return {
    forUi: result,
    forModel: summarizeChartToolResult(result),
  };
}
```

Notice a subtle detail: validating arguments with `ChartToolInputEnvelopeSchema` checks only the envelope (`datasetId`, optional `spec`, optional `preferredType`) instead of rejecting malformed specs at the transport layer. That way, semantic and schema errors inside `spec` reach `buildChartToolResult`, which returns structured `CHART_INVALID` issues the model can fix on its next turn. Because `forUi` never enters the provider's message array, multi-turn replay stays row-free by construction.

## Answering the objection: "But users want written takeaways!"

The most common pushback to zero-row charting is product-driven: *"If the model never sees the numbers, how do we show key takeaways like the top region, percentage share, or period-over-period trend?"*

The mistake is assuming an LLM should compute arithmetic over JSON rows in the first place. Computing leaders, trailers, share concentration, z-score outliers, missing-value counts, and time-series deltas is deterministic math. Doing it in code is faster, cheaper, auditable, and never hallucinates a decimal.

`@chartpatch/core` ships `summarizeInsights(dataset, spec)` specifically for this split:

```ts
import { summarizeInsights } from "@chartpatch/core";

const insights = summarizeInsights(dataset, spec, { locale: "en-US" });
// insights.uiInsights       -> browser-only pills with exact formatted numbers & labels
// insights.modelDescriptors -> closed enum of row-free structural tags for the LLM
```

The return object enforces the same zero-row wall:

- **`uiInsights`** holds browser-only `UiInsight` callouts (`label`, exact locale-formatted `value`, human `detail`, `severity`). Render them directly above or below the chart using the copy-and-own `chart-insights` block (`ChartInsightsStrip`):

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/chart-insights.json
```

  Never append `uiInsights` strings to stored chat history or model prompts.
- **`modelDescriptors`** is a closed enum (`MODEL_INSIGHT_DESCRIPTORS`) of row-free structural tags such as `"has-leader"`, `"trend-up"`, `"concentrated-top-share"`, `"has-outlier"`, `"has-nulls"`, or `"partial-completeness"`. The model can write accurate, grounded framing (*"The series trends upward with a concentrated top category; exact figures are listed in the card and table"*) without ever inventing or leaking a cell value.

## Try the boundary live

- Inspect every model request payload, a live `donut-not-additive` refusal and repair, and a deterministic server summary in the [AI SDK starter](/examples/ai-sdk-starter).
- Watch the Prompt Inspector (`rows sent to model: 0`) alongside live insight pills and zero-refetch presentation edits in the [Analytics Workbench](/examples/workbench).
- Read the full setup reference in [AI chat docs](/docs/ai-chat), or continue to [Seven chart crimes LLMs commit](/blog/seven-chart-crimes-llms-commit-and-how-to-catch-them).
