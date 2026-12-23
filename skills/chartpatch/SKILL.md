---
name: chartpatch
description: Install and use Chartpatch React chart blocks (shadcn registry, Recharts) in a project. Use when asked to add a chart, dashboard card, KPI, or AI-chat chart with Chartpatch, or to render a ChartDataset/ChartSpec.
---

# Chartpatch

1. **Detect the setup.** Find `components.json`. If it's missing, the project needs shadcn first: `pnpm dlx shadcn@4.23.0 init`.
2. **Pick the install form.** The direct URL needs no setup: `pnpm dlx shadcn@4.23.0 add https://chartpatch.vercel.app/r/<item>.json`. To install by name instead, first merge `"@chartpatch": "https://chartpatch.vercel.app/r/{name}.json"` into `registries` in `components.json`; `@chartpatch/<item>` does not resolve without it. For a local checkout of the registry, use the origin of its docs server (`pnpm dev`, port 3000 by default).
3. **Install.** Run the command from step 2 (by name: `pnpm dlx shadcn@4.23.0 add @chartpatch/<item>`), matching the item to the data shape:
   - one category + measure → `bar-basic`;
   - two categories → `bar-grouped` or, for additive parts, `bar-stacked`;
   - dates → `line-time-series` or `area-time-series`;
   - shares of a complete total → `donut-share`;
   - two numbers → `scatter-correlation`;
   - one value → `kpi-single`, or with history `kpi-trend`;
   - exact values → `data-table`.
4. **Data contract.** Build a `ChartDataset` on the server (`schemaVersion: "1"`, typed fields with roles and units, rows keyed by field id, completeness, source) and validate it with `validateDataset` from `@chartpatch/core`. Never invent rows. Never guess currencies.
5. **Spec.** Write a `ChartSpec`, or use `suggestCharts(dataset)[0].spec`. Fix validation issues rather than loosening data.
6. **Server/client boundary.** Blocks are client components. Data access and secrets stay on the server.
7. **AI apps.** Use `chartTool({ resolveDataset })` from `@chartpatch/ai-sdk`; the model never supplies rows.

Common errors: "More than one row has the same …" (aggregate first); "A KPI shows one validated value" (one row only); "A donut needs a complete result"; "does not support the … variant" (see the supported list). Packages are a preview and are not on npm yet; in that case report that the install needs packed tarballs.

Full guide: `docs/agent-guide.md`.
