# @chartpatch/core

Data and chart contracts for Chartpatch. It holds the runtime schemas for `ChartDataset` and `ChartSpec`, plus validation, presentation edits with history, deterministic chart suggestions, lints, and locale-aware formatting. It has no React dependency.

```bash
pnpm add @chartpatch/core
```

```ts
import { applyChartEdit, suggestCharts, validateChart, validateDataset } from "@chartpatch/core";

const dataset = validateDataset(untrustedJson);   // { ok: true, value, warnings } | { ok: false, issues, warnings }
if (!dataset.ok) throw new Error(dataset.issues[0]?.message);

const [top] = suggestCharts(dataset.value);       // ranked, with reasons; ambiguous roles need confirmation
const spec = validateChart(dataset.value, top?.spec);
const edited = spec.ok
  ? applyChartEdit(dataset.value, spec.value, { op: "setTitle", value: "Revenue by region" })
  : spec;                                          // edits change presentation only, never the data
```

Every value crosses a schema at the boundary. Validation keeps nulls, zeros, calendar dates, decimal strings, percentage scales, and completeness (`partial`, `sampled`, row limits) intact instead of coercing them.

Docs: the [data contracts guide](https://github.com/christenjacquottet/chartpatch/blob/main/apps/web/content/docs/data-contracts.md) and [SPEC.md](https://github.com/christenjacquottet/chartpatch/blob/main/SPEC.md).

MIT licensed.
