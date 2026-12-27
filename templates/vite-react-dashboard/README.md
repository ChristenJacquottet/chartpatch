# Chartpatch Vite + React Executive Dashboard

A standalone, zero-backend Vite + React 19 + Tailwind CSS v4 executive dashboard powered by `@chartpatch/core` and `@chartpatch/react`:

- **Typed, validated datasets:** Every synthetic KPI and chart dataset is validated at the boundary with `parseDataset`.
- **In-place chart switching + 10-step Undo:** Switch between bars, lines, areas, donuts, grouped/stacked bars, and exact tables via `useChartEditor` with **zero data refetch**.
- **Accessible exact-value tables:** Every chart card and KPI card toggles directly to an exact-value HTML table built from `useChartModel`'s `table.columns` and `table.rows`.
- **Semantic validation guardrails:** Non-additive averages automatically disable invalid chart types such as donuts (`donut-not-additive`).

## 1. Run in 3 minutes (zero backend required)

```bash
pnpm install
pnpm dev
```

Open [http://localhost:5173](http://localhost:5173). Switch chart types, toggle **Grouped / Stacked**, inspect the exact-value **Show table** view, and press **Undo** — notice the **Queries run on presentation edits** counter stays at `0`.

## 2. Run the contract test suite

```bash
pnpm test
```

`test/dashboard.test.ts` checks:

1. Every synthetic fixture passes `validateDataset` and `validateChart`.
2. In-place presentation edits (`applyChartEdit`) and 10-step `ChartHistory` Undo preserve underlying rows.
3. Semantic refusal rejects a donut of non-additive averages (`donut-not-additive`) and rejects cross-dataset scope edits (`data-scope-change`).

## 3. Add copy-and-own shadcn chart blocks

`components.json` is already configured with the `@chartpatch` registry namespace pointing to `https://chartpatch.dev/r/{name}.json`. Copy any block into `src/components/chartpatch/` whenever you want full ownership over card chrome, tooltips, legends, and themes:

```bash
npx shadcn@4.23.0 add @chartpatch/bar-basic
npx shadcn@4.23.0 add @chartpatch/line-time-series @chartpatch/area-time-series @chartpatch/kpi-trend
```

## 4. Connect your real API or warehouse

Replace the synthetic exports in `src/data/fixtures.ts` with your fetched query responses and pass each payload through `parseDataset(...)` from `@chartpatch/core`. Keep presentation edits client-side via `useChartEditor` and only re-query your backend when data scope or filters change.

Learn more at [https://chartpatch.dev](https://chartpatch.dev).
