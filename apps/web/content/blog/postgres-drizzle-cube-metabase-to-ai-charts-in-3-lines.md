---
title: From Postgres, Drizzle, Cube, or Metabase to validated AI charts in 3 lines
description: Normalize SQL rows, columnar TypedArrays, Cube /v1/load responses, and Metabase /api/dataset payloads into validated ChartDataset objects with zero extra dependencies—then render copy-and-own shadcn charts or serve them to Claude Desktop, Cursor, and VS Code over MCP Apps.
publishedAt: 2026-12-18
author: Christen Jacquottet
readingTime: 8 min read
tags: Adapters, Postgres, Drizzle, MCP Apps
---

# From Postgres, Drizzle, Cube, or Metabase to validated AI charts in 3 lines

Every analytics feature starts with the same 150 lines of brittle glue code.

`node-postgres` hands you `NUMERIC` and `COUNT(*)` columns as strings. Drizzle returns typed rows with `Date` objects or ISO strings. DuckDB and ClickHouse give you columnar TypedArrays. Cube returns dot-separated member keys like `Orders.revenue` with a separate `annotation` object. Metabase returns column descriptors in `data.cols` and positional arrays in `data.rows`.

When teams hand-roll a quick mapper to feed a React chart library, subtle bugs creep in on day one: `null` gets coerced to `0`, `YYYY-MM-DD` calendar dates shift backward by a day in US time zones, `account_id` gets treated as a summable measure, and a 20-digit `NUMERIC` ledger figure quietly loses its last five digits inside `Number(val)`.

`@chartpatch/core/adapters` (also re-exported from `@chartpatch/core`) eliminates that glue layer with **zero extra runtime dependencies**—no database drivers, no vendor SDKs—and validates every output into a strict `Result<ChartDataset>`.

## Six guarantees every adapter enforces

Every adapter returns `{ ok: true, value: ChartDataset, warnings }` or `{ ok: false, issues }`—never throwing on bad upstream data:

1. **Prototype-pollution guards.** Keys named `__proto__`, `constructor`, or `prototype` fail immediately with `unsafe-key` before row objects are constructed.
2. **Lossless numeric precision.** `bigint`, Prisma `Decimal` objects, and numeric strings with more than 15 significant digits stay exact `decimal` strings. `NaN`, `Infinity`, and `-Infinity` fail cleanly (`non-finite-number`) instead of becoming `0` or `null`.
3. **`null` is never `0`.** `null` and `undefined` normalize to `null` with `nullable: true`; `0`, `false`, and `""` stay distinct.
4. **Calendar dates stay dates.** `YYYY-MM-DD` values infer `type: "date"` with zero UTC shift; `Date` instances convert cleanly to UTC ISO `datetime` strings.
5. **IDs stay dimensions.** Columns named `id`, `*_id`, `*Id`, listed in `primaryKey`, or typed as `type/PK` / `type/FK` stay `role: "dimension"` so charts never sum primary keys.
6. **Units are never guessed.** If an upstream semantic layer marks a field as currency or percent without an ISO 4217 code or `percentScale` (`"fraction"` vs `"whole"`), Chartpatch attaches a structured warning (`currency-code-missing` or `unresolved-percent-scale`) and keeps unresolved percentage columns non-additive until you declare the scale explicitly.

## Postgres (`pg`) and Drizzle ORM with `fromRows`

`fromRows(rows, options)` accepts any `Record<string, unknown>[]` from `pg`, Drizzle, Prisma, SQLite, Supabase, or REST JSON.

With `pg`, `SUM(amount)` and `COUNT(*)` often arrive as strings. `fromRows` keeps them exact, infers types, and applies your declared grain and units:

```ts
import { Pool } from "pg";
import { fromRows, suggestCharts } from "@chartpatch/core";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const { rows } = await pool.query(`
  SELECT region, SUM(amount) AS revenue, COUNT(*) AS orders
  FROM orders
  GROUP BY region
`);

const parsed = fromRows(rows, {
  id: "pg-regional-revenue",
  grain: "aggregated",
  primaryKey: ["region"],
  fields: {
    revenue: { unit: "currency", currency: "USD", aggregation: "sum" },
    orders: { unit: "count", aggregation: "count" },
  },
});

if (!parsed.ok) throw new Error(parsed.issues[0]?.message);
const [best] = suggestCharts(parsed.value);
```

Drizzle queries plug into the exact same call:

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

const parsed = fromRows(rows, {
  id: "drizzle-monthly-revenue",
  grain: "aggregated",
  fields: {
    month: { timeGrain: "month", label: "Month" },
    revenue: { unit: "currency", currency: "USD", aggregation: "sum" },
  },
});
```

## DuckDB, Apache Arrow, and ClickHouse with `fromColumnar`

When your analytical engine already hands you columns or TypedArrays, `fromColumnar(columns, options)` avoids allocating intermediate row maps first—and checks that every column has identical length (mismatches return `ragged-columns`):

```ts
import { fromColumnar } from "@chartpatch/core/adapters";

const parsed = fromColumnar(
  [
    { name: "day", type: "date32", values: ["2026-04-01", "2026-04-02", "2026-04-03"] },
    { name: "revenue", type: "float64", values: new Float64Array([42100.5, 48900.0, 51320.75]) },
    {
      name: "ledger_wei",
      type: "decimal(38,6)",
      values: [
        "123456789012345678.123456",
        "200000000000000000.000000",
        "250000000000000000.000000",
      ],
    },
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

Notice `ledger_wei`: because its values exceed 15 significant digits, `fromColumnar` preserves every digit as a `decimal` string. If an LLM tries to plot `ledger_wei` on a bar chart, `validateChart` rejects it with `decimal-precision` and directs the viewer to the exact-value table instead of silently rounding away millions.

## Cube (`/v1/load`) with `fromCubeResponse`

Cube's `/v1/load` endpoint already carries rich measure, dimension, and time-granularity annotations—plus `query.limit`, `query.offset`, and `total`. `fromCubeResponse` translates those directly into Chartpatch contracts:

- Member keys like `Orders.revenue` become clean identifiers (`Orders_revenue`) while keeping `originalColumnId: "Orders.revenue"`.
- If `query.offset > 0`, completeness becomes `partial` (`reason: "pagination"`); if `total > data.length` or `data.length >= query.limit`, completeness becomes `partial` (`reason: "limit"`). That automatically prevents downstream donut charts over truncated Cube queries (`donut-incomplete`).
- Because Cube's `format: "currency"` omits an ISO 4217 currency code, pass `currency` once in `options.fields` (keyed by either `"Orders.revenue"` or `"Orders_revenue"`):

```ts
import { fromCubeResponse } from "@chartpatch/core/adapters";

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

const parsed = fromCubeResponse(await res.json(), {
  id: "cube-orders-monthly",
  fields: { "Orders.revenue": { currency: "USD" } },
});
```

## Metabase (`/api/dataset`) with `fromMetabaseDataset`

`fromMetabaseDataset` normalizes Metabase `/api/dataset` and `/api/card/:id/query` payloads (`data.cols`, `data.rows`, `data.rows_truncated`, `data.results_timezone`, `row_count`):

- `type/PK`, `type/FK`, `type/EntityKey`, and `type/ForeignKey` stay `role: "dimension"` even when numeric.
- `settings.currency` sets ISO currency codes automatically; `unit` sets `timeGrain`.
- `type/Percentage` columns stay non-additive—if you omit `percentScale`, Chartpatch marks `aggregation: "unknown"` with `unresolved-percent-scale` so no chart can stack or donut them by accident.
- `rows_truncated` or `row_count > rows.length` marks completeness as `partial`.

```ts
import { fromMetabaseDataset } from "@chartpatch/core/adapters";

const res = await fetch(`${process.env.METABASE_URL}/api/card/42/query`, {
  method: "POST",
  headers: { "x-api-key": process.env.METABASE_API_KEY! },
});

const parsed = fromMetabaseDataset(await res.json(), {
  id: "metabase-card-42",
  fields: { conversion_rate: { percentScale: "fraction" } },
});
```

*Note: The Cube and Metabase adapters normalize documented JSON response shapes and include no vendor SDKs, affiliations, or endorsements.*

## Render in React with one copy-and-own shadcn block

Once you have a validated `ChartDataset`, install any Chartpatch presentation block directly into your repository via the shadcn CLI:

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json
```

Then render it with the dataset and either a suggested or explicit `ChartSpec`:

```tsx
import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic";

export function RegionalRevenueChart({ dataset, spec }: Props) {
  return <BarBasic dataset={dataset} spec={spec} />;
}
```

You get Recharts rendering in your app's Tailwind CSS variables, a built-in Chart / Exact-Value Table toggle, keyboard accessibility, and readable JSX sitting in your own repository.

## Go straight from SQL to Claude Desktop, Cursor, and VS Code via `@chartpatch/mcp`

What if your users want interactive charts directly inside **Claude Desktop**, **Cursor**, or **VS Code**—still without leaking database rows to the LLM?

`@chartpatch/mcp` wraps the same validated `ChartDataset` in a zero-row, principal-isolated Model Context Protocol server with **MCP Apps** interactive views (`ui://chartpatch/app` and `ui://chartpatch/chart/<resultId>`). It exposes four model-safe tools:

- `chart_propose`: validates a proposed `ChartSpec` (or ranks suggestions), caches the complete result per principal, and returns a row-free summary, `modelDescriptors`, and an opaque `ui://chartpatch/chart/<resultId>` URI.
- `chart_suggest`: returns model-safe dataset metadata plus ranked structural specs and confirmation flags.
- `chart_edit`: reauthorizes dataset access and applies presentation edits (`setTitle`, `setLegend`, `setPalette`, `setVariant`, `setSort`, `replaceSpec`) with bounded undo.
- `chart_insights`: returns strictly row-free `modelDescriptors`—never `uiInsights` or cell text.

For local `stdio` use, wrapping a `fromRows` dataset takes ten lines:

```ts
import { fromRows } from "@chartpatch/core";
import { createChartpatchMcpServer, serveStdio } from "@chartpatch/mcp";

const parsed = fromRows(rows, {
  id: "revenue-by-region",
  grain: "aggregated",
  fields: { revenue: { unit: "currency", currency: "USD", aggregation: "sum" } },
});
if (!parsed.ok) throw new Error(parsed.issues.map((i) => i.message).join("; "));

serveStdio(createChartpatchMcpServer({ datasets: { [parsed.value.id]: parsed.value } }));
```

Point your MCP client at that Node entrypoint:

- **Claude Desktop (`claude_desktop_config.json`)** and **Cursor (`.cursor/mcp.json`)**:

```json
{
  "mcpServers": {
    "chartpatch": { "command": "node", "args": ["./chartpatch-mcp.mjs"] }
  }
}
```

- **VS Code (`.vscode/mcp.json`)**:

```json
{
  "servers": {
    "chartpatch": { "type": "stdio", "command": "node", "args": ["./chartpatch-mcp.mjs"] }
  }
}
```

### Multi-tenant production HTTP with `McpPrincipal` isolation

For shared or multi-tenant deployments, switch from `serveStdio` to `createHttpHandler` and pass a per-request `resolvePrincipal` function plus a server-side `resolveDataset(datasetId, { principal })` hook:

```ts
import { ChartpatchError } from "@chartpatch/core";
import { createChartpatchMcpServer, createHttpHandler } from "@chartpatch/mcp";

const server = createChartpatchMcpServer({
  async resolveDataset(datasetId, { principal }) {
    const dataset = await loadAuthorizedDataset(datasetId, principal);
    if (!dataset) throw new ChartpatchError("ACCESS_DENIED");
    return dataset;
  },
});

export const POST = createHttpHandler(server, {
  allowedOrigins: ["https://app.example.com"],
  async resolvePrincipal(request) {
    const session = await verifySession(request.headers.get("authorization"));
    if (!session) return null;
    return {
      tenantId: session.tenantId,
      subjectId: session.userId,
      scope: session.scope,
    };
  },
});
```

Every HTTP call requires a valid `{ tenantId, subjectId, scope }` `McpPrincipal` (`401` otherwise), validates `Origin` (`403`) and `Content-Type: application/json` (`415`), enforces incremental `maxBodyBytes` cancellation (`413`), and partitions stored chart results per principal—reauthorizing on `resources/list`, `resources/read`, `chart_edit`, and `chart_insights` so revoked access immediately denies and evicts stale results.

When the MCP host opens `ui://chartpatch/chart/<resultId>`, it receives a self-contained `text/html;profile=mcp-app` document under strict CSP (`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'`): HTML-escaped inline SVG across all Chartpatch chart types, browser-only `uiInsights` callout pills, and an interactive Chart / Exact-Value Table toggle—while the LLM still sees zero rows.

## Next steps

- Read the full adapter API reference in [Data adapters](/docs/adapters).
- Explore the MCP Apps security model and protocol handshake in [MCP Apps server](/docs/mcp).
- Browse all fourteen installable chart blocks in the [Chart gallery](/charts), or read [Why we stopped sending database rows to LLMs for charts](/blog/why-we-stopped-sending-database-rows-to-llms-for-charts).
