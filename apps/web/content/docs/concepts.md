---
title: Concepts
description: Datasets, specs, chart models, and blocks, and who owns what.
---

# Concepts

| Piece | What it is | Owned by |
| --- | --- | --- |
| **ChartDataset** | Validated rows plus field metadata (type, role, unit, currency), completeness, and provenance | Your server or data layer |
| **ChartSpec** | A small JSON contract: chart type, field references, presentation. No rows, URLs, markup, or code | Your app, a user, or a model |
| **Chart model** | `useChartModel(dataset, spec)` returns series data, `ChartConfig` colors, formatters, an accessible description, table rows, and issues | `@chartpatch/react` (versioned) |
| **Block** | Readable Recharts JSX on the shadcn chart primitives, inside `ChartCard` | You, after install |

## Data versus presentation

A **presentation edit** changes the title, legend, palette, variant, sort, or chart type. It reuses the same rows and never requests data, and `applyChartEdit` validates the complete new spec before committing it. Undo keeps up to 10 revisions.

A **data change** (filters, date ranges, aggregation, another source) needs a new dataset from your backend. Chartpatch never filters private data in the browser as a substitute for authorization.

## Suggestions

`suggestCharts(dataset)` ranks candidate specs with a documented score table and explains each one. Metadata decides: a numeric field marked as a dimension (a postal code) is never treated as a measure, and column names are not evidence. When roles are ambiguous, the table comes first and every chart suggestion needs confirmation.

## Honest output

Chartpatch refuses rather than guesses:

- It refuses duplicate category keys instead of summing them.
- It refuses a donut over a partial result, a KPI over many rows, and stacked percentages.
- It refuses decimals that would lose precision.
- Missing values stay missing: null, zero, false, and empty string are distinct.
