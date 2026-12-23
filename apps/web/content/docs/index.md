---
title: Getting started
description: Install a Chartpatch block and render your first chart from a validated dataset.
---

# Getting started

Chartpatch is a registry of React chart blocks. Each block is a file you copy into your project and own. It renders a **ChartDataset** (validated rows and metadata) and a **ChartSpec** (which fields go where, and how the chart looks).

> **Pre-publish preview.** The CLI fetches the registry JSON, then the package install fails because the v0.1 `@chartpatch/*` packages are still unpublished on npm. Run `pnpm test:consumer` in the repository to try the full install with locally packed packages.

## Prerequisites

- A React project set up with shadcn/ui (`components.json` exists). New project: `pnpm dlx shadcn@4.23.0 init -t next` or `-t vite`.
- Tailwind CSS v4 and a theme that defines `--chart-1` … `--chart-5`. The optional `chartpatch-theme` item adds `--chart-6` … `--chart-12`.

## 1. Install a block

One command, nothing to configure:

```bash
npx shadcn@4.23.0 add https://chartpatch.vercel.app/r/bar-basic.json
```

`pnpm dlx shadcn@4.23.0 add …` works the same way. `4.23.0` is the CLI version the install tests run against.

After v0.1 ships on npm, this command installs `@chartpatch/core`, `@chartpatch/react`, and `recharts`. It copies `components/chartpatch/bar-basic/bar-basic.tsx` along with its Chartpatch primitives and shadcn/ui components.

## 2. Optional: register the `@chartpatch` namespace

To install by name, and to let the shadcn MCP server search Chartpatch items, add the registry to `components.json`:

```json
{
  "registries": { "@chartpatch": "https://chartpatch.vercel.app/r/{name}.json" }
}
```

Then any item installs as `@chartpatch/<item>`:

```bash
npx shadcn@4.23.0 add @chartpatch/bar-basic
```

`@chartpatch/<item>` resolves only after this entry exists. To use a local checkout, run `pnpm dev` and copy the registry entry from its docs.

## 3. Render data

```tsx
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic";

const dataset: ChartDataset = {
  schemaVersion: "1",
  id: "revenue-by-region",
  fields: [
    { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
    { id: "revenue", label: "Revenue", type: "number", role: "measure", nullable: false, unit: "currency", currency: "USD", aggregation: "sum" },
  ],
  rows: [
    { region: "East", revenue: 125000 },
    { region: "West", revenue: 98000 },
    { region: "Central", revenue: 112000 },
  ],
  grain: "aggregated",
  completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
  source: { provider: "custom", resourceLabel: "Regional revenue", retrievedAt: "2026-10-31T12:00:00Z" },
  warnings: [],
};

const spec: ChartSpec = {
  schemaVersion: "1",
  id: "revenue-by-region-bar",
  datasetId: "revenue-by-region",
  title: "Revenue by region",
  type: "bar",
  category: "region",
  measures: ["revenue"],
  orientation: "horizontal",
  stacking: "none",
};

export function RevenueChart() {
  return <BarBasic dataset={dataset} spec={spec} />;
}
```

The block validates both objects before drawing. If the spec doesn't fit the data, the card shows the reason and the exact-value table instead of a wrong chart.

## 4. Make it yours

Edit the copied files: card layout, toolbar, typography, colors through your theme tokens. Validation, formatting, and color assignment stay in the versioned packages, so you don't have to fork them.

## Next

- [Concepts](/docs/concepts): datasets, specs, models, and blocks.
- [Data contracts](/docs/data-contracts): every field and rule.
- [Gallery](/charts): ten presentations with variants.
