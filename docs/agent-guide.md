---
title: Agents
description: Recipes for coding agents and AI apps that install and use Chartpatch.
---

# Agent guide

This guide is for coding agents that install Chartpatch into someone's app, and for AI apps whose model charts data. Contributor rules for this repository are in `AGENTS.md`.

## Discover and install

- **Direct URL.** One command, nothing to configure: `pnpm dlx shadcn@4.23.0 add https://chartpatch.dev/r/<item>.json`.
- **Registry namespace.** Add `"registries": { "@chartpatch": "https://chartpatch.dev/r/{name}.json" }` to `components.json`, then run `pnpm dlx shadcn@4.23.0 add @chartpatch/<item>`. `@chartpatch/<item>` resolves only after that entry exists. For a local checkout, use the origin of the local docs server (`pnpm dev`, port 3000 by default).
- **shadcn MCP server.** Run `pnpm dlx shadcn@4.23.0 mcp init --client <tool>`. With the namespace configured, the agent can search and install `@chartpatch` items. For zero-row chart tools and interactive `ui://` MCP Apps views, see `/docs/mcp` (`@chartpatch/mcp`).
- **Skill.** `skills/chartpatch/SKILL.md` in the repository holds these recipes in Agent Skills format.
- **Items (27):** presentations `bar-basic`, `bar-grouped`, `bar-stacked`, `line-time-series`, `area-time-series`, `donut-share`, `scatter-correlation`, `kpi-single`, `kpi-trend`, `data-table`, `combo-bar-line`, `funnel-conversion`, `waterfall-variance`, `heatmap-matrix`; product blocks `analytics-workbench`, `analytics-overview`, `answer-card`, `analytics-chat`; primitives `chart-card`, `chart-data-table`, `chart-defs`, `chart-insights`, `chart-toolbar`, `chart-view`, `field-mapping`; themes `chartpatch-theme` (chart colors only) and `chartpatch-lilac` (replaces every shadcn color token; install it only when asked).
- **Machine-readable docs:** `/llms.txt`, `/llms-full.txt`, a `.md` twin of every docs and gallery page, and JSON Schemas under `/schema/v1/`.

## Recipe: render my dataset

1. Build a `ChartDataset` on the server: `schemaVersion: "1"`; fields with `id`, `label`, `type`, `role`, and `nullable`; `unit` + `currency` for money; rows keyed by field id; `completeness`; `source`. Or normalize rows directly with zero extra dependencies using `@chartpatch/core/adapters` (`fromRows`, `fromColumnar`, `fromCubeResponse`, `fromMetabaseDataset`) — see `/docs/adapters`.
2. Validate it at the boundary: `validateDataset(input)` returns `{ ok, value | issues }`.
3. Let Chartpatch choose (`suggestCharts(dataset)[0].spec`) or write a `ChartSpec`. Optionally compute browser-only takeaways and row-free `modelDescriptors` with `summarizeInsights(dataset, spec)` and render `<ChartInsightsStrip />` (`chart-insights`).
4. Render the block that matches the spec type, for example `<LineTimeSeries dataset={dataset} spec={spec} />`.

Common errors: duplicate keys (aggregate first), a KPI over many rows, a donut over partial data, an unsupported variant. Each comes back as an issue with a message that says what to do.

## Recipe: let my model chart my data (AI SDK)

**Always pass `tools` on replay.** Use `convertToModelMessages(uiMessages, { tools })` on reload, retry and follow-up, with the same object used for generation. Omitting it can expose every cell in a previous UI tool result. Load the authenticated user's history on the server.

Start with the two-tool Next.js example at `/examples/ai-sdk-starter`. The server-side `query` tool stores authorized rows and returns an opaque `datasetId`, field roles, units, aggregations and completeness. The application supplies `lookupForUser` to recheck access for each chart.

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

**Strict zero-row narration.** Describe scope and structure only. Never quote a cell. Put figures in the chart and exact table. Compute optional numeric summaries deterministically on the server and render them outside model history. Test that planted cell values stay out of every prompt, then omit `tools` in an offline control to verify the detector.

- The model names a `datasetId` and may propose a `spec`. It never supplies rows.
- The tool validates the spec, runs the design lints, and returns a `ChartToolResult`:
  - `complete`: dataset + spec;
  - `needs-mapping`: dataset + suggestions;
  - `error`: code, message, retryable, issues.
- The model receives a row-free summary. Render the tool part with the same blocks.
- For the full architecture, canary replay testing, and repeated-failure fallback details, see `/docs/ai-chat` and the interactive walkthrough at `/examples/ai-sdk-starter`. To inspect specs against sample or browser-only pasted CSV/JSON data, use Studio at `/playground`.

## Recipe: use `@chartpatch/agent` with any LLM SDK (OpenAI, Anthropic, Gemini, AI SDK v6)

If you are on AI SDK v6 or another provider SDK, `@chartpatch/agent` gives you the exact same zero-row loop without depending on `ai@7`:

```ts
import {
  buildChartToolResult,
  chartSystemPrompt,
  chartToolDescription,
  summarizeChartToolResult,
  toJsonSchema,
} from "@chartpatch/agent";

const parameters = toJsonSchema("chart-tool-input", { target: "draft-7", refs: false });
const description = chartToolDescription();
const system = chartSystemPrompt({ toolName: "chart" });

// On tool call: authorize `datasetId` on the server, render `result` in the UI,
// and append ONLY `forModel` to the provider's message history.
const result = buildChartToolResult(authorizedDataset, {
  resultId: `chart-${toolCallId}`,
  spec: args.spec,
  preferredType: args.preferredType,
});
const forModel = summarizeChartToolResult(result);
```

See `/docs/ai-chat` for a complete handler with envelope validation and `RESOURCE_NOT_FOUND` handling.

## Optional: the experimental ThoughtSpot adapter (v0.2)

`@chartpatch/thoughtspot` is an optional, experimental adapter. It is not part of the v0.1 packages. Status: fixture-only, live validation pending. Nothing above depends on it.

- **Connect a saved Answer.** The adapter is server-only: keep ThoughtSpot code in server modules, and never import it from client components. The browser calls your gateway with an application resource key, and the gateway authorizes the user and returns a dataset. See `/docs/thoughtspot`.
- **Render a Spotter result in chat.** A Spotter answer is resolved through the generated-answer CSV export (`session_identifier`, `generation_number`), never through the saved-Answer route. Show the `ChartSkeleton` while it loads, then the card once.

## Never

- Execute model-written code or pass raw Recharts or ECharts options. ChartSpec is the only contract.
- Fill missing values with zero, sum duplicate rows, or guess a currency from a column name.
- Put data-source secrets or tokens in client code.
