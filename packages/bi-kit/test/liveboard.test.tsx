import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BiFeaturesProvider,
  buildLiveboardPartitionKey,
  buildLiveboardScopeKey,
  buildPatchboardScopeKey,
  CrossFilterProvider,
  createLocalStorageLiveboardStorage,
  createMemoryLiveboardStorage,
  type LiveboardStorageAdapter,
  type PatchboardItem,
  PinButton,
  type PinnedChartItem,
  type PinnedChartReference,
  toPinnedChartReference,
  type UsePatchboardOptions,
  type UsePatchboardReturn,
  useCrossFilter,
  useDrillDown,
  useLiveboard,
  usePatchboard,
} from "../src/index.js";
import {
  MULTI_DIM_DATASET,
  MULTI_DIM_SPEC,
  REGION_REVENUE_DATASET,
  REGION_REVENUE_SPEC,
} from "./fixtures.js";

describe("useLiveboard, storage adapters, and PinButton", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("supports pin, unpin, reorder, rename, resize, clear, and maxItems while persisting zero raw dataset rows", () => {
    const scopeKey = buildLiveboardScopeKey("tenant-na", "retail:na");
    const storageKey = "test.board.basic";
    const partitionKey = buildLiveboardPartitionKey(storageKey, scopeKey);
    const storage = createMemoryLiveboardStorage();
    const { result } = renderHook(() =>
      useLiveboard({ storage, storageKey, scopeKey, maxItems: 2 }),
    );

    let first: PinnedChartItem | null = null;
    let second: PinnedChartItem | null = null;
    let third: PinnedChartItem | null = null;

    act(() => {
      first = result.current.pinChart({
        sourceId: "revenue-chart",
        title: "Revenue by region",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey,
        filters: { region: "East" },
      });
      second = result.current.pinChart({
        sourceId: "sales-table",
        title: "Sales breakdown",
        spec: MULTI_DIM_SPEC,
        dataset: MULTI_DIM_DATASET,
        scopeKey,
        size: "full",
      });
      third = result.current.pinChart({
        sourceId: "overflow-chart",
        title: "Should not fit",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey,
      });
    });

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(third).toBeNull();
    expect(result.current.items).toHaveLength(2);
    expect(result.current.items[0]?.dataset).toEqual(REGION_REVENUE_DATASET);
    expect(result.current.isPinned("revenue-chart")).toBe(true);
    expect(result.current.isPinned("overflow-chart")).toBe(false);

    // Persisted entries in storage MUST be row-free references (ZERO dataset / dataset.rows).
    const storedBefore = storage.load(partitionKey);
    expect(storedBefore).toHaveLength(2);
    for (const persisted of storedBefore) {
      expect("dataset" in persisted).toBe(false);
      expect(JSON.stringify(persisted)).not.toContain('"rows"');
      expect(persisted.scopeKey).toBe(scopeKey);
    }

    // Reorder 0 -> 1
    act(() => {
      result.current.reorderChart(0, 1);
    });
    expect(result.current.items.map((i) => i.sourceId)).toEqual(["sales-table", "revenue-chart"]);

    // Out-of-bounds reorder is safely ignored
    act(() => {
      result.current.reorderChart(-1, 1);
      result.current.reorderChart(0, 99);
    });
    expect(result.current.items.map((i) => i.sourceId)).toEqual(["sales-table", "revenue-chart"]);

    // Rename updates both item.title and item.spec.title, trims whitespace
    const firstId = first!.id;
    act(() => {
      result.current.renameChart(firstId, "  Q4 Regional Revenue  ");
    });
    const renamed = result.current.items.find((i) => i.id === firstId);
    expect(renamed?.title).toBe("Q4 Regional Revenue");
    expect(renamed?.spec.title).toBe("Q4 Regional Revenue");

    // Whitespace-only rename is ignored
    act(() => {
      result.current.renameChart(firstId, "   ");
    });
    expect(result.current.items.find((i) => i.id === firstId)?.title).toBe("Q4 Regional Revenue");

    // Resize updates half -> full
    act(() => {
      result.current.resizeChart(firstId, "full");
    });
    expect(result.current.items.find((i) => i.id === firstId)?.size).toBe("full");

    // Persistence verified in partitioned storage
    expect(storage.load(partitionKey)).toHaveLength(2);

    // Unpin by id
    act(() => {
      result.current.unpinChart(firstId);
    });
    expect(result.current.items).toHaveLength(1);
    expect(result.current.isPinned("revenue-chart")).toBe(false);

    // Clear board
    act(() => {
      result.current.clearBoard();
    });
    expect(result.current.items).toHaveLength(0);
    expect(storage.load(partitionKey)).toHaveLength(0);
  });

  it("validates restored localStorage items, drops tampered/corrupt/unscoped entries, and strips raw dataset rows", () => {
    const scopeB = buildLiveboardScopeKey("tenant-b", "retail:b");
    const scopeA = buildLiveboardScopeKey("tenant-a", "retail:a");
    const key = "test.liveboard.validation";
    const storage = createLocalStorageLiveboardStorage(key, scopeB);

    const validRef: PinnedChartReference = {
      id: "pin-valid-1",
      sourceId: "revenue-chart",
      title: "Valid Revenue Chart",
      datasetId: REGION_REVENUE_DATASET.id,
      scopeKey: scopeB,
      spec: REGION_REVENUE_SPEC,
      size: "half",
      pinnedAt: "2026-10-31T12:00:00.000Z",
    };

    const legacyUnscopedWithDataset = {
      id: "pin-legacy-unscoped",
      sourceId: "legacy-chart",
      title: "Legacy Tenant A Secret",
      datasetId: REGION_REVENUE_DATASET.id,
      spec: REGION_REVENUE_SPEC,
      dataset: REGION_REVENUE_DATASET,
      size: "half",
      pinnedAt: "2026-10-31T12:00:00.000Z",
    };

    const crossScopeRecord = {
      ...validRef,
      id: "pin-cross-scope",
      scopeKey: scopeA,
      dataset: REGION_REVENUE_DATASET,
    };

    const matchingScopeWithEmbeddedDataset = {
      ...validRef,
      id: "pin-valid-with-legacy-ds",
      dataset: REGION_REVENUE_DATASET,
    };

    const tamperedScriptSpec = {
      ...validRef,
      id: "pin-xss-spec",
      spec: { ...REGION_REVENUE_SPEC, title: "<script>alert(1)</script>" },
    };

    const tamperedUnknownFieldSpec = {
      ...validRef,
      id: "pin-bad-field",
      spec: { ...REGION_REVENUE_SPEC, measures: ["does_not_exist"] },
      dataset: REGION_REVENUE_DATASET,
    };

    const tamperedDataset = {
      ...validRef,
      id: "pin-bad-dataset",
      dataset: {
        ...REGION_REVENUE_DATASET,
        completeness: { status: "complete", returnedRows: 999, totalRows: 999 },
      },
    };

    const tamperedProtoFilters = JSON.parse(
      [
        '{"id":"pin-proto","sourceId":"s","title":"Proto",',
        `"datasetId":${JSON.stringify(REGION_REVENUE_DATASET.id)},`,
        `"scopeKey":${JSON.stringify(scopeB)},`,
        `"spec":${JSON.stringify(REGION_REVENUE_SPEC)},`,
        '"size":"half","pinnedAt":"2026-10-31T12:00:00.000Z",',
        '"filters":{"__proto__":"bad"}}',
      ].join(""),
    );

    window.localStorage.setItem(
      key,
      JSON.stringify([
        validRef,
        legacyUnscopedWithDataset,
        crossScopeRecord,
        matchingScopeWithEmbeddedDataset,
        tamperedScriptSpec,
        tamperedUnknownFieldSpec,
        tamperedDataset,
        tamperedProtoFilters,
        { broken: true },
      ]),
    );

    const restored = storage.load();
    expect(restored.map((item) => item.id)).toEqual(["pin-valid-1", "pin-valid-with-legacy-ds"]);
    for (const item of restored) {
      expect(item.scopeKey).toBe(scopeB);
      expect("dataset" in item).toBe(false);
    }

    // Corrupt JSON never throws
    window.localStorage.setItem(key, "{invalid-json");
    expect(storage.load()).toEqual([]);

    // Unscoped adapter with no partitionKey fails closed (returns []).
    window.localStorage.setItem(key, JSON.stringify([legacyUnscopedWithDataset]));
    expect(createLocalStorageLiveboardStorage(key).load()).toEqual([]);
  });

  it("quarantines legacy unscoped pins under Tenant B even if a custom storage returns them", () => {
    const scopeB = buildLiveboardScopeKey("tenant-b", "analytics:read");
    const legacyUnscopedPin = {
      id: "pin-legacy-1",
      sourceId: "secret-tenant-a",
      title: "Tenant A Confidential Revenue",
      datasetId: REGION_REVENUE_DATASET.id,
      spec: REGION_REVENUE_SPEC,
      dataset: REGION_REVENUE_DATASET,
      size: "half" as const,
      pinnedAt: "2026-10-31T12:00:00.000Z",
    };

    // 1. Legacy unscoped record planted directly in Tenant B's localStorage partition key.
    const storageKey = "chartpatch.liveboard.quarantine";
    const partitionKeyB = buildLiveboardPartitionKey(storageKey, scopeB);
    window.localStorage.setItem(partitionKeyB, JSON.stringify([legacyUnscopedPin]));

    const { result: lsResult } = renderHook(() => useLiveboard({ storageKey, scopeKey: scopeB }));
    expect(lsResult.current.items).toEqual([]);

    // 2. Naive custom storage adapter that ignores partitionKey and returns legacy unscoped record.
    const naiveStorage: LiveboardStorageAdapter = {
      load: () => [legacyUnscopedPin as unknown as PinnedChartReference],
      save: vi.fn(),
    };
    const { result: customResult } = renderHook(() =>
      useLiveboard({ storage: naiveStorage, storageKey, scopeKey: scopeB }),
    );
    expect(customResult.current.items).toEqual([]);
  });

  it("requires a valid non-empty scopeKey and rejects mismatched explicit scopeKey on pinChart() and initialItems", () => {
    const scopeA = buildLiveboardScopeKey("tenant-a", "read");
    const scopeB = buildLiveboardScopeKey("tenant-b", "read");

    // Empty / whitespace / leading-trailing whitespace scopeKey fails closed.
    expect(() => renderHook(() => useLiveboard({ scopeKey: "" }))).toThrow(/scopeKey/);
    expect(() => renderHook(() => useLiveboard({ scopeKey: "   " }))).toThrow(/scopeKey/);
    expect(() => renderHook(() => useLiveboard({ scopeKey: " tenant-a " }))).toThrow(/scopeKey/);

    const saveSpy = vi.fn();
    const customStorage: LiveboardStorageAdapter = {
      load: vi.fn(() => []),
      save: saveSpy,
    };

    const mismatchedInitial: PinnedChartItem = {
      id: "pin-from-a",
      sourceId: "src-a",
      title: "Tenant A Pin",
      datasetId: REGION_REVENUE_DATASET.id,
      scopeKey: scopeA,
      spec: REGION_REVENUE_SPEC,
      dataset: REGION_REVENUE_DATASET,
      size: "half",
      pinnedAt: "2026-10-31T12:00:00.000Z",
    };
    const unscopedInitial = {
      ...mismatchedInitial,
      id: "pin-unscoped",
      scopeKey: undefined as unknown as string,
    };

    const { result } = renderHook(() =>
      useLiveboard({
        storage: customStorage,
        storageKey: "strict-board",
        scopeKey: scopeB,
        initialItems: [mismatchedInitial, unscopedInitial],
      }),
    );

    // Mismatched and unscoped initialItems MUST be rejected.
    expect(result.current.items).toEqual([]);

    // Mismatched explicit scopeKey on pinChart() MUST return null without mutating state or saving.
    let rejectedCross: PinnedChartItem | null = null;
    let rejectedEmpty: PinnedChartItem | null = null;
    act(() => {
      rejectedCross = result.current.pinChart({
        sourceId: "src-cross",
        title: "Cross Tenant Pin",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey: scopeA,
      });
      rejectedEmpty = result.current.pinChart({
        sourceId: "src-empty",
        title: "Empty Scope Pin",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey: "   ",
      });
    });

    expect(rejectedCross).toBeNull();
    expect(rejectedEmpty).toBeNull();
    expect(result.current.items).toEqual([]);
    expect(saveSpy).not.toHaveBeenCalled();

    // Valid pin with exact matching scopeKey succeeds and persists ZERO raw rows.
    let accepted: PinnedChartItem | null = null;
    act(() => {
      accepted = result.current.pinChart({
        sourceId: "src-b",
        title: "Tenant B Pin",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey: scopeB,
      });
    });
    expect(accepted).not.toBeNull();
    expect(result.current.items).toHaveLength(1);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    const [savedItems, savedPartitionKey] = saveSpy.mock.calls[0]!;
    expect(savedPartitionKey).toBe(buildLiveboardPartitionKey("strict-board", scopeB));
    expect(savedItems).toHaveLength(1);
    expect("dataset" in savedItems[0]).toBe(false);
    expect(JSON.stringify(savedItems)).not.toContain('"rows"');
  });

  it("rejects missing scopeKey and stale saved pinChart callbacks from Scope A after rerendering to Scope B", () => {
    const scopeA = buildLiveboardScopeKey("tenant-a", "retail:a");
    const scopeB = buildLiveboardScopeKey("tenant-b", "retail:b");
    const saveSpy = vi.fn();
    const storage: LiveboardStorageAdapter = {
      load: vi.fn(() => []),
      save: saveSpy,
    };

    const { result, rerender } = renderHook(
      ({ scopeKey }: { scopeKey: string }) =>
        useLiveboard({ storage, storageKey: "stale-callback-board", scopeKey }),
      { initialProps: { scopeKey: scopeA } },
    );

    // Capture callback + Scope A closure before switching scopes.
    const savedPinFromA = result.current.pinChart;
    const staleActionFromA = () =>
      savedPinFromA({
        sourceId: "scope-a-chart",
        title: "Scope A Secret Chart",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey: scopeA,
      });

    // Switch liveboard to Scope B.
    rerender({ scopeKey: scopeB });
    expect(result.current.items).toEqual([]);

    // Invoking the stale Scope A callback OR omitting scopeKey at runtime MUST return null without mutating Scope B!
    let staleRes: PinnedChartItem | null = null;
    let missingScopeRes: PinnedChartItem | null = null;
    act(() => {
      staleRes = staleActionFromA();
      missingScopeRes = savedPinFromA({
        sourceId: "omitted-scope-chart",
        title: "Omitted Scope Chart",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey: undefined as unknown as string,
      });
    });

    expect(staleRes).toBeNull();
    expect(missingScopeRes).toBeNull();
    expect(result.current.items).toEqual([]);
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it("passes unambiguous scope-partitioned keys to custom storage adapters and prevents (a:b, c) vs (a, b:c) collisions", () => {
    const scopeAB_C = buildLiveboardScopeKey("a:b", "c");
    const scopeA_BC = buildLiveboardScopeKey("a", "b:c");
    expect(scopeAB_C).toBe('["a:b","c"]');
    expect(scopeA_BC).toBe('["a","b:c"]');
    expect(scopeAB_C).not.toBe(scopeA_BC);

    const part1 = buildLiveboardPartitionKey("board:x", "y");
    const part2 = buildLiveboardPartitionKey("board", "x:y");
    expect(part1).not.toBe(part2);

    const buckets = new Map<string, PinnedChartReference[]>();
    const loadKeys: string[] = [];
    const saveKeys: string[] = [];
    const customAdapter: LiveboardStorageAdapter = {
      load(key) {
        if (key) loadKeys.push(key);
        return key ? [...(buckets.get(key) ?? [])] : [];
      },
      save(items, key) {
        if (key) {
          saveKeys.push(key);
          buckets.set(key, [...items]);
        }
      },
    };

    const { result, rerender } = renderHook(
      ({ scopeKey }: { scopeKey: string }) =>
        useLiveboard({ storage: customAdapter, storageKey: "shared-board", scopeKey }),
      { initialProps: { scopeKey: scopeAB_C } },
    );

    act(() => {
      result.current.pinChart({
        sourceId: "chart-ab-c",
        title: "Board (a:b, c)",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey: scopeAB_C,
      });
    });
    expect(result.current.items).toHaveLength(1);
    expect(saveKeys).toEqual([buildLiveboardPartitionKey("shared-board", scopeAB_C)]);

    // Switch to (a, b:c) -> completely isolated board and distinct partition key!
    rerender({ scopeKey: scopeA_BC });
    expect(result.current.items).toEqual([]);
    expect(loadKeys).toContain(buildLiveboardPartitionKey("shared-board", scopeA_BC));

    act(() => {
      result.current.pinChart({
        sourceId: "chart-a-bc",
        title: "Board (a, b:c)",
        spec: MULTI_DIM_SPEC,
        dataset: MULTI_DIM_DATASET,
        scopeKey: scopeA_BC,
      });
    });
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]?.title).toBe("Board (a, b:c)");
    expect(saveKeys).toEqual([
      buildLiveboardPartitionKey("shared-board", scopeAB_C),
      buildLiveboardPartitionKey("shared-board", scopeA_BC),
    ]);

    // Switch back to (a:b, c): restores row-free reference ONLY (in-memory dataset cleared on scope switch).
    rerender({ scopeKey: scopeAB_C });
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]?.title).toBe("Board (a:b, c)");
    expect(result.current.items[0]?.dataset).toBeUndefined();
  });

  it("renders accessible PinButton states and hides when pinToBoard is false", () => {
    const onToggle = vi.fn();
    const { rerender } = render(<PinButton pinned={false} onToggle={onToggle} />);

    const btn = screen.getByRole("button", { name: "Pin" });
    expect(btn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(<PinButton pinned={true} onToggle={onToggle} />);
    const pinnedBtn = screen.getByRole("button", { name: "Pinned" });
    expect(pinnedBtn).toHaveAttribute("aria-pressed", "true");

    rerender(
      <BiFeaturesProvider features={{ pinToBoard: false }}>
        <PinButton pinned={false} onToggle={onToggle} />
      </BiFeaturesProvider>,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("immediately reloads state and strips persisted rows in localStorage when storageKey or scopeKey changes", () => {
    const scopeNa = buildLiveboardScopeKey("tenant-na", "retail:na");
    const scopeEmea = buildLiveboardScopeKey("tenant-emea", "retail:emea");

    const { result, rerender } = renderHook(
      ({ storageKey, scopeKey }: { storageKey: string; scopeKey: string }) =>
        useLiveboard({ storageKey, scopeKey }),
      {
        initialProps: {
          storageKey: "chartpatch-liveboard:shared-base",
          scopeKey: scopeNa,
        },
      },
    );

    act(() => {
      result.current.pinChart({
        sourceId: "tenant-na:revenue-by-region",
        title: "NA Revenue by Region",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        resourceKey: "revenue-by-region",
        scopeKey: scopeNa,
        filters: { region: "East" },
      });
    });
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]?.title).toBe("NA Revenue by Region");
    expect(result.current.items[0]?.datasetId).toBe(REGION_REVENUE_DATASET.id);
    expect(result.current.items[0]?.resourceKey).toBe("revenue-by-region");
    expect(result.current.items[0]?.scopeKey).toBe(scopeNa);

    // Verify raw localStorage payload has ZERO dataset rows.
    const rawStored = window.localStorage.getItem(
      buildLiveboardPartitionKey("chartpatch-liveboard:shared-base", scopeNa),
    );
    expect(rawStored).not.toBeNull();
    expect(rawStored).not.toContain('"dataset"');
    expect(rawStored).not.toContain('"rows"');

    const ref = toPinnedChartReference(result.current.items[0]!);
    expect(ref.datasetId).toBe(REGION_REVENUE_DATASET.id);
    expect(ref.resourceKey).toBe("revenue-by-region");
    expect(ref.scopeKey).toBe(scopeNa);
    expect("dataset" in ref).toBe(false);

    // Switch scopeKey to EMEA -> zero NA items or datasets!
    rerender({
      storageKey: "chartpatch-liveboard:shared-base",
      scopeKey: scopeEmea,
    });
    expect(result.current.items).toHaveLength(0);
    expect(result.current.isPinned("tenant-na:revenue-by-region")).toBe(false);

    // Pin in EMEA
    act(() => {
      result.current.pinChart({
        sourceId: "tenant-emea:sales-table",
        title: "EMEA Sales Breakdown",
        spec: MULTI_DIM_SPEC,
        dataset: MULTI_DIM_DATASET,
        resourceKey: "sales-breakdown",
        scopeKey: scopeEmea,
      });
    });
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]?.title).toBe("EMEA Sales Breakdown");

    // Switch back to NA -> restores NA reference only (no EMEA items, no persisted rows).
    rerender({
      storageKey: "chartpatch-liveboard:shared-base",
      scopeKey: scopeNa,
    });
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]?.title).toBe("NA Revenue by Region");
    expect(result.current.items[0]?.dataset).toBeUndefined();
  });

  it("reloads immediately when storage adapter prop changes", () => {
    const scopeKey = buildLiveboardScopeKey("tenant-a", "read");
    const storageA = createMemoryLiveboardStorage();
    const storageB = createMemoryLiveboardStorage();

    const { result, rerender } = renderHook(({ storage }) => useLiveboard({ storage, scopeKey }), {
      initialProps: { storage: storageA },
    });

    act(() => {
      result.current.pinChart({
        sourceId: "a-1",
        title: "Adapter A Chart",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey,
      });
    });
    expect(result.current.items).toHaveLength(1);

    rerender({ storage: storageB });
    expect(result.current.items).toHaveLength(0);

    rerender({ storage: storageA });
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]?.title).toBe("Adapter A Chart");
  });

  it("resets cross-filters, drill path, pinned state, and aborts pending fetches synchronously on scope-only change", () => {
    const requests: Array<{
      tenantId: string;
      scope: string;
      filters: string[];
      drill: string[];
      signal: AbortSignal;
    }> = [];

    function ScopedBoardInner({
      tenantId,
      scope,
      scopeKey,
    }: {
      tenantId: string;
      scope: string;
      scopeKey: string;
    }) {
      const crossFilter = useCrossFilter();
      const drill = useDrillDown({
        levels: [
          { id: "region", label: "Region", dimensionField: "region" },
          { id: "channel", label: "Channel", dimensionField: "channel" },
        ],
      });
      const board = useLiveboard({ storageKey: "scope-reset-board", scopeKey });

      useEffect(() => {
        const controller = new AbortController();
        requests.push({
          tenantId,
          scope,
          filters: crossFilter.filters.map((f) => `${f.fieldId}=${String(f.value)}`),
          drill: drill.path.map((s) => `${s.dimensionField}=${String(s.value)}`),
          signal: controller.signal,
        });
        return () => {
          controller.abort();
        };
      }, [tenantId, scope, crossFilter.filters, drill.path]);

      return (
        <div>
          <span data-testid="filter-count">{crossFilter.filters.length}</span>
          <span data-testid="drill-depth">{drill.currentDepth}</span>
          <span data-testid="pin-count">{board.items.length}</span>
          <button
            type="button"
            onClick={() =>
              crossFilter.toggleFilter({
                fieldId: "region",
                label: "Region",
                value: "East",
                sourceChartId: "c1",
              })
            }
          >
            Add filter
          </button>
          <button type="button" onClick={() => drill.drillInto("East", "East")}>
            Drill East
          </button>
          <button
            type="button"
            onClick={() =>
              board.pinChart({
                sourceId: "c1",
                title: "Scoped chart",
                spec: REGION_REVENUE_SPEC,
                dataset: REGION_REVENUE_DATASET,
                scopeKey,
              })
            }
          >
            Pin chart
          </button>
        </div>
      );
    }

    function ScopedBoardHarness({ tenantId, scope }: { tenantId: string; scope: string }) {
      const boardScopeKey = buildLiveboardScopeKey(tenantId, scope);
      return (
        <CrossFilterProvider key={boardScopeKey}>
          <ScopedBoardInner
            key={boardScopeKey}
            tenantId={tenantId}
            scope={scope}
            scopeKey={boardScopeKey}
          />
        </CrossFilterProvider>
      );
    }

    const { rerender } = render(<ScopedBoardHarness tenantId="tenant-na" scope="retail:na" />);

    fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
    fireEvent.click(screen.getByRole("button", { name: "Drill East" }));
    fireEvent.click(screen.getByRole("button", { name: "Pin chart" }));

    expect(screen.getByTestId("filter-count")).toHaveTextContent("1");
    expect(screen.getByTestId("drill-depth")).toHaveTextContent("1");
    expect(screen.getByTestId("pin-count")).toHaveTextContent("1");
    const lastScope1Request = requests[requests.length - 1]!;
    expect(lastScope1Request.signal.aborted).toBe(false);
    expect(lastScope1Request.filters).toEqual(["region=East"]);
    expect(lastScope1Request.drill).toEqual(["region=East"]);

    // Change ONLY scope while keeping tenantId identical!
    rerender(<ScopedBoardHarness tenantId="tenant-na" scope="retail:na:online" />);

    // Old request MUST be aborted; new scope MUST start with zero filters, zero drill, zero pins.
    expect(lastScope1Request.signal.aborted).toBe(true);
    expect(screen.getByTestId("filter-count")).toHaveTextContent("0");
    expect(screen.getByTestId("drill-depth")).toHaveTextContent("0");
    expect(screen.getByTestId("pin-count")).toHaveTextContent("0");

    const newScopeRequest = requests[requests.length - 1]!;
    expect(newScopeRequest.tenantId).toBe("tenant-na");
    expect(newScopeRequest.scope).toBe("retail:na:online");
    expect(newScopeRequest.filters).toEqual([]);
    expect(newScopeRequest.drill).toEqual([]);
    expect(newScopeRequest.signal.aborted).toBe(false);
  });

  it("exports canonical Patchboard APIs alongside backward-compatible Liveboard aliases", () => {
    expect(usePatchboard).toBe(useLiveboard);
    expect(buildPatchboardScopeKey).toBe(buildLiveboardScopeKey);

    const scopeKey = buildPatchboardScopeKey("tenant-patch", "analytics:read");
    const options: UsePatchboardOptions = {
      storage: createMemoryLiveboardStorage(),
      scopeKey,
    };
    const { result } = renderHook<UsePatchboardReturn, void>(() => usePatchboard(options));

    let pinned: PatchboardItem | null = null;
    act(() => {
      pinned = result.current.pinChart({
        sourceId: "region-bar",
        title: "Regional revenue",
        spec: REGION_REVENUE_SPEC,
        dataset: REGION_REVENUE_DATASET,
        scopeKey,
      });
    });

    expect(pinned).not.toBeNull();
    expect(result.current.items).toHaveLength(1);
    expect(result.current.isPinned("region-bar")).toBe(true);
  });
});
