# 0012 — Tenant-safe dataset caching and toggleable BI kit

- **Status:** Proposed (accepted on branch)
- **Date:** 2026-12-26
- **Decided by:** Repository owner
- **Changes:** Extends SPEC.md §17.2 (caching policy) and §3.3 (v0.2 BI interactions); preserves [decision 0006](0006-v0.1-without-the-thoughtspot-adapter.md) (v0.1 five-package release scope).

## Context

SPEC.md §17.2 requires private analytics responses to use `Cache-Control: private, no-store` at the HTTP edge and specifies that any future server result cache must scope keys by tenant, subject, authorization scope/version, resource, filters, locale/timezone, and query version, with short TTLs and permission invalidation — never keying by query text or resource ID alone.

SPEC.md §3.3 defers richer drill actions, cross-filter coordination, and interactive dashboard workflows to v0.2. Meanwhile, [decision 0006](0006-v0.1-without-the-thoughtspot-adapter.md) fixes the v0.1 public release to five packages (`@chartpatch/core`, `@chartpatch/react`, `@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/assistant-ui`) plus the registry, enforced by `scripts/release-scope.ts` and `scripts/release-check.ts`.

Teams building dashboards and embedded portals with Chartpatch need two things right away:
1. A server-side caching layer that cuts repeat warehouse/API latency and prevents thundering herds without risking cross-tenant data leaks.
2. Composable BI interactions — drill-down, Liveboard pinning, cross-filtering, underlying data inspection, safe exports, reference lines, and cache freshness indicators — that can be toggled on or off per application or per chart without bloating copied registry blocks.

The comparative research behind the feature set is recorded in [docs/research/bi-feature-matrix.md](../research/bi-feature-matrix.md).

## Decision

1. **Add `@chartpatch/cache` as a zero-runtime-dependency server caching package.**
   - Lives outside `@chartpatch/core` so schema/validation code stays lean and provider-agnostic, and outside any specific BI adapter so it works with SQL databases, cloud warehouses, custom APIs, or the experimental ThoughtSpot adapter.
   - Enforces tenant and authorization scoping at runtime: `buildScopedCacheKey(input: CacheScopeInput)` requires non-blank `tenantId`, `scope`, and `resourceKey`, throwing `CacheValidationError` (`code: "CACHE_SCOPE_REQUIRED"`) otherwise. Optional `filters`, `subjectId`, `schemaVersion`, `locale`, `timeZone`, and `namespace` are included deterministically.
   - Canonicalizes nested `filters` recursively (`canonicalizeValue`, `canonicalJson`) so object key order does not fragment cache hits, `undefined` keys are ignored, and `null`, `""`, `0`, and `false` stay distinct. Computes `keyHash` with a zero-dependency pure-TypeScript SHA-256 implementation (portable across Node, Cloudflare Workers, and edge runtimes) and emits automatic invalidation tags (`tenant:<id>`, `resource:<tenant>:<resource>`, `scope:<tenant>:<scope>`).
   - Defines a narrow `DatasetCacheStore` interface (`get`, `set`, `delete`, optional `deleteByTag`, `clear`, `size`) with four built-in adapters:
     - `createMemoryLruStore` (single-instance Node, local dev, tests)
     - `createRedisStoreAdapter` (`ioredis`, `node-redis`, or Upstash Redis clients)
     - `createUpstashRestStore` (zero-dependency serverless/edge REST)
     - `createKvStoreAdapter` (Cloudflare Workers KV)
   - `createDatasetCache<T>` implements singleflight request coalescing for concurrent misses on identical scoped keys, stale-while-revalidate (SWR) with stale-on-error resilience (never caching errors), read-boundary validation via `validate`, explicit `bypassCache`, tag/tenant/resource/key invalidation (`invalidateKey`, `invalidateTenant`, `invalidateResource`, `invalidateTag`), and local-only telemetry (`getTelemetry`, `resetTelemetry`, `flushRevalidations`, `onTelemetry`).

2. **Add `@chartpatch/bi-kit` for opt-in, toggleable interactive BI features.**
   - Depends only on `@chartpatch/core` and a React peer dependency. It adds no third-party runtime dependencies and remains renderer-agnostic.
   - Gates every capability behind `BiFeatureFlags` (`drillDown`, `pinToBoard`, `crossFilter`, `underlyingData`, `exportData`, `referenceLines`, `cacheStatus`) through `<BiFeaturesProvider>`, `useBiFeatures(overrides?)`, `DEFAULT_BI_FEATURES`, and `BI_FEATURE_LABELS`.
   - Provides focused, composable primitives:
     - **Governed drill-down:** `useDrillDown({ levels, initialPath, enabled, onDrillChange })` and `<DrillBreadcrumb />`.
     - **Pin to Liveboard:** `useLiveboard`, `createMemoryLiveboardStorage`, `createLocalStorageLiveboardStorage`, `<PinButton />`, and state helpers (`pinChart`, `unpinChart`, `reorderChart`, `renameChart`, `resizeChart(id, "half" | "full")`, `clearBoard`).
     - **Cross-filtering:** `<CrossFilterProvider>`, `useCrossFilter`, `applyCrossFilters(dataset, filters, { excludeChartId })`, and `<ActiveFilterBar />`.
     - **Safe exact exports:** `neutralizeCsvFormula`, `exportDatasetCsv`, `exportDatasetJson`, `exportMarkdownTable`, and `downloadTextFile`.
     - **Underlying data inspection:** `filterUnderlyingRows` and `<UnderlyingDataDrawer />`.
     - **Cache freshness & reference lines:** `<CacheFreshnessBadge />`, `formatCacheAge`, `ReferenceLineSpec`, and `evaluateReferenceLine`.

3. **Ship both packages as `"private": true` at `0.1.0-preview.1` during v0.1.**
   - Preserves the v0.1 five-package public release scope ([decision 0006](0006-v0.1-without-the-thoughtspot-adapter.md)).
   - Keeps all workspace packages on the same coordinated version train (`0.1.0-preview.1`) so `pnpm release:check` continues to pass without relaxing scope guards.
   - No v0.1 published package or v0.1 registry item may depend on `@chartpatch/cache` or `@chartpatch/bi-kit` while they remain private. `apps/web` may import them as workspace packages for documentation and interactive demos.

## Security and correctness boundaries

- **HTTP edge caching stays disabled for private data:** Server routes using `@chartpatch/cache` must still emit `Cache-Control: private, no-store` so shared CDNs never cache tenant responses (SPEC.md §17.2).
- **Server-derived scope keys only:** `tenantId`, `scope`, and `subjectId` must come from the authenticated server session, never from browser headers, query strings, or request bodies.
- **Boundary validation on cache reads and storage hydration:** `createDatasetCache` accepts a `validate` callback (such as `validateDataset`) to reject drifted or corrupted store entries; `useLiveboard` storage adapters validate persisted entries with `validateDataset` and `validateChart` before hydration.
- **Spreadsheet formula safety:** `exportDatasetCsv` neutralizes spreadsheet-formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) via `neutralizeCsvFormula` when `formulaSafe` is enabled (the default), while `exportDatasetJson` preserves unmutated exact values (SPEC.md §17.1).
- **Honest client-side scope:** `applyCrossFilters` filters only already-authorized rows and never silently re-aggregates non-additive measures; `useDrillDown` delegates granular fetches to the host through `onDrillChange`.
- **No network telemetry:** `@chartpatch/cache` telemetry stays strictly in-process via `getTelemetry()` and optional `onTelemetry` callbacks (SPEC.md §17.3).

## Trade-offs

- **Separate packages instead of extending `@chartpatch/core` or registry blocks:** Keeps `@chartpatch/core` minimal and browser-bundle-friendly, and keeps copied registry blocks clean for teams that do not want BI chrome or browser storage. The trade-off is two extra workspace packages to maintain and version.
- **Pure-TypeScript SHA-256 instead of `node:crypto`:** Slightly slower than native OpenSSL hashing for megabyte payloads (irrelevant for small canonicalized scope payloads), in exchange for zero dependencies and identical behavior across Node, Cloudflare Workers, and edge runtimes.
- **Synchronous `localStorage` and memory defaults for Liveboards:** Zero backend setup for demos and client-side workspaces, at the cost of requiring host apps with shared-device or multi-device sync requirements to inject a custom `storage` adapter.
- **Out-of-scope features stay out:** Automated anomaly mining, ad-hoc SQL/formula editing, and write-back tables are excluded rather than approximated inaccurately on client datasets.

## Consequences

- `pnpm release:check` remains green for the v0.1 five-package scope while both preview packages develop in-tree with full unit test coverage and reference docs (`/docs/caching`, `/docs/bi-features`).
- Zero new third-party production dependencies are introduced across the workspace, preserving permissive MIT licensing hygiene.
- Promoting `@chartpatch/cache` and `@chartpatch/bi-kit` to public npm releases in v0.2 will require a follow-up decision to expand `scripts/release-scope.ts`, remove `"private": true`, add package `LICENSE` and `README.md` files, and include them in `just test-consumer`.
