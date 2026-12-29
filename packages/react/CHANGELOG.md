# @chartpatch/react

## 0.1.0-preview.3

### Patch Changes

- ca398b5: Show how many rows a partial query returned in the table caption, including the total when available. Counts follow the selected locale and stay the same as you page through the result.
- Updated dependencies [8a8b0b1]
- Updated dependencies [2183148]
- Updated dependencies [f35ad19]
- Updated dependencies [f5cef72]
- Updated dependencies [00259fb]
- Updated dependencies [4deafe1]
  - @chartpatch/core@0.1.0-preview.3

## 0.1.0-preview.2

### Patch Changes

- Add 4 new BI chart families (`combo`, `funnel`, `waterfall`, `heatmap`), universal zero-dependency data adapters (`@chartpatch/core/adapters`), deterministic server-side insights (`summarizeInsights` + `chart-insights`), flagship `analytics-workbench`, zero-row `@chartpatch/mcp` Apps server, and `https://chartpatch.dev` registry origin.
- Updated dependencies
  - @chartpatch/core@0.1.0-preview.2

## 0.1.0-preview.1

### Minor Changes

- a9f4276: First vertical slice. `@chartpatch/core` adds the ChartDataset and ChartSpec runtime schemas, `validateDataset`, `validateChart`, `applyChartEdit` with bounded Undo history, deterministic `suggestCharts` with design lints, and exact formatting. `@chartpatch/react` adds `useChartModel` and `buildChartModel` for registry blocks, plus `useRevealOnce`.
- 698cdfb: Add `ChartRenderer` under `@chartpatch/react/renderer`, with the family subpaths `/bar`, `/line`, `/donut`, and `/scatter`. Recharts is an optional peer dependency. Also add `useChartEditor`, with validated presentation edits, Undo, and compatible chart-type options, plus `useForcedColors`.

### Patch Changes

- Updated dependencies [a9f4276]
  - @chartpatch/core@0.1.0-preview.1
