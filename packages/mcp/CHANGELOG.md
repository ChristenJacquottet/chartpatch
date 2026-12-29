# @chartpatch/mcp

## 0.1.0-preview.3

### Patch Changes

- f35ad19: Warn when a donut chart has eight positive slices and suggest a bar chart for easier comparison. Zero values do not count toward the limit.
- 00259fb: Warn when a line or area chart has only one plotted point, which cannot show a trend, and suggest a KPI card or a bar chart.
- f1ac4f8: Load local `.csv` files with `chartpatch-mcp --dataset`. The first row names the fields, empty cells become `null`, and a malformed file stops the server with the line number of the problem.
- 4deafe1: Reject a scatter plot that uses the same measure for `x` and `y` with a `scatter-same-axes` issue, instead of drawing a straight diagonal line.
- Updated dependencies [8a8b0b1]
- Updated dependencies [2183148]
- Updated dependencies [f35ad19]
- Updated dependencies [f5cef72]
- Updated dependencies [00259fb]
- Updated dependencies [6259bdb]
- Updated dependencies [4deafe1]
  - @chartpatch/core@0.1.0-preview.3
  - @chartpatch/agent@0.1.0-preview.3

## 0.1.0-preview.2

### Patch Changes

- Add 4 new BI chart families (`combo`, `funnel`, `waterfall`, `heatmap`), universal zero-dependency data adapters (`@chartpatch/core/adapters`), deterministic server-side insights (`summarizeInsights` + `chart-insights`), flagship `analytics-workbench`, zero-row `@chartpatch/mcp` Apps server, and `https://chartpatch.dev` registry origin.
- Updated dependencies
  - @chartpatch/core@0.1.0-preview.2
  - @chartpatch/agent@0.1.0-preview.2
