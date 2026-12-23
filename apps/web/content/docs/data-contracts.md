---
title: Data contracts
description: The ChartDataset and ChartSpec schemas and their validation rules.
---

# Data contracts

The schemas are Zod (`zod/mini`) runtime schemas in `@chartpatch/core`, and the TypeScript types derive from them. JSON Schemas are published at `/schema/v1/chart-dataset.json`, `/schema/v1/chart-spec.json`, `/schema/v1/chart-edit.json`, `/schema/v1/chart-tool-input.json`, `/schema/v1/chart-tool-result.json`, and `/schema/v1/conversation-event.json`.

## Fields

| Key | Rule |
| --- | --- |
| `id` | Stable, unique, no whitespace; `__proto__`, `prototype`, and `constructor` are rejected |
| `type` | `string`, `number`, `decimal`, `boolean`, `date`, `datetime` |
| `role` | `dimension`, `measure`, `unknown`. Metadata wins over names |
| `unit` | `currency` needs an explicit ISO `currency`; `percent` needs `percentScale` (`fraction` or `whole`) |
| `timeGrain` | `day`, `week`, `month`, `quarter`, `year` (formatting only) |
| `aggregation` | `sum`, `avg`, `count`, `min`, `max`, `none`, `unknown`. Only `sum` and `count` are additive |

## Values

- `number`: finite JSON numbers only. Integers beyond 2^53 must be `decimal` strings.
- `decimal`: strings such as `"12345.67"`. They are plotted only when they have at most 15 significant digits; otherwise the table shows the exact value.
- `date`: `YYYY-MM-DD` calendar dates, never shifted by timezone.
- `datetime`: ISO with an offset, or naive with the field's `timeZone`.
- `null` only when `nullable` is true. Missing keys and undeclared keys are errors.

## Completeness

`returnedRows` must equal the number of rows, and `totalRows` cannot be smaller. A partial or unknown result is labeled on the card, and donuts refuse it.

## ChartSpec

Every spec has `schemaVersion: "1"`, `id`, `datasetId`, and `title`, and optionally `description` and `presentation` (`palette`, `variant`, `legend`, `height` 160–800, `showGrid`, `showLabels`, `sort`, `series` labels and token colors). Text fields reject markup and URLs, and unknown keys are rejected.

| Type | Fields | Key rules |
| --- | --- | --- |
| `bar` | `category`, `measures`, `series?`, `orientation`, `stacking` | `series` needs one measure; stacking needs additive, nonnegative, same-unit values |
| `line`, `area` | `x`, `measures`, `series?` | Time order; nulls leave gaps |
| `donut` | `category`, `value` | Complete result, positive total, ≤ 8 slices |
| `scatter` | `x`, `y`, `color?`, `label?` | Two numeric measures |
| `kpi` | `value`, `trend?` | One row, or the latest point of a dated trend |
| `table` | `columns` | Exact values |

Variants per type: bar `default gradient dotted hatched glow`; line `default dashed glow`; area `default gradient dotted hatched dashed glow`; donut `default gradient`; scatter `default glow`; kpi `default gradient`; table `default`. An unsupported variant is an error, never a silent fallback.

## Limits

100 fields, 5,000 rows, 5,000 plotted points per line or scatter chart, 30 visible bar categories (the table lists all), and 12 series per plot.
