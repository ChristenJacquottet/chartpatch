# @chartpatch/react

## 0.1.0-preview.1

### Minor Changes

- a9f4276: First vertical slice. `@chartpatch/core` adds the ChartDataset and ChartSpec runtime schemas, `validateDataset`, `validateChart`, `applyChartEdit` with bounded Undo history, deterministic `suggestCharts` with design lints, and exact formatting. `@chartpatch/react` adds `useChartModel` and `buildChartModel` for registry blocks, plus `useRevealOnce`.
- 698cdfb: Add `ChartRenderer` under `@chartpatch/react/renderer`, with the family subpaths `/bar`, `/line`, `/donut`, and `/scatter`. Recharts is an optional peer dependency. Also add `useChartEditor`, with validated presentation edits, Undo, and compatible chart-type options, plus `useForcedColors`.

### Patch Changes

- Updated dependencies [a9f4276]
  - @chartpatch/core@0.1.0-preview.1
