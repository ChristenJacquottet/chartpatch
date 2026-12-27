---
name: chartpatch
description: Install and use Chartpatch React chart blocks (shadcn registry, Recharts) in a project. Use when asked to add a chart, dashboard card, KPI, or AI-chat chart with Chartpatch, or to render a ChartDataset/ChartSpec.
---

# Chartpatch

1. **Detect the setup.** Find `components.json`. If it's missing, the project needs shadcn first: `pnpm dlx shadcn@4.23.0 init`.
2. **Pick the install form.** The direct URL needs no setup: `pnpm dlx shadcn@4.23.0 add https://chartpatch.dev/r/<item>.json`. To install by name instead, first merge `"@chartpatch": "https://chartpatch.dev/r/{name}.json"` into `registries` in `components.json`; `@chartpatch/<item>` does not resolve without it. For a local checkout of the registry, use the origin of its docs server (`pnpm dev`, port 3000 by default).
3. **Install.** Run the command from step 2 (by name: `pnpm dlx shadcn@4.23.0 add @chartpatch/<item>`), matching the item to the data shape (27 items total):
   - one category + measure → `bar-basic`;
   - two categories → `bar-grouped` or, for additive parts, `bar-stacked`;
   - dates → `line-time-series` or `area-time-series`;
   - bars + line (with explicit dual-axis labels when units differ) → `combo-bar-line`;
   - ordered stage conversion → `funnel-conversion`;
   - opening/delta/subtotal/total variance bridge → `waterfall-variance`;
   - 2D category/time intensity matrix → `heatmap-matrix`;
   - shares of a complete total → `donut-share`;
   - two numbers → `scatter-correlation`;
   - one value → `kpi-single`, or with history `kpi-trend`;
   - exact values → `data-table`;
   - deterministic browser-only takeaway pills → `chart-insights`;
   - product compositions → `analytics-workbench`, `analytics-overview`, `answer-card`, `analytics-chat`;
   - primitives & themes → `chart-card`, `chart-data-table`, `chart-defs`, `chart-toolbar`, `chart-view`, `field-mapping`, `chartpatch-theme`, `chartpatch-lilac`.
4. **Data contract.** Build a `ChartDataset` on the server (`schemaVersion: "1"`, typed fields with roles and units, rows keyed by field id, completeness, source) and validate it with `validateDataset` from `@chartpatch/core`, or normalize SQL/ORM/BI payloads directly with `@chartpatch/core/adapters` (`fromRows`, `fromColumnar`, `fromCubeResponse`, `fromMetabaseDataset` — zero extra runtime dependencies). Never invent rows. Never guess currencies.
5. **Spec & insights.** Write a `ChartSpec`, or use `suggestCharts(dataset)[0].spec`. Fix validation issues rather than loosening data. Use `summarizeInsights(dataset, spec)` for browser-only `uiInsights` pills and strictly row-free `modelDescriptors`.
6. **Server/client boundary.** Blocks are client components. Data access and secrets stay on the server.
7. **AI apps & MCP.** Use the two-tool pattern: a server-side `query` tool stores authorized rows and returns an opaque `datasetId` plus declared field metadata and completeness, then `chartTool({ resolveDataset })` from `@chartpatch/ai-sdk` resolves rows on the server and validates the spec; the model never supplies or sees rows.
   - **Replay warning:** Always pass the same `tools` object to `convertToModelMessages(uiMessages, { tools })` on reload, retry, and follow-up; omitting `tools` can serialize full UI tool results (including rows) back into model prompts.
   - **AI SDK v6 or other LLM SDKs (OpenAI, Anthropic, Gemini):** Use `@chartpatch/agent` directly (`buildChartToolResult`, `summarizeChartToolResult`, `toJsonSchema`, `chartSystemPrompt`) for the same zero-row loop without `ai@7`.
   - **MCP Apps (`@chartpatch/mcp`):** Expose `chart_propose`, `chart_suggest`, `chart_edit`, and `chart_insights` over stdio or Streamable HTTP with CSP-safe `ui://chartpatch/chart/<resultId>` HTML views and zero rows sent to the model.

Common errors: "More than one row has the same …" (aggregate first); "A KPI shows one validated value" (one row only); "A donut needs a complete result"; "Dual-axis combo charts require explicit `barAxisLabel` and `lineAxisLabel`"; "does not support the … variant" (see the supported list). All 6 v0.1 packages (`@chartpatch/core`, `@chartpatch/react`, `@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/assistant-ui`, and `@chartpatch/mcp`) are published on npm at `0.1.0-preview.2`.

Full guides: `docs/agent-guide.md`, `/docs/ai-chat`, `/docs/adapters`, `/docs/mcp`, and `/blog`.
