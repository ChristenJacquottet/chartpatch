# 0002 — Renderer strategy: renderer-agnostic ChartSpec, Recharts first

- **Status:** Accepted (confirmed by the owner on 2026-11-04 before Phase 1 scaffolding).
- **Date:** 2026-11-04
- **Supersedes:** the ECharts-only plotting decision in SPEC v1.0 §5.3 and §10

## Context

SPEC v1.0 chose Apache ECharts as the only plotting engine. Research on 2026-11-04 ([references §1–2](../research/references.md#1-style-references-chart-registries)) found:

- **Ecosystem.** The shadcn `chart` primitive targets Recharts v3. Tremor, Mantine Charts, shadcnblocks, and the default engine of EvilCharts (the owner's style reference) all use Recharts. Recharts has about 61.7M weekly npm downloads; ECharts has about 9.3M.
- **Copy-and-own editability.** In the EvilCharts registry, the same area chart is about 37 KB of source on Recharts and about 93 KB on ECharts. The ECharts version needs a CSS-token probe and a React legend overlay. Recharts JSX is what shadcn users expect to edit.
- **Accessibility.** Recharts v3 turns `accessibilityLayer` (keyboard and screen reader) on by default. ECharts provides an aria description and decal patterns but documents no keyboard navigation.
- **Bundle size** (measured, gzip, React excluded):

  | Chart set | Recharts | Modular ECharts |
  | --- | --- | --- |
  | Bar + line | 119 KB | 184 KB |
  | Wide | 148 KB | 236 KB |

  A full ECharts import is 370 KB.
- **ECharts strengths.**
  - More chart families: calendar heatmap, boxplot, candlestick, chord, graph, geo, large treemap and sunburst.
  - Canvas rendering with `dataZoom` for dense series.
  - DOM-free server SVG via `renderToSVGString` for chat previews.
- **Prior art.** EvilCharts already ships both engines behind one compound API and one `chartConfig`. Microsoft Flint compiles one semantic spec to five backends.

## Decision

1. ChartSpec stays renderer-agnostic. It contains no Recharts props, ECharts options, or callbacks.
2. The v0.1 default engine is **Recharts v3**, composed through the shadcn `chart` primitives (`ChartContainer`, `ChartConfig`, `ChartTooltip`, `ChartLegend`). Registry blocks contain readable Recharts JSX that the consumer owns.
3. `@chartpatch/react` owns the shared, tested layer:
   - spec validation;
   - mapping a dataset and spec to series data;
   - formatting;
   - color assignment from `ChartConfig` tokens;
   - accessible descriptions;
   - the data-table alternative.
   
   Blocks import that layer instead of re-deriving it. EvilCharts duplicates this logic across engines; Chartpatch does not.
4. ECharts becomes an **optional engine package** (`@chartpatch/echarts`) in v0.2. It is for families Recharts lacks, for data above the SVG point budget, and for server-side SVG previews. It uses modular `echarts/core` imports only, and is built as its own vertical slice after the Recharts slice is proven.
5. Visual variants (gradient, dotted, hatched, glow, animated strokes, frosted tooltip) are a closed, enumerated vocabulary in `presentation.variant`. Each registry block implements them in its own source.

## Consequences

- Chartpatch blocks inherit any shadcn theme through `--chart-N` and `--color-<key>` variables with no extra bridge.
- The spec's lifecycle rules shift. Recharts needs a sized `ChartContainer`, while instance disposal and ResizeObserver handling are mostly internal to Recharts. Leak and stale-series tests still apply.
- SVG DOM cost limits plotted points. The 5,000-point line and scatter limit remains, and denser data waits for the ECharts engine.
- Heatmap, waterfall, box plot, and similar v0.2 families need either custom SVG on Recharts (as EvilCharts and Mantine do) or the ECharts engine. Decide per family with a measured prototype.
- If the owner rejects this decision, restore SPEC v1.0 §5.3 and §10 from Git history. The rest of v1.1 is renderer-neutral.
