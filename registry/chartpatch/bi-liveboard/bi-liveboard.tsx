"use client";

import {
  ActiveFilterBar,
  BI_FEATURE_LABELS,
  type BiFeatureFlags,
  BiFeaturesProvider,
  buildLiveboardScopeKey,
  CacheFreshnessBadge,
  CrossFilterProvider,
  DEFAULT_BI_FEATURES,
  DrillBreadcrumb,
  type DrillLevel,
  downloadTextFile,
  evaluateReferenceLine,
  exportDatasetCsv,
  exportDatasetJson,
  exportMarkdownTable,
  type MarkSelectionFilter,
  type PartialBiFeatureFlags,
  PinButton,
  type PinnedChartItem,
  type ReferenceLineSpec,
  UnderlyingDataDrawer,
  useBiFeatures,
  useCrossFilter,
  useDrillDown,
  useLiveboard,
} from "@chartpatch/bi-kit";
import {
  buildScopedCacheKey,
  type CacheMetadata,
  type CacheScopeInput,
  type CacheTelemetry,
  createDatasetCache,
  createMemoryLruStore,
  type DatasetCache,
} from "@chartpatch/cache";
import type {
  BarSpec,
  ChartDataset,
  ChartSpec,
  DonutSpec,
  KpiSpec,
  LineSpec,
  Scalar,
} from "@chartpatch/core";
import type { ChartSelection } from "@chartpatch/react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Database,
  Download,
  Maximize2,
  Minimize2,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  Table2,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import * as React from "react";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export { buildLiveboardScopeKey };

export interface LiveboardTenantOption {
  readonly id: string;
  readonly label: string;
  readonly scope: string;
  readonly currency: string;
  readonly description: string;
}

export interface LiveboardResourceRequest {
  tenantId: string;
  scope: string;
  resourceKey: string;
  filters: Record<string, string | undefined>;
  drillPath?: readonly { dimensionField: string; value: string }[];
  signal?: AbortSignal;
}

export interface LiveboardDetailRequest {
  tenantId: string;
  scope: string;
  filters: Record<string, string | undefined>;
  signal?: AbortSignal;
}

export interface BiLiveboardProps {
  title?: string;
  tenants: readonly LiveboardTenantOption[];
  fetchResource: (input: LiveboardResourceRequest) => Promise<ChartDataset>;
  fetchUnderlyingDetail: (input: LiveboardDetailRequest) => Promise<ChartDataset>;
  cache?: DatasetCache<ChartDataset>;
  initialFeatures?: PartialBiFeatureFlags;
  showFeatureSwitchboard?: boolean;
  liveboardStorageKey?: string;
  locale?: string;
  className?: string;
}

type ResourceKey =
  | "kpi-revenue"
  | "kpi-orders"
  | "kpi-aov"
  | "revenue-by-region"
  | "monthly-revenue"
  | "revenue-by-channel";

const RESOURCE_KEYS = new Set<string>([
  "kpi-revenue",
  "kpi-orders",
  "kpi-aov",
  "revenue-by-region",
  "monthly-revenue",
  "revenue-by-channel",
]);

function isResourceKey(value: string | undefined): value is ResourceKey {
  return typeof value === "string" && RESOURCE_KEYS.has(value);
}

interface ResourceSlot {
  dataset?: ChartDataset;
  cache?: CacheMetadata;
  status: "loading" | "ready" | "error";
  refreshing: boolean;
  error?: string;
}

interface DrawerState {
  open: boolean;
  title: string;
  dataset: ChartDataset | null;
  selection: MarkSelectionFilter | null;
}

const FEATURE_KEYS: readonly (keyof BiFeatureFlags)[] = [
  "drillDown",
  "pinToBoard",
  "crossFilter",
  "underlyingData",
  "exportData",
  "referenceLines",
  "cacheStatus",
];

const REGION_DRILL_LEVELS: readonly DrillLevel[] = [
  { id: "region", label: "Region", dimensionField: "region" },
  { id: "channel", label: "Channel", dimensionField: "channel" },
];

const ALL_OFF_FEATURES: BiFeatureFlags = {
  drillDown: false,
  pinToBoard: false,
  crossFilter: false,
  underlyingData: false,
  exportData: false,
  referenceLines: false,
  cacheStatus: false,
};

const ALL_ON_FEATURES: BiFeatureFlags = {
  drillDown: true,
  pinToBoard: true,
  crossFilter: true,
  underlyingData: true,
  exportData: true,
  referenceLines: true,
  cacheStatus: true,
};

function createEmptySlots(): Record<ResourceKey, ResourceSlot> {
  return {
    "kpi-revenue": { status: "loading", refreshing: false },
    "kpi-orders": { status: "loading", refreshing: false },
    "kpi-aov": { status: "loading", refreshing: false },
    "revenue-by-region": { status: "loading", refreshing: false },
    "monthly-revenue": { status: "loading", refreshing: false },
    "revenue-by-channel": { status: "loading", refreshing: false },
  };
}

function createAbortError(): Error {
  const err = new Error("Request aborted");
  err.name = "AbortError";
  return err;
}

function createPlaceholderDataset(resourceKey: string): ChartDataset {
  return {
    schemaVersion: "1",
    id: `${resourceKey}-pending`,
    fields: [{ id: "pending", label: "Pending", type: "string", role: "unknown", nullable: true }],
    rows: [],
    grain: "unknown",
    completeness: { status: "unknown", returnedRows: 0 },
    source: { provider: "custom", retrievedAt: "1970-01-01T00:00:00Z" },
    warnings: [],
  };
}

function toStringFilters(
  selections: readonly { fieldId: string; value: Scalar }[],
): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const selection of selections) {
    if (selection.value !== null && selection.value !== undefined) {
      result[selection.fieldId] = String(selection.value);
    }
  }
  return result;
}

function compactFilters(
  filters: Record<string, string | undefined>,
): Record<string, string> | null {
  const entries = Object.entries(filters)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

function buildFilterSuffix(filters: Record<string, string | undefined>): string {
  const entries = Object.entries(filters)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return "";
  return `:${entries.map(([k, v]) => `${k}=${v}`).join("&")}`;
}

function formatFilterDescription(filters: Record<string, string | undefined>): string {
  const entries = Object.entries(filters).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "",
  );
  if (entries.length === 0) return "";
  return entries.map(([key, value]) => `${key}: ${value}`).join(" · ");
}

function sanitizeFileSlug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "chart-export"
  );
}

interface IndexedTenantOption {
  readonly tenant: LiveboardTenantOption;
  readonly scopeTuple: string;
  readonly optionValue: string;
}

/**
 * Interactive, copy-and-own BI Liveboard block combining native Chartpatch charts,
 * tenant-scoped SWR dataset caching, toggleable BI features (drill-down, cross-filtering,
 * pinning, underlying data drawer, formula-safe exports, and goal reference lines).
 */
export function BiLiveboard({
  title = "Interactive BI Liveboard",
  tenants,
  fetchResource,
  fetchUnderlyingDetail,
  cache,
  initialFeatures,
  showFeatureSwitchboard = true,
  liveboardStorageKey = "chartpatch:bi-liveboard:v1",
  locale,
  className,
}: BiLiveboardProps) {
  const [featureFlags, setFeatureFlags] = React.useState<BiFeatureFlags>(() => ({
    ...DEFAULT_BI_FEATURES,
    ...initialFeatures,
  }));

  const [selectedTenantKey, setSelectedTenantKey] = React.useState<string>(() =>
    tenants[0] ? buildLiveboardScopeKey(tenants[0].id, tenants[0].scope) : "",
  );
  const [selectedTenantId, setSelectedTenantId] = React.useState<string>(
    () => tenants[0]?.id ?? "",
  );
  const [activeTab, setActiveTab] = React.useState<"explore" | "pinned">("explore");
  const [originFetches, setOriginFetches] = React.useState<number>(0);
  const originFetchRef = React.useRef<number>(0);

  const internalCache = React.useMemo(
    () =>
      createDatasetCache<ChartDataset>({
        store: createMemoryLruStore({ maxEntries: 64 }),
        ttlMs: 12_000,
        staleWhileRevalidateMs: 60_000,
      }),
    [],
  );

  const activeCache = cache ?? internalCache;

  const tenantOptions = React.useMemo<readonly IndexedTenantOption[]>(() => {
    const seenIds = new Set<string>();
    return tenants.map((tenant) => {
      const scopeTuple = buildLiveboardScopeKey(tenant.id, tenant.scope);
      const optionValue = seenIds.has(tenant.id) ? scopeTuple : tenant.id;
      seenIds.add(tenant.id);
      return { tenant, scopeTuple, optionValue };
    });
  }, [tenants]);

  const activeEntry = React.useMemo(
    () =>
      tenantOptions.find((entry) => entry.scopeTuple === selectedTenantKey) ??
      tenantOptions.find((entry) => entry.tenant.id === selectedTenantId) ??
      tenantOptions[0]!,
    [tenantOptions, selectedTenantKey, selectedTenantId],
  );

  const activeTenant = activeEntry.tenant;
  const boardScopeKey = activeEntry.scopeTuple;

  const handleToggleFeature = React.useCallback((key: keyof BiFeatureFlags, enabled: boolean) => {
    setFeatureFlags((prev) => ({ ...prev, [key]: enabled }));
  }, []);

  const handleApplyPreset = React.useCallback((preset: BiFeatureFlags) => {
    setFeatureFlags(preset);
  }, []);

  const handleSelectTenantOption = React.useCallback(
    (optionValue: string) => {
      const matched = tenantOptions.find(
        (entry) => entry.optionValue === optionValue || entry.scopeTuple === optionValue,
      );
      if (!matched) return;
      if (matched.scopeTuple === boardScopeKey) return;
      setSelectedTenantKey(matched.scopeTuple);
      setSelectedTenantId(matched.tenant.id);
    },
    [tenantOptions, boardScopeKey],
  );

  const recordOriginFetch = React.useCallback(() => {
    originFetchRef.current += 1;
    setOriginFetches(originFetchRef.current);
  }, []);

  return (
    <BiFeaturesProvider features={featureFlags}>
      {/* Keying both CrossFilterProvider and BiLiveboardWorkspace by the unambiguous
          JSON-tuple [tenantId, scope] key synchronously resets cross-filters, drill stacks,
          ready slots, drawer state, and aborts pending fetches whenever EITHER tenantId
          OR scope changes. */}
      <CrossFilterProvider key={boardScopeKey}>
        <BiLiveboardWorkspace
          key={boardScopeKey}
          title={title}
          activeTenant={activeTenant}
          activeOptionValue={activeEntry.optionValue}
          boardScopeKey={boardScopeKey}
          tenantOptions={tenantOptions}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          originFetches={originFetches}
          originFetchRef={originFetchRef}
          onRecordOriginFetch={recordOriginFetch}
          onSelectTenantOption={handleSelectTenantOption}
          fetchResource={fetchResource}
          fetchUnderlyingDetail={fetchUnderlyingDetail}
          cache={activeCache}
          showFeatureSwitchboard={showFeatureSwitchboard}
          liveboardStorageKey={liveboardStorageKey}
          locale={locale}
          className={className}
          onToggleFeature={handleToggleFeature}
          onApplyPreset={handleApplyPreset}
        />
      </CrossFilterProvider>
    </BiFeaturesProvider>
  );
}

interface BiLiveboardWorkspaceProps {
  title: string;
  activeTenant: LiveboardTenantOption;
  activeOptionValue: string;
  boardScopeKey: string;
  tenantOptions: readonly IndexedTenantOption[];
  activeTab: "explore" | "pinned";
  onTabChange: (tab: "explore" | "pinned") => void;
  originFetches: number;
  originFetchRef: React.MutableRefObject<number>;
  onRecordOriginFetch: () => void;
  onSelectTenantOption: (optionValue: string) => void;
  fetchResource: (input: LiveboardResourceRequest) => Promise<ChartDataset>;
  fetchUnderlyingDetail: (input: LiveboardDetailRequest) => Promise<ChartDataset>;
  cache: DatasetCache<ChartDataset>;
  showFeatureSwitchboard: boolean;
  liveboardStorageKey: string;
  locale?: string;
  className?: string;
  onToggleFeature: (key: keyof BiFeatureFlags, enabled: boolean) => void;
  onApplyPreset: (preset: BiFeatureFlags) => void;
}

function BiLiveboardWorkspace({
  title,
  activeTenant,
  activeOptionValue,
  boardScopeKey,
  tenantOptions,
  activeTab,
  onTabChange,
  originFetches,
  originFetchRef,
  onRecordOriginFetch,
  onSelectTenantOption,
  fetchResource,
  fetchUnderlyingDetail,
  cache,
  showFeatureSwitchboard,
  liveboardStorageKey,
  locale,
  className,
  onToggleFeature,
  onApplyPreset,
}: BiLiveboardWorkspaceProps) {
  const features = useBiFeatures();
  const crossFilter = useCrossFilter();
  const drill = useDrillDown({
    levels: REGION_DRILL_LEVELS,
    escapeToStepBack: true,
    enabled: features.drillDown,
  });

  const scopeKey = boardScopeKey;

  const liveboard = useLiveboard({
    storageKey: liveboardStorageKey,
    scopeKey,
  });

  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => {
    setMounted(true);
  }, []);
  const pinnedItems = mounted ? liveboard.items : [];
  const [barClickMode, setBarClickMode] = React.useState<"cross-filter" | "drill">("cross-filter");
  const [regionGoal, setRegionGoal] = React.useState<number>(() =>
    activeTenant.id === "tenant-emea" ? 1_050_000 : 1_400_000,
  );
  const [monthlyGoal, setMonthlyGoal] = React.useState<number>(() =>
    activeTenant.id === "tenant-emea" ? 270_000 : 350_000,
  );
  const [slots, setSlots] = React.useState<Record<ResourceKey, ResourceSlot>>(createEmptySlots);
  const [telemetry, setTelemetry] = React.useState<CacheTelemetry>(() => cache.getTelemetry());
  const [cacheNotice, setCacheNotice] = React.useState<string>("");
  const [exportNotice, setExportNotice] = React.useState<string>("");
  const [coalescingBusy, setCoalescingBusy] = React.useState<boolean>(false);
  const [drawer, setDrawer] = React.useState<DrawerState>({
    open: false,
    title: "",
    dataset: null,
    selection: null,
  });

  const activeScopeKeyRef = React.useRef<string>(scopeKey);
  activeScopeKeyRef.current = scopeKey;
  const requestGenRef = React.useRef<number>(0);
  const drawerRequestGenRef = React.useRef<number>(0);
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const drawerAbortControllerRef = React.useRef<AbortController | null>(null);

  const effectiveSlots = slots;
  const effectiveDrawer = drawer;

  const exploreTabId = React.useId();
  const pinnedTabId = React.useId();
  const explorePanelId = React.useId();
  const pinnedPanelId = React.useId();
  const headingId = React.useId();

  // Keep state consistent when BI features are toggled off.
  React.useEffect(() => {
    if (!features.crossFilter && crossFilter.filters.length > 0) {
      crossFilter.clearFilters();
    }
  }, [features.crossFilter, crossFilter.filters.length, crossFilter.clearFilters]);

  React.useEffect(() => {
    if (!features.drillDown && drill.currentDepth > 0) {
      drill.reset();
    }
  }, [features.drillDown, drill.currentDepth, drill.reset]);

  React.useEffect(() => {
    if (!features.pinToBoard && activeTab === "pinned") {
      onTabChange("explore");
    }
  }, [features.pinToBoard, activeTab, onTabChange]);

  React.useEffect(() => {
    if (!features.underlyingData && effectiveDrawer.open) {
      setDrawer((prev) => ({ ...prev, open: false }));
    }
  }, [features.underlyingData, effectiveDrawer.open]);

  React.useEffect(() => {
    return () => {
      requestGenRef.current += 1;
      drawerRequestGenRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      drawerAbortControllerRef.current?.abort();
      drawerAbortControllerRef.current = null;
    };
  }, []);

  // Abort in-flight work before switching tenant/scope.
  const handleTenantChange = React.useCallback(
    (nextOptionValue: string) => {
      if (nextOptionValue === activeOptionValue) return;
      requestGenRef.current += 1;
      drawerRequestGenRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      drawerAbortControllerRef.current?.abort();
      drawerAbortControllerRef.current = null;
      onSelectTenantOption(nextOptionValue);
    },
    [activeOptionValue, onSelectTenantOption],
  );

  // Derive per-chart cross-filter objects cleanly.
  const allActiveCrossFilters = React.useMemo(
    () => (features.crossFilter ? toStringFilters(crossFilter.filters) : {}),
    [features.crossFilter, crossFilter.filters],
  );

  const regionCrossFilters = React.useMemo(
    () =>
      features.crossFilter
        ? toStringFilters(
            crossFilter.getFiltersForChart("revenue-by-region", { excludeSelf: true }),
          )
        : {},
    [features.crossFilter, crossFilter.filters, crossFilter.getFiltersForChart],
  );

  const channelCrossFilters = React.useMemo(
    () =>
      features.crossFilter
        ? toStringFilters(
            crossFilter.getFiltersForChart("revenue-by-channel", { excludeSelf: true }),
          )
        : {},
    [features.crossFilter, crossFilter.filters, crossFilter.getFiltersForChart],
  );

  const monthlyCrossFilters = React.useMemo(
    () =>
      features.crossFilter
        ? toStringFilters(crossFilter.getFiltersForChart("monthly-revenue", { excludeSelf: true }))
        : {},
    [features.crossFilter, crossFilter.filters, crossFilter.getFiltersForChart],
  );

  const drillPathEntries = React.useMemo(
    () =>
      features.drillDown
        ? drill.path.map((step) => ({
            dimensionField: step.dimensionField,
            value: String(step.value),
          }))
        : [],
    [features.drillDown, drill.path],
  );

  const trackedFetchResource = React.useCallback(
    async (request: LiveboardResourceRequest): Promise<ChartDataset> => {
      if (request.signal?.aborted) {
        throw createAbortError();
      }
      onRecordOriginFetch();
      return fetchResource(request);
    },
    [fetchResource, onRecordOriginFetch],
  );

  const resolvePinnedDataset = React.useCallback(
    async (item: PinnedChartItem, signal: AbortSignal): Promise<ChartDataset> => {
      if (signal.aborted) {
        throw createAbortError();
      }
      if (!isResourceKey(item.resourceKey)) {
        throw new Error("Pinned chart cannot be re-resolved without a valid resourceKey.");
      }

      const rawFilters: Record<string, string | undefined> = {};
      if (item.filters) {
        for (const [k, v] of Object.entries(item.filters)) {
          if (v !== null && v !== undefined && String(v) !== "") {
            rawFilters[k] = String(v);
          }
        }
      }

      const isDrilledRegion =
        item.resourceKey === "revenue-by-region" &&
        item.spec.type === "bar" &&
        item.spec.category === "channel" &&
        typeof rawFilters.region === "string";

      const drillPath = isDrilledRegion
        ? [{ dimensionField: "region", value: rawFilters.region! }]
        : [];
      const requestFilters = { ...rawFilters };
      if (isDrilledRegion) {
        delete requestFilters.region;
      }

      const scopeFilters: Record<string, unknown> = { ...(compactFilters(requestFilters) ?? {}) };
      if (drillPath.length > 0) {
        scopeFilters.__drill = drillPath.map((step) => `${step.dimensionField}:${step.value}`);
      }

      const scope: CacheScopeInput = {
        tenantId: activeTenant.id,
        scope: activeTenant.scope,
        resourceKey: item.resourceKey,
        filters: Object.keys(scopeFilters).length > 0 ? scopeFilters : null,
        schemaVersion: "1",
      };
      const request: LiveboardResourceRequest = {
        tenantId: activeTenant.id,
        scope: activeTenant.scope,
        resourceKey: item.resourceKey,
        filters: requestFilters,
        ...(drillPath.length > 0 ? { drillPath } : {}),
        signal,
      };
      const expectedScopeKey = scopeKey;
      const result = await cache.getOrFetch(scope, () => trackedFetchResource(request));
      if (signal.aborted || activeScopeKeyRef.current !== expectedScopeKey) {
        throw createAbortError();
      }
      setTelemetry(cache.getTelemetry());
      return result.dataset;
    },
    [activeTenant.id, activeTenant.scope, cache, scopeKey, trackedFetchResource],
  );

  const buildScopeForResource = React.useCallback(
    (resourceKey: ResourceKey): { scope: CacheScopeInput; request: LiveboardResourceRequest } => {
      const filters =
        resourceKey === "revenue-by-region"
          ? regionCrossFilters
          : resourceKey === "revenue-by-channel"
            ? channelCrossFilters
            : resourceKey === "monthly-revenue"
              ? monthlyCrossFilters
              : allActiveCrossFilters;
      const drillPath = resourceKey === "revenue-by-region" ? drillPathEntries : [];
      const scopeFilters: Record<string, unknown> = { ...(compactFilters(filters) ?? {}) };
      if (drillPath.length > 0) {
        scopeFilters.__drill = drillPath.map((step) => `${step.dimensionField}:${step.value}`);
      }
      const scope: CacheScopeInput = {
        tenantId: activeTenant.id,
        scope: activeTenant.scope,
        resourceKey,
        filters: Object.keys(scopeFilters).length > 0 ? scopeFilters : null,
        schemaVersion: "1",
      };
      const request: LiveboardResourceRequest = {
        tenantId: activeTenant.id,
        scope: activeTenant.scope,
        resourceKey,
        filters,
        ...(drillPath.length > 0 ? { drillPath } : {}),
      };
      return { scope, request };
    },
    [
      activeTenant.id,
      activeTenant.scope,
      allActiveCrossFilters,
      regionCrossFilters,
      channelCrossFilters,
      monthlyCrossFilters,
      drillPathEntries,
    ],
  );

  const regionScopePreview = React.useMemo(
    () => buildScopedCacheKey(buildScopeForResource("revenue-by-region").scope),
    [buildScopeForResource],
  );

  const loadSingleResource = React.useCallback(
    async (
      resourceKey: ResourceKey,
      bypassCache = false,
      isCancelled?: () => boolean,
      signal?: AbortSignal,
    ) => {
      const expectedScopeKey = scopeKey;
      const expectedGen = requestGenRef.current;
      const checkStale = () =>
        Boolean(isCancelled?.()) ||
        Boolean(signal?.aborted) ||
        activeScopeKeyRef.current !== expectedScopeKey ||
        (isCancelled === undefined && requestGenRef.current !== expectedGen);

      if (checkStale()) return;

      const { scope, request } = buildScopeForResource(resourceKey);
      const requestWithSignal: LiveboardResourceRequest = signal ? { ...request, signal } : request;
      setSlots((prev) => ({
        ...prev,
        [resourceKey]: {
          ...prev[resourceKey],
          status: prev[resourceKey].dataset ? "ready" : "loading",
          refreshing: true,
          error: undefined,
        },
      }));
      try {
        const result = await cache.getOrFetch(
          scope,
          () => trackedFetchResource(requestWithSignal),
          {
            bypassCache,
          },
        );
        if (checkStale()) return;
        setSlots((prev) => ({
          ...prev,
          [resourceKey]: {
            dataset: result.dataset,
            cache: result.cache,
            status: "ready",
            refreshing: false,
          },
        }));
        setTelemetry(cache.getTelemetry());
      } catch (err: unknown) {
        if (checkStale()) return;
        setSlots((prev) => ({
          ...prev,
          [resourceKey]: {
            ...prev[resourceKey],
            status: "error",
            refreshing: false,
            error: err instanceof Error ? err.message : "Failed to load chart data.",
          },
        }));
        setTelemetry(cache.getTelemetry());
      }
    },
    [buildScopeForResource, cache, scopeKey, trackedFetchResource],
  );

  const loadAllResources = React.useCallback(
    (bypassCache = false, isCancelled?: () => boolean, signal?: AbortSignal) => {
      const keys: ResourceKey[] = [
        "kpi-revenue",
        "kpi-orders",
        "kpi-aov",
        "revenue-by-region",
        "monthly-revenue",
        "revenue-by-channel",
      ];
      return Promise.all(
        keys.map((key) => loadSingleResource(key, bypassCache, isCancelled, signal)),
      );
    },
    [loadSingleResource],
  );

  React.useEffect(() => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const generation = ++requestGenRef.current;
    const expectedScopeKey = scopeKey;
    const isStale = () =>
      controller.signal.aborted ||
      requestGenRef.current !== generation ||
      activeScopeKeyRef.current !== expectedScopeKey;

    void loadAllResources(false, isStale, controller.signal);
    return () => {
      controller.abort();
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    };
  }, [loadAllResources, scopeKey]);

  const handleReloadFromCache = React.useCallback(async () => {
    setCacheNotice("");
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const generation = ++requestGenRef.current;
    const expectedScopeKey = scopeKey;
    const isStale = () =>
      controller.signal.aborted ||
      requestGenRef.current !== generation ||
      activeScopeKeyRef.current !== expectedScopeKey;
    await loadAllResources(false, isStale, controller.signal);
    if (!isStale()) {
      setCacheNotice("Reloaded all 6 workspace queries through the tenant-scoped cache.");
    }
  }, [loadAllResources, scopeKey]);

  const handleForceRefresh = React.useCallback(async () => {
    setCacheNotice("");
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const generation = ++requestGenRef.current;
    const expectedScopeKey = scopeKey;
    const isStale = () =>
      controller.signal.aborted ||
      requestGenRef.current !== generation ||
      activeScopeKeyRef.current !== expectedScopeKey;
    await loadAllResources(true, isStale, controller.signal);
    if (!isStale()) {
      setCacheNotice("Bypassed cache for all 6 workspace queries (live origin refresh).");
    }
  }, [loadAllResources, scopeKey]);

  const handleCoalesceBurst = React.useCallback(async () => {
    const expectedScopeKey = scopeKey;
    const expectedGen = requestGenRef.current;
    const isStale = () =>
      activeScopeKeyRef.current !== expectedScopeKey || requestGenRef.current !== expectedGen;

    setCoalescingBusy(true);
    setCacheNotice("");
    try {
      const { scope, request } = buildScopeForResource("revenue-by-region");
      await cache.invalidateKey(scope);
      if (isStale()) return;
      const fetchesBefore = originFetchRef.current;
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          cache.getOrFetch(scope, () => trackedFetchResource(request)),
        ),
      );
      if (isStale()) return;
      const originCalls = originFetchRef.current - fetchesBefore;
      const coalescedCount = results.filter((entry) => entry.cache.coalesced).length;
      const latest = results[0];
      if (latest) {
        setSlots((prev) => ({
          ...prev,
          "revenue-by-region": {
            dataset: latest.dataset,
            cache: latest.cache,
            status: "ready",
            refreshing: false,
          },
        }));
      }
      setTelemetry(cache.getTelemetry());
      setCacheNotice(
        `Singleflight burst: 5 concurrent requests ran ${originCalls} origin fetch` +
          ` (${coalescedCount} coalesced).`,
      );
    } finally {
      if (activeScopeKeyRef.current === expectedScopeKey) {
        setCoalescingBusy(false);
      }
    }
  }, [buildScopeForResource, cache, scopeKey, trackedFetchResource]);

  const handleInvalidateTenant = React.useCallback(async () => {
    const expectedScopeKey = scopeKey;
    const tenantId = activeTenant.id;
    const removed = await cache.invalidateTenant(tenantId);
    if (activeScopeKeyRef.current !== expectedScopeKey) return;
    setTelemetry(cache.getTelemetry());
    const noun = removed === 1 ? "entry" : "entries";
    setCacheNotice(`Invalidated ${removed} cached ${noun} for ${tenantId}.`);
  }, [activeTenant.id, cache, scopeKey]);

  const handleExport = React.useCallback(
    (dataset: ChartDataset | undefined, chartTitle: string, format: "csv" | "json" | "md") => {
      if (!dataset) return;
      const slug = sanitizeFileSlug(`${activeTenant.id}-${chartTitle}`);
      if (format === "csv") {
        const csv = exportDatasetCsv(dataset, { formulaSafe: true });
        downloadTextFile(`${slug}.csv`, csv, "text/csv;charset=utf-8");
        setExportNotice(
          `Exported ${dataset.rows.length} rows from ${chartTitle} as formula-safe CSV.`,
        );
      } else if (format === "json") {
        const json = exportDatasetJson(dataset, { pretty: true });
        downloadTextFile(`${slug}.json`, json, "application/json;charset=utf-8");
        setExportNotice(`Exported ${dataset.rows.length} rows from ${chartTitle} as exact JSON.`);
      } else {
        const markdown = exportMarkdownTable(dataset, locale ? { locale } : undefined);
        downloadTextFile(`${slug}.md`, markdown, "text/markdown;charset=utf-8");
        setExportNotice(
          `Exported ${dataset.rows.length} rows from ${chartTitle} as Markdown table.`,
        );
      }
    },
    [activeTenant.id, locale],
  );

  const handleOpenUnderlyingDrawer = React.useCallback(
    async (
      chartTitle: string,
      effectiveFilters: Record<string, string | undefined>,
      selection: MarkSelectionFilter | null,
    ) => {
      drawerAbortControllerRef.current?.abort();
      const controller = new AbortController();
      drawerAbortControllerRef.current = controller;
      const expectedScopeKey = scopeKey;
      const drawerGen = ++drawerRequestGenRef.current;

      const scope: CacheScopeInput = {
        tenantId: activeTenant.id,
        scope: activeTenant.scope,
        resourceKey: "underlying-detail",
        filters: compactFilters(effectiveFilters),
        schemaVersion: "1",
      };
      try {
        const result = await cache.getOrFetch(scope, () =>
          fetchUnderlyingDetail({
            tenantId: activeTenant.id,
            scope: activeTenant.scope,
            filters: effectiveFilters,
            signal: controller.signal,
          }),
        );
        if (
          controller.signal.aborted ||
          activeScopeKeyRef.current !== expectedScopeKey ||
          drawerRequestGenRef.current !== drawerGen
        ) {
          return;
        }
        setTelemetry(cache.getTelemetry());
        setDrawer({
          open: true,
          title: `${chartTitle} — underlying rows`,
          dataset: result.dataset,
          selection,
        });
      } catch {
        // Discard aborted or superseded drawer fetches cleanly.
      }
    },
    [activeTenant.id, activeTenant.scope, cache, fetchUnderlyingDetail, scopeKey],
  );

  // Build validated specs for KPIs and charts.
  const kpiRevenueDataset =
    effectiveSlots["kpi-revenue"].dataset ?? createPlaceholderDataset("kpi-revenue");
  const kpiOrdersDataset =
    effectiveSlots["kpi-orders"].dataset ?? createPlaceholderDataset("kpi-orders");
  const kpiAovDataset = effectiveSlots["kpi-aov"].dataset ?? createPlaceholderDataset("kpi-aov");
  const regionDataset =
    effectiveSlots["revenue-by-region"].dataset ?? createPlaceholderDataset("revenue-by-region");
  const monthlyDataset =
    effectiveSlots["monthly-revenue"].dataset ?? createPlaceholderDataset("monthly-revenue");
  const channelDataset =
    effectiveSlots["revenue-by-channel"].dataset ?? createPlaceholderDataset("revenue-by-channel");

  const activeFilterNote = formatFilterDescription(allActiveCrossFilters);

  const kpiRevenueSpec: KpiSpec = {
    schemaVersion: "1",
    id: "liveboard-kpi-revenue",
    datasetId: kpiRevenueDataset.id,
    title: "Total revenue",
    description: activeFilterNote || "Nov 2025 – Oct 2026",
    type: "kpi",
    value: "revenue",
  };

  const kpiOrdersSpec: KpiSpec = {
    schemaVersion: "1",
    id: "liveboard-kpi-orders",
    datasetId: kpiOrdersDataset.id,
    title: "Total orders",
    description: activeFilterNote || "Nov 2025 – Oct 2026",
    type: "kpi",
    value: "orders",
  };

  const kpiAovSpec: KpiSpec = {
    schemaVersion: "1",
    id: "liveboard-kpi-aov",
    datasetId: kpiAovDataset.id,
    title: "Average order value",
    description: activeFilterNote || "Revenue ÷ orders",
    type: "kpi",
    value: "aov",
  };

  const drilledRegionStep = features.drillDown ? drill.path[0] : undefined;
  const drilledRegionValue = drilledRegionStep ? String(drilledRegionStep.value) : null;
  const regionFilterNote = formatFilterDescription(regionCrossFilters);

  const regionSpec: BarSpec = drilledRegionValue
    ? {
        schemaVersion: "1",
        id: "liveboard-region-drill-channel",
        datasetId: regionDataset.id,
        title: `Channel revenue in ${drilledRegionValue}`,
        description: regionFilterNote || `Drilled from Region · ${drilledRegionValue}`,
        type: "bar",
        category: "channel",
        measures: ["revenue"],
        orientation: "horizontal",
        stacking: "none",
      }
    : {
        schemaVersion: "1",
        id: "liveboard-revenue-by-region",
        datasetId: regionDataset.id,
        title: "Revenue by region",
        description: regionFilterNote || `${activeTenant.currency} total by region`,
        type: "bar",
        category: "region",
        measures: ["revenue"],
        orientation: "horizontal",
        stacking: "none",
      };

  const monthlyFilterNote = formatFilterDescription(monthlyCrossFilters);
  const monthlySpec: LineSpec = {
    schemaVersion: "1",
    id: "liveboard-monthly-revenue",
    datasetId: monthlyDataset.id,
    title: "Monthly revenue trend",
    description: monthlyFilterNote || "Nov 2025 – Oct 2026",
    type: "line",
    x: "month",
    measures: ["revenue"],
  };

  const channelFilterNote = formatFilterDescription(channelCrossFilters);
  const channelSpec: DonutSpec = {
    schemaVersion: "1",
    id: "liveboard-revenue-by-channel",
    datasetId: channelDataset.id,
    title: "Revenue by channel",
    description: channelFilterNote || "Share of total revenue",
    type: "donut",
    category: "channel",
    value: "revenue",
  };

  // Reference line evaluations (only when enabled and real rows exist).
  const effectiveRegionTarget = drilledRegionValue ? Math.round(regionGoal / 3) : regionGoal;

  const regionGoalSpec: ReferenceLineSpec = React.useMemo(
    () => ({
      id: "region-revenue-goal",
      label: drilledRegionValue ? "Channel target" : "Regional goal",
      value: effectiveRegionTarget,
      fieldId: "revenue",
      direction: "above",
    }),
    [drilledRegionValue, effectiveRegionTarget],
  );

  const regionGoalEval = React.useMemo(() => {
    const ds = effectiveSlots["revenue-by-region"].dataset;
    if (!features.referenceLines || !ds || ds.rows.length === 0) return null;
    if (!ds.fields.some((f) => f.id === regionGoalSpec.fieldId)) return null;
    return evaluateReferenceLine(ds, regionGoalSpec, locale ? { locale } : undefined);
  }, [
    features.referenceLines,
    effectiveSlots["revenue-by-region"].dataset,
    regionGoalSpec,
    locale,
  ]);

  const monthlyGoalSpec: ReferenceLineSpec = React.useMemo(
    () => ({
      id: "monthly-revenue-goal",
      label: "Monthly target",
      value: monthlyGoal,
      fieldId: "revenue",
      direction: "above",
    }),
    [monthlyGoal],
  );

  const monthlyGoalEval = React.useMemo(() => {
    const ds = effectiveSlots["monthly-revenue"].dataset;
    if (!features.referenceLines || !ds || ds.rows.length === 0) return null;
    if (!ds.fields.some((f) => f.id === monthlyGoalSpec.fieldId)) return null;
    return evaluateReferenceLine(ds, monthlyGoalSpec, locale ? { locale } : undefined);
  }, [features.referenceLines, effectiveSlots["monthly-revenue"].dataset, monthlyGoalSpec, locale]);

  // Visible category lists for keyboard-accessible filter & drill buttons.
  const regionCategories = React.useMemo(() => {
    const ds = effectiveSlots["revenue-by-region"].dataset;
    if (!ds || drilledRegionValue) return [];
    return ds.rows
      .map((row) => row.region)
      .filter((value): value is string => typeof value === "string" && value.length > 0);
  }, [effectiveSlots["revenue-by-region"].dataset, drilledRegionValue]);

  const channelCategories = React.useMemo(() => {
    const ds = effectiveSlots["revenue-by-channel"].dataset;
    if (!ds) return [];
    return ds.rows
      .map((row) => row.channel)
      .filter((value): value is string => typeof value === "string" && value.length > 0);
  }, [effectiveSlots["revenue-by-channel"].dataset]);

  // Chart selection handlers.
  const handleRegionSelect = React.useCallback(
    (selection: ChartSelection) => {
      if (selection.value === null || selection.value === undefined) return;
      const valueText = String(selection.value);
      if (
        features.drillDown &&
        drill.canDrillFurther &&
        (barClickMode === "drill" || !features.crossFilter)
      ) {
        drill.drillInto(selection.value, valueText);
        return;
      }
      if (features.crossFilter) {
        const fieldId = drilledRegionValue ? "channel" : "region";
        crossFilter.toggleFilter({
          fieldId,
          label: fieldId === "region" ? "Region" : "Channel",
          value: selection.value,
          displayValue: valueText,
          sourceChartId: "revenue-by-region",
        });
      }
    },
    [
      features.drillDown,
      features.crossFilter,
      drill.canDrillFurther,
      drill.drillInto,
      barClickMode,
      drilledRegionValue,
      crossFilter.toggleFilter,
    ],
  );

  const handleChannelSelect = React.useCallback(
    (selection: ChartSelection) => {
      if (!features.crossFilter || selection.value === null || selection.value === undefined) {
        return;
      }
      const valueText = String(selection.value);
      crossFilter.toggleFilter({
        fieldId: "channel",
        label: "Channel",
        value: selection.value,
        displayValue: valueText,
        sourceChartId: "revenue-by-channel",
      });
    },
    [features.crossFilter, crossFilter.toggleFilter],
  );

  // Pinning helpers.
  const regionSourceId = `${activeTenant.id}:${activeTenant.scope}:revenue-by-region${
    drilledRegionValue ? `:drill-${drilledRegionValue}` : ""
  }${buildFilterSuffix(regionCrossFilters)}`;
  const monthlySourceId = `${activeTenant.id}:${activeTenant.scope}:monthly-revenue${buildFilterSuffix(
    monthlyCrossFilters,
  )}`;
  const channelSourceId = `${activeTenant.id}:${activeTenant.scope}:revenue-by-channel${buildFilterSuffix(
    channelCrossFilters,
  )}`;

  const regionPinFilters = React.useMemo(
    () => ({
      ...regionCrossFilters,
      ...(drilledRegionValue ? { region: drilledRegionValue } : {}),
    }),
    [regionCrossFilters, drilledRegionValue],
  );

  const togglePin = React.useCallback(
    (
      sourceId: string,
      resourceKey: ResourceKey,
      spec: ChartSpec,
      dataset: ChartDataset | undefined,
      filters: Record<string, string | undefined>,
      referenceLines?: ReferenceLineSpec[],
    ) => {
      if (!dataset) return;
      const existing = liveboard.items.find((item) => item.sourceId === sourceId);
      if (existing) {
        liveboard.unpinChart(existing.id);
        return;
      }
      const cleanFilters = compactFilters(filters);
      liveboard.pinChart({
        sourceId,
        resourceKey,
        datasetId: dataset.id,
        scopeKey,
        title: spec.title,
        description: spec.description,
        spec,
        dataset,
        size: "half",
        ...(cleanFilters ? { filters: cleanFilters } : {}),
        ...(referenceLines && referenceLines.length > 0 ? { referenceLines } : {}),
      });
    },
    [liveboard, scopeKey],
  );

  const initialBusy = Object.values(effectiveSlots).some(
    (slot) => !slot.dataset && slot.status === "loading",
  );

  return (
    <section
      className={cn("flex flex-col gap-6", className)}
      aria-labelledby={headingId}
      aria-busy={initialBusy ? "true" : undefined}
    >
      {/* Top workspace header & tenant switcher */}
      <div
        className={cn(
          "flex flex-wrap items-start justify-between gap-4 rounded-xl",
          "border bg-card p-4 text-card-foreground",
        )}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-xl font-semibold tracking-tight sm:text-2xl">
              {title}
            </h2>
            <Badge variant="secondary">Sample data</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{activeTenant.description}</p>
        </div>
        <label className="flex min-w-0 flex-col gap-1 text-sm sm:items-end">
          <span className="text-xs font-medium text-muted-foreground">
            Tenant scope (Sample data)
          </span>
          <select
            aria-label="Active tenant"
            data-testid="tenant-select"
            className={cn(
              "h-9 max-w-full rounded-md border border-input bg-background",
              "px-3 text-sm text-foreground",
            )}
            value={activeOptionValue}
            onChange={(event) => handleTenantChange(event.target.value)}
          >
            {tenantOptions.map(({ tenant, scopeTuple, optionValue }) => (
              <option key={scopeTuple} value={optionValue}>
                {tenant.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Feature Toggle Switchboard */}
      {showFeatureSwitchboard ? (
        <Card className="gap-4 py-4">
          <CardHeader className="pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                BI feature switchboard
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => onApplyPreset(ALL_ON_FEATURES)}
                >
                  All BI features
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => onApplyPreset(ALL_OFF_FEATURES)}
                >
                  Minimal dashboard
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <fieldset
              aria-label="BI feature toggles"
              data-testid="bi-feature-switchboard"
              className="m-0 border-0 p-0"
            >
              <legend className="sr-only">BI feature toggles</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {FEATURE_KEYS.map((key) => {
                  const meta = BI_FEATURE_LABELS[key];
                  const checked = features[key];
                  return (
                    <label
                      key={key}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-lg border bg-card",
                        "px-3 py-2 text-left transition-colors",
                        checked ? "border-primary" : "border-border",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) => onToggleFeature(key, event.target.checked)}
                        className="mt-0.5 size-4 shrink-0 accent-primary"
                        data-testid={`feature-toggle-${key}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium leading-tight text-foreground">
                          {meta.label}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                          {meta.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </CardContent>
        </Card>
      ) : null}

      {/* Tenant-Safe SWR Cache Telemetry Bar */}
      {features.cacheStatus ? (
        <Card className="gap-4 py-4" data-testid="cache-telemetry">
          <CardHeader className="pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="size-4" aria-hidden="true" />
                Tenant-safe SWR cache telemetry
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void handleReloadFromCache()}
                >
                  <RefreshCw className="size-3" aria-hidden="true" />
                  Reload (use cache)
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void handleForceRefresh()}
                >
                  Force refresh
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={coalescingBusy}
                  onClick={() => void handleCoalesceBurst()}
                >
                  <Zap className="size-3" aria-hidden="true" />
                  Coalesce 5×
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void handleInvalidateTenant()}
                >
                  Invalidate tenant
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <MetricPill label="Hits" value={String(telemetry.hits)} testId="telemetry-hits" />
              <MetricPill
                label="Misses"
                value={String(telemetry.misses)}
                testId="telemetry-misses"
              />
              <MetricPill
                label="Stale"
                value={String(telemetry.staleHits)}
                testId="telemetry-stale"
              />
              <MetricPill
                label="Coalesced"
                value={String(telemetry.coalesced)}
                testId="telemetry-coalesced"
              />
              <MetricPill
                label="Hit Rate"
                value={`${Math.round(telemetry.hitRate * 100)}%`}
                testId="telemetry-hit-rate"
              />
              <MetricPill
                label="Origin fetches"
                value={String(originFetches)}
                testId="telemetry-origin-fetches"
              />
            </dl>
            <div
              className={cn(
                "flex flex-wrap items-center gap-x-4 gap-y-1",
                "text-xs text-muted-foreground",
              )}
            >
              <span>
                Tenant: <code className="font-mono text-foreground">{activeTenant.id}</code>
              </span>
              <span>
                Scope: <code className="font-mono text-foreground">{activeTenant.scope}</code>
              </span>
              <span className="truncate" title={regionScopePreview.key}>
                Key hash:{" "}
                <code className="font-mono text-foreground">
                  {regionScopePreview.keyHash.slice(0, 12)}
                </code>
              </span>
            </div>
            {cacheNotice ? (
              <p
                role="status"
                data-testid="cache-notice"
                className="rounded-md border bg-muted px-3 py-1.5 text-xs text-foreground"
              >
                {cacheNotice}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <p
          data-testid="cache-status-disabled"
          className={cn(
            "rounded-lg border border-dashed bg-card px-3 py-2",
            "text-xs text-muted-foreground",
          )}
        >
          Cache freshness telemetry is hidden. Re-enable &ldquo;
          {BI_FEATURE_LABELS.cacheStatus.label}&rdquo; above to inspect hit rates and cache
          controls.
        </p>
      )}

      {/* Export confirmation banner */}
      {exportNotice ? (
        <div
          role="status"
          data-testid="export-status"
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 rounded-lg",
            "border bg-card px-3 py-2 text-sm text-foreground",
          )}
        >
          <span>{exportNotice}</span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setExportNotice("")}
            aria-label="Dismiss export status"
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {/* View Tabs */}
      <div
        role="tablist"
        aria-label="Liveboard views"
        className="flex flex-wrap items-center gap-2 border-b pb-3"
      >
        <Button
          type="button"
          role="tab"
          id={exploreTabId}
          aria-selected={activeTab === "explore"}
          aria-controls={explorePanelId}
          variant={activeTab === "explore" ? "default" : "outline"}
          size="sm"
          onClick={() => onTabChange("explore")}
        >
          Explore board
        </Button>
        <Button
          type="button"
          role="tab"
          id={pinnedTabId}
          aria-selected={activeTab === "pinned"}
          aria-controls={pinnedPanelId}
          variant={activeTab === "pinned" ? "default" : "outline"}
          size="sm"
          disabled={!features.pinToBoard}
          onClick={() => onTabChange("pinned")}
        >
          Pinned Liveboard ({pinnedItems.length})
        </Button>
      </div>

      {/* Tab Panel 1: Explore board */}
      {activeTab === "explore" ? (
        <div
          role="tabpanel"
          id={explorePanelId}
          aria-labelledby={exploreTabId}
          className="flex flex-col gap-6"
        >
          {/* Active Cross-Filter Bar */}
          {features.crossFilter && crossFilter.filters.length > 0 ? (
            <div data-testid="active-filter-bar">
              <ActiveFilterBar
                filters={crossFilter.filters}
                onRemove={crossFilter.removeFilter}
                onClearAll={crossFilter.clearFilters}
              />
            </div>
          ) : null}

          {/* KPI Row */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="min-w-0 space-y-1.5" data-testid="kpi-card-revenue">
              <ChartView
                key={`${scopeKey}:kpi-revenue`}
                dataset={kpiRevenueDataset}
                spec={kpiRevenueSpec}
                size="sm"
                status={
                  effectiveSlots["kpi-revenue"].dataset
                    ? "ready"
                    : effectiveSlots["kpi-revenue"].status
                }
                error={
                  effectiveSlots["kpi-revenue"].error
                    ? { message: effectiveSlots["kpi-revenue"].error, retryable: true }
                    : undefined
                }
                onRetry={() => void loadSingleResource("kpi-revenue", true)}
                className="min-w-0"
              />
              {features.cacheStatus && effectiveSlots["kpi-revenue"].cache ? (
                <div className="flex justify-end px-1">
                  <CacheFreshnessBadge
                    metadata={effectiveSlots["kpi-revenue"].cache}
                    refreshing={effectiveSlots["kpi-revenue"].refreshing}
                    onRefresh={() => void loadSingleResource("kpi-revenue", true)}
                  />
                </div>
              ) : null}
            </div>

            <div className="min-w-0 space-y-1.5" data-testid="kpi-card-orders">
              <ChartView
                key={`${scopeKey}:kpi-orders`}
                dataset={kpiOrdersDataset}
                spec={kpiOrdersSpec}
                size="sm"
                status={
                  effectiveSlots["kpi-orders"].dataset
                    ? "ready"
                    : effectiveSlots["kpi-orders"].status
                }
                error={
                  effectiveSlots["kpi-orders"].error
                    ? { message: effectiveSlots["kpi-orders"].error, retryable: true }
                    : undefined
                }
                onRetry={() => void loadSingleResource("kpi-orders", true)}
                className="min-w-0"
              />
              {features.cacheStatus && effectiveSlots["kpi-orders"].cache ? (
                <div className="flex justify-end px-1">
                  <CacheFreshnessBadge
                    metadata={effectiveSlots["kpi-orders"].cache}
                    refreshing={effectiveSlots["kpi-orders"].refreshing}
                    onRefresh={() => void loadSingleResource("kpi-orders", true)}
                  />
                </div>
              ) : null}
            </div>

            <div className="min-w-0 space-y-1.5" data-testid="kpi-card-aov">
              <ChartView
                key={`${scopeKey}:kpi-aov`}
                dataset={kpiAovDataset}
                spec={kpiAovSpec}
                size="sm"
                status={
                  effectiveSlots["kpi-aov"].dataset ? "ready" : effectiveSlots["kpi-aov"].status
                }
                error={
                  effectiveSlots["kpi-aov"].error
                    ? { message: effectiveSlots["kpi-aov"].error, retryable: true }
                    : undefined
                }
                onRetry={() => void loadSingleResource("kpi-aov", true)}
                className="min-w-0"
              />
              {features.cacheStatus && effectiveSlots["kpi-aov"].cache ? (
                <div className="flex justify-end px-1">
                  <CacheFreshnessBadge
                    metadata={effectiveSlots["kpi-aov"].cache}
                    refreshing={effectiveSlots["kpi-aov"].refreshing}
                    onRefresh={() => void loadSingleResource("kpi-aov", true)}
                  />
                </div>
              ) : null}
            </div>
          </div>

          {/* Primary Interactive Chart 1: Revenue by Region (Drill-Down + Cross-Filter + Goal) */}
          <div className="flex min-w-0 flex-col gap-2" data-testid="chart-panel-region">
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-lg",
                "border bg-card px-3 py-2 text-card-foreground",
              )}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {features.drillDown ? (
                  <div data-testid="region-drill-breadcrumb">
                    <DrillBreadcrumb
                      levels={drill.levels}
                      path={drill.path}
                      onJumpTo={drill.jumpTo}
                      onReset={drill.reset}
                      rootLabel="All regions"
                    />
                  </div>
                ) : (
                  <span className="text-xs font-medium text-muted-foreground">
                    Region breakdown
                  </span>
                )}
              </div>

              {features.drillDown && features.crossFilter ? (
                <fieldset
                  aria-label="Bar click behavior"
                  className="m-0 flex flex-wrap items-center gap-1 border-0 p-0"
                >
                  <legend className="sr-only">Bar click behavior</legend>
                  <Button
                    type="button"
                    size="xs"
                    variant={barClickMode === "cross-filter" ? "secondary" : "ghost"}
                    aria-pressed={barClickMode === "cross-filter"}
                    onClick={() => setBarClickMode("cross-filter")}
                  >
                    Click to filter
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={barClickMode === "drill" ? "secondary" : "ghost"}
                    aria-pressed={barClickMode === "drill"}
                    onClick={() => setBarClickMode("drill")}
                  >
                    Click to drill
                  </Button>
                </fieldset>
              ) : null}
            </div>

            {/* Accessible interactive controls for Cross-Filter & Drill-Down */}
            {(features.crossFilter || features.drillDown) && regionCategories.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 px-1">
                {features.drillDown ? (
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    data-testid="region-drill-actions"
                  >
                    <span className="text-xs font-medium text-muted-foreground">Drill:</span>
                    {regionCategories.map((region) => (
                      <Button
                        key={`drill-${region}`}
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => drill.drillInto(region, region)}
                      >
                        Drill into {region}
                      </Button>
                    ))}
                  </div>
                ) : null}

                {features.crossFilter ? (
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    data-testid="region-filter-actions"
                  >
                    <span className="text-xs font-medium text-muted-foreground">Cross-filter:</span>
                    {regionCategories.map((region) => {
                      const selected = crossFilter.isSelected("region", region);
                      return (
                        <Button
                          key={`filter-${region}`}
                          type="button"
                          size="xs"
                          variant={selected ? "default" : "outline"}
                          aria-pressed={selected}
                          onClick={() =>
                            crossFilter.toggleFilter({
                              fieldId: "region",
                              label: "Region",
                              value: region,
                              displayValue: region,
                              sourceChartId: "revenue-by-region",
                            })
                          }
                        >
                          Filter {region}
                        </Button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Reference Line Goal Banner */}
            {features.referenceLines && regionGoalEval ? (
              <div
                data-testid="region-reference-line"
                className={cn(
                  "flex flex-wrap items-center justify-between gap-2 rounded-lg",
                  "border bg-card px-3 py-2 text-xs text-foreground",
                )}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge variant="secondary">{regionGoalSpec.label}</Badge>
                  <span className="font-medium">{regionGoalEval.summary}</span>
                </div>
                {!drilledRegionValue ? (
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span>Target ({activeTenant.currency})</span>
                    <input
                      type="number"
                      min={0}
                      step={50_000}
                      value={regionGoal}
                      onChange={(event) => {
                        const parsed = Number(event.target.value);
                        if (Number.isFinite(parsed) && parsed >= 0) {
                          setRegionGoal(parsed);
                        }
                      }}
                      className={cn(
                        "h-7 w-28 rounded-md border border-input bg-background px-2",
                        "font-mono text-xs text-foreground tabular-nums",
                      )}
                      aria-label="Regional revenue target"
                    />
                  </label>
                ) : null}
              </div>
            ) : null}

            <ChartView
              key={`${scopeKey}:revenue-by-region`}
              dataset={regionDataset}
              spec={regionSpec}
              status={
                effectiveSlots["revenue-by-region"].dataset
                  ? "ready"
                  : effectiveSlots["revenue-by-region"].status
              }
              error={
                effectiveSlots["revenue-by-region"].error
                  ? { message: effectiveSlots["revenue-by-region"].error, retryable: true }
                  : undefined
              }
              onRetry={() => void loadSingleResource("revenue-by-region", true)}
              onSelect={features.crossFilter || features.drillDown ? handleRegionSelect : undefined}
              className="min-w-0"
            />

            <ChartUtilityBar
              chartTitle={regionSpec.title}
              cacheMeta={
                features.cacheStatus ? effectiveSlots["revenue-by-region"].cache : undefined
              }
              refreshing={effectiveSlots["revenue-by-region"].refreshing}
              onRefresh={() => void loadSingleResource("revenue-by-region", true)}
              pinAction={
                features.pinToBoard ? (
                  <PinButton
                    pinned={mounted && liveboard.isPinned(regionSourceId)}
                    onToggle={() =>
                      togglePin(
                        regionSourceId,
                        "revenue-by-region",
                        regionSpec,
                        effectiveSlots["revenue-by-region"].dataset,
                        regionPinFilters,
                        features.referenceLines ? [regionGoalSpec] : undefined,
                      )
                    }
                  />
                ) : null
              }
              showInspect={features.underlyingData}
              onInspect={() => {
                const selection: MarkSelectionFilter | null = drilledRegionValue
                  ? {
                      fieldId: "region",
                      value: drilledRegionValue,
                      ...(regionCrossFilters.channel
                        ? { seriesFieldId: "channel", seriesValue: regionCrossFilters.channel }
                        : {}),
                    }
                  : regionCrossFilters.channel
                    ? { fieldId: "channel", value: regionCrossFilters.channel }
                    : null;
                void handleOpenUnderlyingDrawer(regionSpec.title, regionPinFilters, selection);
              }}
              showExport={features.exportData}
              onExport={(format) =>
                handleExport(effectiveSlots["revenue-by-region"].dataset, regionSpec.title, format)
              }
            />
          </div>

          {/* Sibling Charts 2 & 3: Monthly Revenue Trend & Revenue by Channel */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Monthly Revenue Trend */}
            <div className="flex min-w-0 flex-col gap-2" data-testid="chart-panel-monthly">
              {features.referenceLines && monthlyGoalEval ? (
                <div
                  data-testid="monthly-reference-line"
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-2 rounded-lg",
                    "border bg-card px-3 py-2 text-xs text-foreground",
                  )}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge variant="secondary">{monthlyGoalSpec.label}</Badge>
                    <span className="font-medium">{monthlyGoalEval.summary}</span>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span>Target ({activeTenant.currency})</span>
                    <input
                      type="number"
                      min={0}
                      step={25_000}
                      value={monthlyGoal}
                      onChange={(event) => {
                        const parsed = Number(event.target.value);
                        if (Number.isFinite(parsed) && parsed >= 0) {
                          setMonthlyGoal(parsed);
                        }
                      }}
                      className={cn(
                        "h-7 w-24 rounded-md border border-input bg-background px-2",
                        "font-mono text-xs text-foreground tabular-nums",
                      )}
                      aria-label="Monthly revenue target"
                    />
                  </label>
                </div>
              ) : null}

              <ChartView
                key={`${scopeKey}:monthly-revenue`}
                dataset={monthlyDataset}
                spec={monthlySpec}
                status={
                  effectiveSlots["monthly-revenue"].dataset
                    ? "ready"
                    : effectiveSlots["monthly-revenue"].status
                }
                error={
                  effectiveSlots["monthly-revenue"].error
                    ? { message: effectiveSlots["monthly-revenue"].error, retryable: true }
                    : undefined
                }
                onRetry={() => void loadSingleResource("monthly-revenue", true)}
                className="min-w-0"
              />

              <ChartUtilityBar
                chartTitle={monthlySpec.title}
                cacheMeta={
                  features.cacheStatus ? effectiveSlots["monthly-revenue"].cache : undefined
                }
                refreshing={effectiveSlots["monthly-revenue"].refreshing}
                onRefresh={() => void loadSingleResource("monthly-revenue", true)}
                pinAction={
                  features.pinToBoard ? (
                    <PinButton
                      pinned={mounted && liveboard.isPinned(monthlySourceId)}
                      onToggle={() =>
                        togglePin(
                          monthlySourceId,
                          "monthly-revenue",
                          monthlySpec,
                          effectiveSlots["monthly-revenue"].dataset,
                          monthlyCrossFilters,
                          features.referenceLines ? [monthlyGoalSpec] : undefined,
                        )
                      }
                    />
                  ) : null
                }
                showInspect={features.underlyingData}
                onInspect={() => {
                  const selection: MarkSelectionFilter | null = monthlyCrossFilters.region
                    ? {
                        fieldId: "region",
                        value: monthlyCrossFilters.region,
                        ...(monthlyCrossFilters.channel
                          ? { seriesFieldId: "channel", seriesValue: monthlyCrossFilters.channel }
                          : {}),
                      }
                    : monthlyCrossFilters.channel
                      ? { fieldId: "channel", value: monthlyCrossFilters.channel }
                      : null;
                  void handleOpenUnderlyingDrawer(
                    monthlySpec.title,
                    monthlyCrossFilters,
                    selection,
                  );
                }}
                showExport={features.exportData}
                onExport={(format) =>
                  handleExport(effectiveSlots["monthly-revenue"].dataset, monthlySpec.title, format)
                }
              />
            </div>

            {/* Revenue by Channel */}
            <div className="flex min-w-0 flex-col gap-2" data-testid="chart-panel-channel">
              {features.crossFilter && channelCategories.length > 0 ? (
                <div
                  className={cn(
                    "flex flex-wrap items-center gap-1.5 rounded-lg",
                    "border bg-card px-3 py-2",
                  )}
                  data-testid="channel-filter-actions"
                >
                  <span className="text-xs font-medium text-muted-foreground">
                    Cross-filter channel:
                  </span>
                  {channelCategories.map((channel) => {
                    const selected = crossFilter.isSelected("channel", channel);
                    return (
                      <Button
                        key={`filter-channel-${channel}`}
                        type="button"
                        size="xs"
                        variant={selected ? "default" : "outline"}
                        aria-pressed={selected}
                        onClick={() =>
                          crossFilter.toggleFilter({
                            fieldId: "channel",
                            label: "Channel",
                            value: channel,
                            displayValue: channel,
                            sourceChartId: "revenue-by-channel",
                          })
                        }
                      >
                        Filter {channel}
                      </Button>
                    );
                  })}
                </div>
              ) : null}

              <ChartView
                key={`${scopeKey}:revenue-by-channel`}
                dataset={channelDataset}
                spec={channelSpec}
                status={
                  effectiveSlots["revenue-by-channel"].dataset
                    ? "ready"
                    : effectiveSlots["revenue-by-channel"].status
                }
                error={
                  effectiveSlots["revenue-by-channel"].error
                    ? { message: effectiveSlots["revenue-by-channel"].error, retryable: true }
                    : undefined
                }
                onRetry={() => void loadSingleResource("revenue-by-channel", true)}
                onSelect={features.crossFilter ? handleChannelSelect : undefined}
                className="min-w-0"
              />

              <ChartUtilityBar
                chartTitle={channelSpec.title}
                cacheMeta={
                  features.cacheStatus ? effectiveSlots["revenue-by-channel"].cache : undefined
                }
                refreshing={effectiveSlots["revenue-by-channel"].refreshing}
                onRefresh={() => void loadSingleResource("revenue-by-channel", true)}
                pinAction={
                  features.pinToBoard ? (
                    <PinButton
                      pinned={mounted && liveboard.isPinned(channelSourceId)}
                      onToggle={() =>
                        togglePin(
                          channelSourceId,
                          "revenue-by-channel",
                          channelSpec,
                          effectiveSlots["revenue-by-channel"].dataset,
                          channelCrossFilters,
                        )
                      }
                    />
                  ) : null
                }
                showInspect={features.underlyingData}
                onInspect={() => {
                  const selection: MarkSelectionFilter | null = channelCrossFilters.region
                    ? { fieldId: "region", value: channelCrossFilters.region }
                    : null;
                  void handleOpenUnderlyingDrawer(
                    channelSpec.title,
                    channelCrossFilters,
                    selection,
                  );
                }}
                showExport={features.exportData}
                onExport={(format) =>
                  handleExport(
                    effectiveSlots["revenue-by-channel"].dataset,
                    channelSpec.title,
                    format,
                  )
                }
              />
            </div>
          </div>
        </div>
      ) : (
        /* Tab Panel 2: Pinned Liveboard */
        <div
          role="tabpanel"
          id={pinnedPanelId}
          aria-labelledby={pinnedTabId}
          data-testid="pinned-liveboard-panel"
          className="flex flex-col gap-4"
        >
          {pinnedItems.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-3 py-8">
                <h3 className="text-base font-semibold text-foreground">
                  Your pinned Liveboard is empty
                </h3>
                <p className="max-w-xl text-sm text-muted-foreground">
                  Pin any visual from the Explore board to assemble a persistent, native Liveboard
                  with custom titles, sizes, and ordering.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    onClick={() => onTabChange("explore")}
                  >
                    Back to Explore board
                  </Button>
                  {effectiveSlots["revenue-by-region"].dataset ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        togglePin(
                          regionSourceId,
                          "revenue-by-region",
                          regionSpec,
                          effectiveSlots["revenue-by-region"].dataset,
                          regionPinFilters,
                          features.referenceLines ? [regionGoalSpec] : undefined,
                        )
                      }
                    >
                      Pin starter chart
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  {pinnedItems.length} pinned {pinnedItems.length === 1 ? "visual" : "visuals"} ·
                  saved locally for {activeTenant.id}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => liveboard.clearBoard()}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  Clear board
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {pinnedItems.map((item, index) => (
                  <PinnedLiveboardTile
                    key={`${scopeKey}:${item.id}`}
                    item={item}
                    index={index}
                    total={pinnedItems.length}
                    onResolveDataset={resolvePinnedDataset}
                    onRename={(nextTitle) => liveboard.renameChart(item.id, nextTitle)}
                    onResize={(nextSize) => liveboard.resizeChart(item.id, nextSize)}
                    onMoveEarlier={() => liveboard.reorderChart(index, index - 1)}
                    onMoveLater={() => liveboard.reorderChart(index, index + 1)}
                    onUnpin={() => liveboard.unpinChart(item.id)}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Underlying Data Drawer */}
      {features.underlyingData && effectiveDrawer.dataset ? (
        <UnderlyingDataDrawer
          open={effectiveDrawer.open}
          onClose={() => setDrawer((prev) => ({ ...prev, open: false }))}
          dataset={effectiveDrawer.dataset}
          selection={effectiveDrawer.selection}
          title={effectiveDrawer.title}
          locale={locale}
          pageSize={12}
          enableExport={features.exportData}
          onExport={(format, _content, filename) => {
            setExportNotice(`Exported underlying rows (${filename}, ${format.toUpperCase()}).`);
          }}
        />
      ) : null}
    </section>
  );
}

function MetricPill({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-lg border bg-background px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        data-testid={testId}
        className="mt-0.5 font-mono text-base font-semibold text-foreground tabular-nums"
      >
        {value}
      </dd>
    </div>
  );
}

interface ChartUtilityBarProps {
  chartTitle: string;
  cacheMeta?: CacheMetadata;
  refreshing: boolean;
  onRefresh: () => void;
  pinAction?: React.ReactNode;
  showInspect: boolean;
  onInspect: () => void;
  showExport: boolean;
  onExport: (format: "csv" | "json" | "md") => void;
}

function ChartUtilityBar({
  chartTitle,
  cacheMeta,
  refreshing,
  onRefresh,
  pinAction,
  showInspect,
  onInspect,
  showExport,
  onExport,
}: ChartUtilityBarProps) {
  if (!cacheMeta && !pinAction && !showInspect && !showExport) return null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2",
        "rounded-lg border bg-card px-3 py-2 text-xs",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        {cacheMeta ? (
          <CacheFreshnessBadge metadata={cacheMeta} refreshing={refreshing} onRefresh={onRefresh} />
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {pinAction}

        {showInspect ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={onInspect}
            aria-label={`Inspect rows for ${chartTitle}`}
          >
            <Table2 className="size-3" aria-hidden="true" />
            Inspect rows
          </Button>
        ) : null}

        {showExport ? (
          <div className="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => onExport("csv")}
              aria-label={`Export CSV for ${chartTitle}`}
            >
              <Download className="size-3" aria-hidden="true" />
              Export CSV
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => onExport("json")}
              aria-label={`JSON export for ${chartTitle}`}
            >
              JSON
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => onExport("md")}
              aria-label={`MD export for ${chartTitle}`}
            >
              MD
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

interface PinnedLiveboardTileProps {
  item: PinnedChartItem;
  index: number;
  total: number;
  onResolveDataset: (item: PinnedChartItem, signal: AbortSignal) => Promise<ChartDataset>;
  onRename: (nextTitle: string) => void;
  onResize: (nextSize: "half" | "full") => void;
  onMoveEarlier: () => void;
  onMoveLater: () => void;
  onUnpin: () => void;
}

function PinnedLiveboardTile({
  item,
  index,
  total,
  onResolveDataset,
  onRename,
  onResize,
  onMoveEarlier,
  onMoveLater,
  onUnpin,
}: PinnedLiveboardTileProps) {
  const [editing, setEditing] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState(item.title);
  const [resolved, setResolved] = React.useState<{
    dataset: ChartDataset | null;
    error?: string;
    loading: boolean;
  }>(() => ({
    dataset: item.dataset ?? null,
    loading: item.dataset === undefined,
  }));

  React.useEffect(() => {
    setDraftTitle(item.title);
  }, [item.title]);

  React.useEffect(() => {
    if (item.dataset !== undefined) {
      setResolved({ dataset: item.dataset, loading: false });
      return;
    }
    const controller = new AbortController();
    setResolved({ dataset: null, loading: true });
    void onResolveDataset(item, controller.signal)
      .then((dataset) => {
        if (!controller.signal.aborted) {
          setResolved({ dataset, loading: false });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setResolved({
            dataset: null,
            loading: false,
            error: err instanceof Error ? err.message : "Failed to load pinned chart data.",
          });
        }
      });
    return () => {
      controller.abort();
    };
  }, [item, onResolveDataset]);

  const activeDataset = item.dataset ?? resolved.dataset;
  const safeTitle = item.title.trim() || item.spec.title;
  const renderedSpec = React.useMemo(
    () =>
      ({
        ...item.spec,
        title: safeTitle,
        datasetId: activeDataset?.id ?? item.spec.datasetId,
      }) as ChartSpec,
    [item.spec, safeTitle, activeDataset?.id],
  );

  const handleSaveRename = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = draftTitle.trim();
    if (trimmed.length > 0) {
      onRename(trimmed);
    }
    setEditing(false);
  };

  return (
    <div
      data-testid={`pinned-item-${item.id}`}
      data-size={item.size}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-3 text-card-foreground",
        item.size === "full" ? "md:col-span-2" : "md:col-span-1",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {editing ? (
          <form onSubmit={handleSaveRename} className="flex min-w-0 flex-1 items-center gap-1.5">
            <input
              type="text"
              value={draftTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              aria-label="Pinned chart title"
              className={cn(
                "h-8 min-w-0 flex-1 rounded-md border border-input",
                "bg-background px-2 text-sm text-foreground",
              )}
            />
            <Button type="submit" size="xs" variant="default">
              <Check className="size-3" aria-hidden="true" />
              Save
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => {
                setDraftTitle(item.title);
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          </form>
        ) : (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">{safeTitle}</span>
            {item.filters
              ? Object.entries(item.filters).map(([field, value]) => (
                  <Badge key={field} variant="outline">
                    {field}: {String(value)}
                  </Badge>
                ))
              : null}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1">
          {!editing ? (
            <Button type="button" size="xs" variant="outline" onClick={() => setEditing(true)}>
              <Pencil className="size-3" aria-hidden="true" />
              Rename
            </Button>
          ) : null}
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => onResize(item.size === "full" ? "half" : "full")}
          >
            {item.size === "full" ? (
              <>
                <Minimize2 className="size-3" aria-hidden="true" />
                Half width
              </>
            ) : (
              <>
                <Maximize2 className="size-3" aria-hidden="true" />
                Full width
              </>
            )}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={index === 0}
            onClick={onMoveEarlier}
            aria-label={`Move ${safeTitle} earlier`}
          >
            <ArrowUp className="size-3" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={index === total - 1}
            onClick={onMoveLater}
            aria-label={`Move ${safeTitle} later`}
          >
            <ArrowDown className="size-3" aria-hidden="true" />
          </Button>
          <Button type="button" size="xs" variant="outline" onClick={onUnpin}>
            <X className="size-3" aria-hidden="true" />
            Unpin
          </Button>
        </div>
      </div>

      <ChartView
        dataset={activeDataset ?? createPlaceholderDataset(item.resourceKey ?? item.id)}
        spec={renderedSpec}
        status={activeDataset ? "ready" : resolved.loading ? "loading" : "error"}
        error={resolved.error ? { message: resolved.error, retryable: false } : undefined}
        className="min-w-0"
      />
    </div>
  );
}
