---
title: Data adapters
description: Normalize rows, columnar buffers, Cube responses, and Metabase datasets into validated ChartDataset objects with zero extra dependencies.
---

# Data adapters

Chartpatch blocks render any validated `ChartDataset`. `@chartpatch/core/adapters` (also re-exported from `@chartpatch/core`) turns common query outputs into validated datasets without pulling in database drivers, BI SDKs, or extra runtime dependencies.

| Adapter | Input | Best for |
| --- | --- | --- |
| `fromRows(rows, options)` | `Record<string, unknown>[]` | Postgres (`pg`), Drizzle, Prisma, DuckDB, SQLite, Supabase, REST JSON |
| `fromColumnar(columns, options)` | `{ name, type?, values }[]` | Apache Arrow, DuckDB, ClickHouse, Snowflake, TypedArrays |
| `fromCubeResponse(resultSet, options)` | Cube `/v1/load` result set | Cube / Cube.dev semantic layer queries |
| `fromMetabaseDataset(payload, options)` | Metabase `/api/dataset` JSON | Metabase saved questions and native queries |

Every adapter returns `Result<ChartDataset>` validated through `validateDataset`. Invalid inputs return structured issues instead of throwing.

## What every adapter enforces

- **No prototype pollution.** `__proto__`, `constructor`, and `prototype` keys are rejected with `unsafe-key` before row construction.
- **No lossy numbers.** `bigint`, Prisma `Decimal` objects, and numeric strings with more than 15 significant digits stay exact `decimal` strings. `NaN`, `Infinity`, and `-Infinity` fail cleanly instead of turning into `0` or `null`.
- **Null is never zero.** `null` and `undefined` become `null` with `nullable: true`; `0`, `false`, and `""` stay intact.
- **Calendar dates stay dates.** `YYYY-MM-DD` strings infer `type: "date"` without UTC shift. `Date` instances convert to ISO UTC `datetime` instants.
- **IDs stay dimensions.** Columns named `id`, `*_id`, `*Id`, or listed in `options.primaryKey` stay `role: "dimension"` so charts never aggregate them as measures.
- **Currency and percent scales are never guessed.** If an upstream tool marks a column as currency or percent without an ISO 4217 code or `percentScale`, Chartpatch attaches a warning and leaves the unit unset until you declare it in `options.fields`.

## Postgres (`pg`)

`node-postgres` returns `NUMERIC` and `BIGINT` (`COUNT(*)`) columns as strings. `fromRows` preserves them as exact `decimal` values and lets you attach units and grain explicitly.

```ts
import { Pool } from "pg";
import { fromRows, suggestCharts } from "@chartpatch/core";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const { rows } = await pool.query(`
  SELECT region, SUM(amount) AS revenue, COUNT(*) AS orders
  FROM orders
  GROUP BY region
`);

const result = fromRows(rows, {
  id: "pg-regional-revenue",
  grain: "aggregated",
  primaryKey: ["region"],
  fields: {
    revenue: { unit: "currency", currency: "USD", aggregation: "sum" },
    orders: { unit: "count", aggregation: "count" },
  },
});

if (!result.ok) throw new Error(result.issues[0]?.message);
const [best] = suggestCharts(result.value);
```

## Drizzle

Drizzle queries return typed row arrays directly. Pass them straight into `fromRows`.

```ts
import { sql } from "drizzle-orm";
import { fromRows } from "@chartpatch/core";
import { db } from "./db";
import { orders } from "./schema";

const rows = await db
  .select({
    month: sql<string>`to_char(date_trunc('month', ${orders.createdAt}), 'YYYY-MM-DD')`,
    revenue: sql<number>`sum(${orders.amount})::float8`,
  })
  .from(orders)
  .groupBy(sql`1`)
  .orderBy(sql`1`);

const result = fromRows(rows, {
  id: "drizzle-monthly-revenue",
  grain: "aggregated",
  fields: {
    month: { timeGrain: "month", label: "Month" },
    revenue: { unit: "currency", currency: "USD", aggregation: "sum" },
  },
});
```

## Prisma

Prisma `Decimal` and `BigInt` fields stay exact `decimal` strings. Values with 15 or fewer significant digits plot normally; wider ledger figures remain exact in the table block.

```ts
import { fromRows } from "@chartpatch/core";
import { prisma } from "./prisma";

const rows = await prisma.accountBalance.findMany({
  select: { accountId: true, accountName: true, balance: true, updatedAt: true },
  take: 100,
});

const result = fromRows(rows, {
  id: "prisma-balances",
  grain: "raw",
  primaryKey: ["accountId"],
  fields: {
    balance: { unit: "currency", currency: "USD" },
  },
});
```

## DuckDB and columnar buffers

Use `fromColumnar` for Apache Arrow tables, DuckDB columnar chunks, ClickHouse JSONColumns, or TypedArrays. Column lengths must match; ragged arrays return `ragged-columns`.

```ts
import { fromColumnar } from "@chartpatch/core";

const result = fromColumnar(
  [
    { name: "day", type: "date32", values: ["2026-04-01", "2026-04-02", "2026-04-03"] },
    { name: "revenue", type: "float64", values: new Float64Array([42100.5, 48900.0, 51320.75]) },
    { name: "ledger_wei", type: "decimal(38,6)", values: ["123456789012345678.123456", "200000000000000000.000000", "250000000000000000.000000"] },
  ],
  {
    id: "duckdb-daily",
    grain: "aggregated",
    fields: {
      revenue: { unit: "currency", currency: "USD", aggregation: "sum" },
    },
  },
);
```

## Cube

`fromCubeResponse` reads `annotation.measures`, `annotation.dimensions`, `annotation.timeDimensions`, `query.limit`, `query.timeDimensions`, and `total`. Member keys such as `Orders.revenue` become valid field ids (`Orders_revenue`) while keeping `originalColumnId`. When `query.limit` is reached or `total > data.length`, completeness is marked `partial` with `reason: "limit"`.

```ts
import { fromCubeResponse } from "@chartpatch/core";

const res = await fetch(`${process.env.CUBE_API_URL}/v1/load`, {
  method: "POST",
  headers: {
    Authorization: process.env.CUBE_API_TOKEN!,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    query: {
      measures: ["Orders.revenue"],
      timeDimensions: [{ dimension: "Orders.createdAt", granularity: "month" }],
      limit: 500,
    },
  }),
});

const payload = await res.json();
const result = fromCubeResponse(payload, {
  id: "cube-orders-monthly",
  fields: {
    "Orders.revenue": { currency: "USD" },
  },
});
```

Cube marks currency measures with `format: "currency"` without an ISO currency code. Pass `currency` in `options.fields` (keyed by either `"Orders.revenue"` or `"Orders_revenue"`) to enable currency formatting.

## Metabase

`fromMetabaseDataset` reads `/api/dataset` payloads (`data.cols`, `data.rows`, `data.rows_truncated`, `data.results_timezone`, `row_count`). Primary and foreign keys (`type/PK`, `type/FK`) stay dimensions, `settings.currency` sets ISO currency codes, `unit` sets `timeGrain`, and `rows_truncated` or `row_count > rows.length` marks the dataset `partial`.

```ts
import { fromMetabaseDataset } from "@chartpatch/core";

const res = await fetch(`${process.env.METABASE_URL}/api/card/42/query`, {
  method: "POST",
  headers: { "x-api-key": process.env.METABASE_API_KEY! },
});

const payload = await res.json();
const result = fromMetabaseDataset(payload, {
  id: "metabase-card-42",
  fields: {
    conversion_rate: { percentScale: "fraction" },
  },
});
```

The Cube and Metabase adapters normalize documented JSON response shapes and carry no vendor SDKs, affiliations, or endorsements.

## Empty results

When a query returns zero rows, pass `options.fields` to `fromRows` (or annotations in `fromCubeResponse`, or `data.cols` in `fromMetabaseDataset`). Chartpatch validates the empty dataset and renders the empty-state table instead of treating missing rows as zero.

## Next

- [Data contracts](/docs/data-contracts): field rules, limits, and validation error codes.
- [Getting started](https://chartpatch.dev/docs): install blocks with `npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json`.
