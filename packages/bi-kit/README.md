# @chartpatch/bi-kit

Toggleable BI and Liveboard primitives for Chartpatch dashboards and AI chart interfaces. Every capability is independently toggleable globally via `BiFeaturesProvider` or per component via prop overrides.

## Primitives

- **Feature flags (`BiFeaturesProvider`, `useBiFeatures`)** — toggle drill-down, pin-to-board, cross-filtering, underlying data inspection, exports, reference lines, and cache status badges globally, in nested scopes, or per chart.
- **Drill-down (`useDrillDown`, `DrillBreadcrumb`)** — multi-level dimension drill stack with governed `activeFilters` callbacks and accessible breadcrumb navigation. Set `escapeToStepBack: true` on `useDrillDown` to let Escape go up one level. Liveboard enables this shortcut. Editors, form fields and open dialogs keep priority.
- **Pin to Liveboard (`useLiveboard`, `PinButton`, storage adapters)** — pin, unpin, reorder, rename, and resize charts with strict `@chartpatch/core` validation when restoring persisted state.
- **Cross-filtering (`CrossFilterProvider`, `useCrossFilter`, `applyCrossFilters`, `ActiveFilterBar`)** — interactive sibling-chart filtering without client-side re-aggregation of non-additive measures.
- **Formula-safe exports (`exportDatasetCsv`, `exportDatasetJson`, `exportMarkdownTable`, `neutralizeCsvFormula`)** — exact unrounded numbers and decimal strings, OWASP CSV formula neutralization, RFC-4180 quoting, and escaped Markdown tables.
- **Underlying data inspector (`filterUnderlyingRows`, `UnderlyingDataDrawer`)** — accessible modal drawer with active slice summary, search, paginated exact-value table, and one-click exports.
- **Cache freshness & reference lines (`CacheFreshnessBadge`, `formatCacheAge`, `evaluateReferenceLine`)** — clear cache freshness states (`Live`, `Cached`, `Stale`, `Coalesced`) with manual refresh, plus target evaluation formatted with `@chartpatch/core`.

## Quick start

```tsx
import {
  ActiveFilterBar,
  BiFeaturesProvider,
  CrossFilterProvider,
  DrillBreadcrumb,
  useDrillDown,
} from "@chartpatch/bi-kit";

export function AnalyticsShell({ children }: { children: React.ReactNode }) {
  return (
    <BiFeaturesProvider features={{ cacheStatus: true, crossFilter: true }}>
      <CrossFilterProvider>
        <ActiveFilterBar />
        {children}
      </CrossFilterProvider>
    </BiFeaturesProvider>
  );
}
```

MIT licensed.
