---
title: Data adapters
description: Normalize rows, columnar buffers, Snowflake, Databricks Genie, BigQuery, Cube, and Metabase responses into validated ChartDataset objects with zero extra dependencies.
---

# Data adapters

Chartpatch blocks render any validated `ChartDataset`. `@chartpatch/core/adapters` (also re-exported from `@chartpatch/core`) turns common query and warehouse outputs into validated datasets without pulling in database drivers, BI SDKs, or extra runtime dependencies.

| Adapter | Input | Best for |
| --- | --- | --- |
| `fromRows(rows, options)` | `Record<string, unknown>[]` | Postgres (`pg`), Drizzle, Prisma, DuckDB, SQLite, Supabase, REST JSON |
| `fromColumnar(columns, options)` | `{ name, type?, values }[]` | Apache Arrow, DuckDB, ClickHouse, TypedArrays |
| `fromSnowflakeResult(payload, options)` | SQL API v2 JSON (+ optional Cortex Analyst metadata) | Snowflake SQL REST API & Cortex Analyst |
| `fromDatabricksGenieResult(payload, options)` | Genie `{ statement_response }` or SQL API v2 JSON | Databricks AI/BI Genie & SQL warehouses |
| `fromBigQueryResult(payload, options)` | `jobs.query`, `jobs.getQueryResults`, or `tabledata.list` JSON | Google BigQuery REST API |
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

## Snowflake SQL API & Cortex Analyst

`fromSnowflakeResult` normalizes Snowflake SQL REST API v2 (`POST /api/v2/statements`) responses — including SQL generated by Snowflake Cortex Analyst (`POST /api/v2/cortex/analyst/message`) once executed against the SQL API.

- **Safe provenance defaults.** Raw `sql`, `verifiedQueryUsed` text, and `verifiedQueryUsed.name` are never copied into client-facing `dataset.source.resourceLabel` or `modelLabel`. The adapter sets closed constant labels (`"Snowflake SQL"`, `"Snowflake Cortex Analyst"`, or `"Snowflake Cortex Analyst (verified)"`) and only copies `requestId` or `statementHandle` into `resourceRef` when it matches a strict opaque-ID allowlist. Pass authorized display labels via `options.source`. Unaliased SQL expression column names (for example `SUM(revenue)`) are replaced with positional IDs (`col_1`, `col_2`) plus a `sanitized-expression-column` warning rather than leaking SQL into field metadata.
- **Explicit time zones for `TIMESTAMP_NTZ`.** Snowflake `TIMESTAMP_NTZ` values are timezone-naive wall-clock timestamps. `fromSnowflakeResult` never fabricates a UTC (`Z`) suffix — declare an explicit IANA zone in `options.fields.<col>.timeZone`. `TIMESTAMP_LTZ` decodes as UTC (`Z`), `TIMESTAMP_TZ` preserves its encoded offset, `DATE` epoch-day integers decode to calendar `YYYY-MM-DD`, and `FIXED` columns with `scale > 0` or >15-digit integers stay exact `decimal` strings.
- **Completeness and execution state.** Pending async statements (`code: "333334"`) fail with `upstream-pending` and non-`"00000"` `sqlState` responses fail with `upstream-error`. Multi-partition responses (`partitionInfo.length > 1`) or `numRows > data.length` are marked `partial` (`reason: "limit"`); single-partition or matching `numRows` results are marked `complete`; missing counts stay `unknown`; contradictory counts fail with `invalid-metadata`.

```ts
import { fromSnowflakeResult, type SnowflakeSqlResult } from "@chartpatch/core";

const res = await fetch(`https://${process.env.SNOWFLAKE_ACCOUNT}.snowflakecomputing.com/api/v2/statements`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${snowflakeToken}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  },
  body: JSON.stringify({
    statement: cortexSql,
    warehouse: process.env.SNOWFLAKE_WAREHOUSE,
  }),
});

const sqlPayload = (await res.json()) as SnowflakeSqlResult;

// Attach optional Cortex Analyst provenance (raw `sql` is never copied to client labels).
const result = fromSnowflakeResult(
  {
    ...sqlPayload,
    requestId: cortexResponse.request_id,
    verifiedQueryUsed: cortexVerifiedQuery,
  },
  {
    id: "sf-regional-revenue",
    grain: "aggregated",
    fields: {
      EVENT_NTZ: { timeZone: "America/New_York" },
      REVENUE: { unit: "currency", currency: "USD", aggregation: "sum" },
    },
    source: { resourceLabel: "Regional revenue summary" },
  },
);

if (!result.ok) throw new Error(result.issues[0]?.message);
```

## Databricks Genie & SQL Statement Execution API

`fromDatabricksGenieResult` accepts either a Databricks AI/BI Genie attachment query-result envelope (`{ statement_response }`) or a direct SQL Statement Execution API v2 response (`{ statement_id, status, manifest, result }`).

- **Inline vs. `EXTERNAL_LINKS` disposition safety.** The adapter normalizes inline `JSON_ARRAY` results (`result.data_array`). If `result.external_links` is non-empty — whether alone or alongside `data_array` — it fails closed with `unsupported-disposition` so presigned download links are never silently ignored or partially parsed.
- **Status, column order, and types.** Statements must report `status.state === "SUCCEEDED"` (`PENDING` and `RUNNING` return `upstream-pending`; `FAILED`, `CANCELED`, and `CLOSED` return `upstream-error`). Columns are ordered by `manifest.schema.columns[].position` when present, `DECIMAL`/`NUMERIC` and >15-digit integers stay exact `decimal` strings, and naive `TIMESTAMP_NTZ` columns require an explicit `options.fields.<col>.timeZone`.
- **Completeness checks.** Datasets are marked `partial` whenever `manifest.truncated` is `true`, `manifest.total_row_count > rows.length`, `manifest.total_chunk_count > 1`, `manifest.chunks.length > 1`, or chunk/offset markers (`next_chunk_index`, `next_chunk_internal_link`, `chunk_index > 0`, `row_offset > 0`) indicate pagination. Contradictory manifest and row counts fail with `invalid-metadata`.

```ts
import {
  fromDatabricksGenieResult,
  type DatabricksGenieQueryResult,
} from "@chartpatch/core";

const res = await fetch(
  `${process.env.DATABRICKS_HOST}/api/2.0/genie/spaces/${spaceId}/conversations/${conversationId}/messages/${messageId}/attachments/${attachmentId}/query-result`,
  { headers: { Authorization: `Bearer ${process.env.DATABRICKS_TOKEN}` } },
);

const payload = (await res.json()) as DatabricksGenieQueryResult;

const result = fromDatabricksGenieResult(payload, {
  id: "databricks-genie-revenue",
  grain: "aggregated",
  fields: {
    updated_ntz: { timeZone: "UTC" },
    revenue: { unit: "currency", currency: "USD", aggregation: "sum" },
  },
});

if (!result.ok) throw new Error(result.issues[0]?.message);
```

## BigQuery REST API

`fromBigQueryResult` normalizes Google BigQuery REST API payloads from `jobs.query`, `jobs.getQueryResults`, and `tabledata.list` (`{ f: [{ v }] }` row envelopes).

- **`tabledata.list` with `options.schema`.** Because `tabledata.list` omits `schema` on the wire, pass the table schema in `options.schema` (`{ fields: [...] }` or a field array). Nested `RECORD`/`STRUCT` and `REPEATED` columns fail with `unsupported-type` — flatten or `UNNEST` them in SQL before charting.
- **Explicit `useInt64Timestamp` handling.** BigQuery REST defaults to `FLOAT64` epoch-second strings for `TIMESTAMP`. When querying with `formatOptions.useInt64Timestamp: true` (or `formatOptions.timestampOutputFormat: "INT64"` / `"ISO8601_STRING"`), pass the matching option to `fromBigQueryResult` so every integer `TIMESTAMP` is decoded consistently as microseconds since the Unix epoch instead of guessing by digit count. Civil `DATETIME` columns never fabricate `Z` and require an explicit `options.fields.<col>.timeZone`. `NUMERIC`, `BIGNUMERIC`, and >15-digit `INT64` values stay exact `decimal` strings.
- **Completeness and job status.** Incomplete jobs (`jobComplete: false`) return `upstream-pending` and upstream error envelopes return `upstream-error`. `pageToken` and exact `BigInt` comparison against `totalRows` preserve `partial`, `complete`, and `unknown` completeness honestly.

```ts
import {
  fromBigQueryResult,
  type BigQueryQueryResultsPayload,
} from "@chartpatch/core";

// 1. jobs.query or jobs.getQueryResults (with formatOptions.useInt64Timestamp: true)
const res = await fetch(
  `https://bigquery.googleapis.com/bigquery/v2/projects/${projectId}/queries/${jobId}?formatOptions.useInt64Timestamp=true`,
  { headers: { Authorization: `Bearer ${googleAccessToken}` } },
);
const payload = (await res.json()) as BigQueryQueryResultsPayload;

const queryResult = fromBigQueryResult(payload, {
  id: "bq-daily-revenue",
  grain: "aggregated",
  useInt64Timestamp: true,
  fields: {
    local_datetime: { timeZone: "America/Chicago" },
    revenue: { unit: "currency", currency: "USD", aggregation: "sum" },
  },
});

if (!queryResult.ok) throw new Error(queryResult.issues[0]?.message);

// 2. tabledata.list (pass the table schema explicitly via options.schema)
const tableResult = fromBigQueryResult(tableDataPayload, {
  id: "bq-table-preview",
  schema: tableMetadata.schema,
  useInt64Timestamp: true,
});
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

The Snowflake, Databricks, BigQuery, Cube, and Metabase adapters normalize documented JSON response shapes and carry no vendor SDKs, affiliations, or endorsements.

## ThoughtSpot & Spotter (experimental)

`@chartpatch/thoughtspot` — covering ThoughtSpot saved Answers, Liveboard visualizations, and Spotter generated answers — is **optional and experimental (planned for v0.2; fixture-only, live validation pending)** and is not published with v0.1. See [ThoughtSpot adapter (experimental)](/docs/thoughtspot) for architecture details and server setup.

## Empty results

When a query returns zero rows, pass `options.fields` to `fromRows` (or annotations in `fromCubeResponse`, or `data.cols` in `fromMetabaseDataset`). Chartpatch validates the empty dataset and renders the empty-state table instead of treating missing rows as zero.

## Next

- [Data contracts](/docs/data-contracts): field rules, limits, and validation error codes.
- [Getting started](https://chartpatch.dev/docs): install blocks with `npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json`.
