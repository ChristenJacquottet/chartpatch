---
title: Agents
description: Recipes for coding agents and AI apps that install and use Chartpatch.
---

# Agent guide

This guide is for coding agents that install Chartpatch into someone's app, and for AI apps whose model charts data. Contributor rules for this repository are in `AGENTS.md`.

## Discover and install

During the pre-publish preview, the CLI can fetch the registry JSON. The package installation step requires the v0.1 `@chartpatch/*` packages to be published on npm. Run `pnpm test:consumer` in this repository to try a complete install from local tarballs.

- **Direct URL.** One command, nothing to configure: `pnpm dlx shadcn@4.23.0 add https://chartpatch.vercel.app/r/<item>.json`.
- **Registry namespace.** Add `"registries": { "@chartpatch": "https://chartpatch.vercel.app/r/{name}.json" }` to `components.json`, then run `pnpm dlx shadcn@4.23.0 add @chartpatch/<item>`. `@chartpatch/<item>` resolves only after that entry exists. For a local checkout, use the origin of the local docs server (`pnpm dev`, port 3000 by default).
- **shadcn MCP server.** Run `pnpm dlx shadcn@4.23.0 mcp init --client <tool>`. With the namespace configured, the agent can search and install `@chartpatch` items. No Chartpatch-specific server is needed.
- **Skill.** `skills/chartpatch/SKILL.md` in the repository holds these recipes in Agent Skills format.
- **Items (20):** presentations `bar-basic`, `bar-grouped`, `bar-stacked`, `line-time-series`, `area-time-series`, `donut-share`, `scatter-correlation`, `kpi-single`, `kpi-trend`, `data-table`; product blocks `analytics-overview`, `answer-card`, `analytics-chat`; primitives `chart-card`, `chart-data-table`, `chart-defs`, `chart-toolbar`, `chart-view`, `field-mapping`; theme `chartpatch-theme`.
- **Machine-readable docs:** `/llms.txt`, `/llms-full.txt`, a `.md` twin of every docs and gallery page, and JSON Schemas under `/schema/v1/`.

## Recipe: render my dataset

1. Build a `ChartDataset` on the server: `schemaVersion: "1"`; fields with `id`, `label`, `type`, `role`, and `nullable`; `unit` + `currency` for money; rows keyed by field id; `completeness`; `source`.
2. Validate it at the boundary: `validateDataset(input)` returns `{ ok, value | issues }`.
3. Let Chartpatch choose (`suggestCharts(dataset)[0].spec`) or write a `ChartSpec`.
4. Render the block that matches the spec type, for example `<LineTimeSeries dataset={dataset} spec={spec} />`.

Common errors: duplicate keys (aggregate first), a KPI over many rows, a donut over partial data, an unsupported variant. Each comes back as an issue with a message that says what to do.

## Recipe: let my model chart my data (AI SDK)

```ts
import { chartSystemPrompt } from "@chartpatch/agent";
import { chartTool } from "@chartpatch/ai-sdk";
import { streamText } from "ai";

const result = streamText({
  model,
  system: chartSystemPrompt({ toolName: "chart" }),
  tools: { chart: chartTool({ resolveDataset: async (id) => datasets.get(id) }) },
  messages,
});
```

- The model names a `datasetId` and may propose a `spec`. It never supplies rows.
- The tool validates the spec, runs the design lints, and returns a `ChartToolResult`:
  - `complete`: dataset + spec;
  - `needs-mapping`: dataset + suggestions;
  - `error`: code, message, retryable, issues.
- The model receives a row-free summary. Render the tool part with the same blocks.

## Optional: the experimental ThoughtSpot adapter (v0.2)

`@chartpatch/thoughtspot` is an optional, experimental adapter. It is not part of the v0.1 packages. Status: fixture-only, live validation pending. Nothing above depends on it.

- **Connect a saved Answer.** The adapter is server-only: keep ThoughtSpot code in server modules, and never import it from client components. The browser calls your gateway with an application resource key, and the gateway authorizes the user and returns a dataset. See `/docs/thoughtspot`.
- **Render a Spotter result in chat.** A Spotter answer is resolved through the generated-answer CSV export (`session_identifier`, `generation_number`), never through the saved-Answer route. Show the `ChartSkeleton` while it loads, then the card once.

## Never

- Execute model-written code or pass raw Recharts or ECharts options. ChartSpec is the only contract.
- Fill missing values with zero, sum duplicate rows, or guess a currency from a column name.
- Put data-source secrets or tokens in client code.
