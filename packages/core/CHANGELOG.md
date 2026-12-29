# @chartpatch/core

## 0.1.0-preview.3

### Patch Changes

- 8a8b0b1: Add zero-dependency enterprise BI and warehouse adapters to `@chartpatch/core`: `fromSnowflakeResult` (Snowflake SQL REST API v2 and Cortex Analyst), `fromDatabricksGenieResult` (Databricks AI/BI Genie and SQL Statement Execution API v2), and `fromBigQueryResult` (Google BigQuery REST API `jobs.getQueryResults` / `tabledata.list`).
- 2183148: Add deterministic multi-dimensional change-driver engine (`explainChange`) with Adtributor explanatory power, Jensen-Shannon surprise ranking, exact Mix vs. Rate (PVM) ratio decomposition preventing Simpson's Paradox, validated waterfall bridge generation, and rolling-window median/MAD anomaly detection (`detectAnomalies`) with strictly zero-row-safe model summaries.
- f35ad19: Warn when a donut chart has eight positive slices and suggest a bar chart for easier comparison. Zero values do not count toward the limit.
- f5cef72: Format duration fields as elapsed time in days, hours, minutes and seconds. Exact labels keep fractional seconds, and compact axis labels use a single unit.
- 00259fb: Warn when a line or area chart has only one plotted point, which cannot show a trend, and suggest a KPI card or a bar chart.
- 4deafe1: Reject a scatter plot that uses the same measure for `x` and `y` with a `scatter-same-axes` issue, instead of drawing a straight diagonal line.

## 0.1.0-preview.2

### Patch Changes

- Add 4 new BI chart families (`combo`, `funnel`, `waterfall`, `heatmap`), universal zero-dependency data adapters (`@chartpatch/core/adapters`), deterministic server-side insights (`summarizeInsights` + `chart-insights`), flagship `analytics-workbench`, zero-row `@chartpatch/mcp` Apps server, and `https://chartpatch.dev` registry origin.

## 0.1.0-preview.1

### Minor Changes

- a9f4276: First vertical slice. `@chartpatch/core` adds the ChartDataset and ChartSpec runtime schemas, `validateDataset`, `validateChart`, `applyChartEdit` with bounded Undo history, deterministic `suggestCharts` with design lints, and exact formatting. `@chartpatch/react` adds `useChartModel` and `buildChartModel` for registry blocks, plus `useRevealOnce`.
