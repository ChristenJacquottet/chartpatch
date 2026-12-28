"use client";

import {
  type BiFeatureFlags,
  BiFeaturesProvider,
  buildPatchboardScopeKey,
  ChartContextMenu,
  type ChartContextMenuItem,
  CrossFilterProvider,
  type CrossFilterSelection,
  DEFAULT_BI_FEATURES,
  type DrillLevel,
  downloadTextFile,
  evaluateReferenceLine,
  exportDatasetCsv,
  exportDatasetJson,
  exportMarkdownTable,
  filterUnderlyingRows,
  formatCacheAge,
  type PartialBiFeatureFlags,
  type PatchboardItem,
  type UsePatchboardReturn,
  useBiFeatures,
  useCrossFilter,
  useDrillDown,
  usePatchboard,
} from "@chartpatch/bi-kit";
import {
  buildScopedCacheKey,
  type CacheScopeInput,
  createDatasetCache,
  createMemoryLruStore,
  type DatasetCache,
} from "@chartpatch/cache";
import {
  type ChartDataset,
  type ChartSpec,
  type Field,
  formatInstant,
  formatValue,
  type Scalar,
  toSafeTitle,
} from "@chartpatch/core";
import {
  buildChartModel,
  buildMarkContextMenuEvent,
  type ChartMarkContextMenuEvent,
  type ChartReferenceLine,
  type ChartSelection,
  type MarkVisualState,
} from "@chartpatch/react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Copy,
  CornerDownRight,
  Database,
  Download,
  Ellipsis,
  Info,
  LayoutGrid,
  Maximize2,
  MessageCircleQuestionMark,
  MoveHorizontal,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Rows3,
  SlidersHorizontal,
  Table2,
  Target,
  X,
} from "lucide-react";
import * as React from "react";
import { ChartErrorState, ChartSkeleton } from "@/components/chartpatch/chart-card/chart-states";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/* -------------------------------------------------------------------------------------------- */
/* Public types                                                                                 */
/* -------------------------------------------------------------------------------------------- */

export interface PatchboardGoal {
  readonly value: number;
  readonly label: string;
}

export interface PatchboardTenant {
  readonly id: string;
  readonly label: string;
  /** The authorization scope inside the tenant. Filters, drills, and pins never cross it. */
  readonly scope: string;
  /** Starting goals by tile ID. Each one belongs to the tile's unfiltered view. */
  readonly goals?: Readonly<Record<string, PatchboardGoal>>;
}

/** A field people may drill and filter by. Your server must check the ID against its own list. */
export interface PatchboardDimension {
  readonly id: string;
  readonly label: string;
  /** Names the undivided whole in the breadcrumb, for example "All regions". */
  readonly allLabel: string;
  /** Ordered in time: drawn as a line and compared with the point before it. */
  readonly temporal?: boolean;
}

export interface PatchboardKpi {
  readonly id: string;
  readonly resourceKey: string;
  readonly title: string;
  readonly measure: string;
  /** The measure in running text, for example "orders". */
  readonly noun: string;
}

export interface PatchboardTile {
  readonly id: string;
  readonly resourceKey: string;
  readonly title: string;
  readonly measure: string;
  /** The measure in running text, for example "revenue". */
  readonly noun: string;
  readonly dimension: string;
  readonly chart: "bar" | "line" | "donut";
  readonly size?: "half" | "full";
}

export interface PatchboardDetailRequest {
  tenantId: string;
  scope: string;
  filters: Record<string, string>;
  excludeFilters: Record<string, readonly string[]>;
  signal: AbortSignal;
}

export interface PatchboardResourceRequest extends PatchboardDetailRequest {
  resourceKey: string;
  /** Group by this field. Absent for a single total. */
  groupBy?: string;
  drillPath: readonly { dimensionField: string; value: string }[];
}

/** What a chosen mark hands to your own panel. Nothing in here has left the browser. */
export interface PatchboardMark {
  readonly tileId: string;
  readonly tileTitle: string;
  readonly fieldId: string;
  readonly fieldLabel: string;
  readonly value: Scalar;
  readonly label: string;
  readonly formattedValue?: string;
  /** Present only when the measure adds up and the result is complete. */
  readonly share?: string;
  readonly change?: string;
  /** Column labels, the only part of the result a question needs. */
  readonly columns: readonly string[];
  /** The aggregated result already on screen, for local analysis. */
  readonly dataset: ChartDataset;
  readonly spec: ChartSpec;
}

export interface PatchboardProps {
  tenants: readonly PatchboardTenant[];
  dimensions: readonly PatchboardDimension[];
  kpis: readonly PatchboardKpi[];
  tiles: readonly PatchboardTile[];
  fetchResource: (request: PatchboardResourceRequest) => Promise<ChartDataset>;
  fetchUnderlyingDetail: (request: PatchboardDetailRequest) => Promise<ChartDataset>;
  /** Share one cache between boards. Every key carries the tenant and scope. */
  cache?: DatasetCache<ChartDataset>;
  /** Turn capabilities off here. A disabled one is removed, not grayed out. */
  features?: PartialBiFeatureFlags;
  /** Show the Customize drawer and the developer half of the cache popover. */
  devtools?: boolean;
  storageKey?: string;
  /** "rail" pushes the tiles aside on wide screens; "sheet" slides over them. */
  inspector?: "rail" | "sheet";
  /** Point new visitors at the right-click menu once. Turn off for visual tests. */
  showHint?: boolean;
  /** Starts the menu item that hands a mark to you, for example "Ask about". */
  askLabel?: string;
  /** Called when someone picks that item. The board itself never sends anything. */
  onAskMark?: (mark: PatchboardMark) => void;
  /** Rendered in the inspector for that mark. */
  renderAsk?: (mark: PatchboardMark) => React.ReactNode;
  locale?: string;
  className?: string;
}

/* -------------------------------------------------------------------------------------------- */
/* Shared styles                                                                                */
/* -------------------------------------------------------------------------------------------- */

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
const ICON_BUTTON = cn(
  "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground aria-pressed:text-foreground max-md:size-11 pointer-coarse:size-11",
  FOCUS_RING,
);
const BAR_BUTTON = cn(
  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap transition-colors hover:bg-accent hover:text-accent-foreground max-md:h-11 pointer-coarse:h-11",
  FOCUS_RING,
);
const FIELD = cn(
  "h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground max-md:h-11 max-md:text-base pointer-coarse:h-11",
  FOCUS_RING,
);
const TOUCHABLE = "max-md:h-11 pointer-coarse:h-11";
const TILE = "rounded-xl border bg-card text-card-foreground";
const PLOT_HEIGHT = { half: 280, full: 260 } as const;
const TOAST_MS = 4000;

const FEATURES: readonly { key: keyof BiFeatureFlags; label: string; hint: string }[] = [
  { key: "drillDown", label: "Drill-down", hint: "Break a mark down by another field" },
  { key: "pinToBoard", label: "Pin to board", hint: "Save views without their rows" },
  { key: "crossFilter", label: "Cross-filter", hint: "Click a mark to filter the board" },
  { key: "underlyingData", label: "Underlying data", hint: "Read the rows behind a mark" },
  { key: "exportData", label: "Export data", hint: "CSV, JSON, and Markdown" },
  { key: "referenceLines", label: "Reference lines", hint: "Draw goals on the chart" },
  { key: "cacheStatus", label: "Cache status", hint: "Show how fresh the data is" },
];

function allFeatures(on: boolean): BiFeatureFlags {
  return {
    drillDown: on,
    pinToBoard: on,
    crossFilter: on,
    underlyingData: on,
    exportData: on,
    referenceLines: on,
    cacheStatus: on,
  };
}

/* -------------------------------------------------------------------------------------------- */
/* Queries                                                                                      */
/* -------------------------------------------------------------------------------------------- */

type Drill = readonly (readonly [field: string, value: string])[];

/** Everything that decides which rows a chart shows. It is also the whole cache key. */
interface BoardQuery {
  resourceKey: string;
  include: Record<string, string>;
  exclude: Record<string, string[]>;
  groupBy: string | null;
  drill: Drill;
}

function toScope(tenant: PatchboardTenant, query: BoardQuery): CacheScopeInput {
  const { resourceKey, include, exclude, groupBy, drill } = query;
  return {
    tenantId: tenant.id,
    scope: tenant.scope,
    resourceKey,
    filters: { include, exclude, groupBy, drill },
    schemaVersion: "1",
  };
}

/** Split board filters into the values to keep and to leave out, skipping fields a chart owns. */
function splitFilters(
  filters: readonly CrossFilterSelection[],
  skip: ReadonlySet<string> = new Set(),
): Pick<BoardQuery, "include" | "exclude"> {
  const include: Record<string, string> = {};
  const exclude: Record<string, string[]> = {};
  for (const filter of filters) {
    if (skip.has(filter.fieldId) || filter.value === null) continue;
    if (filter.operator === "exclude") {
      exclude[filter.fieldId] = [...(exclude[filter.fieldId] ?? []), String(filter.value)].sort();
    } else {
      include[filter.fieldId] = String(filter.value);
    }
  }
  return { include, exclude };
}

function filterText(filter: CrossFilterSelection): string {
  const value = filter.displayValue ?? String(filter.value);
  return `${filter.label}: ${filter.operator === "exclude" ? "not " : ""}${value}`;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

function fileSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "export"
  );
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/**
 * Two charts that need the same result share one request. If the chart that started it goes away,
 * the shared request is cancelled for both, so the one still waiting asks again.
 */
async function readThroughCache(
  cache: DatasetCache<ChartDataset>,
  scope: CacheScopeInput,
  fetcher: () => Promise<ChartDataset>,
  signal: AbortSignal,
  bypassCache = false,
) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await cache.getOrFetch(scope, fetcher, { bypassCache });
    } catch (error) {
      if (signal.aborted || !isAbort(error) || attempt >= 3) throw error;
    }
  }
}

interface LoadedReport {
  cachedAt: number;
  fromSource: boolean;
  dataset: Pick<ChartDataset, "source" | "completeness">;
}

interface Loader {
  load: (bypassCache: boolean) => Promise<void>;
  abort: () => void;
  peek: () => { scope: CacheScopeInput; fetcher: (signal: AbortSignal) => Promise<ChartDataset> };
}

/** What is on screen and how to load it again. The cache popover reads it; the charts write it. */
function createBoardStore() {
  const listeners = new Set<() => void>();
  const reports = new Map<string, LoadedReport>();
  const loaders = new Map<string, Loader>();
  let version = 0;
  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  return {
    reports,
    loaders,
    changed,
    getVersion: () => version,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    report(id: string, report: LoadedReport) {
      reports.set(id, report);
      changed();
    },
    register(id: string, loader: Loader) {
      loaders.set(id, loader);
      return () => {
        loaders.delete(id);
        reports.delete(id);
        changed();
      };
    },
  };
}

type BoardStore = ReturnType<typeof createBoardStore>;

function useStoreVersion(store: BoardStore): number {
  return React.useSyncExternalStore(store.subscribe, store.getVersion, () => 0);
}

function useLatest<T>(value: T) {
  const ref = React.useRef(value);
  ref.current = value;
  return ref;
}

interface QueryResult {
  dataset: ChartDataset | null;
  /** The scope `dataset` answers, which trails the requested one while a request is running. */
  loadedScope: CacheScopeInput | null;
  isCurrent: boolean;
  busy: boolean;
  failed: boolean;
  reload: () => void;
}

/**
 * Load one scoped result. Changing the scope or unmounting aborts the request in flight, and a
 * late answer is dropped, so a result can only ever appear under the scope that asked for it.
 */
function useScopedQuery(
  id: string,
  scope: CacheScopeInput,
  fetcher: (signal: AbortSignal) => Promise<ChartDataset>,
  tracked = true,
): QueryResult {
  const { cache, store } = useBoard();
  const key = JSON.stringify(scope);
  const latest = useLatest({ scope, fetcher });
  const controllerRef = React.useRef<AbortController | null>(null);
  const [state, setState] = React.useState<{
    key: string | null;
    scope: CacheScopeInput | null;
    dataset: ChartDataset | null;
    busy: boolean;
    failedKey: string | null;
  }>({ key: null, scope: null, dataset: null, busy: true, failedKey: null });

  const load = React.useCallback(
    async (bypassCache: boolean) => {
      const { scope: target, fetcher: run } = latest.current;
      const targetKey = JSON.stringify(target);
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setState((prev) => ({ ...prev, busy: true, failedKey: null }));
      try {
        const result = await readThroughCache(
          cache,
          target,
          () => run(controller.signal),
          controller.signal,
          bypassCache,
        );
        if (controller.signal.aborted) return;
        setState({
          key: targetKey,
          scope: target,
          dataset: result.dataset,
          busy: false,
          failedKey: null,
        });
        if (tracked) {
          store.report(id, {
            cachedAt: result.cache.cachedAt,
            fromSource: result.cache.status === "miss" || result.cache.status === "bypass",
            dataset: result.dataset,
          });
        }
      } catch {
        if (controller.signal.aborted) return;
        setState((prev) => ({ ...prev, busy: false, failedKey: targetKey }));
        store.changed();
      }
    },
    [cache, id, latest, store, tracked],
  );

  React.useEffect(() => {
    // `key` stands for everything in the scope: a new one means a new request.
    void key;
    void load(false);
    return () => controllerRef.current?.abort();
  }, [key, load]);

  React.useEffect(() => {
    if (!tracked) return;
    return store.register(id, {
      load,
      abort: () => controllerRef.current?.abort(),
      peek: () => latest.current,
    });
  }, [id, latest, load, store, tracked]);

  return {
    dataset: state.dataset,
    loadedScope: state.scope,
    isCurrent: state.key === key,
    busy: state.busy || (state.key !== key && state.failedKey !== key),
    failed: state.failedKey === key,
    reload: () => void load(false),
  };
}

/* -------------------------------------------------------------------------------------------- */
/* Board context                                                                                */
/* -------------------------------------------------------------------------------------------- */

interface MenuState {
  anchor: { x: number; y: number };
  label: string;
  header?: { title: string; subtitle?: string };
  items: ChartContextMenuItem[];
  trigger: HTMLElement | null;
}

type DetailScope = Pick<BoardQuery, "include" | "exclude">;

type PanelState =
  | { kind: "customize" }
  | { kind: "data"; title: string; scopeText: string; detail: DetailScope }
  | { kind: "ask"; mark: PatchboardMark };

interface ToastState {
  text: string;
  undo?: () => void;
}

interface TouchMark {
  label: string;
  value?: string;
  openMenu: (anchor: { x: number; y: number }, trigger: HTMLElement) => void;
}

type ExportFormat = "csv" | "json" | "markdown";

interface BoardContextValue {
  tenant: PatchboardTenant;
  scopeKey: string;
  locale: string | undefined;
  dimensions: readonly PatchboardDimension[];
  storageKey: string;
  cache: DatasetCache<ChartDataset>;
  store: BoardStore;
  fetchResource: (query: BoardQuery, signal: AbortSignal) => Promise<ChartDataset>;
  fetchDetail: (detail: DetailScope, signal: AbortSignal) => Promise<ChartDataset>;
  rowCounts: Map<string, number>;
  /** Lets the empty pinned board pin whatever a tile is showing right now. */
  pinActions: Map<string, () => void>;
  openMenu: (menu: MenuState) => void;
  openPanel: (panel: PanelState) => void;
  panelOpen: boolean;
  toast: (text: string, undo?: () => void) => void;
  setTouchMark: (mark: TouchMark | null) => void;
  exportRows: (dataset: ChartDataset, title: string, format: ExportFormat) => void;
  exportSlice: (detail: DetailScope, title: string, format: ExportFormat) => void;
  askLabel: string | null;
  pins: UsePatchboardReturn;
  focusId: string | null;
  setFocusId: (id: string | null) => void;
  /** Step the focus view through the tiles on screen. Null when there is nowhere to go. */
  stepFocus: ((by: 1 | -1) => void) | null;
  escapeOwner: string | null;
  noteDrill: (id: string, depth: number) => void;
  hintVisible: boolean;
  dismissHint: () => void;
}

const BoardContext = React.createContext<BoardContextValue | null>(null);

function useBoard(): BoardContextValue {
  const board = React.useContext(BoardContext);
  if (!board) throw new Error("Patchboard parts must render inside <Patchboard>.");
  return board;
}

/** Where focus goes back to. A menu item is gone by then, so use what opened the menu. */
function currentTrigger(menu: MenuState | null): HTMLElement | null {
  if (menu) return menu.trigger;
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

const escapeLayers: object[] = [];

/** Escape closes only the layer opened last. Drill-down has its own handler and waits its turn. */
function useEscape(active: boolean, onEscape: () => void) {
  const handler = useLatest(onEscape);
  React.useEffect(() => {
    if (!active) return;
    const layer = {};
    escapeLayers.push(layer);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (escapeLayers[escapeLayers.length - 1] !== layer) return;
      event.preventDefault();
      handler.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      escapeLayers.splice(escapeLayers.indexOf(layer), 1);
      window.removeEventListener("keydown", onKey);
    };
  }, [active, handler]);
}

/* -------------------------------------------------------------------------------------------- */
/* Patchboard                                                                                   */
/* -------------------------------------------------------------------------------------------- */

/**
 * An interactive board where every action lives on the mark: click to filter, right-click for
 * the rest. It draws with your chart blocks, reads through a tenant-scoped cache, and saves pins
 * without their rows. All data access goes through the two fetchers you pass in.
 */
export function Patchboard({
  tenants,
  features,
  cache,
  storageKey = "chartpatch-patchboard",
  className,
  ...rest
}: PatchboardProps) {
  const [overrides, setOverrides] = React.useState<PartialBiFeatureFlags>({});
  const [selectedKey, setSelectedKey] = React.useState<string | null>(null);
  const [view, setView] = React.useState<"explore" | "pinned">("explore");
  const sourceFetches = React.useRef(0);
  const focusTenantOnMount = React.useRef(false);
  const ownCache = React.useMemo(
    () =>
      createDatasetCache<ChartDataset>({
        store: createMemoryLruStore({ maxEntries: 64 }),
        ttlMs: 12_000,
        staleWhileRevalidateMs: 60_000,
      }),
    [],
  );

  const flags: BiFeatureFlags = { ...DEFAULT_BI_FEATURES, ...features, ...overrides };
  const keyOf = (tenant: PatchboardTenant) => buildPatchboardScopeKey(tenant.id, tenant.scope);
  const tenant = tenants.find((entry) => keyOf(entry) === selectedKey) ?? tenants[0];
  if (!tenant) return null;
  const scopeKey = keyOf(tenant);

  return (
    <BiFeaturesProvider features={flags}>
      {/* The key is the exact [tenant, scope] pair. Changing either one unmounts everything
          below in the same commit: rows, filters, drill paths, menus, and running requests. */}
      <CrossFilterProvider key={scopeKey}>
        <Workspace
          {...rest}
          tenants={tenants}
          tenant={tenant}
          scopeKey={scopeKey}
          onSelectTenant={(next) => {
            focusTenantOnMount.current = true;
            setSelectedKey(keyOf(next));
          }}
          focusTenantOnMount={focusTenantOnMount}
          cache={cache ?? ownCache}
          sourceFetches={sourceFetches}
          storageKey={storageKey}
          view={flags.pinToBoard ? view : "explore"}
          onViewChange={setView}
          onFeaturesChange={setOverrides}
          className={className}
        />
      </CrossFilterProvider>
    </BiFeaturesProvider>
  );
}

interface WorkspaceProps
  extends Omit<PatchboardProps, "tenants" | "features" | "cache" | "storageKey"> {
  tenants: readonly PatchboardTenant[];
  tenant: PatchboardTenant;
  scopeKey: string;
  onSelectTenant: (tenant: PatchboardTenant) => void;
  focusTenantOnMount: React.RefObject<boolean>;
  cache: DatasetCache<ChartDataset>;
  sourceFetches: React.RefObject<number>;
  storageKey: string;
  view: "explore" | "pinned";
  onViewChange: (view: "explore" | "pinned") => void;
  onFeaturesChange: (flags: BiFeatureFlags) => void;
}

function Workspace({
  tenants,
  tenant,
  scopeKey,
  onSelectTenant,
  focusTenantOnMount,
  dimensions,
  kpis,
  tiles,
  fetchResource,
  fetchUnderlyingDetail,
  cache,
  sourceFetches,
  devtools = false,
  storageKey,
  inspector = "sheet",
  showHint = true,
  askLabel = "Ask about",
  onAskMark,
  renderAsk,
  locale,
  view,
  onViewChange,
  onFeaturesChange,
  className,
}: WorkspaceProps) {
  const features = useBiFeatures();
  const { filters, clearFilters } = useCrossFilter();
  const [store] = React.useState(createBoardStore);
  const [rowCounts] = React.useState(() => new Map<string, number>());
  const [pinActions] = React.useState(() => new Map<string, () => void>());
  const [menu, setMenu] = React.useState<MenuState | null>(null);
  const [panel, setPanel] = React.useState<PanelState | null>(null);
  const [toast, setToast] = React.useState<ToastState | null>(null);
  const [touchMark, setTouchMark] = React.useState<TouchMark | null>(null);
  const [focusId, setFocusId] = React.useState<string | null>(null);
  const [breakdown, setBreakdown] = React.useState<PatchboardTile | null>(null);
  const [drillOrder, setDrillOrder] = React.useState<readonly string[]>([]);
  const [mounted, setMounted] = React.useState(false);
  const [hintVisible, setHintVisible] = React.useState(false);
  const pins = usePatchboard({ storageKey, scopeKey });
  const latest = useLatest({ fetchResource, fetchUnderlyingDetail, onAskMark });
  const pressedOpen = React.useRef<HTMLElement | null>(null);
  const sectionRef = React.useRef<HTMLElement>(null);
  const shownView = React.useRef(view);
  const menuLatest = useLatest(menu);
  const panelTrigger = React.useRef<HTMLElement | null>(null);
  const focusTrigger = React.useRef<HTMLElement | null>(null);
  const sliceController = React.useRef<AbortController | null>(null);
  const tenantRef = React.useRef<HTMLButtonElement>(null);
  const tabsId = React.useId();

  const hintKey = `${storageKey}:hint-seen`;
  React.useEffect(() => {
    // Saved pins and the hint live in this browser, so they appear after hydration.
    setMounted(true);
    if (!showHint) return;
    try {
      setHintVisible(window.localStorage.getItem(hintKey) === null);
    } catch {
      // Storage is blocked: leave the hint out rather than show it on every visit.
    }
  }, [hintKey, showHint]);

  React.useEffect(() => {
    if (focusTenantOnMount.current) tenantRef.current?.focus({ preventScroll: true });
    focusTenantOnMount.current = false;
    return () => sliceController.current?.abort();
  }, [focusTenantOnMount]);

  // A capability that is switched off takes its state with it.
  React.useEffect(() => {
    if (!features.crossFilter && filters.length > 0) clearFilters();
  }, [features.crossFilter, filters.length, clearFilters]);
  React.useEffect(() => {
    if (!features.underlyingData) setPanel((prev) => (prev?.kind === "data" ? null : prev));
  }, [features.underlyingData]);

  const notify = React.useCallback((text: string, undo?: () => void) => {
    setToast({ text, ...(undo ? { undo } : {}) });
  }, []);

  const loadResource = React.useCallback(
    (query: BoardQuery, signal: AbortSignal) => {
      sourceFetches.current += 1;
      return latest.current.fetchResource({
        tenantId: tenant.id,
        scope: tenant.scope,
        resourceKey: query.resourceKey,
        filters: query.include,
        excludeFilters: query.exclude,
        ...(query.groupBy ? { groupBy: query.groupBy } : {}),
        drillPath: query.drill.map(([dimensionField, value]) => ({ dimensionField, value })),
        signal,
      });
    },
    [latest, sourceFetches, tenant.id, tenant.scope],
  );

  const loadDetail = React.useCallback(
    (detail: DetailScope, signal: AbortSignal) =>
      latest.current.fetchUnderlyingDetail({
        tenantId: tenant.id,
        scope: tenant.scope,
        filters: detail.include,
        excludeFilters: detail.exclude,
        signal,
      }),
    [latest, tenant.id, tenant.scope],
  );

  const exportRows = React.useCallback(
    (dataset: ChartDataset, title: string, format: ExportFormat) => {
      const name = fileSlug(`${tenant.label} ${title}`);
      if (format === "csv") {
        const csv = exportDatasetCsv(dataset, { formulaSafe: true });
        downloadTextFile(`${name}.csv`, csv, "text/csv;charset=utf-8");
      } else if (format === "json") {
        const json = exportDatasetJson(dataset, { pretty: true });
        downloadTextFile(`${name}.json`, json, "application/json;charset=utf-8");
      } else {
        const markdown = exportMarkdownTable(dataset, locale ? { locale } : {});
        downloadTextFile(`${name}.md`, markdown, "text/markdown;charset=utf-8");
      }
      const label = { csv: "CSV", json: "JSON", markdown: "Markdown" }[format];
      notify(`Exported ${plural(dataset.rows.length, "row")} as ${label}`);
    },
    [locale, notify, tenant.label],
  );

  const exportSlice = React.useCallback(
    (detail: DetailScope, title: string, format: ExportFormat) => {
      sliceController.current?.abort();
      const controller = new AbortController();
      sliceController.current = controller;
      notify("Preparing export");
      readThroughCache(
        cache,
        detailScope(tenant, detail),
        () => loadDetail(detail, controller.signal),
        controller.signal,
      ).then(
        ({ dataset }) => {
          if (!controller.signal.aborted) exportRows(dataset, title, format);
        },
        () => {
          if (!controller.signal.aborted) notify("Export failed. Try again.");
        },
      );
    },
    [cache, exportRows, loadDetail, notify, tenant],
  );

  const dismissHint = React.useCallback(() => {
    setHintVisible(false);
    try {
      window.localStorage.setItem(hintKey, "1");
    } catch {
      // Nothing to remember it with.
    }
  }, [hintKey]);

  const openMenu = React.useCallback((next: MenuState) => {
    const reopens = next.trigger !== null && next.trigger === pressedOpen.current;
    pressedOpen.current = null;
    if (!reopens) setMenu(next);
  }, []);
  React.useEffect(() => {
    // Pressing the button of an open menu closes that menu, and the click must not open it again.
    // This listener is older than any open menu's own, so it still sees the menu.
    const onPress = (event: PointerEvent) => {
      const trigger = menuLatest.current?.trigger;
      const onButton =
        trigger instanceof HTMLButtonElement && trigger.contains(event.target as Node | null);
      pressedOpen.current = onButton ? trigger : null;
    };
    window.addEventListener("pointerdown", onPress, true);
    return () => window.removeEventListener("pointerdown", onPress, true);
  }, [menuLatest]);

  React.useLayoutEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    // Start the other view at its top, not wherever this one was scrolled to.
    const section = sectionRef.current;
    if (section && section.getBoundingClientRect().top < 0) {
      section.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }, [view]);

  const openPanel = React.useCallback(
    (next: PanelState) => {
      panelTrigger.current = currentTrigger(menuLatest.current);
      setTouchMark(null);
      setPanel(next);
      if (next.kind === "ask") latest.current.onAskMark?.(next.mark);
    },
    [latest, menuLatest],
  );
  const closePanel = () => {
    setPanel(null);
    if (panelTrigger.current?.isConnected) panelTrigger.current.focus({ preventScroll: true });
  };
  const changeFocus = (id: string | null) => {
    if (id !== null && focusId === null) focusTrigger.current = currentTrigger(menu);
    setFocusId(id);
    if (id !== null) return;
    setBreakdown(null);
    if (focusTrigger.current?.isConnected) focusTrigger.current.focus({ preventScroll: true });
  };

  const noteDrill = React.useCallback((id: string, depth: number) => {
    setDrillOrder((prev) => {
      const others = prev.filter((entry) => entry !== id);
      if (depth === 0) return others.length === prev.length ? prev : others;
      return prev[prev.length - 1] === id ? prev : [...others, id];
    });
  }, []);

  const pinned = mounted ? pins.items : [];
  const focusOrder =
    view === "pinned" ? pinned.map((item) => item.id) : tiles.map((tile) => tile.id);
  const focusIndex = focusId ? focusOrder.indexOf(focusId) : -1;
  const stepFocus =
    focusIndex >= 0 && focusOrder.length > 1
      ? (by: 1 | -1) =>
          setFocusId(focusOrder[(focusIndex + by + focusOrder.length) % focusOrder.length] ?? null)
      : null;

  const board: BoardContextValue = {
    tenant,
    scopeKey,
    locale,
    dimensions,
    storageKey,
    cache,
    store,
    fetchResource: loadResource,
    fetchDetail: loadDetail,
    rowCounts,
    pinActions,
    openMenu,
    openPanel,
    panelOpen: panel !== null,
    toast: notify,
    setTouchMark,
    exportRows,
    exportSlice,
    askLabel: onAskMark || renderAsk ? askLabel : null,
    pins,
    focusId,
    setFocusId: changeFocus,
    stepFocus,
    // Only a tile you can see may answer Escape, and the last one drilled goes first.
    escapeOwner: drillOrder.filter((id) => focusOrder.includes(id)).pop() ?? null,
    noteDrill,
    hintVisible: hintVisible && view === "explore",
    dismissHint,
  };

  const pinnedLabel = `Pinned (${pinned.length})`;
  const switchTenant = (next: PatchboardTenant) => {
    if (next === tenant) return;
    // Stop everything still running for this scope before the next one starts.
    for (const loader of store.loaders.values()) loader.abort();
    sliceController.current?.abort();
    onSelectTenant(next);
  };

  return (
    <BoardContext.Provider value={board}>
      <section
        ref={sectionRef}
        aria-label="Patchboard"
        data-patchboard=""
        style={{ scrollMarginTop: "var(--header, 0px)" }}
        className={cn("min-w-0", className)}
      >
        <div
          data-testid="workspace-bar"
          style={{ top: "var(--header, 0px)" }}
          className="sticky z-20 flex min-h-12 flex-wrap items-center gap-x-2 border-b bg-background px-4 text-foreground max-md:gap-x-1 max-md:px-2"
        >
          <button
            ref={tenantRef}
            type="button"
            aria-haspopup="menu"
            aria-label={`Workspace: ${tenant.label}`}
            data-testid="tenant-menu"
            className={cn(BAR_BUTTON, "min-w-0 shrink font-semibold max-md:px-2")}
            onClick={(event) =>
              openMenu({
                ...menuBelow(event.currentTarget, "start"),
                label: "Switch workspace",
                items: tenants.map((entry) => ({
                  id: buildPatchboardScopeKey(entry.id, entry.scope),
                  label: entry.label,
                  shortcut: entry.scope,
                  icon: entry === tenant ? <Check className="size-4" /> : null,
                  onSelect: () => switchTenant(entry),
                })),
              })
            }
          >
            <span className="truncate">{tenant.label}</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </button>

          {features.pinToBoard ? (
            <ViewTabs
              id={tabsId}
              view={view}
              pinnedLabel={pinnedLabel}
              onChange={(next) => {
                setTouchMark(null);
                onViewChange(next);
              }}
            />
          ) : null}

          {view === "explore" && filters.length > 0 ? (
            <FilterChips className="min-w-0 flex-1 max-lg:order-last max-lg:basis-full max-lg:pb-2" />
          ) : null}

          <BoardTools
            devtools={devtools}
            sourceFetches={sourceFetches}
            onCustomize={() =>
              panel?.kind === "customize" ? closePanel() : openPanel({ kind: "customize" })
            }
          />
        </div>

        <div className="flex items-start">
          <div className="min-w-0 flex-1 p-4 max-md:p-3">
            {/* The explore board stays mounted behind the pinned one, so filters and drill
                paths are still there when you come back. */}
            <div
              id={`${tabsId}-explore-panel`}
              {...(features.pinToBoard
                ? { role: "tabpanel", "aria-labelledby": `${tabsId}-explore` }
                : {})}
              className={cn(
                "flex flex-col gap-4 max-md:gap-3",
                // Hidden, but still laid out: a chart cannot draw itself at zero width.
                view !== "explore" && "invisible h-0 overflow-hidden",
              )}
            >
              <div
                data-testid="kpi-strip"
                className={cn(TILE, "grid h-22 grid-cols-3 divide-x overflow-hidden")}
              >
                {kpis.map((kpi) => (
                  <Kpi
                    key={kpi.id}
                    kpi={kpi}
                    onBreakdown={(dimension) => {
                      setBreakdown({
                        id: `${kpi.id}-breakdown`,
                        resourceKey: kpi.resourceKey,
                        title: `${kpi.title} by ${dimension.label.toLowerCase()}`,
                        measure: kpi.measure,
                        noun: kpi.noun,
                        dimension: dimension.id,
                        chart: dimension.temporal ? "line" : "bar",
                      });
                      changeFocus(`${kpi.id}-breakdown`);
                    }}
                  />
                ))}
              </div>
              <SampleNote />
              <div
                className={cn(
                  "grid gap-4 max-md:gap-3",
                  panel ? "xl:grid-cols-2" : "lg:grid-cols-2",
                )}
              >
                {tiles.map((tile, index) => (
                  <Tile key={tile.id} config={tile} hint={index === 0} />
                ))}
              </div>
              {breakdown ? <Tile key={breakdown.id} config={breakdown} focusOnly /> : null}
            </div>
            {features.pinToBoard && view === "pinned" ? (
              <div
                role="tabpanel"
                id={`${tabsId}-pinned-panel`}
                aria-labelledby={`${tabsId}-pinned`}
                data-testid="pinned-board"
              >
                <PinnedBoard
                  items={pinned}
                  onPinStarter={() => pinActions.get(tiles[0]?.id ?? "")?.()}
                />
              </div>
            ) : null}
          </div>

          {panel ? (
            <Panel
              // A new subject starts a new panel, so no rows or draft carry over.
              key={JSON.stringify(
                panel.kind === "data"
                  ? panel.detail
                  : panel.kind === "ask"
                    ? [panel.mark.tileId, panel.mark.fieldId, panel.mark.label]
                    : "customize",
              )}
              title={
                panel.kind === "customize"
                  ? "Customize"
                  : panel.kind === "data"
                    ? panel.title
                    : `${askLabel} ${panel.mark.label}`
              }
              rail={inspector === "rail" && focusId === null}
              onClose={closePanel}
            >
              {panel.kind === "customize" ? (
                <CustomizePanel features={features} onChange={onFeaturesChange} />
              ) : panel.kind === "data" ? (
                <DataPanel title={panel.title} scopeText={panel.scopeText} detail={panel.detail} />
              ) : (
                renderAsk?.(panel.mark)
              )}
            </Panel>
          ) : null}
        </div>

        <TouchBar mark={touchMark} onClose={() => setTouchMark(null)} />
        <Toast toast={toast} onDone={() => setToast(null)} />
        <ChartContextMenu
          open={menu !== null}
          anchor={menu?.anchor ?? { x: 0, y: 0 }}
          items={menu?.items ?? []}
          {...(menu?.header ? { header: menu.header } : {})}
          ariaLabel={menu?.label ?? "Actions"}
          restoreFocusTo={menu?.trigger ?? null}
          onClose={() => setMenu(null)}
        />
      </section>
    </BoardContext.Provider>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Small parts                                                                                  */
/* -------------------------------------------------------------------------------------------- */

const MENU_WIDTH = 264;

function menuBelow(trigger: HTMLElement, align: "start" | "end" = "end") {
  const rect = trigger.getBoundingClientRect();
  return {
    trigger,
    anchor: { x: align === "end" ? rect.right - MENU_WIDTH : rect.left, y: rect.bottom + 4 },
  };
}

function detailScope(tenant: PatchboardTenant, detail: DetailScope): CacheScopeInput {
  return toScope(tenant, { ...detail, resourceKey: "underlying-detail", groupBy: null, drill: [] });
}

function copyText(text: string, notify: (text: string) => void, done = "Copied") {
  const failed = () => notify("Copy failed. Your browser blocked the clipboard.");
  if (!navigator.clipboard) failed();
  else navigator.clipboard.writeText(text).then(() => notify(done), failed);
}

/** A small dialog under the control that opened it. It follows that control and never dims. */
function Popover({
  anchor,
  label,
  align = "end",
  anchorToggles = false,
  onClose,
  children,
}: {
  anchor: HTMLElement;
  label: string;
  align?: "start" | "end";
  /** The anchor closes the popover itself, so a press on it is not a press outside. */
  anchorToggles?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const close = useLatest(onClose);
  const [position, setPosition] = React.useState<{ left: number; top: number } | null>(null);

  React.useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    // The browser's top layer: no portal, and no parent can clip it or cover it.
    box.showPopover();
    const place = () => {
      if (!anchor.isConnected) return close.current();
      const rect = anchor.getBoundingClientRect();
      const room = document.documentElement.clientWidth - box.offsetWidth - 8;
      const wanted = align === "end" ? rect.right - box.offsetWidth : rect.left;
      const below = rect.bottom + 4;
      const fits = below + box.offsetHeight <= window.innerHeight - 8;
      setPosition({
        left: Math.max(8, Math.min(wanted, room)),
        top: fits ? below : Math.max(8, Math.min(below, window.innerHeight - box.offsetHeight - 8)),
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(box);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor, align, close]);

  React.useEffect(() => {
    const box = ref.current;
    (box?.querySelector<HTMLElement>("[data-autofocus]") ?? box)?.focus({ preventScroll: true });
    const onOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (box?.contains(target) || (anchorToggles && anchor.contains(target))) return;
      close.current();
    };
    window.addEventListener("pointerdown", onOutside, true);
    return () => window.removeEventListener("pointerdown", onOutside, true);
  }, [anchor, anchorToggles, close]);

  useEscape(true, () => {
    onClose();
    if (anchor.isConnected) anchor.focus({ preventScroll: true });
  });

  return (
    <div
      ref={ref}
      popover="manual"
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      style={position ?? { left: 0, top: 0 }}
      className="fixed right-auto bottom-auto m-0 w-80 max-w-[calc(100vw-16px)] rounded-lg border bg-popover p-4 text-sm text-popover-foreground shadow-lg outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-98 motion-safe:duration-120"
    >
      {children}
    </div>
  );
}

function ViewTabs({
  id,
  view,
  pinnedLabel,
  onChange,
}: {
  id: string;
  view: "explore" | "pinned";
  pinnedLabel: string;
  onChange: (view: "explore" | "pinned") => void;
}) {
  const other = view === "explore" ? "pinned" : "explore";
  return (
    <div
      role="tablist"
      aria-label="Board view"
      className="flex shrink-0 rounded-md bg-muted p-0.5 max-md:p-0 pointer-coarse:p-0"
    >
      {(["explore", "pinned"] as const).map((value) => (
        <button
          key={value}
          id={`${id}-${value}`}
          type="button"
          role="tab"
          aria-selected={view === value}
          aria-controls={view === value ? `${id}-${value}-panel` : undefined}
          tabIndex={view === value ? 0 : -1}
          onClick={() => onChange(value)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            onChange(other);
            document.getElementById(`${id}-${other}`)?.focus();
          }}
          className={cn(
            "h-8 cursor-pointer rounded-[calc(var(--radius)-4px)] px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm max-md:px-2.5",
            TOUCHABLE,
            FOCUS_RING,
          )}
        >
          {value === "explore" ? "Explore" : pinnedLabel}
        </button>
      ))}
    </div>
  );
}

const MAX_CHIPS = 3;

function FilterChips({ className }: { className?: string }) {
  const { filters, removeFilter, clearFilters } = useCrossFilter();
  const [expanded, setExpanded] = React.useState(false);
  if (filters.length === 0) return null;
  const hiddenCount = expanded ? 0 : Math.max(0, filters.length - MAX_CHIPS);
  const chip = cn(
    "inline-flex h-7 max-w-full shrink-0 cursor-pointer items-center gap-1 rounded-full border bg-background px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-accent",
    TOUCHABLE,
    FOCUS_RING,
  );
  return (
    <fieldset
      aria-label="Active filters"
      data-testid="active-filter-bar"
      className={cn("m-0 flex flex-wrap items-center gap-1.5 border-0 p-0", className)}
    >
      {filters.slice(0, filters.length - hiddenCount).map((filter) => {
        const excluded = filter.operator === "exclude";
        const value = filter.displayValue ?? String(filter.value);
        return (
          <button
            key={`${filter.fieldId}|${filter.operator ?? "include"}|${String(filter.value)}`}
            type="button"
            data-operator={excluded ? "exclude" : "include"}
            aria-label={`Remove filter ${filterText(filter)}`}
            onClick={() => removeFilter(filter.fieldId, filter.value, filter.operator ?? "include")}
            className={cn(chip, excluded && "border-destructive/50 text-destructive")}
          >
            <span className="truncate">
              {filter.label}: {excluded ? "not " : null}
              <span className={excluded ? "line-through" : undefined}>{value}</span>
            </span>
            <X aria-hidden="true" className="size-3.5 shrink-0" />
          </button>
        );
      })}
      {hiddenCount > 0 || expanded ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? "Show fewer filters" : `Show ${hiddenCount} more filters`}
          onClick={() => setExpanded(!expanded)}
          className={chip}
        >
          {expanded ? "Less" : `+${hiddenCount}`}
        </button>
      ) : null}
      {filters.length > 1 ? (
        <button
          type="button"
          onClick={clearFilters}
          className={cn(chip, "border-transparent bg-transparent text-muted-foreground")}
        >
          Clear
        </button>
      ) : null}
    </fieldset>
  );
}

function Provenance({ dataset }: { dataset: Pick<ChartDataset, "source" | "completeness"> }) {
  const { locale } = useBoard();
  const { source, completeness } = dataset;
  const { returnedRows, totalRows, status } = completeness;
  const facts = [
    ["Source", source.resourceLabel ?? source.provider],
    ["Retrieved", formatInstant(source.retrievedAt, locale ? { locale } : {})],
    [
      "Completeness",
      status === "complete"
        ? `Complete, ${plural(returnedRows, "row")}`
        : status === "partial"
          ? `Partial, ${returnedRows.toLocaleString("en-US")} of ${totalRows?.toLocaleString("en-US") ?? "an unknown number of"} rows`
          : "Unknown",
    ],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
      {facts.map(([term, value]) => (
        <React.Fragment key={term}>
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

/** Freshness of what is on screen: the oldest result counts, because the board shows them all. */
function freshness(store: BoardStore, now: number): string {
  const reports = [...store.reports.values()];
  if (reports.length === 0) return "Loading";
  const age = Math.max(0, now - Math.min(...reports.map((report) => report.cachedAt)));
  if (age < 60_000 && reports.every((report) => report.fromSource)) return "Live";
  return `Cached ${formatCacheAge(age)}`;
}

function useNow(): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function CacheLabel() {
  const { cache, store } = useBoard();
  useStoreVersion(store);
  const now = useNow();
  const { hits, staleHits, misses, hitRate } = cache.getTelemetry();
  // A rate over a handful of requests says nothing, so show the state until there are enough.
  const enough = hits + staleHits + misses >= 10 && hits + staleHits > 0;
  return enough ? `${Math.round(hitRate * 100)}% hit` : freshness(store, now);
}

function CachePopover({
  devtools,
  sourceFetches,
}: {
  devtools: boolean;
  sourceFetches: React.RefObject<number>;
}) {
  const { cache, store, tenant } = useBoard();
  useStoreVersion(store);
  const now = useNow();
  const [notice, setNotice] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const { hits, staleHits, misses, coalesced } = cache.getTelemetry();
  const primary = store.loaders.values().next().value;

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setNotice("");
    try {
      setNotice(await work());
    } catch {
      setNotice("That did not work. Try again.");
    } finally {
      setBusy(false);
      store.changed();
    }
  };
  const reloadAll = async (bypassCache: boolean) => {
    const loaders = [...store.loaders.values()];
    await Promise.all(loaders.map((loader) => loader.load(bypassCache)));
    return bypassCache
      ? `Fetched ${plural(loaders.length, "query", "queries")} from the source.`
      : `Reloaded ${plural(loaders.length, "query", "queries")} through the cache.`;
  };
  const runFive = async () => {
    if (!primary) return "Nothing to request yet.";
    const { scope, fetcher } = primary.peek();
    await cache.invalidateKey(scope);
    const before = sourceFetches.current;
    const { signal } = new AbortController();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => cache.getOrFetch(scope, () => fetcher(signal))),
    );
    const fetched = sourceFetches.current - before;
    const shared = results.filter((result) => result.cache.coalesced).length;
    return `5 requests at once ran ${plural(fetched, "source fetch", "source fetches")}. ${shared} shared it.`;
  };

  const action = cn("w-full px-2", TOUCHABLE);
  return (
    <div className="flex flex-col gap-3">
      <p>
        <span className="font-semibold">{freshness(store, now)}</span>
        <span className="text-muted-foreground"> · the oldest result on this board</span>
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          size="sm"
          className={action}
          disabled={busy}
          data-autofocus=""
          onClick={() => void run(() => reloadAll(false))}
        >
          Reload from cache
        </Button>
        <Button
          variant="outline"
          size="sm"
          className={action}
          disabled={busy}
          onClick={() => void run(() => reloadAll(true))}
        >
          Force refresh
        </Button>
      </div>
      {devtools ? (
        <section aria-label="Developer tools" className="flex flex-col gap-3 border-t pt-3">
          <h2 className="text-xs font-semibold text-muted-foreground">Developer tools</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
            {(
              [
                ["Hits", hits + staleHits, "hits"],
                ["Misses", misses, "misses"],
                ["Coalesced", coalesced, "coalesced"],
                ["Source fetches", sourceFetches.current, "source"],
              ] as const
            ).map(([term, value, testId]) => (
              <div key={term} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{term}</dt>
                <dd data-testid={`cache-${testId}`} className="font-medium">
                  {value.toLocaleString("en-US")}
                </dd>
              </div>
            ))}
          </dl>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              className={action}
              disabled={busy}
              onClick={() => void run(runFive)}
            >
              Run 5 at once
            </Button>
            <Button
              variant="outline"
              size="sm"
              className={action}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const removed = await cache.invalidateTenant(tenant.id);
                  return `Dropped ${plural(removed, "cached entry", "cached entries")} for ${tenant.id}.`;
                })
              }
            >
              Invalidate tenant
            </Button>
          </div>
          <details>
            <summary className={cn("cursor-pointer rounded-sm font-medium", FOCUS_RING)}>
              Key
            </summary>
            <dl
              data-testid="cache-key"
              className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs"
            >
              <dt className="text-muted-foreground">Tenant</dt>
              <dd className="font-mono break-all">{tenant.id}</dd>
              <dt className="text-muted-foreground">Scope</dt>
              <dd className="font-mono break-all">{tenant.scope}</dd>
              <dt className="text-muted-foreground">Hash</dt>
              <dd className="font-mono break-all">
                {primary ? buildScopedCacheKey(primary.peek().scope).keyHash : "Loading"}
              </dd>
            </dl>
          </details>
        </section>
      ) : null}
      <p role="status" data-testid="cache-notice" className="min-h-5 text-xs text-muted-foreground">
        {notice}
      </p>
    </div>
  );
}

/** Narrow screens keep provenance behind the options button, so say the important part here. */
function SampleNote() {
  const { store } = useBoard();
  useStoreVersion(store);
  const [first] = store.reports.values();
  if (first && first.dataset.source.provider !== "fixture") return null;
  return <p className={cn("-my-1 px-1 text-xs md:hidden", !first && "invisible")}>Sample data</p>;
}

/** The right end of the bar. Narrow screens get the same three things behind one button. */
function BoardTools({
  devtools,
  sourceFetches,
  onCustomize,
}: {
  devtools: boolean;
  sourceFetches: React.RefObject<number>;
  onCustomize: () => void;
}) {
  const { store, openMenu } = useBoard();
  const features = useBiFeatures();
  useStoreVersion(store);
  const [open, setOpen] = React.useState<{ kind: "source" | "cache"; anchor: HTMLElement } | null>(
    null,
  );
  const reports = [...store.reports.values()];
  const first = reports[0]?.dataset;
  const incomplete = reports.find((r) => r.dataset.completeness.status !== "complete")?.dataset;
  const sourceLabel = first?.source.provider === "fixture" ? "Sample data" : "Data source";
  const enabled = FEATURES.filter(({ key }) => features[key]).length;
  const customizeLabel = `Customize ${enabled}/${FEATURES.length}`;
  const toggle = (kind: "source" | "cache", anchor: HTMLElement) =>
    setOpen((prev) => (prev?.kind === kind ? null : { kind, anchor }));

  return (
    <div className="ml-auto flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open?.kind === "source"}
        onClick={(event) => toggle("source", event.currentTarget)}
        className={cn(BAR_BUTTON, "text-muted-foreground max-md:hidden", !first && "invisible")}
      >
        {sourceLabel}
      </button>
      {features.cacheStatus ? (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open?.kind === "cache"}
          data-testid="cache-pill"
          onClick={(event) => toggle("cache", event.currentTarget)}
          className={cn(BAR_BUTTON, "tabular-nums max-md:hidden")}
        >
          <span>
            Cache · <CacheLabel />
          </span>
          <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
        </button>
      ) : null}
      {devtools ? (
        <button
          type="button"
          data-testid="customize"
          onClick={onCustomize}
          className={cn(BAR_BUTTON, "tabular-nums max-md:hidden")}
        >
          <SlidersHorizontal aria-hidden="true" className="size-4 text-muted-foreground" />
          {customizeLabel}
        </button>
      ) : null}
      <button
        type="button"
        aria-haspopup="menu"
        aria-label="Board options"
        className={cn(ICON_BUTTON, "md:hidden")}
        onClick={(event) => {
          const button = event.currentTarget;
          openMenu({
            ...menuBelow(button),
            label: "Board options",
            items: [
              {
                id: "source",
                label: sourceLabel,
                icon: <Info className="size-4" />,
                onSelect: () => setOpen({ kind: "source", anchor: button }),
              },
              ...(features.cacheStatus
                ? [
                    {
                      id: "cache",
                      label: "Cache",
                      icon: <Database className="size-4" />,
                      onSelect: () => setOpen({ kind: "cache", anchor: button }),
                    },
                  ]
                : []),
              ...(devtools
                ? [
                    {
                      id: "customize",
                      label: customizeLabel,
                      icon: <SlidersHorizontal className="size-4" />,
                      onSelect: onCustomize,
                    },
                  ]
                : []),
            ],
          });
        }}
      >
        <Ellipsis aria-hidden="true" className="size-4" />
      </button>
      {open && (open.kind === "source" || features.cacheStatus) ? (
        <Popover
          anchor={open.anchor}
          anchorToggles
          label={open.kind === "source" ? "About this data" : "Cache"}
          onClose={() => setOpen(null)}
        >
          {open.kind === "cache" ? (
            <CachePopover devtools={devtools} sourceFetches={sourceFetches} />
          ) : first ? (
            <Provenance dataset={incomplete ?? first} />
          ) : null}
        </Popover>
      ) : null}
    </div>
  );
}

/** The inspector. On wide screens in "rail" mode it takes its own column and the tiles make room. */
function Panel({
  title,
  rail,
  onClose,
  children,
}: {
  title: string;
  rail: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const titleId = React.useId();
  React.useEffect(() => headingRef.current?.focus({ preventScroll: true }), []);
  useEscape(true, onClose);
  return (
    <div
      role="dialog"
      aria-labelledby={titleId}
      data-testid="inspector"
      className={cn(
        "fixed inset-y-0 right-0 z-[55] flex w-[min(380px,100vw)] flex-col border-l bg-card text-card-foreground shadow-xl motion-safe:animate-in motion-safe:slide-in-from-right motion-safe:duration-220",
        "max-sm:inset-x-0 max-sm:top-auto max-sm:h-[80dvh] max-sm:w-full max-sm:rounded-t-xl max-sm:border-t max-sm:border-l-0 max-sm:motion-safe:slide-in-from-bottom",
        rail &&
          "lg:sticky lg:inset-y-auto lg:top-[calc(var(--header,0px)+48px)] lg:right-auto lg:z-10 lg:h-[calc(100dvh-var(--header,0px)-48px-var(--patchboard-offset,0px))] lg:w-[380px] lg:shrink-0 lg:shadow-none",
      )}
    >
      <div className="flex shrink-0 items-center gap-2 border-b py-2 pr-2 pl-4">
        <h2
          ref={headingRef}
          id={titleId}
          tabIndex={-1}
          className="min-w-0 flex-1 truncate font-semibold outline-none"
        >
          {title}
        </h2>
        <button type="button" aria-label="Close panel" onClick={onClose} className={ICON_BUTTON}>
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      {children}
    </div>
  );
}

function CustomizePanel({
  features,
  onChange,
}: {
  features: BiFeatureFlags;
  onChange: (flags: BiFeatureFlags) => void;
}) {
  const { toast } = useBoard();
  const prop = `features={{\n${FEATURES.map(({ key }) => `  ${key}: ${features[key]},`).join("\n")}\n}}`;
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            size="sm"
            className={TOUCHABLE}
            onClick={() => onChange(allFeatures(true))}
          >
            Everything
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={TOUCHABLE}
            onClick={() => onChange(allFeatures(false))}
          >
            Minimal
          </Button>
        </div>
        <ul className="flex flex-col gap-1">
          {FEATURES.map(({ key, label, hint }) => (
            <li key={key}>
              <button
                type="button"
                role="switch"
                aria-checked={features[key]}
                aria-label={label}
                data-testid={`feature-toggle-${key}`}
                onClick={() => onChange({ ...features, [key]: !features[key] })}
                className={cn(
                  "group/switch flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-md px-2 text-left hover:bg-accent",
                  FOCUS_RING,
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </span>
                <span
                  aria-hidden="true"
                  className="flex h-5 w-9 shrink-0 items-center rounded-full border border-muted-foreground bg-muted p-0.5 transition-colors group-aria-checked/switch:border-primary group-aria-checked/switch:bg-primary"
                >
                  <span className="size-3.5 rounded-full bg-muted-foreground transition-transform group-aria-checked/switch:translate-x-4 group-aria-checked/switch:bg-primary-foreground motion-reduce:transition-none" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="shrink-0 border-t p-4">
        <Button
          variant="outline"
          className={cn("w-full", TOUCHABLE)}
          onClick={() => copyText(prop, toast, "Copied features prop")}
        >
          <Copy aria-hidden="true" />
          Copy features prop
        </Button>
      </div>
    </>
  );
}

const ROWS_PER_STEP = 50;

/** The rows behind a mark. It opens before they arrive and says so if they never do. */
function DataPanel({
  title,
  scopeText,
  detail,
}: {
  title: string;
  scopeText: string;
  detail: DetailScope;
}) {
  const { tenant, fetchDetail, rowCounts, exportRows, locale } = useBoard();
  const features = useBiFeatures();
  const [search, setSearch] = React.useState("");
  const [limit, setLimit] = React.useState(ROWS_PER_STEP);
  const scope = detailScope(tenant, detail);
  const { dataset, failed, reload } = useScopedQuery(
    "underlying-detail",
    scope,
    (signal) => fetchDetail(detail, signal),
    false,
  );
  const countKey = JSON.stringify(scope);
  const total = dataset?.rows.length;
  React.useEffect(() => {
    if (total !== undefined) rowCounts.set(countKey, total);
  }, [countKey, rowCounts, total]);
  const found = React.useMemo(
    () =>
      dataset
        ? filterUnderlyingRows(dataset, null, { search, ...(locale ? { locale } : {}) })
        : null,
    [dataset, locale, search],
  );

  if (failed) {
    return (
      <div className="p-4">
        <ChartErrorState
          title="The rows could not be loaded"
          message="The request failed. Nothing on the board changed."
          onRetry={reload}
        />
      </div>
    );
  }
  return (
    <>
      <div className="flex shrink-0 flex-col gap-3 p-4">
        <p data-testid="detail-summary" className="text-sm text-muted-foreground">
          {total === undefined ? "Loading rows" : plural(total, "row")} · {scopeText}
        </p>
        <input
          type="search"
          aria-label="Search rows"
          placeholder="Search rows"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setLimit(ROWS_PER_STEP);
          }}
          className={FIELD}
        />
      </div>
      {found && dataset ? (
        // biome-ignore lint/a11y/useSemanticElements: a focusable scroll area, not a page landmark
        <div
          role="group"
          aria-label={`Rows behind ${title}`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: arrow keys must be able to scroll it
          tabIndex={0}
          className={cn("min-h-0 flex-1 overflow-auto border-t", FOCUS_RING)}
        >
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                {dataset.fields.map((field) => (
                  <th
                    key={field.id}
                    scope="col"
                    className={cn(
                      "sticky top-0 border-b bg-card px-3 py-2 font-medium whitespace-nowrap text-muted-foreground",
                      field.type === "number" ? "text-right" : "text-left",
                    )}
                  >
                    {field.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {found.rows.slice(0, limit).map((row) => (
                <tr
                  key={(dataset.primaryKey ?? dataset.fields.map((f) => f.id))
                    .map((id) => String(row[id]))
                    .join("|")}
                >
                  {dataset.fields.map((field) => (
                    <td
                      key={field.id}
                      className={cn(
                        "border-b px-3 py-2 whitespace-nowrap",
                        field.type === "number" && "text-right tabular-nums",
                      )}
                    >
                      {formatValue(field, row[field.id], locale ? { locale } : {})}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {found.rows.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No rows match that search.</p>
          ) : null}
          {found.rows.length > limit ? (
            <div className="sticky left-0 p-3">
              <Button
                variant="outline"
                size="sm"
                className={TOUCHABLE}
                onClick={() => setLimit(limit + ROWS_PER_STEP)}
              >
                Show {Math.min(ROWS_PER_STEP, found.rows.length - limit)} more
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div aria-busy="true" data-testid="detail-skeleton" className="min-h-0 flex-1 border-t p-4">
          <ChartSkeleton shape="table" />
        </div>
      )}
      {features.exportData ? (
        <div className="flex shrink-0 items-center gap-2 border-t p-3">
          <span className="mr-auto text-xs text-muted-foreground">
            {search && found ? `Export ${plural(found.rows.length, "row")}` : "Export"}
          </span>
          {(["csv", "json", "markdown"] as const).map((format) => (
            <Button
              key={format}
              variant="outline"
              size="sm"
              className={TOUCHABLE}
              disabled={!found}
              onClick={() => found && exportRows(found, `${title} rows`, format)}
            >
              {EXPORT_LABELS[format]}
            </Button>
          ))}
        </div>
      ) : null}
    </>
  );
}

const EXPORT_LABELS: Record<ExportFormat, string> = {
  csv: "CSV",
  json: "JSON",
  markdown: "Markdown",
};

/** Touch has no right-click: a tap filters, and this bar offers everything else. */
function TouchBar({ mark, onClose }: { mark: TouchMark | null; onClose: () => void }) {
  if (!mark) return null;
  return (
    <fieldset
      aria-label="Selected mark"
      data-testid="touch-actions"
      className="fixed inset-x-3 bottom-3 z-[56] m-0 mx-auto flex max-w-md items-center gap-2 rounded-xl border bg-popover p-2 pl-4 text-popover-foreground shadow-lg motion-safe:animate-in motion-safe:slide-in-from-bottom-4 motion-safe:fade-in-0 motion-safe:duration-160"
    >
      <p className="min-w-0 flex-1 truncate text-sm">
        <span className="font-semibold">{mark.label}</span>
        {mark.value ? <span className="tabular-nums"> · {mark.value}</span> : null}
      </p>
      <Button
        variant="outline"
        className="h-11"
        aria-haspopup="menu"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          mark.openMenu({ x: rect.right - MENU_WIDTH, y: rect.top - 4 }, event.currentTarget);
        }}
      >
        Actions
      </Button>
      <button type="button" aria-label="Close" onClick={onClose} className={ICON_BUTTON}>
        <X aria-hidden="true" className="size-4" />
      </button>
    </fieldset>
  );
}

function Toast({ toast, onDone }: { toast: ToastState | null; onDone: () => void }) {
  const done = useLatest(onDone);
  const [held, setHeld] = React.useState(false);
  React.useEffect(() => {
    if (!toast || held) return;
    const timer = setTimeout(() => done.current(), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast, held, done]);
  return (
    <div
      role="status"
      data-testid="toast"
      // Never take the message away from someone who is reaching for Undo.
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="pointer-events-none fixed inset-x-3 bottom-6 z-[80] flex justify-center max-md:bottom-20"
    >
      {toast ? (
        <p className="pointer-events-auto flex min-h-10 items-center gap-3 rounded-lg bg-foreground px-4 py-1 text-sm text-background shadow-lg motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-160">
          {toast.text}
          {toast.undo ? (
            <button
              type="button"
              onClick={() => {
                toast.undo?.();
                setHeld(false);
                onDone();
              }}
              className={cn(
                "h-8 cursor-pointer rounded-md px-2 font-semibold underline underline-offset-4",
                TOUCHABLE,
                FOCUS_RING,
              )}
            >
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Numbers                                                                                      */
/* -------------------------------------------------------------------------------------------- */

/** One total in the strip. Right-click it, or use its button, for the rows and breakdowns. */
function Kpi({
  kpi,
  onBreakdown,
}: {
  kpi: PatchboardKpi;
  onBreakdown: (dimension: PatchboardDimension) => void;
}) {
  const board = useBoard();
  const features = useBiFeatures();
  const { filters } = useCrossFilter();
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const touch = React.useRef(false);
  const detail = splitFilters(filters);
  const query: BoardQuery = {
    ...detail,
    resourceKey: kpi.resourceKey,
    groupBy: null,
    drill: [],
  };
  const { dataset, busy, failed, isCurrent, reload } = useScopedQuery(
    kpi.id,
    toScope(board.tenant, query),
    (signal) => board.fetchResource(query, signal),
  );
  const field = dataset?.fields.find((entry) => entry.id === kpi.measure);
  const raw = dataset?.rows[0]?.[kpi.measure] ?? null;
  const text = field ? formatValue(field, raw, board.locale ? { locale: board.locale } : {}) : "";
  const shown = field !== undefined && (isCurrent || !failed);

  const openActions = (anchor: { x: number; y: number }, trigger: HTMLElement | null) => {
    if (!shown) return;
    board.dismissHint();
    const remaining = board.dimensions.filter((dimension) => !(dimension.id in detail.include));
    const items: ChartContextMenuItem[] = [];
    if (features.drillDown) {
      items.push({
        id: "drill",
        label: "Drill down by",
        icon: <CornerDownRight className="size-4" />,
        disabled: remaining.length === 0,
        disabledReason: "No more fields to drill by",
        children: remaining.map((dimension) => ({
          id: `drill-${dimension.id}`,
          label: dimension.label,
          onSelect: () => onBreakdown(dimension),
        })),
      });
    }
    if (features.underlyingData) {
      const known = board.rowCounts.get(JSON.stringify(detailScope(board.tenant, detail)));
      items.push({
        id: "underlying",
        label: `Show underlying data${known === undefined ? "" : ` (${plural(known, "row")})`}`,
        icon: <Table2 className="size-4" />,
        onSelect: () =>
          board.openPanel({
            kind: "data",
            title: kpi.title,
            scopeText: filters.map(filterText).join(" · ") || "whole board",
            detail,
          }),
      });
    }
    if (items.length > 0) items.push({ type: "divider", id: "divider" });
    items.push({
      id: "copy",
      label: "Copy value",
      icon: <Copy className="size-4" />,
      onSelect: () => copyText(String(raw), board.toast),
    });
    board.openMenu({
      anchor,
      trigger,
      label: `Actions for ${kpi.title}`,
      header: { title: kpi.title, subtitle: text },
      items,
    });
  };
  const openLatest = useLatest(openActions);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a shortcut; the button inside does the same
    // biome-ignore lint/a11y/useKeyWithClickEvents: the button inside is the keyboard route
    <div
      data-testid={`kpi-card-${kpi.id}`}
      aria-busy={busy}
      onPointerDown={(event) => {
        touch.current = event.pointerType === "touch";
      }}
      onContextMenu={(event) => {
        if (!shown) return;
        event.preventDefault();
        openActions({ x: event.clientX, y: event.clientY }, buttonRef.current);
      }}
      onClick={(event) => {
        if (!touch.current || !shown || buttonRef.current?.contains(event.target as Node)) return;
        board.setTouchMark({
          label: kpi.title,
          value: text,
          openMenu: (anchor, trigger) => openLatest.current(anchor, trigger),
        });
      }}
      className="group/kpi relative flex min-w-0 flex-col justify-center gap-0.5 px-4 max-md:px-3"
    >
      <p className="truncate text-xs text-muted-foreground max-md:text-[11px]">{kpi.title}</p>
      {shown ? (
        <p
          className={cn(
            "truncate text-2xl font-semibold tabular-nums transition-opacity duration-160 max-md:text-base motion-reduce:transition-none",
            busy && "opacity-60",
          )}
        >
          {text}
        </p>
      ) : failed ? (
        <button
          type="button"
          onClick={reload}
          className={cn("w-fit text-sm text-destructive underline", FOCUS_RING)}
        >
          Could not load. Retry
        </button>
      ) : (
        <span
          aria-hidden="true"
          className="my-1 h-6 w-24 max-w-full rounded bg-muted motion-safe:animate-pulse"
        />
      )}
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-label={`Actions for ${kpi.title}`}
        onClick={(event) => {
          const { anchor, trigger } = menuBelow(event.currentTarget);
          openActions(anchor, trigger);
        }}
        className={cn(
          ICON_BUTTON,
          "absolute top-1 right-1 opacity-0 group-hover/kpi:opacity-100 focus-visible:opacity-100 pointer-coarse:pointer-events-none",
        )}
      >
        <Ellipsis aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Tiles                                                                                        */
/* -------------------------------------------------------------------------------------------- */

/** A pin, read back from storage. Its filters are part of the view and no longer follow the board. */
interface SavedView extends Pick<BoardQuery, "include" | "exclude"> {
  config: PatchboardTile;
  drill: Drill;
}

interface PinnedView extends SavedView {
  item: PatchboardItem;
  index: number;
  count: number;
}

const NO_FILTERS: readonly CrossFilterSelection[] = [];

function buildTileSpec(
  config: PatchboardTile,
  dataset: ChartDataset,
  axis: PatchboardDimension,
  title: string,
): ChartSpec {
  const base = {
    schemaVersion: "1" as const,
    id: `patchboard-${config.id}`,
    datasetId: dataset.id,
    title: toSafeTitle(title),
  };
  if (axis.temporal) {
    return { ...base, type: "line", x: axis.id, measures: [config.measure] };
  }
  if (config.chart === "donut" && dataset.rows.length <= 8) {
    return { ...base, type: "donut", category: axis.id, value: config.measure };
  }
  return {
    ...base,
    type: "bar",
    category: axis.id,
    measures: [config.measure],
    orientation: "horizontal",
    stacking: "none",
    presentation: { showLabels: true },
  };
}

/** How the board's filters on a chart's own field show up on one of its marks. */
function markStateFor(filters: readonly CrossFilterSelection[], value: Scalar): MarkVisualState {
  const matches = (filter: CrossFilterSelection) => Object.is(filter.value, value);
  if (filters.some((filter) => filter.operator === "exclude" && matches(filter))) return "excluded";
  const kept = filters.filter((filter) => filter.operator !== "exclude");
  if (kept.length === 0) return "default";
  return kept.some(matches) ? "selected" : "dimmed";
}

type TilePopover = { kind: "goal" | "title" | "about"; anchor: HTMLElement } | null;

function Tile({
  config,
  hint = false,
  focusOnly = false,
  pinned,
  className,
}: {
  config: PatchboardTile;
  /** Carries the first-visit pointer to the right-click menu. */
  hint?: boolean;
  /** Exists only inside the focus view, for breaking down a single number. */
  focusOnly?: boolean;
  pinned?: PinnedView;
  className?: string;
}) {
  const board = useBoard();
  const features = useBiFeatures();
  const cross = useCrossFilter();
  const { dimensions, tenant, locale } = board;
  const id = pinned?.item.id ?? config.id;
  const focused = board.focusId === id;
  const format = locale ? { locale } : {};

  /* Which rows: the saved view, then this tile's drill path, then the board's filters. */

  const savedDrill = pinned?.drill;
  const { levels, pool } = React.useMemo(() => {
    const used = new Set(savedDrill?.map(([field]) => field));
    const all: DrillLevel[] = dimensions
      .filter((dimension) => !used.has(dimension.id))
      .map(({ id: field, label }) => ({ id: field, label, dimensionField: field }));
    return { pool: all, levels: all.filter((level) => level.id === config.dimension) };
  }, [config.dimension, dimensions, savedDrill]);
  const drill = useDrillDown({
    levels,
    availableDimensions: pool,
    escapeToStepBack: board.escapeOwner === id,
  });
  const { noteDrill } = board;
  const lastDepth = React.useRef(drill.currentDepth);
  const redrawn = React.useRef(false);
  React.useEffect(() => {
    if (lastDepth.current !== drill.currentDepth) redrawn.current = true;
    lastDepth.current = drill.currentDepth;
    noteDrill(id, drill.currentDepth);
    return () => noteDrill(id, 0);
  }, [id, drill.currentDepth, noteDrill]);
  // A drill replaces the chart or the button that had focus. Keep the keyboard on this tile.
  const takeFocus = React.useCallback(() => {
    const take = redrawn.current && document.activeElement === document.body;
    redrawn.current = false;
    return take;
  }, []);
  React.useEffect(() => {
    if (!features.drillDown) drill.reset();
  }, [features.drillDown, drill.reset]);

  const axisId = drill.currentLevel.dimensionField;
  const axis = dimensions.find((dimension) => dimension.id === axisId);
  if (!axis) throw new Error(`Patchboard has no dimension "${axisId}".`);
  const boardFilters = pinned || !features.crossFilter ? NO_FILTERS : cross.filters;
  // A chart keeps every mark of the field it draws, so you can change your mind. A field in its
  // own drill path is already settled. Every other board filter reaches the query.
  const settled = new Set([axisId, ...drill.path.map((step) => step.dimensionField)]);
  const applied = boardFilters.filter((filter) => !settled.has(filter.fieldId));
  const ownFilters = React.useMemo(
    () => boardFilters.filter((filter) => filter.fieldId === axisId),
    [axisId, boardFilters],
  );
  const split = splitFilters(applied);
  const query: BoardQuery = {
    resourceKey: config.resourceKey,
    include: { ...pinned?.include, ...split.include },
    exclude: { ...pinned?.exclude, ...split.exclude },
    groupBy: axisId,
    drill: [
      ...(savedDrill ?? []),
      ...drill.path.map((step) => [step.dimensionField, String(step.value)] as const),
    ],
  };
  const result = useScopedQuery(id, toScope(tenant, query), (signal) =>
    board.fetchResource(query, signal),
  );

  /* What to draw. Old rows may stay up while a filter loads, but never under a new breakdown. */

  const loadedFilters = result.loadedScope?.filters;
  const sameShape =
    JSON.stringify([loadedFilters?.groupBy, loadedFilters?.drill]) ===
    JSON.stringify([query.groupBy, query.drill]);
  const dataset =
    sameShape && (result.isCurrent || !result.failed) && result.dataset ? result.dataset : null;
  const [customTitle, setCustomTitle] = React.useState<string | null>(null);
  const pathLabels = drill.path.map((step) => step.displayValue ?? String(step.value));
  const title =
    drill.currentDepth > 0
      ? `${pathLabels.join(", ")} ${config.noun} by ${axis.label.toLowerCase()}`
      : (pinned?.item.title ?? customTitle ?? config.title);
  const spec = React.useMemo(
    () => (dataset ? buildTileSpec(config, dataset, axis, title) : null),
    [axis, config, dataset, title],
  );
  const model = React.useMemo(
    () => (dataset && spec ? buildChartModel(dataset, spec, locale ? { locale } : {}) : null),
    [dataset, locale, spec],
  );
  const measure = dataset?.fields.find((field) => field.id === config.measure);
  const [asTable, setAsTable] = React.useState(false);
  const [popover, setPopover] = React.useState<TilePopover>(null);

  /* Goals. A goal belongs to the view it was set on and is never rescaled for another one. */

  const viewKey = JSON.stringify([query.include, query.exclude, query.groupBy, query.drill]);
  const [goal, setGoal] = React.useState<(PatchboardGoal & { view: string; of: string }) | null>(
    () => {
      const saved = pinned?.item.referenceLines?.[0];
      const start = pinned ? saved : focusOnly ? undefined : tenant.goals?.[config.id];
      if (!start) return null;
      const view = pinned ? viewKey : JSON.stringify([{}, {}, config.dimension, []]);
      return {
        value: start.value,
        label: start.label,
        view,
        of: pinned ? "the saved view" : lowerFirst(axis.allLabel),
      };
    },
  );
  const [draftGoal, setDraftGoal] = React.useState<PatchboardGoal | null>(null);
  const canHaveGoal = features.referenceLines && spec !== null && spec.type !== "donut";
  const liveGoal = draftGoal ? { ...draftGoal, view: viewKey, of: "" } : goal;
  const goalMuted = liveGoal !== null && liveGoal.view !== viewKey;
  const goalLines: ChartReferenceLine[] = [];
  let goalNote = "";
  if (canHaveGoal && liveGoal && dataset && measure) {
    const values = dataset.rows.map((row) => Number(row[config.measure] ?? 0));
    if (goalMuted) goalNote = `Goal is for ${liveGoal.of}`;
    else {
      // A mark you left out is still drawn as a ghost, but it no longer counts.
      const counted = dataset.rows.filter(
        (row) =>
          !ownFilters.some(
            (filter) => filter.operator === "exclude" && Object.is(filter.value, row[axisId]),
          ),
      );
      const { meetingCount, totalCount } = evaluateReferenceLine(
        { ...dataset, rows: counted },
        { id, fieldId: config.measure, value: liveGoal.value, label: liveGoal.label },
        format,
      );
      goalNote = `${meetingCount} of ${totalCount} at goal`;
    }
    // Another view's goal is context only, so it may not flatten the marks to make itself fit.
    if (!goalMuted || liveGoal.value <= 3 * Math.max(...values)) {
      const short = formatValue(measure, liveGoal.value, { ...format, compact: true });
      goalLines.push({
        id: "goal",
        value: liveGoal.value,
        label: goalMuted ? goalNote : `${liveGoal.label} ${short}`,
        muted: goalMuted,
      });
    }
  }

  /* Marks. The chart, the keyboard, the table, and touch all end up in these functions. */

  const seriesKeyOf = (index: number) => {
    const datum = model?.data[index];
    return typeof datum?.key === "string" ? datum.key : model?.series[0]?.key;
  };
  const markAt = (
    index: number,
    trigger: ChartMarkContextMenuEvent["trigger"],
    anchor = { x: 0, y: 0 },
  ) => {
    const datum = model?.data[index];
    if (!model || !dataset || !datum) return null;
    const seriesKey = seriesKeyOf(index);
    return buildMarkContextMenuEvent({
      model,
      dataset,
      datum,
      index,
      anchor,
      trigger,
      ...(seriesKey ? { seriesKey } : {}),
    });
  };
  const indexOf = (value: Scalar) =>
    (model?.data ?? []).findIndex((datum, index) =>
      Object.is(model?.toSelection(datum, seriesKeyOf(index))?.value, value),
    );
  const stateOf = React.useCallback(
    (value: Scalar): MarkVisualState => markStateFor(ownFilters, value),
    [ownFilters],
  );
  const canFilter = features.crossFilter && !pinned;
  const toFilter = (mark: ChartMarkContextMenuEvent): CrossFilterSelection => ({
    fieldId: axisId,
    label: axis.label,
    value: mark.selection.value,
    displayValue: mark.displayLabel,
    sourceChartId: id,
  });
  const toggleMark = (mark: ChartMarkContextMenuEvent) => {
    const { value } = mark.selection;
    if (!canFilter || value === null) return;
    if (cross.isExcluded(axisId, value)) cross.removeFilter(axisId, value, "exclude");
    else cross.toggleFilter(toFilter(mark));
  };

  const baseDetail: DetailScope = {
    include: { ...query.include, ...Object.fromEntries(query.drill) },
    exclude: query.exclude,
  };
  const scopeParts = [
    ...(pinned?.item.description ? [pinned.item.description] : []),
    ...drill.path.map((step) => `${step.levelLabel}: ${step.displayValue ?? step.value}`),
    ...applied.map(filterText),
  ];

  const openMarkMenu = (mark: ChartMarkContextMenuEvent, trigger: HTMLElement | null) => {
    if (!dataset || !spec || !model) return;
    board.dismissHint();
    const { value } = mark.selection;
    const label = mark.displayLabel;
    const state = stateOf(value);
    const items: ChartContextMenuItem[] = [];
    if (features.drillDown && value !== null) {
      const remaining = drill.remainingDimensions.filter(
        (dimension) => !(dimension.dimensionField in query.include),
      );
      items.push({
        id: "drill",
        label: "Drill down by",
        icon: <CornerDownRight className="size-4" />,
        disabled: remaining.length === 0,
        disabledReason: "No more fields to drill by",
        children: remaining.map((dimension) => ({
          id: `drill-${dimension.id}`,
          label: dimension.label,
          onSelect: () => {
            board.setTouchMark(null);
            drill.drillInto(value, label, dimension.dimensionField);
          },
        })),
      });
    }
    if (canFilter && value !== null) {
      const left = model.data.filter(
        (datum, index) =>
          stateOf(model.toSelection(datum, seriesKeyOf(index))?.value ?? null) !== "excluded",
      ).length;
      items.push({
        id: "keep",
        label: `Keep only "${label}"`,
        icon: <CircleDot className="size-4" />,
        disabled: state === "selected",
        disabledReason: "Already the only one kept",
        onSelect: () => cross.setFilter(toFilter(mark)),
      });
      items.push(
        state === "excluded"
          ? {
              id: "restore",
              label: `Restore "${label}"`,
              icon: <RotateCcw className="size-4" />,
              onSelect: () => cross.removeFilter(axisId, value, "exclude"),
            }
          : {
              id: "exclude",
              label: `Exclude "${label}"`,
              icon: <Ban className="size-4" />,
              disabled: left <= 1,
              disabledReason: "Nothing would be left",
              onSelect: () => cross.excludeFilter(toFilter(mark)),
            },
      );
    }
    const detail: DetailScope = {
      ...baseDetail,
      include: { ...baseDetail.include, ...(value === null ? {} : { [axisId]: String(value) }) },
    };
    if (features.underlyingData && value !== null) {
      const known = board.rowCounts.get(JSON.stringify(detailScope(tenant, detail)));
      items.push({
        id: "underlying",
        label: `Show underlying data${known === undefined ? "" : ` (${plural(known, "row")})`}`,
        icon: <Table2 className="size-4" />,
        onSelect: () =>
          board.openPanel({
            kind: "data",
            title: label,
            scopeText: [...scopeParts, `${axis.label}: ${label}`].join(" · "),
            detail,
          }),
      });
    }
    if (board.askLabel) {
      items.push({
        id: "ask",
        label: `${board.askLabel} ${label}…`,
        icon: <MessageCircleQuestionMark className="size-4" />,
        onSelect: () =>
          board.openPanel({
            kind: "ask",
            mark: {
              tileId: config.id,
              tileTitle: title,
              fieldId: axisId,
              fieldLabel: axis.label,
              value,
              label,
              ...(mark.formattedValue ? { formattedValue: mark.formattedValue } : {}),
              ...(mark.share ? { share: mark.share } : {}),
              ...(mark.change ? { change: mark.change } : {}),
              columns: dataset.fields.map((field) => field.label),
              dataset,
              spec,
            },
          }),
      });
    }
    if (items.length > 0) items.push({ type: "divider", id: "divider" });
    items.push({
      id: "copy",
      label: "Copy value",
      icon: <Copy className="size-4" />,
      onSelect: () => copyText(String(mark.measureValue ?? ""), board.toast),
    });
    if (features.exportData && value !== null) {
      // Without access to the detail rows, a slice is just the aggregated row on screen.
      const exportAs = (format: ExportFormat) =>
        features.underlyingData
          ? board.exportSlice(detail, `${title} ${label}`, format)
          : board.exportRows(
              filterUnderlyingRows(dataset, { fieldId: axisId, value }),
              `${title} ${label}`,
              format,
            );
      items.push({
        id: "export",
        label: "Export slice",
        icon: <Download className="size-4" />,
        children: (["csv", "markdown"] as const).map((format) => ({
          id: `export-${format}`,
          label: EXPORT_LABELS[format],
          onSelect: () => exportAs(format),
        })),
      });
    }
    board.openMenu({
      anchor: mark.anchor,
      trigger,
      label: `Actions for ${label}`,
      header: { title: label, subtitle: markSubtitle(mark, axis, measure, scopeParts.length > 0) },
      items,
    });
  };
  const openMarkMenuLatest = useLatest(openMarkMenu);
  const offerTouchActions = (mark: ChartMarkContextMenuEvent) => {
    board.dismissHint();
    board.setTouchMark({
      label: mark.displayLabel,
      ...(mark.formattedValue ? { value: mark.formattedValue } : {}),
      // Read the handler when it is pressed: the tap itself has just changed the filters.
      openMenu: (anchor, trigger) => openMarkMenuLatest.current({ ...mark, anchor }, trigger),
    });
  };

  // The chart keeps these two for as long as it is on screen, so they look up the rest when used.
  const plot = React.useRef<HTMLDivElement>(null);
  const touched = React.useRef(false);
  const select = useLatest((selection: ChartSelection) => {
    const mark = markAt(indexOf(selection.value), "button");
    if (!mark) return;
    toggleMark(mark);
    if (touched.current) offerTouchActions(mark);
  });
  const selectMark = React.useCallback(
    (selection: ChartSelection) => select.current(selection),
    [select],
  );
  const menuForMark = React.useCallback(
    (mark: ChartMarkContextMenuEvent) =>
      openMarkMenuLatest.current(
        mark,
        plot.current?.querySelector<HTMLElement>(".recharts-surface") ?? null,
      ),
    [openMarkMenuLatest],
  );

  /* Pins. A pin stores the question, never the answer. */

  const allFilters = splitFilters(
    boardFilters.filter((f) => !settled.has(f.fieldId) || f.fieldId === axisId),
  );
  const pinKey = fileSlug(
    buildScopedCacheKey(toScope(tenant, { ...query, ...allFilters })).keyHash,
  ).slice(0, 40);
  const sourceId = `${config.id}:${pinKey}`;
  const isPinned = !pinned && board.pins.isPinned(sourceId);
  const pinView = () => {
    if (!spec || pinned) return;
    if (isPinned) {
      board.pins.unpinChart(sourceId);
      board.toast("Unpinned", () => pinViewLatest.current());
      return;
    }
    const description = [
      ...drill.path.map((step) => `${step.levelLabel}: ${step.displayValue ?? step.value}`),
      ...boardFilters
        .filter((f) => !drill.path.some((s) => s.dimensionField === f.fieldId))
        .map(filterText),
    ].join(" · ");
    const saved = board.pins.pinChart({
      sourceId,
      title,
      ...(description ? { description: description.slice(0, 480) } : {}),
      spec,
      datasetId: spec.datasetId,
      resourceKey: config.resourceKey,
      scopeKey: board.scopeKey,
      size: config.size ?? "half",
      filters: {
        tile: config.id,
        noun: config.noun,
        measure: config.measure,
        chart: config.chart,
        groupBy: axisId,
        include: JSON.stringify(allFilters.include),
        exclude: JSON.stringify(allFilters.exclude),
        drill: JSON.stringify(query.drill),
      },
      ...(goal && !goalMuted && canHaveGoal
        ? {
            referenceLines: [
              { id: "goal", fieldId: config.measure, value: goal.value, label: goal.label },
            ],
          }
        : {}),
    });
    if (saved) board.toast("Pinned", () => board.pins.unpinChart(saved.id));
    else board.toast("The board is full. Unpin something first.");
  };
  const pinViewLatest = useLatest(pinView);
  const { pinActions } = board;
  React.useEffect(() => {
    if (pinned || focusOnly) return;
    pinActions.set(config.id, () => pinViewLatest.current());
    return () => {
      pinActions.delete(config.id);
    };
  }, [config.id, focusOnly, pinActions, pinViewLatest, pinned]);

  const openTileMenu = (button: HTMLElement) => {
    const noHover = window.matchMedia("(hover: none)").matches;
    const items: ChartContextMenuItem[] = [
      {
        id: "view",
        label: asTable ? "View as chart" : "View as table",
        icon: asTable ? <ChartColumn className="size-4" /> : <Table2 className="size-4" />,
        onSelect: () => setAsTable(!asTable),
      },
    ];
    if (noHover && !focused) {
      items.push({
        id: "focus",
        label: "Open focus view",
        icon: <Maximize2 className="size-4" />,
        onSelect: () => board.setFocusId(id),
      });
    }
    if (noHover && features.pinToBoard && !pinned) {
      items.push({
        id: "pin",
        label: isPinned ? "Unpin" : "Pin to board",
        icon: isPinned ? <PinOff className="size-4" /> : <Pin className="size-4" />,
        onSelect: pinView,
      });
    }
    if (canHaveGoal && !pinned && !focusOnly) {
      items.push({
        id: "goal",
        label: "Goal line…",
        icon: <Target className="size-4" />,
        onSelect: () => setPopover({ kind: "goal", anchor: button }),
      });
    }
    if (features.underlyingData) {
      items.push({
        id: "underlying",
        label: "Show underlying data",
        icon: <Rows3 className="size-4" />,
        onSelect: () =>
          board.openPanel({
            kind: "data",
            title,
            scopeText: [...scopeParts, ...ownFilters.map(filterText)].join(" · ") || "whole board",
            detail: mergeDetail(baseDetail, splitFilters(ownFilters)),
          }),
      });
    }
    if (features.exportData && dataset) {
      items.push({
        id: "export",
        label: "Export",
        icon: <Download className="size-4" />,
        children: (["csv", "json", "markdown"] as const).map((format) => ({
          id: `export-${format}`,
          label: EXPORT_LABELS[format],
          onSelect: () => board.exportRows(dataset, title, format),
        })),
      });
    }
    if (drill.currentDepth === 0 && !focusOnly) {
      items.push({
        id: "title",
        label: pinned ? "Rename" : "Edit title",
        icon: <Pencil className="size-4" />,
        onSelect: () => setPopover({ kind: "title", anchor: button }),
      });
    }
    items.push({
      id: "about",
      label: "About this data",
      icon: <Info className="size-4" />,
      onSelect: () => setPopover({ kind: "about", anchor: button }),
    });
    if (pinned) items.push(...pinnedItems(pinned, board));
    board.openMenu({ ...menuBelow(button), label: `Actions for ${title}`, items });
  };

  /* Rendering */

  const [cursor, setCursor] = React.useState<number | null>(null);
  const cursorMark = cursor === null ? null : markAt(cursor, "keyboard");
  const height = useFocusHeight(focused) ?? PLOT_HEIGHT[config.size ?? "half"];
  const chartKey = JSON.stringify([query.groupBy, query.drill, focused]);

  const meta = (
    <TileMeta
      axis={axis}
      depth={drill.currentDepth}
      crumbs={[
        pinned ? "Saved view" : (dimensions.find((d) => d.id === config.dimension)?.allLabel ?? ""),
        ...pathLabels,
      ]}
      onJump={drill.jumpTo}
      notes={[
        cursorMark
          ? [
              cursorMark.displayLabel,
              cursorMark.formattedValue,
              canFilter ? "Enter filters, Shift+F10 opens actions" : "Shift+F10 opens actions",
            ]
              .filter(Boolean)
              .join(" · ")
          : null,
        ...(cursorMark
          ? []
          : [
              measure?.currency ?? null,
              pinned?.item.description ?? null,
              ...applied.map(filterText),
              // These charts cannot outline or total around a mark, so they say it in words.
              ...(spec?.type === "line" || spec?.type === "donut"
                ? ownFilters.map((filter) =>
                    filter.operator === "exclude"
                      ? `${filter.displayValue ?? filter.value} left out of the board`
                      : `${filter.displayValue ?? filter.value} selected`,
                  )
                : []),
              goalNote || null,
            ]),
      ].filter((note): note is string => Boolean(note))}
      warning={
        result.failed && result.isCurrent
          ? "Refresh failed. These are the last rows that loaded."
          : dataset && dataset.completeness.status !== "complete"
            ? dataset.completeness.status === "partial"
              ? "Partial data"
              : "Completeness unknown"
            : null
      }
    />
  );

  const body =
    !dataset || !spec || !model ? (
      result.failed ? (
        <div style={{ height }}>
          <ChartErrorState
            title="The data could not be loaded"
            message="The request failed. The rest of the board still works."
            onRetry={result.reload}
          />
        </div>
      ) : (
        <div style={{ height }} aria-busy="true">
          <ChartSkeleton shape={axis.temporal ? "line" : config.chart} />
        </div>
      )
    ) : (
      <div
        aria-busy={result.busy}
        className={cn(
          "transition-opacity duration-160 motion-reduce:transition-none",
          result.busy && "opacity-60",
        )}
      >
        {asTable ? (
          <TileTable
            height={height}
            title={title}
            axis={axis}
            measure={measure}
            marks={model.data.map((_, index) => markAt(index, "button"))}
            stateOf={stateOf}
            onToggle={canFilter ? toggleMark : null}
            onMenu={openMarkMenu}
          />
        ) : (
          <PlotArea
            key={chartKey}
            plot={plot}
            touched={touched}
            count={model.data.length}
            takeFocus={takeFocus}
            onCursor={setCursor}
            onEnter={(index) => {
              const mark = markAt(index, "keyboard");
              if (mark) toggleMark(mark);
            }}
            onMenu={(index, anchor, trigger) => {
              const mark = markAt(index, "keyboard", anchor);
              if (mark) openMarkMenu(mark, trigger);
            }}
          >
            <MarkChart
              dataset={dataset}
              spec={spec}
              height={height}
              goals={JSON.stringify(goalLines)}
              canFilter={canFilter}
              stateOf={stateOf}
              onSelect={selectMark}
              onMenu={menuForMark}
            />
            {hint && board.hintVisible && !focused && spec.type === "bar" ? (
              <HintPill onDismiss={board.dismissHint} />
            ) : null}
          </PlotArea>
        )}
      </div>
    );

  const pinButton =
    features.pinToBoard && !pinned && !focusOnly ? (
      <button
        type="button"
        aria-label="Pin to board"
        aria-pressed={isPinned}
        onClick={pinView}
        className={ICON_BUTTON}
      >
        <Pin aria-hidden="true" className={cn("size-4", isPinned && "fill-current")} />
      </button>
    ) : null;
  const menuButton = (
    <button
      type="button"
      aria-haspopup="menu"
      aria-label={`Actions for ${title}`}
      onClick={(event) => openTileMenu(event.currentTarget)}
      className={ICON_BUTTON}
    >
      <Ellipsis aria-hidden="true" className="size-4" />
    </button>
  );

  return (
    <>
      {focusOnly ? null : (
        <article
          data-testid={pinned ? `pinned-item-${id}` : `chart-panel-${config.id}`}
          data-size={pinned?.item.size}
          aria-label={title}
          className={cn(
            TILE,
            "group/tile flex min-w-0 flex-col",
            (pinned?.item.size ?? config.size) === "full" && "col-span-full",
            className,
          )}
        >
          <div className="flex h-11 shrink-0 items-center gap-0.5 pr-1.5 pl-4">
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold" title={title}>
              {title}
            </h2>
            <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 motion-reduce:transition-none [@media(hover:none)]:hidden">
              {pinButton}
              <button
                type="button"
                aria-label="Open focus view"
                onClick={() => board.setFocusId(id)}
                className={ICON_BUTTON}
              >
                <Maximize2 aria-hidden="true" className="size-4" />
              </button>
            </div>
            {menuButton}
          </div>
          {focused ? <div className="min-h-5 px-4" /> : meta}
          <div className="px-4 pt-1 pb-4 max-md:px-3">
            {focused ? <div style={{ height: PLOT_HEIGHT[config.size ?? "half"] }} /> : body}
          </div>
        </article>
      )}
      {focused ? (
        <FocusView title={title} meta={meta} actions={[pinButton, menuButton]}>
          {body}
        </FocusView>
      ) : null}
      {popover ? (
        <Popover
          anchor={popover.anchor}
          label={{ goal: "Goal line", title: "Edit title", about: "About this data" }[popover.kind]}
          onClose={() => {
            setPopover(null);
            setDraftGoal(null);
          }}
        >
          {popover.kind === "goal" ? (
            <GoalForm
              goal={goal}
              scopeText={scopeParts.join(" · ") || lowerFirst(axis.allLabel)}
              onDraft={setDraftGoal}
              onSave={(next) => {
                const of = scopeParts.join(" · ") || lowerFirst(axis.allLabel);
                setGoal(next ? { ...next, view: viewKey, of } : null);
                setDraftGoal(null);
                setPopover(null);
                popover.anchor.focus({ preventScroll: true });
              }}
            />
          ) : popover.kind === "title" ? (
            <TitleForm
              title={title}
              onSave={(next) => {
                if (pinned) board.pins.renameChart(pinned.item.id, next);
                else setCustomTitle(toSafeTitle(next));
                setPopover(null);
                popover.anchor.focus({ preventScroll: true });
              }}
            />
          ) : dataset ? (
            <Provenance dataset={dataset} />
          ) : (
            <p>Nothing has loaded yet.</p>
          )}
        </Popover>
      ) : null}
    </>
  );
}

/** The last line of the tooltip. After a tap, the action bar says the same thing with a button. */
function markHint(canFilter: boolean): string {
  if (typeof window !== "undefined" && window.matchMedia("(hover: none)").matches) {
    return canFilter ? "Tap to filter" : "Tap for actions";
  }
  return canFilter ? "Click to filter · Right-click for actions" : "Right-click for actions";
}

function mergeDetail(base: DetailScope, extra: DetailScope): DetailScope {
  return {
    include: { ...base.include, ...extra.include },
    exclude: { ...base.exclude, ...extra.exclude },
  };
}

/** The line under a mark's name. A share appears only where the parts really make a whole. */
function markSubtitle(
  mark: ChartMarkContextMenuEvent,
  axis: PatchboardDimension,
  measure: Field | undefined,
  filtered: boolean,
): string {
  const value = mark.formattedValue ?? "No value";
  if (axis.temporal) return mark.change ? `${value} · ${mark.change}` : value;
  if (mark.share) return `${value} · ${mark.share} of ${filtered ? "filtered total" : "total"}`;
  return measure ? `${value} ${measure.label.toLowerCase()}` : value;
}

/** Twenty pixels under the title: the drill path when there is one, then what is true of the view. */
function TileMeta({
  axis,
  depth,
  crumbs,
  onJump,
  notes,
  warning,
}: {
  axis: PatchboardDimension;
  depth: number;
  crumbs: readonly string[];
  onJump: (depth: number) => void;
  notes: readonly string[];
  warning: string | null;
}) {
  return (
    <div
      className={cn(
        "flex min-h-5 items-center gap-1.5 px-4 text-xs text-muted-foreground max-md:px-3.5",
        depth > 0 && "flex-wrap",
      )}
    >
      {warning ? (
        <span className="flex shrink-0 items-center gap-1 font-medium text-foreground">
          <AlertTriangle aria-hidden="true" className="size-3.5 text-destructive" />
          {warning}
        </span>
      ) : null}
      {depth > 0 ? (
        <nav aria-label="Drill path" data-testid="drill-path">
          <ol className="flex flex-wrap items-center gap-1">
            {crumbs.map((crumb, index) =>
              index < depth ? (
                <li key={`${index}-${crumb}`} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onJump(index)}
                    className={cn(
                      "min-h-5 cursor-pointer rounded-sm px-0.5 font-medium text-foreground underline underline-offset-2 hover:no-underline max-md:min-h-11 max-md:px-1.5 pointer-coarse:min-h-11",
                      FOCUS_RING,
                    )}
                  >
                    {crumb}
                  </button>
                  <span aria-hidden="true">›</span>
                </li>
              ) : (
                <li key={`${index}-${crumb}`} aria-current="page">
                  {crumb} by {axis.label.toLowerCase()}
                </li>
              ),
            )}
          </ol>
        </nav>
      ) : null}
      <p aria-live="polite" className="min-w-0 truncate" title={notes.join(" · ")}>
        {depth > 0 && notes.length > 0 ? "· " : null}
        {notes.join(" · ")}
      </p>
    </div>
  );
}

function HintPill({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div
      data-testid="mark-hint"
      className="pointer-events-none absolute top-[58px] left-[40%] flex h-8 -translate-y-1/2 items-center rounded-full border bg-popover pl-3 text-xs font-medium text-popover-foreground shadow-md motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-300"
    >
      <span className="pointer-coarse:hidden">Try a right-click</span>
      <span className="hidden pointer-coarse:inline">Tap any bar</span>
      <button
        type="button"
        aria-label="Dismiss hint"
        onClick={onDismiss}
        className={cn(ICON_BUTTON, "pointer-events-auto rounded-full")}
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * The chart itself. It redraws only when the picture changes. A redraw replaces the marks, and one
 * that lands between a press and its release takes the click with it.
 */
const MarkChart = React.memo(function MarkChart({
  dataset,
  spec,
  height,
  goals,
  canFilter,
  stateOf,
  onSelect,
  onMenu,
}: {
  dataset: ChartDataset;
  spec: ChartSpec;
  height: number;
  /** The goal lines as JSON, so equal lines compare as equal. */
  goals: string;
  canFilter: boolean;
  stateOf: (value: Scalar) => MarkVisualState;
  onSelect: (selection: ChartSelection) => void;
  onMenu: (mark: ChartMarkContextMenuEvent) => void;
}) {
  return (
    <ChartView
      dataset={dataset}
      spec={{ ...spec, presentation: { ...spec.presentation, height } }}
      size="md"
      onSelect={onSelect}
      onMarkContextMenu={onMenu}
      getMarkState={(selection) => stateOf(selection.value)}
      referenceLines={JSON.parse(goals) as ChartReferenceLine[]}
      tooltipHint={markHint(canFilter)}
      // The block's own card, header, and footer give way to the tile around it. The halo keeps
      // a value readable where a goal line crosses it.
      className="gap-0 rounded-none border-0 bg-transparent py-0 shadow-none [&_.recharts-label-list_text]:stroke-card [&_.recharts-label-list_text]:[paint-order:stroke] [&_.recharts-label-list_text]:[stroke-width:5px] [&_[data-slot=card-content]]:px-0 [&_[data-slot=card-footer]]:hidden [&_[data-slot=card-header]]:hidden"
    />
  );
});

const MARKS = ".recharts-bar-rectangle, .recharts-pie-sector";

/**
 * Adds what the chart library leaves out: Enter and Shift+F10 on the mark the arrow keys are on.
 * It counts the same arrow presses the chart's own tooltip does, so the two stay on one mark.
 */
function PlotArea({
  plot: ref,
  touched,
  count,
  takeFocus,
  onCursor,
  onEnter,
  onMenu,
  children,
}: {
  plot: React.RefObject<HTMLDivElement | null>;
  /** Whether the last press came from a finger. */
  touched: React.RefObject<boolean>;
  count: number;
  /** True once after a drill, when this chart replaces the one that had focus. */
  takeFocus: () => boolean;
  onCursor: (index: number | null) => void;
  onEnter: (index: number) => void;
  onMenu: (index: number, anchor: { x: number; y: number }, trigger: HTMLElement) => void;
  children: React.ReactNode;
}) {
  const index = React.useRef(0);
  const menuKeyAt = React.useRef(0);
  const cursor = useLatest(onCursor);

  React.useEffect(() => {
    if (takeFocus()) ref.current?.focus({ preventScroll: true });
    return () => cursor.current(null);
  }, [cursor, ref, takeFocus]);

  const anchorFor = (at: number) => {
    const plot = ref.current;
    const mark =
      plot?.querySelectorAll(MARKS)[at] ?? plot?.querySelector(".recharts-active-dot") ?? plot;
    const rect = mark?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 };
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  };

  return (
    <div
      ref={ref}
      tabIndex={-1}
      onPointerDownCapture={(event) => {
        touched.current = event.pointerType === "touch";
      }}
      onFocusCapture={(event) => {
        if (event.target !== ref.current && event.target.matches(":focus-visible")) {
          if (event.target.closest(".recharts-wrapper")) cursor.current(index.current);
        }
      }}
      onBlurCapture={() => cursor.current(null)}
      onContextMenuCapture={(event) => {
        // The menu key also fires a context menu event, at a place that is not the mark.
        if (Date.now() - menuKeyAt.current > 500) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDownCapture={(event) => {
        const target = event.target as Element;
        if (!target.closest(".recharts-wrapper") || count === 0) return;
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          const next = index.current + (event.key === "ArrowRight" ? 1 : -1);
          index.current = Math.max(0, Math.min(count - 1, next));
          cursor.current(index.current);
        } else if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          onEnter(index.current);
        } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
          event.preventDefault();
          event.stopPropagation();
          menuKeyAt.current = Date.now();
          onMenu(index.current, anchorFor(index.current), target as HTMLElement);
        }
      }}
      className="relative rounded-md outline-none [&_[class*=recharts-zIndex-layer]]:outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200 [&_.recharts-surface:focus-visible]:rounded-md [&_.recharts-surface:focus-visible]:outline-2 [&_.recharts-surface:focus-visible]:outline-ring"
    >
      {children}
    </div>
  );
}

/** The same marks as rows. Everything a mark can do works here without touching the chart. */
function TileTable({
  height,
  title,
  axis,
  measure,
  marks,
  stateOf,
  onToggle,
  onMenu,
}: {
  height: number;
  title: string;
  axis: PatchboardDimension;
  measure: Field | undefined;
  marks: readonly (ChartMarkContextMenuEvent | null)[];
  stateOf: (value: Scalar) => MarkVisualState;
  onToggle: ((mark: ChartMarkContextMenuEvent) => void) | null;
  onMenu: (mark: ChartMarkContextMenuEvent, trigger: HTMLElement) => void;
}) {
  return (
    <div style={{ height }} className="overflow-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">{title}</caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="sticky top-0 border-b bg-card py-2 text-left font-medium">
              {axis.label}
            </th>
            <th scope="col" className="sticky top-0 border-b bg-card py-2 text-right font-medium">
              {measure?.label}
            </th>
            <th scope="col" className="sticky top-0 w-px border-b bg-card py-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {marks.map((mark) => {
            if (!mark) return null;
            const state = stateOf(mark.selection.value);
            const excluded = state === "excluded";
            return (
              <tr
                key={String(mark.selection.value)}
                data-state={state}
                className={state === "dimmed" ? "text-muted-foreground" : undefined}
              >
                <th
                  scope="row"
                  className={cn(
                    "border-b py-1 text-left font-medium",
                    excluded && "text-muted-foreground line-through",
                  )}
                >
                  {mark.displayLabel}
                </th>
                <td
                  className={cn(
                    "border-b py-1 text-right tabular-nums",
                    excluded && "text-muted-foreground line-through",
                  )}
                >
                  {mark.formattedValue}
                </td>
                <td className="border-b py-1">
                  <div className="flex items-center justify-end gap-1 pl-3">
                    {onToggle ? (
                      <button
                        type="button"
                        aria-pressed={excluded ? undefined : state === "selected"}
                        aria-label={`${excluded ? "Restore" : "Filter to"} ${mark.displayLabel}`}
                        onClick={() => onToggle(mark)}
                        className={cn(
                          "h-8 cursor-pointer rounded-md border px-2.5 text-xs font-medium text-foreground hover:bg-accent aria-pressed:border-ring aria-pressed:bg-accent",
                          TOUCHABLE,
                          FOCUS_RING,
                        )}
                      >
                        {excluded ? "Restore" : "Filter"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-label={`Actions for ${mark.displayLabel}`}
                      onClick={(event) => {
                        const { anchor, trigger } = menuBelow(event.currentTarget);
                        onMenu({ ...mark, anchor }, trigger);
                      }}
                      className={ICON_BUTTON}
                    >
                      <Ellipsis aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function GoalForm({
  goal,
  scopeText,
  onDraft,
  onSave,
}: {
  goal: PatchboardGoal | null;
  scopeText: string;
  onDraft: (goal: PatchboardGoal | null) => void;
  onSave: (goal: PatchboardGoal | null) => void;
}) {
  const [value, setValue] = React.useState(goal ? String(goal.value) : "");
  const [label, setLabel] = React.useState(goal?.label ?? "Goal");
  const fieldId = React.useId();
  const read = (nextValue: string, nextLabel: string): PatchboardGoal | null => {
    const number = Number(nextValue);
    if (nextValue.trim() === "" || !Number.isFinite(number)) return null;
    return { value: number, label: nextLabel.trim() || "Goal" };
  };
  const next = read(value, label);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (next) onSave(next);
      }}
    >
      <label htmlFor={`${fieldId}-value`} className="flex flex-col gap-1.5 font-medium">
        Value
        <input
          id={`${fieldId}-value`}
          type="number"
          step="any"
          data-autofocus=""
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            onDraft(read(event.target.value, label));
          }}
          className={cn(FIELD, "tabular-nums")}
        />
      </label>
      <label htmlFor={`${fieldId}-label`} className="flex flex-col gap-1.5 font-medium">
        Label
        <input
          id={`${fieldId}-label`}
          maxLength={32}
          value={label}
          onChange={(event) => {
            setLabel(event.target.value);
            onDraft(read(value, event.target.value));
          }}
          className={FIELD}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        For {scopeText}. It stays at this value when the view changes.
      </p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" className={TOUCHABLE} disabled={!next}>
          Save
        </Button>
        {goal ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={TOUCHABLE}
            onClick={() => onSave(null)}
          >
            Remove
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function TitleForm({ title, onSave }: { title: string; onSave: (title: string) => void }) {
  const [draft, setDraft] = React.useState(title);
  const fieldId = React.useId();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.trim()) onSave(draft.trim());
      }}
    >
      <label htmlFor={fieldId} className="flex flex-col gap-1.5 font-medium">
        Title
        <input
          id={fieldId}
          data-autofocus=""
          maxLength={120}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className={FIELD}
        />
      </label>
      <Button
        type="submit"
        size="sm"
        className={cn("self-start", TOUCHABLE)}
        disabled={!draft.trim()}
      >
        Save
      </Button>
    </form>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Focus view                                                                                   */
/* -------------------------------------------------------------------------------------------- */

const focusHeight = () => Math.max(240, Math.min(800, window.innerHeight - 180));

/** The plot height in the focus view, right from its first frame. */
function useFocusHeight(focused: boolean): number | null {
  const [, redraw] = React.useReducer((count: number) => count + 1, 0);
  React.useEffect(() => {
    if (!focused) return;
    window.addEventListener("resize", redraw);
    return () => window.removeEventListener("resize", redraw);
  }, [focused]);
  return focused ? focusHeight() : null;
}

/** One tile on the whole screen, with its path, chips, and mark menu still working. */
function FocusView({
  title,
  meta,
  actions,
  children,
}: {
  title: string;
  meta: React.ReactNode;
  actions: readonly React.ReactNode[];
  children: React.ReactNode;
}) {
  const { setFocusId, stepFocus, panelOpen } = useBoard();
  const ref = React.useRef<HTMLDivElement>(null);
  useEscape(true, () => setFocusId(null));

  React.useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal={!panelOpen}
      aria-label={`${title}, focus view`}
      data-testid="focus-view"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Tab" || panelOpen || !ref.current) return;
        const stops = [
          ...ref.current.querySelectorAll<HTMLElement>("button, input, a[href], [tabindex='0']"),
        ].filter((element) => element.offsetParent !== null || element instanceof SVGElement);
        const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
        const atEdge =
          document.activeElement === edge ||
          (event.shiftKey && document.activeElement === ref.current);
        if (!atEdge) return;
        event.preventDefault();
        (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
      }}
      className={cn(
        "fixed inset-0 z-50 flex flex-col overflow-y-auto bg-card text-card-foreground outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-160",
        panelOpen && "lg:right-[380px]",
      )}
    >
      <div className="flex shrink-0 items-center gap-1 border-b py-1.5 pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
        {stepFocus ? (
          <>
            <button
              type="button"
              aria-label="Previous tile"
              onClick={() => stepFocus(-1)}
              className={ICON_BUTTON}
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Next tile"
              onClick={() => stepFocus(1)}
              className={ICON_BUTTON}
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </>
        ) : null}
        {actions.map((action, index) => (
          <React.Fragment key={index}>{action}</React.Fragment>
        ))}
        <button
          type="button"
          aria-label="Close focus view"
          onClick={() => setFocusId(null)}
          className={ICON_BUTTON}
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 py-3">
        {meta}
        <FilterChips className="px-4" />
      </div>
      <div className="min-h-0 flex-1 px-4 pb-4">{children}</div>
    </div>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Pinned board                                                                                 */
/* -------------------------------------------------------------------------------------------- */

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === "string")
  );
}

/** Storage can be edited by anyone with the browser open, so a pin is read as untrusted input. */
function readPin(
  item: PatchboardItem,
  dimensions: readonly PatchboardDimension[],
): SavedView | null {
  const { filters, resourceKey } = item;
  const known = (field: string) => dimensions.some((dimension) => dimension.id === field);
  try {
    if (!filters || !resourceKey) return null;
    const { tile, noun, measure, chart, groupBy } = filters;
    const include: unknown = JSON.parse(String(filters.include));
    const exclude: unknown = JSON.parse(String(filters.exclude));
    const drill: unknown = JSON.parse(String(filters.drill));
    if (
      typeof tile !== "string" ||
      typeof noun !== "string" ||
      typeof measure !== "string" ||
      typeof groupBy !== "string" ||
      (chart !== "bar" && chart !== "line" && chart !== "donut") ||
      !known(groupBy) ||
      !isStringRecord(include) ||
      !Object.keys(include).every(known) ||
      typeof exclude !== "object" ||
      exclude === null ||
      !Object.entries(exclude).every(
        ([field, values]) =>
          known(field) && Array.isArray(values) && values.every((v) => typeof v === "string"),
      ) ||
      !Array.isArray(drill) ||
      !drill.every(
        (step) =>
          Array.isArray(step) &&
          step.length === 2 &&
          typeof step[1] === "string" &&
          known(String(step[0])) &&
          step[0] !== groupBy,
      )
    ) {
      return null;
    }
    return {
      config: {
        id: tile,
        resourceKey,
        title: item.title,
        measure,
        noun,
        dimension: groupBy,
        chart,
        size: item.size,
      },
      include,
      exclude: exclude as Record<string, string[]>,
      drill: drill as [string, string][],
    };
  } catch {
    return null;
  }
}

function unpinWithUndo(item: PatchboardItem, index: number, board: BoardContextValue) {
  const { pins } = board;
  pins.unpinChart(item.id);
  board.toast("Unpinned", () => {
    const { dataset: _rows, ...reference } = item;
    if (!pins.pinChart(reference)) return;
    pins.reorderChart(pins.items.length - 1, index);
  });
}

function pinnedItems(pinned: PinnedView, board: BoardContextValue): ChartContextMenuItem[] {
  const { item, index, count } = pinned;
  const move = (to: number) => {
    board.pins.reorderChart(index, to);
    board.toast(`Moved to ${to + 1} of ${count}`);
  };
  return [
    { type: "divider", id: "pinned-divider" },
    {
      id: "resize",
      label: item.size === "full" ? "Make half width" : "Make full width",
      icon: <MoveHorizontal className="size-4" />,
      onSelect: () => board.pins.resizeChart(item.id, item.size === "full" ? "half" : "full"),
    },
    ...(index > 0
      ? [
          {
            id: "up",
            label: "Move up",
            icon: <ArrowUp className="size-4" />,
            onSelect: () => move(index - 1),
          },
        ]
      : []),
    ...(index < count - 1
      ? [
          {
            id: "down",
            label: "Move down",
            icon: <ArrowDown className="size-4" />,
            onSelect: () => move(index + 1),
          },
        ]
      : []),
    {
      id: "unpin",
      label: "Unpin",
      icon: <PinOff className="size-4" />,
      destructive: true,
      onSelect: () => unpinWithUndo(item, index, board),
    },
  ];
}

function PinnedBoard({
  items,
  onPinStarter,
}: {
  items: readonly PatchboardItem[];
  onPinStarter: () => void;
}) {
  const board = useBoard();
  const [layout, setLayout] = React.useState<"grid" | "stack">("grid");
  const { dimensions } = board;
  const views = React.useMemo(
    () => items.map((item) => readPin(item, dimensions)),
    [items, dimensions],
  );
  if (items.length === 0) {
    return (
      <div className={cn(TILE, "flex flex-col items-center gap-3 px-6 py-16 text-center")}>
        <Pin aria-hidden="true" className="size-6 text-muted-foreground" />
        <h2 className="font-semibold">Nothing pinned yet</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          Pin a chart from Explore to keep it here. A pin saves the view, never its rows.
        </p>
        <Button variant="outline" className={TOUCHABLE} onClick={onPinStarter}>
          Pin a starter chart
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 max-md:gap-3">
      <fieldset
        aria-label="Layout"
        className="m-0 hidden w-fit gap-0.5 self-end rounded-lg border bg-card p-0.5 lg:flex"
      >
        {(["grid", "stack"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={layout === value}
            onClick={() => setLayout(value)}
            className={cn(
              BAR_BUTTON,
              "text-muted-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground",
            )}
          >
            {value === "grid" ? (
              <LayoutGrid aria-hidden="true" className="size-4" />
            ) : (
              <Rows3 aria-hidden="true" className="size-4" />
            )}
            {value === "grid" ? "Grid" : "Stack"}
          </button>
        ))}
      </fieldset>
      <div
        data-layout={layout}
        className={cn(
          "grid gap-4 max-md:gap-3",
          board.panelOpen ? "xl:grid-cols-2" : "lg:grid-cols-2",
        )}
      >
        {items.map((item, index) => {
          const wide = layout === "stack" ? "col-span-full" : undefined;
          const saved = views[index];
          return saved ? (
            <Tile
              key={item.id}
              config={saved.config}
              pinned={{ ...saved, item, index, count: items.length }}
              className={wide}
            />
          ) : (
            <article
              key={item.id}
              data-testid={`pinned-item-${item.id}`}
              className={cn(TILE, "flex flex-col items-start gap-3 p-4", wide)}
            >
              <h2 className="text-sm font-semibold">{item.title}</h2>
              <p className="text-sm text-muted-foreground">
                This pin was saved by another version and cannot be opened.
              </p>
              <Button
                variant="outline"
                size="sm"
                className={TOUCHABLE}
                onClick={() => unpinWithUndo(item, index, board)}
              >
                Unpin
              </Button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
