<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/banner-on-dark.svg">
  <img src="docs/brand/banner.svg" alt="Chartpatch: a bar chart character wearing an eyepatch">
</picture>

# Chartpatch

**The UI kit for AI analytics & BI.** Charts your model can’t fake—and raw rows it never sees.

Copy-and-own React charts, right-click Patchboards, and AI analyst UI for dashboards and embedded BI, on the data stack you already have. A validator stops misleading charts, such as a donut of averages, before they render. A privacy dial sets how much of your data the model may read.

**[Live demo](https://chartpatch.dev)** (no signup, sample data) · [Workbench](https://chartpatch.dev/examples/workbench) · [Patchboard](https://chartpatch.dev/examples/patchboard) · [50k Canvas](https://chartpatch.dev/examples/high-density) · [Chat](https://chartpatch.dev/examples/chat) · [Studio](https://chartpatch.dev/playground) · [AI SDK Starter](https://chartpatch.dev/examples/ai-sdk-starter) · [Dashboard](https://chartpatch.dev/examples/dashboard) · [Gallery](https://chartpatch.dev/charts) · [Docs](https://chartpatch.dev/docs) · [Blog](https://chartpatch.dev/blog)

[![CI](https://github.com/ChristenJacquottet/chartpatch/actions/workflows/ci.yml/badge.svg)](https://github.com/ChristenJacquottet/chartpatch/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Status: v0.1 preview](https://img.shields.io/badge/status-v0.1%20preview-orange)

[![Chartpatch demo loop: scripted chat answer, in-place bar switch, gallery, and shadcn install](docs/launch/hero-loop.webp)](https://chartpatch.dev)

- **Native BI blocks and Patchboards.** 14 chart blocks and four product blocks on shadcn/ui, copied into your repo, with no iframe. [Patchboard](https://chartpatch.dev/examples/patchboard) adds right-click drill-down, cross-filtering, goals, pins, and exports (v0.2 preview).
- **Semantic chart validation.** Every spec is checked against the real dataset. A bad one comes back as a structured error the model can repair, never as a wrong chart.
- **A three-step privacy dial.** Choose what the model reads: nothing but metadata, tokens instead of names, or totals only.
- **Adapters for your stack.** Databases, semantic layers, AI SDKs, and MCP, all into one validated `ChartDataset`.

### The privacy dial

| Mode | What the model reads | `privacyMode` |
| --- | --- | --- |
| **Strict Zero-Row** | Field names, types, row count, and structural tags such as `trend-down`. Never a cell. | `"strict-zero-row"`, the default |
| **Pseudonymized Vault** | `[[E01]] fell 24.3% in December`. Your server puts the real name back while the answer streams. | `"pseudonymized-vault"` |
| **Aggregated Only** | Totals the viewer may see, with PII columns dropped, for models inside your warehouse or under zero data retention. | `"aggregated-only"` |

Set it on `chartTool()` in `@chartpatch/ai-sdk`. The vault lowers what a model provider can learn; it is not anonymization. Someone who knows your market may still guess who `[[E01]]` is, so keep Zero-Row where nothing may leave.

### Works with

| | Open source today | In development |
| --- | --- | --- |
| **AI** | Vercel AI SDK, `assistant-ui`, MCP Apps, and the OpenAI, Anthropic, and Gemini SDKs | |
| **Data** | Postgres, Snowflake (SQL API and Cortex Analyst), Databricks Genie, BigQuery, Drizzle, Prisma, DuckDB, Arrow, Cube, Metabase | ThoughtSpot Spotter (experimental adapter, tested on fixtures only) |

Everything in this repository is MIT and stays free. [Chartpatch Cloud](https://chartpatch.dev/cloud), in early access, is for teams who would rather not run the privacy proxy, audit log, and connectors themselves.

<a href="https://github.com/ChristenJacquottet/chartpatch">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/star-cta-on-dark.svg">
    <img src="docs/brand/star-cta.svg" width="640" alt="Star Chartpatch on GitHub. Patch, the mascot, looks at a star: “Finally, something I’m allowed to look at.”">
  </picture>
</a>

## Install in one command

Add a full analytics workbench to a shadcn/ui project:

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/analytics-workbench.json
```

Or start smaller, with a chat that answers in charts, or a single chart:

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/analytics-chat.json
npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json
```

Or register the `@chartpatch` namespace once in `components.json`, then install by name (`npx shadcn@4.23.0 add @chartpatch/bar-basic`):

```json
{
  "registries": { "@chartpatch": "https://chartpatch.dev/r/{name}.json" }
}
```

`4.23.0` is the CLI version tested in CI. With the namespace registered, `npx shadcn@4.23.0 mcp init --client <your-agent>` lets coding agents search and add blocks.

## Zero-row AI loop in ~10 lines

Your server's `query` tool authorizes the user and returns only an opaque `datasetId` plus field metadata. `chartTool` resolves rows server-side for the UI while `toModelOutput` strips rows from model history:

```ts
import { chartSystemPrompt } from "@chartpatch/agent";
import { chartTool } from "@chartpatch/ai-sdk";
import { convertToModelMessages, streamText } from "ai";

const tools = {
  query, // returns { datasetId, fields, completeness } — never rows
  chart: chartTool({ resolveDataset: (id) => lookupForUser(user, id) }),
};
const result = streamText({
  model,
  system: chartSystemPrompt({ toolName: "chart" }),
  tools,
  messages: await convertToModelMessages(uiMessages, { tools }), // keeps replays row-free
});
```

> **Protect every replay:** Always pass the same `tools` object to `convertToModelMessages(uiMessages, { tools })` on reload, retry, and follow-up. Omitting `{ tools }` can serialize full UI tool results (including rows) back into the prompt.

**Not on AI SDK 7?** `@chartpatch/agent` has zero dependency on `ai` and runs the exact same zero-row validation loop on **AI SDK v6**, **OpenAI**, **Anthropic**, and **Gemini SDKs** via `toJsonSchema`, `buildChartToolResult`, and `summarizeChartToolResult` — see [AI chat docs](apps/web/content/docs/ai-chat.md) and [`@chartpatch/agent`](packages/agent/README.md).

## How it works

```mermaid
flowchart LR
  model["Model"] -- "datasetId + ChartSpec" --> tool["chartTool()<br/>on your server"]
  data["Your data"] -- "rows" --> tool
  tool -- "row-free summary<br/>or CHART_INVALID" --> model
  tool -- "rows + valid spec" --> ui["Chart block<br/>in your UI"]
```

- **One tool call, two outputs.** `chartTool()` returns rows + validated spec to your UI, while `toModelOutput` sends the model only field names, types, units, row count, spec, and validation findings — never a cell value. ([source](packages/agent/src/tools/model-summary.ts))
- **Bad specs are recoverable.** Every spec is checked against the real dataset. Duplicate categories are never silently summed, percentages never stack, and a donut requires a complete additive total. Invalid proposals return `CHART_INVALID` with a code, path, and allowed options:

```json
{
  "code": "unsupported-variant",
  "message": "A bar chart does not support the \"dashed\" variant. Supported: default, gradient, dotted, hatched, glow.",
  "path": ["presentation", "variant"]
}
```

The model can repair its spec, omit it so Chartpatch suggests fitting charts, or fall back to an authorized exact-value table if repairs stall.

- **Edit without refetching.** Switching a card with *"Show it as bars"* updates `ChartSpec` locally with zero data requests and a 10-step Undo stack. Try it live in the **[Analytics Workbench](https://chartpatch.dev/examples/workbench)** with a built-in Prompt Inspector (`rows sent to model: 0`) and 5 interactive Chart Crimes.
- **Universal data & BI adapters (`@chartpatch/core/adapters`).** Feed Postgres (`pg`), Snowflake, Databricks Genie, BigQuery, Drizzle, Prisma, DuckDB, Arrow/columnar payloads, Cube, or Metabase results straight into validated `ChartDataset`s in 3 lines with zero extra runtime dependencies (`fromRows`, `fromColumnar`, `fromSnowflakeResult`, `fromDatabricksGenieResult`, `fromBigQueryResult`, `fromCubeResponse`, `fromMetabaseDataset` — see [adapters docs](apps/web/content/docs/adapters.md)).
- **Deterministic server-side insights (`summarizeInsights` + `chart-insights`).** Browser users get exact, locale-formatted callout pills (leaders, complete additive shares, temporal trends, conversion drop-offs, outliers, null disclosures) while the model receives strictly row-free `modelDescriptors` only.
- **Zero-row MCP Apps server (`@chartpatch/mcp`).** Expose `chart_propose`, `chart_suggest`, `chart_edit`, and `chart_insights` to Claude Desktop, Cursor, and VS Code over stdio or Streamable HTTP with CSP-safe, HTML-escaped `ui://chartpatch/chart/<resultId>` interactive views and zero rows sent to the model ([MCP docs](apps/web/content/docs/mcp.md)).
- **Verifiable offline.** `pnpm eval:recovery` runs 10 bad-spec classes through the real tool, validators, and AI SDK loop, then scans every prompt for planted canary cells ([eval](packages/ai-sdk/test/recovery.eval.test.ts)). `pnpm benchmark` runs an 18-case offline comparison against schema-only validation, plus opt-in live runs across OpenAI, Anthropic, Gemini, OpenAI-compatible endpoints, and Vercel AI Gateway ([benchmark guide](packages/ai-sdk/examples/README.md#benchmark)). Both offline suites use scripted proposals — they verify the validation and leak contract, not a specific LLM's accuracy.

## Templates & browser-only Studio

Copy a self-contained template (zero `workspace:` ranges, ready to run standalone) or inspect your own data in the browser:

- **[`templates/nextjs-ai-sdk-starter/`](templates/nextjs-ai-sdk-starter/)** — Next.js App Router + Vercel AI SDK (`ai@7`) two-tool chat starter with scripted offline default, interchangeable OpenAI / Anthropic / Gemini / Ollama / OpenRouter / AI Gateway adapters, and a replay-leak test with an omit-`tools` positive control.
- **[`templates/vite-react-dashboard/`](templates/vite-react-dashboard/)** — Vite + React analytics dashboard using validated `ChartDataset` + `ChartSpec` contracts, KPI cards, interactive type/palette controls, and exact-value tables.
- **[`templates/assistant-ui-chat/`](templates/assistant-ui-chat/)** — `assistant-ui` conversational analytics starter wired to `@chartpatch/assistant-ui` and copy-and-own `AnswerCard` / `AnalyticsChat` blocks.
- **[Studio (`https://chartpatch.dev/playground`)](https://chartpatch.dev/playground)** — Paste or drop CSV, TSV, or JSON **100% in the browser (zero upload)**, declare field roles, units, aggregations, and completeness, see every chart type your data rules out verbatim, and share validated specs with **shareable spec links**.

**Run the interactive starter from this checkout:**

```bash
pnpm install --frozen-lockfile
pnpm exec turbo run build --filter=@chartpatch/web^...
pnpm dev
```

Open [http://localhost:3000/examples/ai-sdk-starter](http://localhost:3000/examples/ai-sdk-starter), click **Try a donut of averages**, open the refused and repaired steps to read the exact request behind each one, then click **Force two refusals** to see the exact-value table fallback. ([Starter guide](packages/ai-sdk/examples/README.md) · [AI chat docs](apps/web/content/docs/ai-chat.md))

## Render a copied block

Copied blocks own the visible composition. The packages own schemas, validation, edits, and formatting, so you can restyle a card without forking them:

```tsx
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic";

export function RevenueChart({ dataset, spec }: { dataset: ChartDataset; spec: ChartSpec }) {
  return <BarBasic dataset={dataset} spec={spec} />;
}
```

**Readable by coding agents:** [`/llms.txt`](https://chartpatch.dev/llms.txt), Markdown twins of the docs, JSON Schemas for [ChartSpec](https://chartpatch.dev/schema/v1/chart-spec.json) and [ChartToolResult](https://chartpatch.dev/schema/v1/chart-tool-result.json), an installable [agent skill](skills/chartpatch/SKILL.md), and an [agent guide](docs/agent-guide.md).

## Registry items (27)

Every item is installable by URL (`https://chartpatch.dev/r/<item>.json`) or as `@chartpatch/<item>`:

- **Presentations (14):** `bar-basic`, `bar-grouped`, `bar-stacked`, `line-time-series`, `area-time-series`, `donut-share`, `scatter-correlation`, `kpi-single`, `kpi-trend`, `data-table`, `combo-bar-line`, `funnel-conversion`, `waterfall-variance`, `heatmap-matrix`
- **Product blocks (4):** `analytics-workbench`, `analytics-overview`, `answer-card`, `analytics-chat` ([live previews](https://chartpatch.dev/blocks))
- **Primitives (7):** `chart-card`, `chart-data-table`, `chart-defs`, `chart-insights`, `chart-toolbar`, `chart-view`, `field-mapping`
- **Themes (2):** `chartpatch-theme` (optional `--chart-1` … `--chart-12` tokens), `chartpatch-lilac` (the Chartpatch site palette as a full shadcn theme)

## Packages

| Package | What it owns |
| --- | --- |
| `@chartpatch/core` | `ChartDataset`, `ChartSpec`, `ChartEdit`, and `ChartInsights` schemas; `validateDataset`, `validateChart`, `suggestCharts`, `applyChartEdit`, `ChartHistory`, `summarizeInsights`, exact formatting, and `@chartpatch/core/adapters` (`fromRows`, `fromColumnar`, `fromCubeResponse`, `fromMetabaseDataset`). No React. |
| `@chartpatch/react` | `useChartModel` and `useChartEditor`: series, colors, formatters, accessible description, table data. `ChartRenderer` for quick embeds across all chart families. |
| `@chartpatch/agent` | `ChartToolResult`, tool-input, and conversation-event schemas; generated JSON Schemas; model instructions. Zero `ai` dependency (AI SDK v6, OpenAI, Anthropic, Gemini). |
| `@chartpatch/ai-sdk` | `chartTool()` for the Vercel AI SDK (`ai@7`). Sends a row-free summary to the model via `toModelOutput`. |
| `@chartpatch/assistant-ui` | Runtime, transports, and tool UI that put Chartpatch results in an `assistant-ui` thread. |
| `@chartpatch/mcp` | Zero-row Model Context Protocol server (`chart_propose`, `chart_suggest`, `chart_edit`, `chart_insights`) over stdio/HTTP with CSP-safe `ui://chartpatch/chart/<resultId>` MCP Apps views. |

Workspace-private v0.2 preview packages in-tree (not yet published to npm; see [ADR 0011](docs/decisions/0011-opt-in-echarts-canvas-engine.md) and [ADR 0012](docs/decisions/0012-tenant-safe-cache-and-bi-kit.md)): `@chartpatch/echarts` (opt-in modular Apache ECharts Canvas & DOM-free Node.js SSR SVG engine for 50,000+ points — [ECharts docs](apps/web/content/docs/echarts.md) · [50k Canvas demo](https://chartpatch.dev/examples/high-density)), `@chartpatch/cache` (tenant-safe SWR dataset caching with singleflight coalescing and Memory LRU / Cloudflare KV / Redis / Upstash adapters — [caching docs](apps/web/content/docs/caching.md)), and `@chartpatch/bi-kit` (toggleable drill-down, cross-filtering, Liveboard pinning, underlying data drawer, formula-safe exports, and goal reference lines — [BI features docs](apps/web/content/docs/bi-features.md) · [Patchboard showcase](https://chartpatch.dev/examples/patchboard)).

## How it compares

| | Chartpatch | assistant-ui charts | shadcn/ui charts | Tremor | EvilCharts |
| --- | --- | --- | --- | --- | --- |
| Distribution | shadcn registry, copy-and-own | shadcn registry (`@tool-ui/chart`) and Tool UI primitives | shadcn registry, copy-and-own | npm package (`@tremor/react`) and copy-paste components | shadcn registry / copy-paste (Recharts & ECharts) |
| Runtime data contract | Validated `ChartDataset` and `ChartSpec` schemas at the boundary | Zod tool-argument schema per component | Chart config only | Component props | Component props and chart config |
| Zero-row LLM isolation | Built in — server resolves `datasetId`; `toModelOutput` strips rows | App-defined — default tool UI streams data rows in tool args | — | — | — |
| Semantic chart validation | Structured errors and lints (units, completeness, additivity, duplicate keys) | Shape validation via Zod | — | — | — |
| AI chat & MCP | AI SDK (`@chartpatch/ai-sdk`), `assistant-ui` adapter, SDK-agnostic `@chartpatch/agent`, zero-row `@chartpatch/mcp` Apps server | Native `assistant-ui` Tool UI and Generative UI inside chat threads | — | — | — |

These are summaries of each project's public docs, not benchmarks; check them for current details. Chartpatch builds on shadcn/ui charts and Recharts, and pairs directly with `assistant-ui` via `@chartpatch/assistant-ui` rather than forcing you to replace either. If you only need a few static charts, shadcn/ui charts alone are simpler.

## Honest caveats & current limits

- **Strict zero-row narration:** The model describes scope and structure without quoting cells; exact figures render in the chart, exact table, and deterministic `summarizeInsights()` + `chart-insights` browser pills (outside model history). Keep user messages, other tools, and field labels free of row values too.
- **Validation cannot read intent:** A structurally and semantically valid field can still be the wrong metric for the user's question (for example, choosing `cost` when asked for `revenue`). `pnpm benchmark` explicitly scores this limitation.
- **Renderer scope:** Recharts + accessible SVG blocks cover 14 presentations (including combo bar + line, conversion funnel, waterfall variance, and heatmap matrix). Treemap, box plot, and Sankey charts are not built yet.
- **Copy-and-own maintenance:** Copied blocks never auto-update; upgrades follow the release notes.
- **Accessibility & release status:** Every chart ships with an exact-value table alternative, keyboard legends/navigation, and axe-clean pages in light and dark mode. All 6 v0.1 packages (`@chartpatch/core`, `@chartpatch/react`, `@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/assistant-ui`, and `@chartpatch/mcp`) are published on npm at `0.1.0-preview.2`. Built with coding agents; spec, tests, and release bar owned by Christen Jacquottet.
- **Website analytics & zero telemetry:** `@chartpatch/*` packages and copied blocks contain zero telemetry and make zero network calls; `chartpatch.dev` uses strictly cookieless, memory-only PostHog events with no cookies, no storage, no user rows, and full DNT/GPC respect — see [chartpatch.dev/docs/privacy](https://chartpatch.dev/docs/privacy).
- **Experimental v0.2 adapter (unpublished):** `@chartpatch/thoughtspot` is an experimental adapter for ThoughtSpot® data that lives in this repository and is not published with v0.1. Status: fixture-only, live validation pending against a real tenant. Nothing in v0.1 depends on it. See [docs/thoughtspot-integration.md](docs/thoughtspot-integration.md).

## Tests

| Command | What it covers |
| --- | --- |
| `pnpm test` | 836 unit and contract tests across 11 workspaces, including adapters, deterministic insights, BI blocks, MCP Apps principal isolation/canary/XSS/HTTP/lifecycle/CLI checks, ECharts Canvas & SSR, tenant-safe cache, BI kit, recovery eval, Studio paste/export, full TypeScript typechecking across all 3 templates, and replay controls |
| `pnpm test:e2e` | 143 Chromium tests against a production build, covering Workbench, BI Liveboard, 50k Canvas showcase, AI SDK starter, Studio CSV/JSON paste & share links, all 14 blocks, keyboard use, and axe in light and dark |
| `pnpm test:consumer` | Installs all 27 registry items into fresh Vite and Next.js apps from packed tarballs, builds them, and checks the rendered chart |
| `pnpm --filter @chartpatch/web test:visual` | 143 screenshot baselines across 78 visual tests, run on Linux in CI |

CI runs all four on every pull request. Dated gate evidence is in [docs/implementation-status.md](docs/implementation-status.md).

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

## Contributing & Feedback

If Chartpatch is useful to you, a star on GitHub helps others find it. Feedback, chart or adapter ideas, and questions are welcome in [GitHub Discussions](https://github.com/ChristenJacquottet/chartpatch/discussions), and scoped starter tasks live under [`good first issue`](https://github.com/ChristenJacquottet/chartpatch/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) — both human contributors and coding agents are welcome (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## License

[MIT](LICENSE)

---

ThoughtSpot, the ThoughtSpot logo, Spotter, and other ThoughtSpot marks are trademarks or registered trademarks of ThoughtSpot, Inc. in the United States and other countries. Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc. Snowflake, Databricks, Google BigQuery, Cube, and the other product names in this file are trademarks of their owners, who do not endorse Chartpatch either.
