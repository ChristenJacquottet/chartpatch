# `@chartpatch/echarts`

Opt-in Apache ECharts Canvas and DOM-free server-side SVG engine for Chartpatch.

- Compiles the exact same validated `(dataset, spec)` contract as Recharts registry blocks — zero raw ECharts option bags exposed to LLMs.
- Uses modular `echarts/core`, `echarts/charts`, `echarts/components`, and `echarts/renderers` imports only (never the full `echarts` barrel).
- Supports 50,000+ plotted points smoothly on Canvas with `large: true` and LTTB visual downsampling disclosure while preserving exact rows for tabular inspection.
- Synchronizes shadcn `--chart-1`…`--chart-12` and surface tokens via a zero-remount `MutationObserver` bridge.
- Includes `renderChartToSvg` using ECharts' DOM-free `SVGRenderer` (`ssr: true`) for Node servers, Slack bots, PDF reports, and OG image endpoints.
