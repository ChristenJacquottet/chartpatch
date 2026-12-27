# `@chartpatch/echarts` rules

- Import Apache ECharts **only** from modular entrypoints (`echarts/core`, `echarts/charts`, `echarts/components`, `echarts/renderers`). Never import from the `"echarts"` barrel.
- Never expose raw ECharts option bags to model-facing APIs. All compilation starts from a validated `(ChartDataset, ChartSpec)` pair via `@chartpatch/core`'s `validateChart`.
- Always escape untrusted labels and formatted tooltip values. Never interpolate raw unescaped user/data strings into HTML tooltip strings.
- Guard container initialization with `ResizeObserver` so `echarts.init` is never called on a 0×0 element, and always `dispose()` instances on unmount or SSR completion.
- Update theme colors in place via `setOption` so light/dark switches never remount the canvas or drop user zoom state.
