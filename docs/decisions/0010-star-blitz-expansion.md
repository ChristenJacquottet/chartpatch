# 0010 — Star-Blitz expansion: BI blocks, universal adapters, deterministic insights, MCP Apps, and `chartpatch.dev`

- **Status:** Accepted
- **Date:** 2026-12-26
- **Decided by:** Repository owner
- **Extends:** SPEC.md §7–§12, §14, §22.1; decision 0006

## Context

Chartpatch v0.1 proved the core contract: typed datasets, anti-hallucination validation, copy-and-own chart blocks, and row-free AI tool outputs. To make Chartpatch a complete open-source chart layer for both dashboards and AI agents without adding third-party runtime dependencies or weakening the zero-row boundary, five additive capabilities are needed together:

1. Universal data & BI adapters so developers can feed Postgres/Drizzle/Prisma/DuckDB rows, columnar payloads, Cube responses, and Metabase datasets directly into `validateDataset`.
2. Deterministic, server-computable insights (`summarizeInsights`) that give browser users crisp takeaways while giving LLMs strictly row-free structural tags (`modelDescriptors`).
3. Four high-demand BI chart families (`combo`, `funnel`, `waterfall`, `heatmap`) with explicit anti-chart-crime rules.
4. An interactive flagship workbench block (`analytics-workbench`) combining executive dashboard panels, deterministic insights, governed filters, and zero-refetch AI presentation edits with a live Prompt Inspector.
5. A zero-row Model Context Protocol server package (`@chartpatch/mcp`) with MCP Apps (`ui://chartpatch/chart/<resultId>`) interactive views, alongside production domain cutover to `https://chartpatch.dev`.

## Decision

1. **Four additive `ChartSpec` v1 chart types (`@chartpatch/core`).**
   - `combo` (`combo-bar-line`): Bar + Line composed chart enforcing a zero baseline on the bar axis, matching units per mark group, and explicit `dualAxis: true` with both `barAxisLabel` and `lineAxisLabel` whenever bar and line units differ (and refusing dual axes when units match).
   - `funnel` (`funnel-conversion`): Complete, nonnegative, additive stage funnel with deterministic stage-to-stage and overall conversion percentages computed without mutating source rows.
   - `waterfall` (`waterfall-variance`): Financial/KPI variance bridge with optional `roleField` (`"start" | "delta" | "subtotal" | "total"`) that separates subtotal/total rows so totals are never double-counted, refuses unmarked total rows, and verifies bridge math.
   - `heatmap` (`heatmap-matrix`): Accessible 2D SVG matrix with unique `(x, y)` coordinates, bounded grid dimensions (24 × 24, max 400 cells), contrast-safe sequential and diverging ramps, keyboard navigation, and exact-value table toggle.
2. **Universal data adapters (`@chartpatch/core/adapters`, zero new runtime dependencies).**
   - Export `fromRows`, `fromCubeResponse`, `fromMetabaseDataset`, and `fromColumnar` from `@chartpatch/core/adapters` (and re-exported from `@chartpatch/core`).
   - Conservative type/role inference preserves >15-digit decimals as exact strings, keeps ISO calendar dates without UTC shifts, never promotes declared IDs to measures, guards against prototype-polluting keys, and returns `validateDataset` results.
3. **Deterministic insights (`summarizeInsights` and `chart-insights`).**
   - `summarizeInsights(dataset, spec, options)` splits output into browser-only `uiInsights` (exact, locale-formatted takeaways; share computed only when additive and complete; no invented baselines or null interpolation) and strictly row-free `modelDescriptors` (closed enum of structural tags containing zero row values or numbers).
   - `chart-insights` ships as a copy-and-own shadcn registry primitive for rendering `uiInsights`.
4. **Flagship `analytics-workbench` block.**
   - Split-view executive dashboard + inline zero-row assistant, click-to-focus cards, zero-refetch presentation edits with 10-step Undo, governed filter reconciliation, built-in Prompt Inspector (`rows sent to model: 0`), and interactive "Try 5 Chart Crimes" validator demo.
5. **Zero-row MCP Apps server (`@chartpatch/mcp`).**
   - Ships as a v0.1 public workspace package in `scripts/release-scope.ts` (`V01_PACKAGES`) with zero external runtime dependencies beyond `@chartpatch/core`, `@chartpatch/agent`, and `zod`.
   - Exposes `chart_propose`, `chart_suggest`, `chart_edit`, and `chart_insights` over standard MCP JSON-RPC 2.0 (stdio and programmable/HTTP handler). Tool text/structured content returned to LLMs is strictly row-free (verified by planted-canary tests). Interactive HTML views are served as self-contained, CSP-safe, HTML-escaped `ui://chartpatch/chart/<resultId>` resources.
6. **Production domain `https://chartpatch.dev`.**
   - Production documentation, install examples, package homepages, and deployment verification target `https://chartpatch.dev`, while `scripts/site-origin.mjs` (`resolveOrigin`) preserves explicit `CHARTPATCH_REGISTRY_ORIGIN`, Vercel preview, Railway, and localhost precedence.

## Consequences

- `@chartpatch/core` remains dependency-free beyond `zod` and stays well within the 60 KiB gzip bundle budget.
- `@chartpatch/agent` JSON Schemas (`schemas/v1/*.json`) expand additively to include `combo`, `funnel`, `waterfall`, and `heatmap` while remaining `schemaVersion: "1"`.
- `V01_PACKAGES` expands from five to six packages (`@chartpatch/mcp` joins the coordinated version train); `@chartpatch/thoughtspot` remains private and gated separately for v0.2 (`--include-thoughtspot`).
- Existing chart contracts, zero-row invariants, EULA restrictions, and trademark checks remain strictly enforced without exception.
