# @chartpatch/cache

Tenant-safe, pluggable dataset caching for Chartpatch. Zero runtime dependencies; runs identically in Node.js, Edge runtimes, Cloudflare Workers, and browsers.

## Features

- **Mandatory scope-bound keys** (`buildScopedCacheKey`): refuses missing or blank `tenantId`, `scope`, or `resourceKey` and percent-encodes segments to prevent delimiter collisions.
- **Canonical filter hashing** (`canonicalJson`, `sha256Hex`): deterministic pure-TypeScript SHA-256 over recursively sorted keys with distinct JSON types and prototype-pollution protection.
- **Singleflight request coalescing**: concurrent misses for the same scoped key invoke the upstream fetcher exactly once.
- **Stale-while-revalidate (SWR)**: serves stale entries immediately while coalescing at most one background refresh, preserving stale data on upstream error without unhandled rejections.
- **Pluggable stores**: bounded in-memory LRU (`createMemoryLruStore`) plus adapters for Cloudflare Workers KV (`createKvStoreAdapter`), Redis (`createRedisStoreAdapter`), and Upstash REST (`createUpstashRestStore`).

## Quick start

```ts
import { createDatasetCache, createMemoryLruStore } from "@chartpatch/cache";

const cache = createDatasetCache({
  store: createMemoryLruStore({ maxEntries: 500, maxBytes: 16 * 1024 * 1024 }),
  ttlMs: 60_000,
  staleWhileRevalidateMs: 300_000,
});

const { dataset, cache: meta } = await cache.getOrFetch(
  {
    tenantId: "tenant-acme",
    scope: "analytics:read",
    resourceKey: "revenue-by-region",
    filters: { quarter: "2026-Q1", regions: ["EMEA", "NA"] },
  },
  () => fetchUpstreamDataset(),
);
```

MIT licensed.
