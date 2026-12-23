# @chartpatch/react

The React layer for Chartpatch. `useChartModel` turns a validated `ChartDataset` and `ChartSpec` into everything a chart component needs: series rows, a shadcn `ChartConfig` with theme colors, formatters, accessible summary text, and a table alternative. Chartpatch registry blocks are built on it.

```bash
pnpm add @chartpatch/react @chartpatch/core react
```

```tsx
import { useChartModel } from "@chartpatch/react";

function RevenueChart({ dataset, spec }) {
  const model = useChartModel(dataset, spec, { locale: "en-US" });
  if (model.status !== "ready") return <p>{model.status === "empty" ? "No data" : "Invalid chart"}</p>;
  // model.data, model.config, model.series, model.table, model.description …
}
```

- `buildChartModel` is the same compiler without React, for servers and tests.
- `useChartEditor` and `chartTypeOptions` drive presentation edits with undo; edits never re-query data.
- `useForcedColors`, `usePrefersReducedMotion`, and `useRevealOnce` respect user settings.
- `@chartpatch/react/renderer` (and `/bar`, `/line`, `/donut`, `/scatter`) is an optional `ChartRenderer` for apps that do not copy blocks. It needs the optional peer `recharts@^3.8.0`.

Most apps install blocks with `npx shadcn add @chartpatch/<block>` and own the component source; this package is what those blocks import.

MIT licensed.
