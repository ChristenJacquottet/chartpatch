---
title: Tenant-safe caching
description: Scoped server-side dataset caching with singleflight coalescing, stale-while-revalidate, and tag invalidation.
---

# Tenant-safe caching

> **Preview package (`0.1.0-preview.2`, workspace-private during v0.1).** `@chartpatch/cache` has zero runtime dependencies and runs in Node, serverless, and edge runtimes. It is designed for server gateways serving validated `ChartDataset` payloads without leaking data across tenants or roles.

## Why naive caching breaks multi-tenant analytics

Caching analytical results carelessly causes silent data leaks and stale dashboards:

- **Shared CDN caching leaks private rows.** Private analytics API routes must keep `Cache-Control: private, no-store` at the HTTP edge. Caching belongs on your server behind an authenticated session, never in a shared CDN.
- **Keying by resource ID or query text leaks across tenants.** Two users requesting `revenue-by-region` in different tenants, orgs, or row-level security (RLS) roles must never share a cache entry.
- **Key order and type coercion corrupt lookups.** `JSON.stringify({ a: 1, b: 2 })` misses `{ b: 2, a: 1 }`, and loose coercion conflates `null`, `""`, `0`, and `false`.
- **Thundering herds hit rate limits.** Ten dashboard cards opening at once on a cold key fire ten duplicate upstream queries unless requests coalesce.
- **Unvalidated reads and cached errors break charts.** Reading schema-drifted payloads from Redis or caching transient upstream errors turns brief outages into prolonged failures.

## 1. Mandatory scoped keys

Every lookup starts with `buildScopedCacheKey(input: CacheScopeInput)`. `tenantId`, `scope`, and `resourceKey` are required and must come from your authenticated server session—never from browser headers or request bodies.

| Field | Required | Purpose |
| --- | --- | --- |
| `tenantId` | Yes | Tenant or organization boundary |
| `scope` | Yes | Server-derived authorization scope, role, or RLS policy version |
| `resourceKey` | Yes | Application-owned resource identifier (e.g. `revenue-by-region`) |
| `filters` | No | Filter payload; recursively canonicalized (`canonicalizeValue`, `canonicalJson`) |
| `subjectId` | No | Include when row-level access is user-specific rather than role-shared |
| `authRevision` | No | Caller-supplied strongly-consistent permission/session revision (checked in both key derivation and envelope verification to bypass lagging replicas) |
| `schemaVersion` | No | Bust cached entries automatically when your dataset contract changes |
| `locale` | No | Separate locale-dependent formatting or calendar labels |
| `timeZone` | No | Prevent cross-timezone date bucketing collisions |
| `namespace` | No | Separate environments or logical cache domains |

If `tenantId`, `scope`, or `resourceKey` is missing or blank, `buildScopedCacheKey` throws `CacheValidationError` with `code: "CACHE_SCOPE_REQUIRED"`.

```ts
import { buildScopedCacheKey, CacheValidationError } from "@chartpatch/cache";

const scoped = buildScopedCacheKey({
  tenantId: session.tenantId,
  scope: session.authorizationScopeKey,
  resourceKey: "revenue-by-region",
  subjectId: session.subjectId,
  filters: { region: "West", channel: ["Direct", "Partner"] },
  schemaVersion: "1",
  locale: "en-US",
  timeZone: "America/Los_Angeles",
});

// Pure-TS SHA-256 hash over canonicalized inputs; key order in `filters` does not matter.
// `undefined` properties are ignored; `null`, "", 0, and false stay distinct.
console.log(scoped.keyHash);
// `scoped.tags` carries automatic invalidation tags for tenant, resource, and scope.
console.log(scoped.tags);
```

## 2. Create a dataset cache

`createDatasetCache<T>` wraps any `DatasetCacheStore` with singleflight coalescing, stale-while-revalidate (SWR), stale-on-error resilience, and read-boundary validation.

```ts
import { validateDataset, type ChartDataset } from "@chartpatch/core";
import { createDatasetCache, createMemoryLruStore } from "@chartpatch/cache";

const store = createMemoryLruStore({
  maxEntries: 500,
  maxBytes: 25 * 1024 * 1024, // 25 MiB cap
});

export const datasetCache = createDatasetCache<ChartDataset>({
  store,
  ttlMs: 60_000, // Fresh for 1 minute
  staleWhileRevalidateMs: 5 * 60_000, // Serve stale up to 5 minutes while refreshing
  validate: (value): value is ChartDataset => validateDataset(value).ok,
  onTelemetry: (event) => {
    // Optional local hook for your logger or metrics sink; no network telemetry is built in.
    console.debug("[cache]", event);
  },
});
```

### How `getOrFetch` behaves

```ts
const result = await datasetCache.getOrFetch(
  {
    tenantId: session.tenantId,
    scope: session.authorizationScopeKey,
    resourceKey: "revenue-by-region",
    filters: { quarter: "2026-Q4" },
  },
  async () => fetchAuthorizedDataset(session, "revenue-by-region", { quarter: "2026-Q4" }),
  {
    ttlMs: 60_000,
    staleWhileRevalidateMs: 300_000,
    bypassCache: forceRefresh,
  },
);
```

`getOrFetch` returns `{ dataset, cache }`:

| `cache` field | Meaning |
| --- | --- |
| `status` | `"hit"` (fresh), `"stale"` (served stale while revalidating), `"miss"` (fetched fresh), or `"bypass"` (`bypassCache: true`) |
| `keyHash` | Deterministic SHA-256 hash of the scoped key |
| `cachedAt` | Epoch timestamp (ms) when the dataset was stored |
| `ageMs` | Age of the returned entry in milliseconds |
| `expiresAt` | Epoch timestamp (ms) when the entry transitions from fresh to stale |
| `staleUntil` | Epoch timestamp (ms) after which stale serving stops |
| `coalesced` | `true` when this call joined an in-flight fetch for the exact same scoped key |
| `revalidating` | Present when a background SWR refresh is running |
| `revalidationError` | Present with a sanitized safe message if a background refresh failed while serving stale data |
| `staleErrorCode` | Present with a safe error code (`UPSTREAM_ERROR`, `CACHE_VALUE_INVALID`, or allowlisted `ChartpatchError` code) if a background refresh failed |

Key runtime guarantees:

- **Strict envelope verification & store-backed generations:** Every stored `CacheEnvelope<T>` embeds `keyHash`, `tenantId`, `scope`, `resourceKey`, optional `subjectId`, optional `authRevision`, `namespace`, and monotonic store-backed generations (`tenantGeneration`, `resourceGeneration`, `scopeGeneration`, `keyGeneration`). Any binding, `authRevision`, or generation mismatch on read is immediately evicted and treated as a hard cache miss.
- **Generation-fenced singleflight & `bypassCache`:** Concurrent misses for the exact same scoped key, `authRevision`, and `[tenant, resource, scope, key]` generation tuple share one upstream `fetcher` call (`coalesced: true`). Post-invalidation callers (whether local or after an invalidation on another instance) never join revoked in-flight requests, and pre-invalidation normal, SWR, or `bypassCache` fetches re-check all shared generations right before writing so superseded flights never overwrite newer entries.
- **Stale-while-revalidate and stale-on-error:** Between `expiresAt` and `staleUntil`, callers receive the cached dataset immediately (`status: "stale"`) while a background refresh runs. If the refresh throws, raw upstream error messages are never logged to telemetry or exposed in metadata, errors are never written to the cache, and the previous valid entry remains available until `staleUntil`.
- **Read-boundary validation:** When `validate` is supplied, every cached read is checked before returning. Entries that fail validation are evicted and replaced.

## 3. Storage adapters

`@chartpatch/cache` ships four zero-dependency adapters implementing `DatasetCacheStore` (`get`, `set`, `delete`, optional `deleteByTag`, `clear`, `size`).

| Adapter | Best for | Cross-instance invalidation |
| --- | --- | --- |
| `createMemoryLruStore` | Single-process Node servers, local dev, tests | Full (`deleteByTag` + generations) |
| `createRedisStoreAdapter` | Multi-instance Node deployments (`ioredis`, `node-redis`, `@upstash/redis`) | Full (`deleteByTag` + shared generations) |
| `createUpstashRestStore` | Serverless & edge runtimes without TCP sockets | Full (`deleteByTag` + shared generations) |
| `createKvStoreAdapter` | Cloudflare Workers KV | Eventually consistent KV-backed generations (pass `authRevision` for immediate revocation) |

### Memory LRU

Supports bounded `maxEntries`, `maxBytes`, custom `now` clock injection for deterministic tests, and an optional `onEvict` callback.

```ts
import { createMemoryLruStore } from "@chartpatch/cache";

const store = createMemoryLruStore({
  maxEntries: 1_000,
  maxBytes: 50 * 1024 * 1024,
});
```

### Redis (`ioredis`, `node-redis`, or Upstash Redis)

```ts
import Redis from "ioredis";
import { createDatasetCache, createRedisStoreAdapter } from "@chartpatch/cache";

const redis = new Redis(process.env.REDIS_URL!);
const store = createRedisStoreAdapter(redis, { keyPrefix: "cp:v1:" });

export const datasetCache = createDatasetCache({ store, ttlMs: 60_000 });
```

### Upstash REST (serverless and edge)

```ts
import { createDatasetCache, createUpstashRestStore } from "@chartpatch/cache";

const store = createUpstashRestStore({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
  keyPrefix: "cp:v1:",
});

export const datasetCache = createDatasetCache({ store, ttlMs: 60_000 });
```

### Cloudflare Workers KV

```ts
import { createDatasetCache, createKvStoreAdapter } from "@chartpatch/cache";

export function createWorkerCache(env: { CHART_CACHE_KV: KVNamespace }) {
  const store = createKvStoreAdapter(env.CHART_CACHE_KV, { keyPrefix: "cp:v1:" });
  return createDatasetCache({ store, ttlMs: 60_000 });
}
```

> **Eventual consistency warning (Workers KV):** Cloudflare Workers KV is eventually consistent across edge PoPs (writes and generation bumps can take up to ~60 seconds to propagate globally). A lagging replica may temporarily return an older generation counter and pre-invalidation entry after `invalidateTenant`, `invalidateResource`, or `invalidateKey`.
>
> For **immediate** permission or role revocation on Workers KV, pass a strongly-consistent `authRevision` from your authenticated session token, JWT claim, or authoritative database on every `getOrFetch` call (`{ tenantId, scope, resourceKey, authRevision: session.authRevision }`). `@chartpatch/cache` binds `authRevision` into both the cache key and the stored envelope (`(envelope.authRevision ?? null) === (request.authRevision ?? null)`), forcing an immediate hard miss and eviction even when a KV replica lags. If you require immediate cross-PoP invalidation without a caller-supplied `authRevision`, use a strongly consistent store such as Redis (`createRedisStoreAdapter`), Upstash Redis (`createUpstashRestStore`), or a Cloudflare Durable Object.

## 4. Next.js App Router API route

Keep `Cache-Control: private, no-store` on the HTTP response so CDNs and shared proxies never store private tenant data, while `@chartpatch/cache` handles tenant-scoped reuse on the server.

```ts
// app/api/charts/[resourceKey]/route.ts
import { NextResponse } from "next/server";
import { validateDataset, type ChartDataset } from "@chartpatch/core";
import { createDatasetCache, createUpstashRestStore } from "@chartpatch/cache";
import { requireSession } from "@/lib/auth";
import { fetchAuthorizedDataset } from "@/lib/gateway";

const datasetCache = createDatasetCache<ChartDataset>({
  store: createUpstashRestStore({
    url: process.env.UPSTASH_REDIS_REST_URL!,
    token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    keyPrefix: "chartpatch:",
  }),
  ttlMs: 60_000,
  staleWhileRevalidateMs: 300_000,
  validate: (value): value is ChartDataset => validateDataset(value).ok,
});

export async function POST(
  request: Request,
  context: { params: Promise<{ resourceKey: string }> },
) {
  const session = await requireSession(request);
  if (!session) {
    return NextResponse.json({ code: "AUTH_REQUIRED" }, { status: 401 });
  }

  const { resourceKey } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    filters?: Record<string, unknown>;
    bypassCache?: boolean;
  };

  // Scope comes strictly from `session`, never from `body` or request headers.
  const { dataset, cache } = await datasetCache.getOrFetch(
    {
      tenantId: session.tenantId,
      scope: session.authorizationScopeKey,
      subjectId: session.subjectId,
      resourceKey,
      filters: body.filters ?? null,
      schemaVersion: "1",
      locale: session.locale,
      timeZone: session.timeZone,
    },
    () => fetchAuthorizedDataset(session, resourceKey, body.filters ?? {}),
    { bypassCache: body.bypassCache === true },
  );

  return NextResponse.json(
    { dataset, cache },
    {
      headers: {
        "Cache-Control": "private, no-store",
        Vary: "Cookie, Authorization",
      },
    },
  );
}
```

Pass the returned `cache` metadata directly into `<CacheFreshnessBadge metadata={cache} onRefresh={...} />` from `@chartpatch/bi-kit` so users see truthful freshness and can trigger a `bypassCache: true` refresh.

## 5. Invalidating on permission or data changes

Invalidate immediately whenever warehouse ETL jobs complete, saved queries change, or a user's roles/RLS policies are modified:

```ts
import { scopeTag } from "@chartpatch/cache";

// Invalidate one exact scoped key
await datasetCache.invalidateKey({
  tenantId: "acme",
  scope: "role:analyst",
  resourceKey: "revenue-by-region",
  filters: { quarter: "2026-Q4" },
});

// Invalidate every cached filter slice of one resource for a tenant (e.g. after ETL refresh)
await datasetCache.invalidateResource("acme", "revenue-by-region");

// Invalidate an automatic scope, resource, or tenant tag from `scopeTag`, `resourceTag`,
// `tenantTag`, or `buildScopedCacheKey(...).tags`
await datasetCache.invalidateTag(scopeTag("acme", "role:analyst"));

// Invalidate an entire tenant (e.g. tenant schema migration or security incident)
await datasetCache.invalidateTenant("acme");
```

## 6. Telemetry and background revalidations

Inspect cache performance in memory with `getTelemetry()` and reset counters with `resetTelemetry()`:

```ts
const stats = datasetCache.getTelemetry();
// {
//   hits, misses, staleHits, bypasses, coalesced,
//   evictions, revalidations, revalidationErrors, invalidations, hitRate
// }

datasetCache.resetTelemetry();
```

In serverless functions, Cloudflare Workers, or tests, call `await datasetCache.flushRevalidations()` (for example inside `waitUntil(...)` or `afterAll`) so background stale-while-revalidate refreshes finish before the runtime tears down.

## Next

- [Toggleable BI features](/docs/bi-features): surface cache freshness with `<CacheFreshnessBadge />` alongside drill-down, cross-filtering, and Liveboard pinning.
- [Data contracts](/docs/data-contracts): the `ChartDataset` rules validated at cache read boundaries.
