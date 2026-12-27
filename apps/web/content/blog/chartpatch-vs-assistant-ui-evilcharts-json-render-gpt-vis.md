---
title: Chartpatch vs assistant-ui, json-render, EvilCharts, Tremor, shadcn/ui, and GPT-Vis
description: An honest engineering comparison of React and AI charting tools—examining data boundaries, dataset-aware validation, code ownership, and when to combine libraries instead of replacing them.
publishedAt: 2026-12-24
author: Christen Jacquottet
readingTime: 9 min read
tags: Architecture, Comparison, shadcn/ui, AI Chat
---

# Chartpatch vs assistant-ui, json-render, EvilCharts, Tremor, shadcn/ui, and GPT-Vis

If you are adding charts to a React dashboard or an AI chat app, you have more options than you did two years ago. You can drop in stock `shadcn/ui` charts, copy animated variants from EvilCharts, reach for Tremor's dashboard components, stream generated UI trees with Vercel `json-render`, render tool parts inside `assistant-ui`, or emit AntV GPT-Vis blocks straight from Markdown.

They are not solving the same problem—and in at least one case, the best production setup combines two of them.

*Methodology note: This comparison is based on public documentation and architectural design trade-offs rather than synthetic leaderboard benchmarks. Product names belong to their respective owners; Chartpatch is independently maintained and not affiliated with any of them.*

## Architecture comparison at a glance

| Tool | Zero-row LLM boundary | Dataset validation | Code ownership & best fit |
| --- | --- | --- | --- |
| **Chartpatch** | Yes (`datasetId` + row-free summary) | Yes (30+ chart & dataset rules) | Copy-and-own shadcn + Recharts blocks with built-in exact-value table; AI chat, BI dashboards, MCP Apps |
| **assistant-ui** | Depends on your tool handler | Delegates to chart layer | Copy-and-own chat thread UI; pairs directly with `@chartpatch/assistant-ui` for zero-row charts |
| **Vercel `json-render`** | Optional (props often live in JSON tree) | Syntax-level Zod prop schemas | Renders registered catalog components; best for general-purpose AI UIs beyond charts |
| **EvilCharts / Tremor** | None built in | None | Copyable Recharts styles (EvilCharts) or Tailwind dashboard kits (Tremor); static or app-owned charts |
| **Stock `shadcn/ui` Charts** | None built in | None | Minimal copy-and-own Recharts primitives; simplest choice for a few static dashboard charts |
| **AntV GPT-Vis** | No (data embedded in Markdown block) | Syntax/schema-level | AntV renderer for Markdown-first chat prototypes over small, non-sensitive datasets |

The core split is clear once you lay them side by side: **most charting tools own the pixels, while Chartpatch owns the contract between your query result, the validator, the LLM boundary, and the pixels.**

## Chartpatch + `assistant-ui`: combine them, don't choose

A common misconception is that Chartpatch competes with `assistant-ui`. It does not—they sit at different layers of the stack.

`assistant-ui` is great at the chat shell: thread state, composer UX, streaming messages, branching, attachments, and rendering typed tool-call UI parts. Where teams hit trouble is wiring charts directly into generic `assistant-ui` tool handlers (for example passing raw `data: [...]` arrays through `defineToolkit` or untyped tool arguments). That leaves the LLM reading and writing database rows, with no validation against duplicate keys, partial results, or non-additive metrics.

Chartpatch ships `@chartpatch/assistant-ui` (`useChartpatchRuntime`, `ChartToolPart`, `chartToolComponents`, `createHttpTransport`, `createScriptedTransport`) and the `analytics-chat` registry block specifically so you can run Chartpatch *inside* `assistant-ui`:

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/analytics-chat.json
```

With that pairing, `assistant-ui` manages the thread and streaming lifecycle, while Chartpatch guarantees:

- Your backend resolves datasets by `datasetId` and never sends rows to the model.
- Each tool call renders an `AnswerCard` backed by a validated `ChartToolResult`.
- Follow-up presentation tweaks (*"switch to horizontal bars"*, *"change palette"*) run locally via `applyChartEdit` with 10-step Undo and zero data refetch.

If you already like `assistant-ui`'s thread ergonomics, keep it and plug `@chartpatch/assistant-ui` into the chart tool part.

## Chartpatch vs Vercel `json-render`

Vercel's `json-render` solves a broad generative-UI problem: letting a model assemble arbitrary UI trees—forms, KPI layouts, tables, callouts, charts—constrained to a Zod-typed component catalog so you never execute generated JavaScript.

The difference is **syntax validation versus dataset-aware semantic validation**, plus where the rows live:

- **Catalog schema validation (`json-render`)** verifies structural shape: does `<BarChart>` receive a `title: string`, an `xKey: string`, and a `data: Record<string, unknown>[]`? It does not inspect your database's metadata to stop a model from stacking `win_rate` percentages (`stack-not-additive`), plotting a donut over a `LIMIT 10` query (`donut-incomplete`), double-counting a `Total` row in a waterfall (`waterfall-role-required`), or rounding a 19-digit `NUMERIC` ledger column into an inaccurate float (`decimal-precision`).
- **Data placement:** In a pure generated-UI tree, the data array frequently passes through the model's JSON output unless you build your own side-channel store and replay sanitizer. Chartpatch makes that server-held `ChartDataset` + `toModelOutput` allowlist the default contract across Vercel AI SDK, OpenAI, Anthropic, Gemini, and MCP Apps.

**When to pick `json-render`:** Your assistant needs to dynamically generate mixed application UIs—multi-step forms, settings panels, layout grids, and custom interactive widgets—where charts are only one small piece. (You can even register Chartpatch blocks inside a `json-render` catalog if you want dataset-backed charts inside a broader generative UI.)

**When to pick Chartpatch:** Analytical accuracy, zero-row privacy, BI presentation controls, and SQL/semantic-layer adapters are the core requirements.

## Chartpatch vs EvilCharts, Tremor, and stock `shadcn/ui` Charts

Stock `shadcn/ui` charts give you minimal, copy-and-own Recharts wrappers (`ChartContainer`, `ChartTooltip`, `ChartLegend`) styled with Tailwind CSS variables. EvilCharts builds expressive, ready-to-paste Recharts patterns (gradients, glows, dotted backgrounds) on top of that foundation. Tremor provides a comprehensive library of polished React + Tailwind dashboard widgets and charts.

Chartpatch actually builds directly on `shadcn/ui`'s `ChartContainer` and Recharts primitives—every Chartpatch chart block installs as readable JSX into your own codebase via the shadcn CLI:

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json
```

On top of the raw chart primitives, Chartpatch adds five layers that presentation-only libraries deliberately leave to you:

1. **Typed data normalization (`@chartpatch/core/adapters`)** for Postgres, Drizzle, Prisma, DuckDB/Arrow, Cube, and Metabase—handling `BigInt`/`Decimal` precision, calendar dates without UTC shifts, and null-vs-zero fidelity.
2. **Runtime semantic validation (`validateChart`) and ranked suggestions (`suggestCharts`)** before any SVG renders.
3. **A unified view model (`useChartModel` in `@chartpatch/react`)** producing series definitions, color tokens (`--chart-1`…`--chart-12`), locale-aware unit formatters, accessible descriptions, and exact-value table rows.
4. **Card chrome and visual variants (`ChartCard` + `ChartDefs`)** covering loading skeletons, empty states, stale refresh banners, source provenance, chart/table switching, and variants (`default`, `gradient`, `dotted`, `hatched`, `dashed`, `glow`) that fall back cleanly under forced colors.
5. **Deterministic browser-only takeaways (`summarizeInsights` + `chart-insights`)** and zero-row AI/MCP integrations.

**Be honest about when stock `shadcn/ui`, EvilCharts, or Tremor are better:** If you are building a SaaS settings page or marketing dashboard with four static, developer-authored charts over endpoints you already control—and there is no LLM, no user-editable chart switcher, and no need for a runtime validator—stock `shadcn/ui` charts (or EvilCharts / Tremor) have fewer concepts to learn and less surface area to maintain. Chartpatch pays off the moment chart specs become dynamic, user-customizable, or model-generated.

## Chartpatch vs AntV GPT-Vis

AntV GPT-Vis takes a Markdown-first approach to AI charts: you prompt the model to emit fenced blocks (such as `vis-chart` JSON specs) directly inside its text stream, and a client renderer turns those blocks into AntV visualizations.

That model is fast to wire up when your app is already a Markdown renderer and the data is small, public, or already sitting in the LLM's context window.

Three architectural differences matter in production SaaS and enterprise apps:

1. **Row isolation:** Embedding chart data inside Markdown code blocks forces the model to read every row and emit every number as text tokens. Chartpatch's `ChartSpec` contains field references only—never rows, URLs, or markup.
2. **Design-system integration:** Chartpatch blocks compile into your Tailwind CSS and shadcn theme tokens (`--background`, `--foreground`, `--chart-1`…`--chart-12`) with zero runtime theme mismatch between charts, cards, and tables.
3. **Code ownership:** Because Chartpatch blocks are copied into `components/chartpatch/` in your repo, changing tooltip layout, adding a click handler, or tweaking card controls is just editing a local React file—not fighting a black-box canvas renderer or wrapping an external DSL.

## Which should you pick?

Use this quick decision guide:

- **Static SaaS dashboard with 3–5 fixed charts, no AI:** Use stock `shadcn/ui` charts (or EvilCharts / Tremor if you want extra pre-styled dashboard chrome).
- **General-purpose AI UI generating forms, cards, and arbitrary layouts:** Use Vercel `json-render`.
- **Conversational AI analytics in React:** Pair `assistant-ui` for the thread UX with `@chartpatch/assistant-ui` + Chartpatch blocks (`analytics-chat`, `answer-card`) for zero-row validated charts.
- **Vercel AI SDK (`ai@7`), OpenAI, Anthropic, or Gemini chat with strict PII/RBAC requirements:** Use `@chartpatch/ai-sdk` or `@chartpatch/agent` with Chartpatch's two-tool zero-row boundary.
- **Serving charts directly to Claude Desktop, Cursor, or VS Code:** Use `@chartpatch/mcp` for principal-isolated MCP tools and CSP-safe MCP Apps views.

## Explore further

- Browse all fourteen chart blocks and their source code in the [Chart gallery](/charts) and [Blocks](/blocks).
- Read [Concepts](/docs/concepts) for the full division of ownership between `ChartDataset`, `ChartSpec`, `useChartModel`, and blocks.
- Deep dive into the zero-row architecture in [Why we stopped sending database rows to LLMs for charts](/blog/why-we-stopped-sending-database-rows-to-llms-for-charts).
