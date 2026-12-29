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

### Prisma `groupBy`

Aggregate first, then flatten Prisma's nested `_sum` and `_count` objects into scalar fields. Here `Sample` has a `region: String`, `quantity: BigInt`, and `weight: Decimal` field. The generated client exposes these through `prisma.sample`; weights are measured in kilograms and quantities count items. Preserve the returned Decimal and BigInt values rather than converting them with `Number()`. The grouping key uniquely identifies each aggregate row.

```ts
import { fromRows } from "@chartpatch/core";
import { prisma } from "./prisma";

const grouped = await prisma.sample.groupBy({
  by: ["region"],
  _sum: { quantity: true, weight: true },
  _count: { _all: true },
  orderBy: { region: "asc" },
});
const rows = grouped.map(({ region, _sum, _count }) => ({
  region,
  quantity: _sum.quantity,
  weight: _sum.weight,
  records: _count._all,
}));

const result = fromRows(rows, {
  id: "prisma-samples-by-region",
  grain: "aggregated",
  primaryKey: ["region"],
  fields: {
    quantity: { unit: "count", aggregation: "sum" },
    weight: { unit: "number", label: "Weight (kg)", aggregation: "sum" },
    records: { unit: "count", aggregation: "count" },
  },
});
if (!result.ok) throw new Error(result.issues[0]?.message);
```

A missing aggregate stays null rather than becoming zero. The example uses the application's generated Prisma client, not an additional core dependency.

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

### Query DuckDB directly

The following query uses synthetic in-memory data and `@duckdb/node-api` (installed by the consuming application, not Chartpatch). It returns one row per region. Both result shapes use the same explicit metadata; the raw DuckDB BIGINT/HUGEINT aggregate values stay exact. `fromColumnar` can take the query's columns directly without materializing row objects first.

```ts
import { DuckDBInstance } from "@duckdb/node-api";
import { fromRows, fromColumnar, type AdapterOptions } from "@chartpatch/core";

const instance = await DuckDBInstance.create(":memory:");
const connection = await instance.connect();
try {
  const reader = await connection.runAndReadAll(`
    SELECT region, SUM(quantity::BIGINT) AS quantity, COUNT(*) AS records
    FROM (VALUES ('East', 5), ('East', 7), ('West', 3)) AS samples(region, quantity)
    GROUP BY region ORDER BY region
  `);
  const options = {
    id: "duckdb-samples-by-region",
    grain: "aggregated",
    primaryKey: ["region"],
    fields: {
      quantity: { type: "decimal", unit: "count", aggregation: "sum" },
      records: { type: "decimal", unit: "count", aggregation: "count" },
    },
  } satisfies AdapterOptions;

  const rows = fromRows(reader.getRowObjects(), options);
  const columns = reader.getColumns();
  const columnar = fromColumnar(
    [
      { name: "region", type: "varchar", values: columns[0]! },
      { name: "quantity", type: "decimal", values: columns[1]! },
      { name: "records", type: "decimal", values: columns[2]! },
    ],
    options,
  );
  if (!rows.ok) throw new Error(rows.issues[0]?.message);
  if (!columnar.ok) throw new Error(columnar.issues[0]?.message);
} finally {
  connection.closeSync();
}
```

Both successful datasets have the same rows: East with quantity `"12"` and records `"2"`, West with quantity `"3"` and records `"1"`. Counts are explicit decimal strings, not floating-point conversions or guessed currency values.

## Supabase

Supabase (`@supabase/supabase-js`) returns plain JSON row arrays along with an optional exact row count when `count: "exact"` is requested. Pass the rows straight into `fromRows`, declare `grain`, `primaryKey`, and explicit units/currencies, and mark `completeness` as `partial` when a `.limit(...)` cap truncates the total row count.

```ts
import { createClient } from "@supabase/supabase-js";
import { fromRows } from "@chartpatch/core";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!,
);

const limit = 100;
const { data, count, error } = await supabase
  .from("monthly_region_revenue")
  .select("month, region, revenue, orders", { count: "exact" })
  .order("month", { ascending: true })
  .limit(limit);

if (error) throw error;

const rows = data ?? [];
const isTruncated = count !== null && count > rows.length;

const result = fromRows(rows, {
  id: "supabase-monthly-region-revenue",
  grain: "aggregated",
  primaryKey: ["month", "region"],
  completeness: isTruncated
    ? { status: "partial", totalRows: count, reason: "limit" }
    : { status: "complete", totalRows: count ?? rows.length },
  fields: {
    month: { timeGrain: "month", label: "Month" },
    revenue: { unit: "currency", currency: "USD", aggregation: "sum" },
    orders: { unit: "count", aggregation: "count" },
  },
});

if (!result.ok) throw new Error(result.issues[0]?.message);
```

For Postgres RPC functions returning aggregated rows (`supabase.rpc("get_revenue_summary")`), pass the returned `data` array to `fromRows` with the same explicit `grain`, `primaryKey`, `completeness`, and `fields` metadata.

## SQLite

Both `better-sqlite3` and Node's built-in `node:sqlite` (`DatabaseSync`) return row arrays from `.all()`. Pass the rows into `fromRows` with explicit `grain`, `primaryKey`, `completeness`, and units.

```ts
import { DatabaseSync } from "node:sqlite";
import { fromRows } from "@chartpatch/core";

const db = new DatabaseSync("analytics.db", { readOnly: true });
try {
  const rows = db
    .prepare(
      `SELECT region, SUM(amount_cents) AS revenue_cents, COUNT(*) AS orders
       FROM orders
       GROUP BY region
       ORDER BY region`,
    )
    .all() as Record<string, unknown>[];

  const result = fromRows(rows, {
    id: "sqlite-regional-orders",
    grain: "aggregated",
    primaryKey: ["region"],
    completeness: { status: "complete", totalRows: rows.length },
    fields: {
      revenue_cents: { unit: "count", label: "Revenue (cents)", aggregation: "sum" },
      orders: { unit: "count", aggregation: "count" },
    },
  });

  if (!result.ok) throw new Error(result.issues[0]?.message);
} finally {
  db.close();
}
```

If you apply a `LIMIT` in SQLite, also query the total group count (or mark `completeness: { status: "partial", reason: "limit" }` when the result hits the limit) so charts do not imply a complete population.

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
