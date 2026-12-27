# 0011 — Opt-in Apache ECharts Canvas and DOM-free SSR SVG engine

- **Status:** Accepted (v0.2 experimental / private package until v0.2 release)
- **Date:** 2026-12-26
- **Extends:** [0002-renderer-strategy.md](0002-renderer-strategy.md)

## Context

Decision 0002 established a renderer-agnostic `ChartSpec` with Recharts v3 as the v0.1 default engine for copy-and-own editability, smaller bundle size, and shadcn/ui alignment. It explicitly reserved Apache ECharts as an opt-in v0.2 engine for workloads outside SVG DOM budgets and headless server rendering.

Two concrete product requirements exceed what SVG-only Recharts blocks can serve comfortably:

1. **High-density plots (50,000+ points):** Time-series telemetry and dense regional scatters exceed the 5,000-point SVG DOM limit, where thousands of SVG nodes degrade layout, hit-testing, and interactive zooming.
2. **DOM-free server-side SVG:** API routes, chat unfurls, scheduled digests, PDF exports, and Open Graph images need standalone `<svg>` markup rendered in pure Node.js without `jsdom` or a headless browser.

## Decision

1. **Same renderer-agnostic `ChartSpec` via `validateChart`.** `@chartpatch/echarts` compiles validated `ChartSpec` objects through `@chartpatch/core`'s `validateChart` (lifting only the point-count limit when `highDensityMode` is enabled). No raw ECharts option bags, formatters, or callbacks are exposed to models or callers; all tooltip strings are escaped.
2. **Modular `echarts/core` imports only.** Every compiler, React, and SSR entry point imports tree-shakeable modules from `echarts/core`, `echarts/charts`, `echarts/components`, and `echarts/renderers` (`CanvasRenderer`, `SVGRenderer`) — never the full `echarts` barrel.
3. **Private in v0.1 on the coordinated version train.** `packages/echarts` carries `"private": true` at coordinated workspace version `0.1.0-preview.1` so the five-package v0.1 scope and `pnpm release:check` gate ([decision 0006](0006-v0.1-without-the-thoughtspot-adapter.md)) remain green and unchanged while `@chartpatch/echarts` matures for v0.2.
4. **High-density Canvas unlock with honest disclosure.** `highDensityMode` (default `true`, threshold 5,000 points, cap 250,000 points) enables ECharts `large: true` batching and LTTB visual downsampling for dense line and area charts. Whenever downsampling or large-mode batching engages, the compiler emits a structured `SamplingDisclosure` and `<EChartsChart />` displays it visibly alongside guidance to inspect unrounded values in a paginated exact-value table.
5. **Zero-remount CSS-variable theme bridge.** A `MutationObserver` watches `.dark`, `style`, and `data-theme` mutations, reads `--chart-1`…`--chart-12` plus surface, text, and border tokens, resolves CSS Color 4 values (such as `oklch(...)`) for 2D Canvas, and updates the live ECharts instance via `setOption` without disposing or remounting the DOM node.
6. **DOM-free server-side SVG (`@chartpatch/echarts/ssr`).** `renderChartToSvg` invokes ECharts' `SVGRenderer` with `{ ssr: true }` to emit standalone `<svg>` strings in Node.js with zero browser or DOM polyfill dependencies.

## Consequences

- **License hygiene:** Apache ECharts (`echarts`, Apache-2.0) and its transitive graphics engine (`zrender`, BSD-3-Clause; `tslib`, 0BSD) are permissive and compatible with Chartpatch's MIT license. Third-party attribution must be recorded in `NOTICE` before public v0.2 publication.
- **Bundle separation:** Recharts remains the default engine for all v0.1 registry blocks. Consumers who do not opt into `@chartpatch/echarts` pay zero ECharts bundle cost.
- **v0.2 promotion and site wiring:** The reference showcase (`/examples/high-density`) and standalone documentation (`apps/web/content/docs/echarts.md`) live in the monorepo and are wired into site navigation and `DOC_ORDER` at integration time. Removing `"private": true` in v0.2 requires a dedicated consumer smoke test and API review.
