# @chartpatch/cache

Tenant-safe, zero-dependency dataset caching with mandatory scope isolation, canonical filter hashing, singleflight coalescing, stale-while-revalidate, and pluggable storage adapters.

## Commands

```bash
pnpm --filter @chartpatch/cache test        # vitest, fast
pnpm --filter @chartpatch/cache typecheck
pnpm --filter @chartpatch/cache build       # tsc → dist (ESM + .d.ts)
```

## Rules

- **Zero runtime dependencies and runtime-agnostic `src/`.** Never import `node:*` modules, React, DOM-only APIs, or external packages in `src/`. Use pure TypeScript (`sha256.ts`) and structural types for adapters.
- **Tenant isolation is mandatory.** `buildScopedCacheKey` must fail closed (`CACHE_SCOPE_REQUIRED`) when `tenantId`, `scope`, or `resourceKey` is missing or blank, and percent-encode all key and tag segments so delimiters cannot collide.
- **Never cache errors or invalid payloads.** Failed fetches propagate cleanly; read-boundary validation failures evict the corrupted entry and re-fetch.
- **Keep error messages and telemetry safe.** Never include filter values, dataset contents, bearer tokens, or upstream secrets in `CacheValidationError` messages or `CacheEvent` payloads.
- **Stay private for v0.1.** Keep `"private": true` and match the workspace version train until the owner schedules publication.
- **Test every behavior.** Keep unit tests for SHA-256 vectors, canonicalization, tenant isolation, singleflight coalescing, SWR, LRU eviction, and all adapters green.
