---
title: Toggleable BI features
description: Opt-in drill-down, Liveboard pinning, cross-filtering, underlying data inspection, safe exports, reference lines, and cache freshness badges.
---

# Toggleable BI features

> **Preview package (`0.1.0-preview.2`, workspace-private during v0.1).** `@chartpatch/bi-kit` depends only on `@chartpatch/core` and React. Every capability is opt-in and controlled through `BiFeatureFlags`, so you can enable full workbench controls for internal analysts while keeping embedded customer portals minimal.

## 1. Feature flags: global and per-chart

| Flag | Default label (`BI_FEATURE_LABELS`) | What it controls |
| --- | --- | --- |
| `drillDown` | Drill-down | Governed hierarchy drill-down and `<DrillBreadcrumb />` |
| `pinToBoard` | Pin to Liveboard | Saving, reordering, resizing, and renaming pinned cards |
| `crossFilter` | Cross-filtering | Click-to-filter coordination across sibling charts |
| `underlyingData` | Underlying data | Row-level inspector drawer for clicked marks |
| `exportData` | Export data | Spreadsheet-safe CSV, exact JSON, and Markdown exports |
| `referenceLines` | Reference lines | Constant or summary-stat target lines |
| `cacheStatus` | Cache status | Freshness indicator and manual refresh trigger |

Wrap your dashboard or app in `<BiFeaturesProvider>` to set global policy, then override flags per chart with `useBiFeatures(overrides?)`:

```tsx
import {
  BiFeaturesProvider,
  DEFAULT_BI_FEATURES,
  useBiFeatures,
  type BiFeatureFlags,
} from "@chartpatch/bi-kit";

const portalPolicy: BiFeatureFlags = {
  ...DEFAULT_BI_FEATURES,
  exportData: false, // Disable downloads on restricted customer portals
  pinToBoard: false,
};

export function PortalLayout({ children }: { children: React.ReactNode }) {
  return <BiFeaturesProvider features={portalPolicy}>{children}</BiFeaturesProvider>;
}

export function RestrictedKpiCard() {
  // Override a single flag locally without affecting sibling cards
  const features = useBiFeatures({ crossFilter: false });
  return features.cacheStatus ? <span>Freshness enabled</span> : null;
}
```

## 2. Governed drill-down

`useDrillDown` walks an explicit `levels` hierarchy and delegates every step to `onDrillChange` so your server authorizes and fetches the next granular `ChartDataset`. Chartpatch never invents child rows or bypasses server-side row-level security in the browser.

```tsx
import {
  DrillBreadcrumb,
  type DrillState,
  useBiFeatures,
  useDrillDown,
} from "@chartpatch/bi-kit";

export function RegionalRevenueDrill({ onFetchLevel }: { onFetchLevel: (state: DrillState) => void }) {
  const { drillDown } = useBiFeatures();

  const drill = useDrillDown({
    levels: [
      { id: "region", label: "Region", dimensionField: "region" },
      { id: "state", label: "State", dimensionField: "state" },
      { id: "city", label: "City", dimensionField: "city" },
    ],
    enabled: drillDown,
    onDrillChange: (nextState) => {
      // Request a fresh, authorized dataset at the new drill level
      onFetchLevel(nextState);
    },
  });

  return (
    <div className="space-y-3">
      {drillDown && (
        <DrillBreadcrumb
          levels={drill.levels}
          path={drill.path}
          onJumpTo={drill.jumpTo}
          onReset={drill.reset}
        />
      )}
      {/* Pass a mark click handler that calls drill.drillInto(value) when drill.canDrillFurther */}
    </div>
  );
}
```

Clicking any ancestor in `<DrillBreadcrumb />` rolls back cleanly to that level and fires `onDrillChange` so your backend reloads the matching grain.

## 3. Pin to Liveboard

`useLiveboard` lets users pin charts from chat or exploratory views into a strictly scope-isolated Liveboard. Every board requires a non-empty `scopeKey` (for example `buildLiveboardScopeKey(tenantId, scope)`):

- **Row-free persistence:** Storage adapters persist only validated, row-free `PinnedChartReference` records (`id`, `sourceId`, `title`, `datasetId`, `resourceKey`, `scopeKey`, `spec`, `size`, `pinnedAt`, `filters`, `referenceLines`) — raw `dataset.rows` are stripped before saving and never written to `localStorage` or custom storage.
- **Scoped storage partitioning:** `useLiveboard` computes an unambiguous JSON-tuple partition key (`buildLiveboardPartitionKey(storageKey, scopeKey)` → `JSON.stringify([storageKey, scopeKey])`) and passes it to `storage.load(partitionKey)` and `storage.save(items, partitionKey)`.
- **Legacy quarantine & strict pin refusal:** Any stored record missing `scopeKey`, carrying a mismatched `scopeKey`, or failing `@chartpatch/core` schema validation is quarantined and dropped on load. Every `pinChart()` call requires an exact matching `scopeKey`; calling `pinChart()` with a missing, invalid, or mismatched `scopeKey` (for example from a stale callback after switching scopes) is rejected (`null`) without mutating state or storage.
- **Scoped in-memory datasets:** Datasets passed to `pinChart()` are kept strictly in React memory for the active `scopeKey` and cleared synchronously on any scope change; rehydrated pins resolve fresh authorized rows from your server gateway or `@chartpatch/cache`.

```tsx
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import {
  PinButton,
  buildLiveboardScopeKey,
  createLocalStorageLiveboardStorage,
  createMemoryLiveboardStorage,
  useBiFeatures,
  useLiveboard,
} from "@chartpatch/bi-kit";

// Storage adapters receive the unambiguous [storageKey, scopeKey] partition key on every load/save.
const storage =
  typeof window !== "undefined"
    ? createLocalStorageLiveboardStorage()
    : createMemoryLiveboardStorage();

export function LiveboardWorkspace({
  tenantId,
  scope,
  dataset,
  spec,
}: {
  tenantId: string;
  scope: string;
  dataset: ChartDataset;
  spec: ChartSpec;
}) {
  const { pinToBoard } = useBiFeatures();
  const scopeKey = buildLiveboardScopeKey(tenantId, scope);
  const board = useLiveboard({
    storage,
    storageKey: "chartpatch:liveboard:v1",
    scopeKey,
    maxItems: 12,
  });

  return (
    <div className="space-y-4">
      {pinToBoard && (
        <PinButton
          pinned={board.isPinned(spec.id)}
          onToggle={() =>
            board.pinChart({
              sourceId: spec.id,
              resourceKey: "revenue-by-region",
              scopeKey,
              title: spec.title,
              dataset,
              spec,
            })
          }
        />
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {board.items.map((item, index) => (
          <div key={item.id} className={item.size === "full" ? "md:col-span-2" : ""}>
            <div className="flex items-center justify-between gap-2 pb-2">
              <span className="font-medium">{item.title}</span>
              <div className="flex gap-1">
                <button onClick={() => board.resizeChart(item.id, item.size === "full" ? "half" : "full")}>
                  Resize
                </button>
                <button onClick={() => board.renameChart(item.id, `${item.title} (Q4)`)}>
                  Rename
                </button>
                {index > 0 && (
                  <button onClick={() => board.reorderChart(index, index - 1)}>Move up</button>
                )}
                <button onClick={() => board.unpinChart(item.id)}>Unpin</button>
              </div>
            </div>
            {/* Render item.dataset when active in memory, or re-resolve via item.resourceKey + item.filters */}
          </div>
        ))}
      </div>

      {board.items.length > 0 && (
        <button onClick={() => board.clearBoard()}>Clear Liveboard</button>
      )}
    </div>
  );
}
```

Changing `storageKey`, `scopeKey`, or `storage` immediately clears in-memory datasets and reloads persisted references for the new scope so switching tenants or scopes never leaks prior pinned cards or rows. Use `toPinnedChartReference(item)` to extract a validated, row-free scoped reference explicitly.

## 4. Cross-filtering

Wrap linked charts in `<CrossFilterProvider>`. Clicking a mark updates active filters via `useCrossFilter()`, `<ActiveFilterBar />` makes active filters visible and clearable, and `applyCrossFilters(dataset, filters, { excludeChartId })` filters sibling charts while keeping the originating chart unfiltered so users can compare categories or deselect.

```tsx
import type { ChartDataset } from "@chartpatch/core";
import {
  ActiveFilterBar,
  CrossFilterProvider,
  applyCrossFilters,
  useBiFeatures,
  useCrossFilter,
} from "@chartpatch/bi-kit";

function LinkedChart({ chartId, dataset }: { chartId: string; dataset: ChartDataset }) {
  const { crossFilter } = useBiFeatures();
  const { filters, toggleFilter } = useCrossFilter();

  const filteredDataset = crossFilter
    ? applyCrossFilters(dataset, filters, { excludeChartId: chartId })
    : dataset;

  // Bind chart mark clicks to toggleFilter({ sourceChartId: chartId, fieldId: "region", label: "Region", value })
  return <div>Showing {filteredDataset.rows.length} rows</div>;
}

export function LinkedDashboard({
  regionalDataset,
  channelDataset,
}: {
  regionalDataset: ChartDataset;
  channelDataset: ChartDataset;
}) {
  return (
    <CrossFilterProvider>
      <ActiveFilterBar />
      <LinkedChart chartId="regional-bar" dataset={regionalDataset} />
      <LinkedChart chartId="channel-bar" dataset={channelDataset} />
    </CrossFilterProvider>
  );
}
```

> **Correctness boundary:** `applyCrossFilters` filters already-authorized rows and never silently re-aggregates non-additive measures (such as averages, ratios, or distinct counts). For pre-aggregated multi-dimensional metrics or row-level security, read `filters` from `useCrossFilter()` and re-query your authorized server gateway (paired with `@chartpatch/cache`).

## 5. Underlying data inspector

Use `filterUnderlyingRows(dataset, selection, { search })` and `<UnderlyingDataDrawer />` to let viewers inspect the exact rows behind a clicked bar, point, or slice without leaving the dashboard.

```tsx
import { useState } from "react";
import type { ChartDataset } from "@chartpatch/core";
import {
  type MarkSelectionFilter,
  UnderlyingDataDrawer,
  useBiFeatures,
} from "@chartpatch/bi-kit";

export function InspectableCard({ dataset }: { dataset: ChartDataset }) {
  const { underlyingData } = useBiFeatures();
  const [selection, setSelection] = useState<MarkSelectionFilter | null>(null);

  return (
    <>
      <button type="button" onClick={() => setSelection({ fieldId: "region", value: "West" })}>
        Inspect West rows
      </button>

      {underlyingData && selection && (
        <UnderlyingDataDrawer
          open
          dataset={dataset}
          selection={selection}
          onClose={() => setSelection(null)}
        />
      )}
    </>
  );
}
```

The inspector preserves exact `decimal` strings and explicit `null` values, and surfaces dataset completeness warnings when rows are partial or sampled.

## 6. Safe exact exports

Spreadsheet downloads must guard against CSV formula injection (untrusted cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r`). `exportDatasetCsv` neutralizes formula-leading cells by default (`formulaSafe: true`, backed by `neutralizeCsvFormula`), while `exportDatasetJson` preserves unmutated exact data for machines.

```ts
import type { ChartDataset } from "@chartpatch/core";
import {
  downloadTextFile,
  exportDatasetCsv,
  exportDatasetJson,
  exportMarkdownTable,
  neutralizeCsvFormula,
} from "@chartpatch/bi-kit";

export function handleExports(dataset: ChartDataset) {
  // Spreadsheet-safe CSV (default: formulaSafe: true)
  const csv = exportDatasetCsv(dataset, {
    formulaSafe: true,
    includeHeader: true,
    lineEnding: "\r\n",
  });
  downloadTextFile(`${dataset.id}.csv`, csv, "text/csv;charset=utf-8");

  // Lossless machine-readable JSON (never alters cell values)
  const json = exportDatasetJson(dataset);
  downloadTextFile(`${dataset.id}.json`, json, "application/json;charset=utf-8");

  // Markdown table for docs, issues, or chat
  const markdown = exportMarkdownTable(dataset);
  return { csv, json, markdown, safeCell: neutralizeCsvFormula("=SUM(A1:A5)") };
}
```

Note that `formulaSafe: true` changes the representation of formula-leading strings in CSV downloads so spreadsheet apps render them as plain text. Always direct automated pipelines to `exportDatasetJson`.

## 7. Goal and reference lines

Define targets or statistical benchmarks with `ReferenceLineSpec` and evaluate them with `evaluateReferenceLine(dataset, line, { locale })`. Labels and values inherit the field's validated `unit`, `currency`, and `percentScale` rules without mutating dataset rows.

```ts
import type { ChartDataset } from "@chartpatch/core";
import { evaluateReferenceLine, type ReferenceLineSpec } from "@chartpatch/bi-kit";

const targetLine: ReferenceLineSpec = {
  id: "q4-goal",
  fieldId: "revenue",
  label: "Q4 Target",
  value: 120_000,
  direction: "above",
};

export function getTargetOverlay(dataset: ChartDataset) {
  return evaluateReferenceLine(dataset, targetLine, { locale: "en-US" });
}
```

Pass the evaluated numeric position and formatted label straight into your chart block (for example, a Recharts `<ReferenceLine>`).

## 8. Cache freshness badges

Wire the `cache` metadata returned by `@chartpatch/cache` (`getOrFetch`) into `<CacheFreshnessBadge />`, or format durations manually with `formatCacheAge`:

```tsx
import { CacheFreshnessBadge, formatCacheAge, useBiFeatures } from "@chartpatch/bi-kit";

export function CardFreshness({
  metadata,
  onHardRefresh,
}: {
  metadata: {
    status: "hit" | "stale" | "miss" | "bypass";
    cachedAt: number;
    ageMs: number;
    revalidating?: boolean;
  };
  onHardRefresh: () => void;
}) {
  const { cacheStatus } = useBiFeatures();
  if (!cacheStatus) return null;

  return (
    <div className="flex items-center gap-2">
      <CacheFreshnessBadge metadata={metadata} onRefresh={onHardRefresh} />
      <span className="sr-only">Cached {formatCacheAge(metadata.ageMs)} ago</span>
    </div>
  );
}
```

Triggering `onRefresh` sends `bypassCache: true` to your authenticated server route so the user gets a fresh authorized fetch without clearing other tenants' cache entries.

## Next

- [Tenant-safe caching](/docs/caching): server-side scoped keys, Redis/Upstash/KV adapters, SWR, and tag invalidation.
- [Data contracts](/docs/data-contracts): schema and validation guarantees behind every BI primitive.
