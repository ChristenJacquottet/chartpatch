# Interactive BI & Dashboard Feature Matrix

Research and architecture analysis for Chartpatch tenant-safe caching (`@chartpatch/cache`) and toggleable BI interactions (`@chartpatch/bi-kit`), collected 2026-12-26.

This document compares high-impact interactive BI features across six modern analytics platforms — **ThoughtSpot**, **Hex**, **Sigma**, **Looker**, **Omni**, and **Metabase** — and maps each capability to its user value, its security or analytical correctness trap, and how Chartpatch implements (or intentionally defers) it.

## Contents

1. [Cross-platform capability matrix](#1-cross-platform-capability-matrix)
2. [Deep feature analysis: value, traps, and Chartpatch design](#2-deep-feature-analysis-value-traps-and-chartpatch-design)
3. [Explicitly deferred and out-of-scope features](#3-explicitly-deferred-and-out-of-scope-features)
4. [Feature-to-package mapping summary](#4-feature-to-package-mapping-summary)

---

## 1. Cross-platform capability matrix

| Capability | ThoughtSpot | Hex | Sigma | Looker | Omni | Metabase |
| --- | --- | --- | --- | --- | --- | --- |
| **Canvas / Pinning** | Liveboards; **Pin** answers & charts from search or Spotter | Data Apps built from notebooks; **Explore** branching | Collaborative **Workbooks** (tables, charts, controls) | Dashboards composed of Looks & Explore tiles | Workbooks & Dashboards with shared semantic model | Dashboards & Collections of saved Questions |
| **Drill-Down** | **Drill Anywhere** (slice any bar/point by any attribute or measure) | **Explore** visual drill-in & cell branching | **Drill Anywhere** on charts, pivots, and spreadsheet tables | Governed `drill_fields` declared in LookML | **Row-Level Drilling** & **Dimensional Drilling** hierarchies | Smart **Drill-Through** action menu (breakout, filter, view records) |
| **Cross-Filtering** | **Cross Filters** (click mark to filter compatible tiles; temporary) | Input controls & linked interactive app cells | **Cross-Chart Actions** & interactive cross-filtering | Native dashboard **Cross-Filtering** on shared dimensions | Dashboard **Cross-Filtering** (click, brush, multi-select) | Interactive **Cross-Filtering** wired to dashboard filter widgets |
| **Underlying Data** | **Show Underlying Data** modal with column picker & CSV download | Dataframe/table cell inspection | Direct underlying warehouse table & spreadsheet grid | Drill overlay table backed by `drill_fields` | Row-level drill table overlay | **"View these records"** detail table from action menu |
| **Reference / Goal Lines** | **Reference Lines** (constant, summary stat, or formula) | Chart annotations & reference lines | Reference marks, lines, and bands | Reference lines & shaded bands on axes | Reference lines & target bands | **Goal Lines** & trend lines |
| **Data Export** | CSV, XLSX, PDF (permission-gated) | CSV & chart image export | CSV, Excel, cloud storage, scheduled exports | CSV, Excel, JSON, PNG, scheduled delivery | CSV, Excel, Google Sheets | CSV, XLSX, JSON |
| **Anomaly / Change Analysis** | **SpotIQ** & contextual **Change Analysis** (compare two points) | Magic AI narratives & Explore summaries | Ask Sigma & variance breakdowns | Gemini / Looker Insights | AI summaries & variance helpers | Automated **X-rays** |
| **Caching & Freshness** | Live query & in-memory caching with refresh controls | Scheduled app runs & cell-level result caching | Direct warehouse queries with **Workbook Caching** & manual refresh | LookML **Datagroups** (TTL + SQL trigger invalidation) | Query result reuse & configurable cache policies | Per-database cache TTL & minimum query duration threshold |

**Core observation:** Every successful BI platform pairs *visual exploration* (drill, cross-filter, inspect, pin, benchmark, export) with *governed query reuse* (caching with visible freshness). When teams rebuild those features in custom React apps, they usually copy the UI interactions while missing the security and analytical invariants underneath.

---

## 2. Deep feature analysis: value, traps, and Chartpatch design

### 2.1 Tenant-safe query caching & freshness disclosure

- **Why dashboard users love it:** Opening a six-card dashboard or toggling between tabs feels instant instead of waiting 3–10 seconds for a warehouse or upstream BI API on every page view. Teams also avoid burning cloud warehouse credits or hitting upstream API rate limits (for example, per-IP or per-Org limits on cloud BI gateways).
- **The security and correctness traps:**
  1. *Cross-tenant and cross-role data leaks:* Keying a cache by query name, SQL text, or saved resource ID alone lets User B read User A's rows across tenants, orgs, or row-level security (RLS) policies.
  2. *Shared CDN leakage:* Setting `Cache-Control: public, s-maxage=...` on private analytical API routes puts tenant-private payloads into edge caches where `Vary` misconfigurations leak across users.
  3. *Thundering herds (cache stampedes):* Ten users opening the morning dashboard at 9:00 AM trigger ten identical upstream queries at once.
  4. *Silent staleness and cached failures:* Serving expired data without telling the viewer hides real-time incidents; caching a transient 500 or partial upstream error locks users into broken charts until TTL expiry.
  5. *Filter-key fragmentation and type confusion:* Naive `JSON.stringify(filters)` misses hits when object keys arrive in different orders, or collides when `null`, `""`, `0`, and `false` are coerced loosely.
  6. *Schema drift in long-lived stores:* Reading unvalidated JSON out of Redis or KV after a schema change crashes chart renderers at runtime.
- **Chartpatch design (`@chartpatch/cache` + `@chartpatch/bi-kit`):**
  - **Mandatory server-side scoping:** `buildScopedCacheKey(input: CacheScopeInput)` requires non-blank `tenantId`, `scope`, and `resourceKey`, throwing `CacheValidationError` (`code: "CACHE_SCOPE_REQUIRED"`) if any is missing. Optional `filters`, `subjectId`, `schemaVersion`, `locale`, `timeZone`, and `namespace` are folded into a deterministic, pure-TypeScript SHA-256 `keyHash` after recursive filter canonicalization (`canonicalizeValue`, `canonicalJson`) that ignores key order and `undefined` while keeping `null`, `""`, `0`, and `false` distinct.
  - **Automatic invalidation tags:** Every key produces `tenant:<id>`, `resource:<tenant>:<resource>`, and `scope:<tenant>:<scope>` tags, powering `invalidateTenant`, `invalidateResource`, `invalidateTag`, and `invalidateKey` when permissions or ETL tables change.
  - **Singleflight + SWR + read-boundary validation:** `createDatasetCache<T>` coalesces concurrent misses on the exact same scoped key (`coalesced: true`), supports stale-while-revalidate with stale-on-error resilience (never caching thrown errors), validates cached reads via `validate` (e.g., `validateDataset`), and supports explicit `bypassCache: true` for user-initiated refreshes.
  - **Portable storage adapters:** Ships a narrow `DatasetCacheStore` interface with four built-in adapters (`createMemoryLruStore`, `createRedisStoreAdapter`, `createUpstashRestStore`, `createKvStoreAdapter`) and zero runtime dependencies.
  - **Truthful freshness UI:** HTTP responses keep `Cache-Control: private, no-store` (SPEC §17.2), while server-side `getOrFetch` returns structured `cache` metadata (`status`, `cachedAt`, `ageMs`, `expiresAt`, `staleUntil`, `coalesced`, `revalidating`, `revalidationError`) rendered through `<CacheFreshnessBadge />` and `formatCacheAge` when `BiFeatureFlags.cacheStatus` is enabled.

### 2.2 Governed drill-down (vs unconstrained "Drill Anywhere")

- **Why dashboard users love it:** Clicking "North America" to see regions, then clicking "West" to see states or products answers the immediate "why?" without leaving the chart or opening a separate BI tool.
- **The security and correctness traps:**
  1. *Bypassing server-side authorization:* Fetching an unaggregated superset of rows into the browser and slicing locally leaks rows the user is not authorized to view or breaks when row limits truncate the dataset.
  2. *Unconstrained column injection:* Allowing arbitrary client-supplied dimension names to be interpolated into backend query strings exposes PII columns or unmodeled join traps.
  3. *Re-aggregating non-additive measures:* Summing or averaging pre-aggregated rates (conversion rate, average order value, median latency, distinct user counts) across child rows produces mathematically wrong parent or sibling numbers.
- **Chartpatch design (`BiFeatureFlags.drillDown`):**
  - `useDrillDown({ levels, initialPath, enabled, onDrillChange })` constrains navigation to an explicit, application-governed `levels` hierarchy.
  - `<DrillBreadcrumb />` renders the active path and lets users jump back to any ancestor level or reset cleanly.
  - Every drill step invokes `onDrillChange` so the host gateway authorizes the new filter context, queries the backend (or cache) at the target grain, and returns a newly validated `ChartDataset`. Chartpatch never invents a child dataset in the browser.

### 2.3 Pin to Liveboard (personal and ad-hoc dashboards)

- **Why dashboard users love it:** When an analyst or executive gets a useful chart in AI chat or an exploratory view, clicking **Pin** collects it into a personal Liveboard alongside other KPIs—turning ephemeral answers into a repeatable workspace.
- **The security and correctness traps:**
  1. *Unvalidated `localStorage` hydration:* Restoring raw JSON from `localStorage` without schema checks allows corrupted state to crash the dashboard and creates an XSS or markup-injection vector if untrusted titles or labels bypass validation.
  2. *Unbounded browser storage and stale snapshots:* Pinning large datasets without item limits exhausts storage quotas; persisting private data in `localStorage` on shared devices risks cross-session exposure if the app does not isolate or clear storage on logout.
- **Chartpatch design (`BiFeatureFlags.pinToBoard`):**
  - `useLiveboard({ storage, storageKey, initialItems, maxItems })` manages pinned items with `<PinButton />` and pure helpers (`pinChart`, `unpinChart`, `reorderChart`, `renameChart`, `resizeChart(id, "half" | "full")`, `clearBoard`).
  - `createLocalStorageLiveboardStorage` and `createMemoryLiveboardStorage` validate every hydrated item through `validateDataset` and `validateChart` from `@chartpatch/core`, discarding malformed or untrusted entries rather than rendering them.
  - Because `storage` is injectable, regulated apps can use `createMemoryLiveboardStorage` (session-only) or supply an authenticated server-backed persistence adapter, while enforcing `maxItems`.

### 2.4 Cross-filtering (brushing and linking)

- **Why dashboard users love it:** Clicking one bar ("Enterprise") or slice ("Direct") immediately scopes neighboring charts on the board, turning static tiles into a linked analytical canvas with zero filter-form friction.
- **The security and correctness traps:**
  1. *Silent client-side re-aggregation of non-additive metrics:* If Chart B displays pre-aggregated `avg(deal_size)` or `distinct_count(accounts)` grouped by month, filtering rows locally and recomputing sums/averages in the browser silently corrupts the metric.
  2. *Self-filtering lock-in:* Filtering the originating chart hides the other bars/categories the user was comparing against and makes toggling the selection harder.
  3. *Confusing presentation filtering with access control:* Treating client-side cross-filtering over a broad dataset as a row-level security boundary exposes unauthorized rows in memory and network payloads.
  4. *Hidden filter state:* If active cross-filters are not visibly summarized, viewers screenshot or export a filtered card believing it shows global totals.
- **Chartpatch design (`BiFeatureFlags.crossFilter`):**
  - `<CrossFilterProvider>` and `useCrossFilter()` hold active selections keyed by source chart and field/value.
  - `applyCrossFilters(dataset, filters, { excludeChartId })` filters already-authorized rows while keeping the originating chart (`excludeChartId`) intact for context and easy deselection. It never invents rows or silently re-aggregates non-additive measures; when a board contains pre-aggregated metrics across dimensions, the host observes `useCrossFilter()` and re-queries its authorized backend (hitting `@chartpatch/cache` on repeat selections).
  - `<ActiveFilterBar />` surfaces every active cross-filter clearly with individual and one-click clear actions.

### 2.5 Underlying data inspector ("Show Underlying Data")

- **Why dashboard users love it:** Before trusting an outlier spike in a line chart or a surprising bar height, users click the mark and inspect the exact rows behind it. Transparency builds trust in both dashboards and AI-generated answers.
- **The security and correctness traps:**
  1. *Exposing unrequested sensitive columns:* Dumping raw database columns instead of the authorized projection leaks PII.
  2. *Precision loss and hidden truncation:* Rounding high-precision decimals or showing a sampled/partial dataset without disclosure misleads audits.
  3. *DOM lockup:* Rendering tens of thousands of unpaginated table rows in a modal freezes the browser.
- **Chartpatch design (`BiFeatureFlags.underlyingData`):**
  - `filterUnderlyingRows(dataset, selection, { search })` extracts only the rows matching a clicked mark (plus optional client search) from the validated `ChartDataset`.
  - `<UnderlyingDataDrawer />` presents exact values (preserving `decimal` strings, explicit `null` markers, and field formatting), inherits dataset completeness warnings, and stays bounded by Chartpatch dataset row limits (5,000 rows max per SPEC §7.2). Applications requiring deeper warehouse drill-through can pass a server-fetched granular dataset into the same drawer.

### 2.6 Safe exact exports (CSV, JSON, Markdown)

- **Why dashboard users love it:** Almost every BI workflow ends in a spreadsheet model, a Slack/GitHub summary, or a downstream script. One-click CSV, JSON, and Markdown export eliminates manual copy-pasting and screenshot transcription.
- **The security and correctness traps:**
  1. *CSV formula injection (DDE / spreadsheet injection):* Untrusted strings starting with `=`, `+`, `-`, `@`, `\t`, or `\r` execute as formulas when opened in Excel or Google Sheets—a classic exfiltration and phishing vector in multi-tenant SaaS analytics.
  2. *Silent mutation of machine-readable data:* Applying formula escaping indiscriminately to JSON or internal analytical computations corrupts legitimate negative numbers, handles, or identifiers.
  3. *Exporting unauthorized or stale data:* Downloading unauthenticated or out-of-scope data violates tenant boundaries.
- **Chartpatch design (`BiFeatureFlags.exportData`):**
  - Follows SPEC §17.1 strictly: `neutralizeCsvFormula` and `exportDatasetCsv(dataset, { formulaSafe, includeHeader, fieldIds, lineEnding })` default to spreadsheet-safe neutralization (`formulaSafe: true`) on user-facing CSV downloads while documenting the cell-representation change.
  - `exportDatasetJson(dataset)` emits exact, unmutated machine-readable JSON for programmatic consumers.
  - `exportMarkdownTable(dataset)` produces clean Markdown tables for docs, issues, and chat threads; `downloadTextFile` handles safe browser downloads.
  - Exports operate strictly on the validated, already-authorized `ChartDataset` in view.

### 2.7 Goal, target, and reference lines

- **Why dashboard users love it:** A revenue line or SLA chart without a target, budget, or average baseline forces viewers to do mental math. Reference lines answer "are we ahead or behind?" at a glance.
- **The security and correctness traps:**
  1. *Unit and scale mismatches:* Plotting a raw fraction (`0.85`) onto a whole-percent axis (`85%`) or ignoring currency formatting produces nonsensical targets.
  2. *Misleading summary statistics on partial or non-additive data:* Drawing an unweighted mean across sampled rows or pre-aggregated ratios misstates the true benchmark.
- **Chartpatch design (`BiFeatureFlags.referenceLines`):**
  - `ReferenceLineSpec` and `evaluateReferenceLine(dataset, line, { locale })` resolve constant targets or dataset-derived summary lines against validated field metadata (`unit`, `currency`, `percentScale`, `type`), returning formatted values and labels that match the chart axis without mutating rows.

### 2.8 Toggleable governance via `BiFeatureFlags`

- **Why product teams need it:** Embedded customer portals, regulated finance/health dashboards, public marketing demos, and internal analyst workbenches have completely different risk tolerances. A customer-facing SaaS portal may want `referenceLines` and `cacheStatus` enabled while turning `exportData`, `underlyingData`, and `pinToBoard` off; an internal workbench may turn all seven on.
- **Chartpatch design:**
  - `BiFeatureFlags` models all seven superpowers as explicit booleans: `drillDown`, `pinToBoard`, `crossFilter`, `underlyingData`, `exportData`, `referenceLines`, and `cacheStatus`.
  - `<BiFeaturesProvider features={...}>` sets the app- or route-level default (starting from `DEFAULT_BI_FEATURES`), `useBiFeatures(overrides?)` resolves per-chart overrides, and `BI_FEATURE_LABELS` supplies human-readable labels for settings panels or admin toggles.

---

## 3. Explicitly deferred and out-of-scope features

Keeping the core small and honest means refusing features that cannot be delivered truthfully on top of a client-side `ChartDataset`:

| Feature | Seen in | Why Chartpatch defers or excludes it |
| --- | --- | --- |
| **Automated anomaly detection & root-cause change analysis** | ThoughtSpot SpotIQ / Change Analysis, Metabase X-rays | Honest root-cause attribution requires scanning unqueried warehouse dimensions and running statistical significance checks server-side. Guessing drivers from a single pre-aggregated chart dataset produces false explanations. |
| **Ad-hoc SQL / formula authoring** | Hex notebooks, Sigma formula bar, Looker custom table calcs | Executes user- or model-authored expressions; conflicts with Chartpatch's no-code-execution boundary (SPEC §3.4, §17.1). |
| **Spreadsheet write-back / Input Tables** | Sigma Input Tables | Requires transactional warehouse write-back, schema governance, and conflict resolution outside a visualization toolkit. |
| **Scheduled PDF / email bursting & alerting** | ThoughtSpot schedules, Looker, Metabase, Omni | Operational job-scheduling infrastructure owned by the host application or BI platform, not React chart blocks. |
| **Multi-user collaborative layout editor** | Sigma Workbooks, full BI studios | Drag-and-drop SaaS authoring is an explicit non-goal (SPEC §3.4); `useLiveboard` intentionally stops at clean personal/composable pinning (`reorderChart`, `renameChart`, `resizeChart`). |

---

## 4. Feature-to-package mapping summary

| Feature | Package | Flag / Entry Point | Primary security / correctness boundary | Status |
| --- | --- | --- | --- | --- |
| Tenant-scoped dataset cache | `@chartpatch/cache` | `buildScopedCacheKey`, `createDatasetCache` | Mandatory `tenantId` + `scope` + `resourceKey`; SHA-256 over canonical filters; read-boundary validation; `private, no-store` HTTP edge | Preview (`0.1.0-preview.1`, private) |
| Cache freshness badge | `@chartpatch/bi-kit` | `cacheStatus` / `<CacheFreshnessBadge />` | Truthful hit/stale/miss/bypass display; explicit user refresh (`bypassCache`) | Preview (`0.1.0-preview.1`, private) |
| Governed drill-down | `@chartpatch/bi-kit` | `drillDown` / `useDrillDown`, `<DrillBreadcrumb />` | Fixed `levels` hierarchy; server callback (`onDrillChange`) authorizes & fetches next grain | Preview (`0.1.0-preview.1`, private) |
| Pin to Liveboard | `@chartpatch/bi-kit` | `pinToBoard` / `useLiveboard`, `<PinButton />` | Re-validates persisted items with `validateDataset` + `validateChart`; bounded `maxItems`; swappable storage | Preview (`0.1.0-preview.1`, private) |
| Cross-filtering | `@chartpatch/bi-kit` | `crossFilter` / `<CrossFilterProvider>`, `applyCrossFilters`, `<ActiveFilterBar />` | Source chart exclusion (`excludeChartId`); visible active filter bar; no silent non-additive re-aggregation | Preview (`0.1.0-preview.1`, private) |
| Underlying data inspector | `@chartpatch/bi-kit` | `underlyingData` / `filterUnderlyingRows`, `<UnderlyingDataDrawer />` | Authorized rows only; exact precision & nulls; completeness disclosure | Preview (`0.1.0-preview.1`, private) |
| Safe exact exports | `@chartpatch/bi-kit` | `exportData` / `exportDatasetCsv`, `exportDatasetJson`, `exportMarkdownTable` | CSV formula-injection neutralization (`formulaSafe: true`); lossless JSON alternative | Preview (`0.1.0-preview.1`, private) |
| Goal & reference lines | `@chartpatch/bi-kit` | `referenceLines` / `evaluateReferenceLine` | Unit, currency, and `percentScale`-aware evaluation without mutating dataset rows | Preview (`0.1.0-preview.1`, private) |
| Automated anomaly mining | — | — | Requires warehouse-side multi-dimensional scans | Out of scope |
