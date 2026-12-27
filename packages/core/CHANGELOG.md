# @chartpatch/core

## 0.1.0-preview.2

### Patch Changes

- Add 4 new BI chart families (`combo`, `funnel`, `waterfall`, `heatmap`), universal zero-dependency data adapters (`@chartpatch/core/adapters`), deterministic server-side insights (`summarizeInsights` + `chart-insights`), flagship `analytics-workbench`, zero-row `@chartpatch/mcp` Apps server, and `https://chartpatch.dev` registry origin.

## 0.1.0-preview.1

### Minor Changes

- a9f4276: First vertical slice. `@chartpatch/core` adds the ChartDataset and ChartSpec runtime schemas, `validateDataset`, `validateChart`, `applyChartEdit` with bounded Undo history, deterministic `suggestCharts` with design lints, and exact formatting. `@chartpatch/react` adds `useChartModel` and `buildChartModel` for registry blocks, plus `useRevealOnce`.
