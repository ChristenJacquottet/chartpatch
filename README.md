<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/banner-on-dark.svg">
  <img src="docs/brand/banner.svg" alt="Chartpatch: a bar chart character wearing an eyepatch">
</picture>

# Chartpatch

**AI chat chart blocks where the model never sees your data rows.**

The model picks the chart. Your server supplies the rows. A validator stands between them, so a bad chart request comes back as an error the model can fix, not as a wrong chart.

**[Live demo](https://chartpatch.vercel.app)** (no signup, sample data) · [Chat](https://chartpatch.vercel.app/examples/chat) · [Dashboard](https://chartpatch.vercel.app/examples/dashboard) · [Studio](https://chartpatch.vercel.app/playground) · [Gallery](https://chartpatch.vercel.app/charts) · [Docs](https://chartpatch.vercel.app/docs)

[![CI](https://github.com/ChristenJacquottet/chartpatch/actions/workflows/ci.yml/badge.svg)](https://github.com/ChristenJacquottet/chartpatch/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Status: v0.1 preview](https://img.shields.io/badge/status-v0.1%20preview-orange)

[![A monthly revenue line chart rendered by a Chartpatch block](apps/web/public/og/home.png)](https://chartpatch.vercel.app)

Copy-and-own React blocks on shadcn/ui and Recharts, with adapters for the Vercel AI SDK and assistant-ui. Built with coding agents; spec, tests and release bar owned by Christen Jacquottet.

## How it works

```mermaid
flowchart LR
  model["Model"] -- "datasetId + ChartSpec" --> tool["chartTool()<br/>on your server"]
  data["Your data"] -- "rows" --> tool
  tool -- "row-free summary<br/>or CHART_INVALID" --> model
  tool -- "rows + valid spec" --> ui["Chart block<br/>in your UI"]
```

**One tool call, two outputs.** `chartTool()` returns the full result to your UI. The AI SDK's `toModelOutput` hook gives the model a summary instead: field names, types and units, the row count, the spec, and validation findings. Findings can state facts about the data, such as how many values a field has, but never quote a cell. ([source](packages/agent/src/tools/model-summary.ts))

**Bad specs are recoverable.** Every spec is checked against the real dataset. If the model invents a field, sends its own rows, or asks for a donut of averages, it gets `CHART_INVALID` with a code, a path, and what was expected:

```json
{
  "code": "unsupported-variant",
  "message": "A bar chart does not support the \"dashed\" variant. Supported: default, gradient, dotted, hatched, glow.",
  "path": ["presentation", "variant"]
}
```

It can fix the spec, or omit it and let the tool suggest charts that fit. A model that keeps repeating its mistake gets errors, never a chart.

**You can check both claims offline.** `pnpm eval:recovery` runs ten kinds of bad spec through the real tool, validators, and AI SDK loop, then searches every prompt for planted row values. The model in that eval is scripted: it tests the error contract, not how well any particular LLM recovers. ([eval](packages/ai-sdk/test/recovery.eval.test.ts))

## Install

The `@chartpatch/*` packages (`0.1.0-preview.1`) are live on npm (`@chartpatch/core`, `@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/react`, `@chartpatch/assistant-ui`).

In any shadcn/ui project:

```bash
npx shadcn@4.23.0 add https://chartpatch.vercel.app/r/bar-basic.json
```

Or register the namespace once in `components.json`, then install by name with `npx shadcn@4.23.0 add @chartpatch/bar-basic`:

```json
{
  "registries": { "@chartpatch": "https://chartpatch.vercel.app/r/{name}.json" }
}
```

`4.23.0` is the CLI version the install tests run against. With the namespace registered, `npx shadcn@4.23.0 mcp init --client <your-agent>` lets a coding agent search and add blocks.

## Use it

Render a block from a validated dataset and a spec:

```tsx
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic";

export function RevenueChart({ dataset, spec }: { dataset: ChartDataset; spec: ChartSpec }) {
  return <BarBasic dataset={dataset} spec={spec} />;
}
```

Let a model chart your data without ever seeing it:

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

The model names a `datasetId` and may propose a `ChartSpec`. Your server resolves the rows, the tool validates the pair, and the UI renders the result with the same blocks.

## Also in the box

- **Charts that refuse to mislead.** Duplicate categories are never summed, percentages never stack, and a donut needs a complete total. A spec that does not fit shows the reason and the exact-value table.
- **Edit without refetching.** "Show it as bars" changes the spec in place with zero data requests, and a 10-step Undo walks it back.
- **Readable by agents.** [`/llms.txt`](https://chartpatch.vercel.app/llms.txt), Markdown twins of the docs, JSON Schemas for [ChartSpec](https://chartpatch.vercel.app/schema/v1/chart-spec.json) and [ChartToolResult](https://chartpatch.vercel.app/schema/v1/chart-tool-result.json), and an [agent guide](docs/agent-guide.md).

Copied blocks own the visible composition. The packages own schemas, validation, edits, and formatting, so you can restyle a card without forking them.

## Packages

| Package | What it owns |
| --- | --- |
| `@chartpatch/core` | ChartDataset, ChartSpec, and ChartEdit schemas; `validateDataset`, `validateChart`, `suggestCharts`, `applyChartEdit`, `ChartHistory`; exact formatting. No React. |
| `@chartpatch/react` | `useChartModel` and `useChartEditor`: series, colors, formatters, accessible description, table data. `ChartRenderer` for quick embeds. |
| `@chartpatch/agent` | ChartToolResult, tool-input, and conversation-event schemas; generated JSON Schemas; model instructions. |
| `@chartpatch/ai-sdk` | `chartTool()` for the Vercel AI SDK. The model gets a row-free summary. |
| `@chartpatch/assistant-ui` | Runtime, transports, and tool UI that put Chartpatch results in an assistant-ui thread. |

`@chartpatch/thoughtspot` is an experimental adapter for ThoughtSpot® data, planned for v0.2. It lives in this repository and is not published with v0.1. Status: fixture-only, live validation pending. It is tested against synthetic payloads, and no tenant has been tested. Nothing above depends on it. See [docs/thoughtspot-integration.md](docs/thoughtspot-integration.md).

## Registry items

Twenty-one items, each installable by URL or as `@chartpatch/<item>`:

- **Presentations (10):** `bar-basic`, `bar-grouped`, `bar-stacked`, `line-time-series`, `area-time-series`, `donut-share`, `scatter-correlation`, `kpi-single`, `kpi-trend`, `data-table`
- **Product blocks (3):** `analytics-overview`, `answer-card`, `analytics-chat` ([live previews](https://chartpatch.vercel.app/blocks))
- **Primitives (6):** `chart-card`, `chart-data-table`, `chart-defs`, `chart-toolbar`, `chart-view`, `field-mapping`
- **Themes (2):** `chartpatch-theme`, optional chart tokens `--chart-1` … `--chart-12`; `chartpatch-lilac`, the colors of the Chartpatch site as a full shadcn theme

## How it compares

| | Chartpatch | shadcn/ui charts | Tremor | EvilCharts |
| --- | --- | --- | --- | --- |
| Distribution | shadcn registry, copy-and-own | shadcn registry, copy-and-own | npm package and copy-paste components | copy-paste components |
| Runtime data contract | ChartDataset and ChartSpec schemas, validated at the boundary | Chart config only | Component props | Component props |
| AI chat | Tool-result schema, AI SDK adapter, assistant-ui block | — | — | — |

These are summaries of each project's public docs, not benchmarks; check them for current details. Chartpatch builds on shadcn/ui charts and Recharts rather than replacing them. If you only need a few static charts, shadcn/ui charts alone are simpler.

## What works today, and what does not

- Ten presentations, three product blocks, and a playable demo on synthetic data with no signup or API key.
- A table alternative on every chart, keyboard legends, and axe-clean pages in light and dark. Gate evidence is in [docs/implementation-status.md](docs/implementation-status.md).
- Recharts is the only renderer. There is no waterfall, heatmap, funnel, treemap, box plot, or Sankey yet.
- Copied blocks never update themselves; upgrades follow the release notes.
- The npm packages are a 0.1 preview. The ThoughtSpot adapter is experimental, unpublished, and outside v0.1.

## Tests

| Command | What it covers |
| --- | --- |
| `pnpm test` | 482 unit and contract tests across the packages and the reference app, including the recovery eval |
| `pnpm test:e2e` | 89 Chromium tests against a production build: demos, keyboard use, axe in light and dark |
| `pnpm test:consumer` | Installs the blocks into new Next.js and Vite apps from packed tarballs, builds them, and checks the rendered chart |
| `pnpm --filter @chartpatch/web test:visual` | 78 screenshot comparisons, run on Linux in CI |

CI runs all four on every pull request. Dated results are in [docs/implementation-status.md](docs/implementation-status.md).

## Develop

```bash
pnpm install                         # pnpm only
pnpm build && pnpm registry:build
pnpm dev                             # docs, gallery, and registry on port 3000, fixture mode
```

- [AGENTS.md](AGENTS.md): contributor guide for people and coding agents
- [SPEC.md](SPEC.md): product and implementation specification
- [docs/decisions/](docs/decisions/): architecture decisions
- [docs/compatibility.md](docs/compatibility.md): tested versions
- [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## License

[MIT](LICENSE)

---

ThoughtSpot, the ThoughtSpot logo, Spotter, and other ThoughtSpot marks are trademarks or registered trademarks of ThoughtSpot, Inc. in the United States and other countries. Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc.
