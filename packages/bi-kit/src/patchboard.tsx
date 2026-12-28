"use client";

import {
  type ChartDataset,
  type ChartSpec,
  ChartSpecSchema,
  SafeTextSchema,
  SafeTitleSchema,
  type Scalar,
  SUPPORTED_VARIANTS,
  toSafeTitle,
  validateChart,
  validateDataset,
} from "@chartpatch/core";
import {
  type CSSProperties,
  type ReactElement,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import { useBiFeatures } from "./features.js";
import type { ReferenceLineSpec } from "./reference-line.js";

export type PatchboardItemSize = "half" | "full";

export interface PatchboardChartReference {
  id: string;
  sourceId: string;
  title: string;
  description?: string;
  datasetId: string;
  resourceKey?: string;
  scopeKey: string;
  spec: ChartSpec;
  size: PatchboardItemSize;
  pinnedAt: string;
  filters?: Record<string, Scalar>;
  referenceLines?: ReferenceLineSpec[];
}

export interface PatchboardItem extends PatchboardChartReference {
  /**
   * In-memory dataset for the currently active scope only.
   * Never persisted to storage; cleared synchronously whenever `scopeKey` changes.
   */
  dataset?: ChartDataset;
}

export interface PatchboardStorageAdapter {
  load(partitionKey?: string): PatchboardChartReference[];
  save(items: readonly PatchboardChartReference[], partitionKey?: string): void;
}

export interface PinChartInput {
  id?: string;
  sourceId: string;
  title: string;
  description?: string;
  spec: ChartSpec;
  dataset?: ChartDataset;
  datasetId?: string;
  resourceKey?: string;
  /**
   * Required exact scopeKey matching the active `usePatchboard({ scopeKey })`.
   * Rejects missing, invalid, or mismatched scopeKeys so a stale saved pin callback
   * from Scope A can never attach Scope A data into Scope B after a rerender.
   */
  scopeKey: string;
  size?: PatchboardItemSize;
  filters?: Record<string, Scalar>;
  referenceLines?: ReferenceLineSpec[];
}

export interface UsePatchboardOptions {
  storage?: PatchboardStorageAdapter;
  storageKey?: string;
  /**
   * Required non-empty tenant/authorization scope key (for example
   * `buildPatchboardScopeKey(tenantId, scope)`). Storage keys are partitioned
   * unambiguously by `[storageKey, scopeKey]`, legacy unscoped or cross-scope
   * records are quarantined and dropped on load, raw dataset rows are never
   * persisted, and changing `scopeKey` or `storageKey` immediately clears
   * in-memory datasets and reloads the board.
   */
  scopeKey: string;
  initialItems?: PatchboardItem[];
  maxItems?: number;
}

export interface UsePatchboardReturn {
  items: readonly PatchboardItem[];
  isPinned: (sourceIdOrId: string) => boolean;
  pinChart: (input: PinChartInput) => PatchboardItem | null;
  unpinChart: (idOrSourceId: string) => void;
  reorderChart: (fromIndex: number, toIndex: number) => void;
  renameChart: (id: string, title: string) => void;
  resizeChart: (id: string, size: PatchboardItemSize) => void;
  clearBoard: () => void;
}

export interface PinButtonProps {
  pinned: boolean;
  onToggle: () => void;
  label?: string;
  disabled?: boolean;
  enabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

const DEFAULT_STORAGE_KEY = "chartpatch.liveboard.v1";
const DEFAULT_MAX_ITEMS = 24;
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const DEFAULT_MEMORY_BUCKET = "__default__";

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isValidIdentifier(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 200) {
    return false;
  }
  return !hasControlChars(value);
}

function isValidScopeKey(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 500 ||
    value !== value.trim()
  ) {
    return false;
  }
  return !hasControlChars(value);
}

/**
 * Produces an unambiguous JSON-tuple scope key for `[tenantId, scope]` so pairs
 * like `("a:b", "c")` and `("a", "b:c")` can never collide.
 */
export function buildPatchboardScopeKey(tenantId: string, scope: string): string {
  if (!isValidScopeKey(tenantId)) {
    throw new Error(
      'Patchboard "tenantId" must be a non-empty string without leading/trailing whitespace or control characters.',
    );
  }
  if (!isValidScopeKey(scope)) {
    throw new Error(
      'Patchboard "scope" must be a non-empty string without leading/trailing whitespace or control characters.',
    );
  }
  return JSON.stringify([tenantId, scope]);
}

/**
 * Produces an unambiguous storage partition key for `[storageKey, scopeKey]`.
 */
export function buildPatchboardPartitionKey(storageKey: string, scopeKey: string): string {
  if (!isValidIdentifier(storageKey)) {
    throw new Error(
      'Patchboard "storageKey" must be a non-empty string without control characters.',
    );
  }
  if (!isValidScopeKey(scopeKey)) {
    throw new Error(
      'Patchboard "scopeKey" must be a non-empty string without leading/trailing whitespace or control characters.',
    );
  }
  return JSON.stringify([storageKey, scopeKey]);
}

function parseScopeFromPartitionKey(partitionKey: string | undefined): string | undefined {
  if (typeof partitionKey !== "string" || partitionKey.length === 0) return undefined;
  try {
    const parsed: unknown = JSON.parse(partitionKey);
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "string" &&
      isValidScopeKey(parsed[1])
    ) {
      return parsed[1];
    }
  } catch {
    // Non-tuple custom key falls back to explicit expectedScopeKey.
  }
  return undefined;
}

function isValidScalar(value: unknown): value is Scalar {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  return typeof value === "number" && Number.isFinite(value);
}

function validateFiltersRecord(raw: unknown): Record<string, Scalar> | null {
  if (!isPlainRecord(raw)) return null;
  const entries: [string, Scalar][] = [];
  for (const key of Object.getOwnPropertyNames(raw)) {
    if (key.length === 0 || key.length > 200 || UNSAFE_KEYS.has(key)) return null;
    const value = raw[key];
    if (!isValidScalar(value)) return null;
    entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

function validateReferenceLines(raw: unknown): ReferenceLineSpec[] | null {
  if (!Array.isArray(raw)) return null;
  const validated: ReferenceLineSpec[] = [];
  for (const entry of raw) {
    if (!isPlainRecord(entry)) return null;
    if (typeof entry.id !== "string" || entry.id.trim().length === 0 || entry.id.length > 200) {
      return null;
    }
    if (
      typeof entry.fieldId !== "string" ||
      entry.fieldId.trim().length === 0 ||
      entry.fieldId.length > 200
    ) {
      return null;
    }
    if (typeof entry.value !== "number" || !Number.isFinite(entry.value)) return null;
    const labelCheck = SafeTextSchema.safeParse(entry.label);
    if (!labelCheck.success) return null;
    if (
      entry.direction !== undefined &&
      entry.direction !== "above" &&
      entry.direction !== "below"
    ) {
      return null;
    }
    if (entry.color !== undefined && (typeof entry.color !== "string" || entry.color.length > 64)) {
      return null;
    }
    validated.push({
      id: entry.id,
      fieldId: entry.fieldId,
      value: entry.value,
      label: labelCheck.data,
      ...(entry.direction !== undefined ? { direction: entry.direction } : {}),
      ...(entry.color !== undefined ? { color: entry.color } : {}),
    });
  }
  return validated;
}

function validateSpecStructurally(rawSpec: unknown): ChartSpec | null {
  const parsed = ChartSpecSchema.safeParse(rawSpec);
  if (!parsed.success) return null;
  const spec = parsed.data;
  const variant = spec.presentation?.variant;
  if (variant !== undefined && !SUPPORTED_VARIANTS[spec.type].includes(variant)) {
    return null;
  }
  return spec;
}

/**
 * Strictly validates a persisted pin entry for `expectedScopeKey`.
 * Quarantines/drops any legacy unscoped record (missing or empty `scopeKey`),
 * any cross-scope record (`scopeKey !== expectedScopeKey`), and any malformed
 * or tampered payload. Always strips raw `dataset` rows so storage never hydrates
 * persisted rows.
 */
function validatePatchboardChartReference(
  raw: unknown,
  expectedScopeKey: string,
): PatchboardChartReference | null {
  if (!isValidScopeKey(expectedScopeKey)) return null;
  if (!isPlainRecord(raw)) return null;
  if (!isValidIdentifier(raw.id)) return null;
  if (!isValidIdentifier(raw.sourceId)) return null;

  const titleCheck = SafeTitleSchema.safeParse(raw.title);
  if (!titleCheck.success) return null;

  let description: string | undefined;
  if (raw.description !== undefined) {
    const descCheck = SafeTextSchema.safeParse(raw.description);
    if (!descCheck.success) return null;
    description = descCheck.data;
  }

  let resourceKey: string | undefined;
  if (raw.resourceKey !== undefined) {
    if (!isValidIdentifier(raw.resourceKey)) return null;
    resourceKey = raw.resourceKey;
  }

  // Quarantine legacy unscoped or cross-scope records: scopeKey MUST be present and exact.
  if (!isValidScopeKey(raw.scopeKey) || raw.scopeKey !== expectedScopeKey) {
    return null;
  }
  const scopeKey = raw.scopeKey;

  if (raw.size !== "half" && raw.size !== "full") return null;
  if (typeof raw.pinnedAt !== "string" || Number.isNaN(Date.parse(raw.pinnedAt))) return null;

  let validatedSpec: ChartSpec;
  let validatedDatasetId: string;

  if (raw.dataset !== undefined) {
    // Reject tampered embedded datasets even before stripping them from the returned reference.
    const datasetResult = validateDataset(raw.dataset);
    if (!datasetResult.ok) return null;
    const specResult = validateChart(datasetResult.value, raw.spec);
    if (!specResult.ok) return null;
    validatedSpec = specResult.value;
    validatedDatasetId = datasetResult.value.id;
    if (raw.datasetId !== undefined && raw.datasetId !== validatedDatasetId) {
      return null;
    }
  } else {
    const spec = validateSpecStructurally(raw.spec);
    if (!spec) return null;
    validatedSpec = spec;
    const candidateDatasetId = raw.datasetId ?? spec.datasetId;
    if (!isValidIdentifier(candidateDatasetId) || candidateDatasetId !== spec.datasetId) {
      return null;
    }
    validatedDatasetId = candidateDatasetId;
  }

  let filters: Record<string, Scalar> | undefined;
  if (raw.filters !== undefined) {
    const validatedFilters = validateFiltersRecord(raw.filters);
    if (!validatedFilters) return null;
    filters = validatedFilters;
  }

  let referenceLines: ReferenceLineSpec[] | undefined;
  if (raw.referenceLines !== undefined) {
    const validatedLines = validateReferenceLines(raw.referenceLines);
    if (!validatedLines) return null;
    referenceLines = validatedLines;
  }

  return {
    id: raw.id,
    sourceId: raw.sourceId,
    title: titleCheck.data,
    ...(description !== undefined ? { description } : {}),
    datasetId: validatedDatasetId,
    ...(resourceKey !== undefined ? { resourceKey } : {}),
    scopeKey,
    spec: validatedSpec,
    size: raw.size,
    pinnedAt: raw.pinnedAt,
    ...(filters !== undefined ? { filters } : {}),
    ...(referenceLines !== undefined ? { referenceLines } : {}),
  };
}

/**
 * Extracts a lightweight, row-free scoped chart reference from a pinned chart item
 * for browser or server-side persistence without copying raw dataset rows.
 */
export function toPatchboardChartReference(
  item: PatchboardItem | PatchboardChartReference,
): PatchboardChartReference {
  if (!isValidScopeKey(item.scopeKey)) {
    throw new Error(
      'Cannot create a PatchboardChartReference without a valid non-empty "scopeKey".',
    );
  }
  const datasetId =
    item.datasetId || ("dataset" in item ? item.dataset?.id : undefined) || item.spec.datasetId;
  return {
    id: item.id,
    sourceId: item.sourceId,
    title: item.title,
    ...(item.description !== undefined ? { description: item.description } : {}),
    datasetId,
    ...(item.resourceKey !== undefined ? { resourceKey: item.resourceKey } : {}),
    scopeKey: item.scopeKey,
    spec: item.spec,
    size: item.size,
    pinnedAt: item.pinnedAt,
    ...(item.filters !== undefined ? { filters: { ...item.filters } } : {}),
    ...(item.referenceLines !== undefined ? { referenceLines: [...item.referenceLines] } : {}),
  };
}

/**
 * In-memory storage adapter for tests, previews, or ephemeral Patchboards.
 * Partitions stored row-free references by `partitionKey` and strips raw dataset rows.
 */
export function createMemoryPatchboardStorage(
  initial: readonly (PatchboardChartReference | PatchboardItem)[] = [],
  options: { storageKey?: string; scopeKey?: string } = {},
): PatchboardStorageAdapter {
  const buckets = new Map<string, PatchboardChartReference[]>();

  if (initial.length > 0 && isValidScopeKey(options.scopeKey)) {
    const partitionKey = buildPatchboardPartitionKey(
      options.storageKey ?? DEFAULT_STORAGE_KEY,
      options.scopeKey,
    );
    const sanitized: PatchboardChartReference[] = [];
    for (const item of initial) {
      const valid = validatePatchboardChartReference(item, options.scopeKey);
      if (valid) sanitized.push(valid);
    }
    buckets.set(partitionKey, sanitized);
  }

  return {
    load(partitionKey) {
      const bucketKey = partitionKey ?? DEFAULT_MEMORY_BUCKET;
      const stored = buckets.get(bucketKey);
      if (!stored) return [];
      const expectedScope = parseScopeFromPartitionKey(partitionKey);
      const valid: PatchboardChartReference[] = [];
      for (const entry of stored) {
        const targetScope = expectedScope ?? entry.scopeKey;
        const checked = validatePatchboardChartReference(entry, targetScope);
        if (checked) valid.push(checked);
      }
      return valid;
    },
    save(items, partitionKey) {
      const bucketKey = partitionKey ?? DEFAULT_MEMORY_BUCKET;
      const expectedScope = parseScopeFromPartitionKey(partitionKey);
      const sanitized: PatchboardChartReference[] = [];
      for (const item of items) {
        const targetScope = expectedScope ?? item.scopeKey;
        const checked = validatePatchboardChartReference(item, targetScope);
        if (checked) sanitized.push(checked);
      }
      buckets.set(bucketKey, sanitized);
    },
  };
}

/**
 * SSR-safe `localStorage` adapter that partitions by `[storageKey, scopeKey]`,
 * validates every restored chart reference against `@chartpatch/core`, quarantines
 * and drops legacy unscoped or cross-scope entries, and strips raw dataset rows
 * before writing.
 */
export function createLocalStoragePatchboardStorage(
  storageKey = DEFAULT_STORAGE_KEY,
  expectedScopeKey?: string,
): PatchboardStorageAdapter {
  const normalizedFactoryScope = isValidScopeKey(expectedScopeKey) ? expectedScopeKey : undefined;

  function resolveTarget(partitionKey?: string): { key: string; scopeKey: string } | null {
    const scopeFromPartition = parseScopeFromPartitionKey(partitionKey);
    const resolvedScope = scopeFromPartition ?? normalizedFactoryScope;
    if (!resolvedScope) return null;
    const resolvedKey = partitionKey ?? storageKey;
    return { key: resolvedKey, scopeKey: resolvedScope };
  }

  return {
    load(partitionKey) {
      if (typeof window === "undefined") return [];
      const target = resolveTarget(partitionKey);
      if (!target) return [];
      try {
        const raw = window.localStorage.getItem(target.key);
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const valid: PatchboardChartReference[] = [];
        for (const entry of parsed) {
          const item = validatePatchboardChartReference(entry, target.scopeKey);
          if (item) valid.push(item);
        }
        return valid;
      } catch {
        return [];
      }
    },
    save(items, partitionKey) {
      if (typeof window === "undefined") return;
      const target = resolveTarget(partitionKey);
      if (!target) return;
      try {
        const sanitized: PatchboardChartReference[] = [];
        for (const item of items) {
          const checked = validatePatchboardChartReference(item, target.scopeKey);
          if (checked) sanitized.push(checked);
        }
        window.localStorage.setItem(target.key, JSON.stringify(sanitized));
      } catch {
        // Ignore storage quota or private-mode security errors.
      }
    },
  };
}

function generatePinId(sourceId: string, existing: readonly PatchboardChartReference[]): string {
  const existingIds = new Set(existing.map((item) => item.id));
  const slug =
    sourceId
      .trim()
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "chart";

  for (let attempt = 1; attempt <= 1000; attempt += 1) {
    const candidate = `pin-${slug}-${attempt}`;
    if (!existingIds.has(candidate)) return candidate;
  }
  return `pin-${slug}-${Date.now()}`;
}

function sanitizeBoardTitle(rawTitle: string): string {
  const trimmed = rawTitle.trim();
  const parsed = SafeTitleSchema.safeParse(trimmed);
  return parsed.success ? parsed.data : toSafeTitle(trimmed);
}

function loadScopedBoardState(
  adapter: PatchboardStorageAdapter,
  partitionKey: string,
  activeScopeKey: string,
  effectiveMax: number,
  initialItems?: PatchboardItem[],
): { refs: PatchboardChartReference[]; datasetsById: Map<string, ChartDataset> } {
  const loaded = adapter.load(partitionKey);
  const validLoaded: PatchboardChartReference[] = [];
  for (const entry of loaded) {
    const checked = validatePatchboardChartReference(entry, activeScopeKey);
    if (checked) validLoaded.push(checked);
  }
  if (validLoaded.length > 0) {
    return {
      refs: validLoaded.slice(0, effectiveMax),
      datasetsById: new Map(),
    };
  }

  if (initialItems && initialItems.length > 0) {
    const validInitialRefs: PatchboardChartReference[] = [];
    const datasetsById = new Map<string, ChartDataset>();
    for (const candidate of initialItems) {
      if (validInitialRefs.length >= effectiveMax) break;
      const checked = validatePatchboardChartReference(candidate, activeScopeKey);
      if (!checked) continue;
      validInitialRefs.push(checked);
      if (candidate.dataset !== undefined) {
        const dsCheck = validateDataset(candidate.dataset);
        if (dsCheck.ok) {
          datasetsById.set(checked.id, dsCheck.value);
        }
      }
    }
    return { refs: validInitialRefs, datasetsById };
  }

  return { refs: [], datasetsById: new Map() };
}

/**
 * Manages a persistent, strictly scope-isolated collection of pinned charts (Patchboard)
 * with pin, unpin, reorder, rename, resize, and clear actions.
 *
 * - Requires a non-empty `scopeKey`.
 * - Persists ONLY row-free `PatchboardChartReference` records partitioned by `[storageKey, scopeKey]`.
 * - Quarantines and drops any legacy unscoped or cross-scope records on load.
 * - Rejects mismatched `pinChart()` calls and `initialItems` without mutating state.
 * - Keeps resolved datasets strictly in scoped React memory that clears immediately on scope change.
 */
export function usePatchboard(options: UsePatchboardOptions): UsePatchboardReturn {
  const { storage, storageKey, scopeKey, initialItems, maxItems = DEFAULT_MAX_ITEMS } = options;

  if (!isValidScopeKey(scopeKey)) {
    throw new Error(
      'usePatchboard requires a non-empty "scopeKey" without leading/trailing whitespace or control characters.',
    );
  }

  const baseStorageKey = storageKey ?? DEFAULT_STORAGE_KEY;
  if (!isValidIdentifier(baseStorageKey)) {
    throw new Error(
      'usePatchboard "storageKey" must be a non-empty string without control characters.',
    );
  }

  const effectiveMax = Math.max(1, Math.trunc(maxItems));
  const partitionKey = buildPatchboardPartitionKey(baseStorageKey, scopeKey);

  const adapter = useMemo<PatchboardStorageAdapter>(
    () => storage ?? createLocalStoragePatchboardStorage(partitionKey, scopeKey),
    [storage, partitionKey, scopeKey],
  );

  const [boardState, setBoardState] = useState<{
    adapter: PatchboardStorageAdapter;
    partitionKey: string;
    scopeKey: string;
    refs: PatchboardChartReference[];
    datasetsById: Map<string, ChartDataset>;
  }>(() => {
    const initial = loadScopedBoardState(
      adapter,
      partitionKey,
      scopeKey,
      effectiveMax,
      initialItems,
    );
    return {
      adapter,
      partitionKey,
      scopeKey,
      refs: initial.refs,
      datasetsById: initial.datasetsById,
    };
  });

  let currentRefs = boardState.refs;
  let currentDatasets = boardState.datasetsById;
  if (
    boardState.adapter !== adapter ||
    boardState.partitionKey !== partitionKey ||
    boardState.scopeKey !== scopeKey
  ) {
    const reloaded = loadScopedBoardState(adapter, partitionKey, scopeKey, effectiveMax);
    currentRefs = reloaded.refs;
    currentDatasets = reloaded.datasetsById;
    setBoardState({
      adapter,
      partitionKey,
      scopeKey,
      refs: currentRefs,
      datasetsById: currentDatasets,
    });
  }

  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;

  const partitionKeyRef = useRef(partitionKey);
  partitionKeyRef.current = partitionKey;

  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;

  const maxRef = useRef(effectiveMax);
  maxRef.current = effectiveMax;

  const refsRef = useRef(currentRefs);
  refsRef.current = currentRefs;

  const datasetsRef = useRef(currentDatasets);
  datasetsRef.current = currentDatasets;

  const commit = useCallback(
    (nextRefs: PatchboardChartReference[], nextDatasets: Map<string, ChartDataset>) => {
      refsRef.current = nextRefs;
      datasetsRef.current = nextDatasets;
      setBoardState({
        adapter: adapterRef.current,
        partitionKey: partitionKeyRef.current,
        scopeKey: scopeKeyRef.current,
        refs: nextRefs,
        datasetsById: nextDatasets,
      });
      // Persist ONLY row-free references under the unambiguous [storageKey, scopeKey] partition key.
      adapterRef.current.save(
        nextRefs.map((ref) => toPatchboardChartReference(ref)),
        partitionKeyRef.current,
      );
    },
    [],
  );

  const currentItems = useMemo<readonly PatchboardItem[]>(
    () =>
      currentRefs.map((ref) => {
        const dataset = currentDatasets.get(ref.id);
        return dataset !== undefined ? { ...ref, dataset } : { ...ref };
      }),
    [currentRefs, currentDatasets],
  );

  const isPinned = useCallback(
    (sourceIdOrId: string): boolean =>
      currentRefs.some((item) => item.sourceId === sourceIdOrId || item.id === sourceIdOrId),
    [currentRefs],
  );

  const pinChart = useCallback(
    (input: PinChartInput): PatchboardItem | null => {
      const activeScopeKey = scopeKeyRef.current;

      // Unconditionally require an exact valid matching scopeKey so a stale pin callback
      // from a previous scope can never attach Scope A data into Scope B after rerender.
      if (!isValidScopeKey(input.scopeKey) || input.scopeKey !== activeScopeKey) {
        return null;
      }

      if (!isValidIdentifier(input.sourceId)) return null;
      if (input.resourceKey !== undefined && !isValidIdentifier(input.resourceKey)) return null;

      let description: string | undefined;
      if (input.description !== undefined) {
        const descCheck = SafeTextSchema.safeParse(input.description);
        if (!descCheck.success) return null;
        description = descCheck.data;
      }

      let filters: Record<string, Scalar> | undefined;
      if (input.filters !== undefined) {
        const validatedFilters = validateFiltersRecord(input.filters);
        if (!validatedFilters) return null;
        filters = validatedFilters;
      }

      let referenceLines: ReferenceLineSpec[] | undefined;
      if (input.referenceLines !== undefined) {
        const validatedLines = validateReferenceLines(input.referenceLines);
        if (!validatedLines) return null;
        referenceLines = validatedLines;
      }

      const prev = refsRef.current;
      const safeTitle = sanitizeBoardTitle(input.title);
      const id =
        input.id !== undefined
          ? isValidIdentifier(input.id)
            ? input.id
            : ""
          : generatePinId(input.sourceId, prev);
      if (!id) return null;

      const existingIndex = prev.findIndex((item) => item.id === id);
      if (existingIndex === -1 && prev.length >= maxRef.current) {
        return null;
      }

      let validatedSpec: ChartSpec;
      let validatedDataset: ChartDataset | undefined;
      let validatedDatasetId: string;

      if (input.dataset !== undefined) {
        const dsRes = validateDataset(input.dataset);
        if (!dsRes.ok) return null;
        const specRes = validateChart(dsRes.value, input.spec);
        if (!specRes.ok) return null;
        if (input.datasetId !== undefined && input.datasetId !== dsRes.value.id) return null;
        validatedDataset = dsRes.value;
        validatedSpec = specRes.value;
        validatedDatasetId = dsRes.value.id;
      } else {
        const spec = validateSpecStructurally(input.spec);
        if (!spec) return null;
        const candidateId = input.datasetId ?? spec.datasetId;
        if (!isValidIdentifier(candidateId) || candidateId !== spec.datasetId) return null;
        validatedSpec = spec;
        validatedDatasetId = candidateId;
      }

      const ref: PatchboardChartReference = {
        id,
        sourceId: input.sourceId,
        title: safeTitle,
        ...(description !== undefined ? { description } : {}),
        datasetId: validatedDatasetId,
        ...(input.resourceKey !== undefined ? { resourceKey: input.resourceKey } : {}),
        scopeKey: activeScopeKey,
        spec: validatedSpec,
        size: input.size ?? "half",
        pinnedAt: new Date().toISOString(),
        ...(filters !== undefined ? { filters } : {}),
        ...(referenceLines !== undefined ? { referenceLines } : {}),
      };

      const nextRefs =
        existingIndex >= 0
          ? prev.map((existing, idx) => (idx === existingIndex ? ref : existing))
          : [...prev, ref];

      const nextDatasets = new Map(datasetsRef.current);
      if (validatedDataset !== undefined) {
        nextDatasets.set(ref.id, validatedDataset);
      } else {
        nextDatasets.delete(ref.id);
      }

      commit(nextRefs, nextDatasets);
      return validatedDataset !== undefined ? { ...ref, dataset: validatedDataset } : { ...ref };
    },
    [commit],
  );

  const unpinChart = useCallback(
    (idOrSourceId: string): void => {
      const prev = refsRef.current;
      const hasExactId = prev.some((item) => item.id === idOrSourceId);
      const removedIds = new Set<string>();
      const next = prev.filter((item) => {
        const remove = hasExactId ? item.id === idOrSourceId : item.sourceId === idOrSourceId;
        if (remove) removedIds.add(item.id);
        return !remove;
      });
      if (next.length === prev.length) return;
      const nextDatasets = new Map(datasetsRef.current);
      for (const removedId of removedIds) {
        nextDatasets.delete(removedId);
      }
      commit(next, nextDatasets);
    },
    [commit],
  );

  const reorderChart = useCallback(
    (fromIndex: number, toIndex: number): void => {
      const prev = refsRef.current;
      if (
        !Number.isInteger(fromIndex) ||
        !Number.isInteger(toIndex) ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return;
      next.splice(toIndex, 0, moved);
      commit(next, datasetsRef.current);
    },
    [commit],
  );

  const renameChart = useCallback(
    (id: string, title: string): void => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const safeTitle = sanitizeBoardTitle(trimmed);
      const prev = refsRef.current;
      let changed = false;
      const next = prev.map((item) => {
        if (item.id !== id) return item;
        changed = true;
        return {
          ...item,
          title: safeTitle,
          spec: { ...item.spec, title: safeTitle },
        };
      });
      if (!changed) return;
      commit(next, datasetsRef.current);
    },
    [commit],
  );

  const resizeChart = useCallback(
    (id: string, size: PatchboardItemSize): void => {
      const prev = refsRef.current;
      let changed = false;
      const next = prev.map((item) => {
        if (item.id !== id || item.size === size) return item;
        changed = true;
        return { ...item, size };
      });
      if (!changed) return;
      commit(next, datasetsRef.current);
    },
    [commit],
  );

  const clearBoard = useCallback((): void => {
    if (refsRef.current.length === 0) return;
    commit([], new Map());
  }, [commit]);

  return {
    items: currentItems,
    isPinned,
    pinChart,
    unpinChart,
    reorderChart,
    renameChart,
    resizeChart,
    clearBoard,
  };
}

const basePinButtonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "4px 10px",
  borderRadius: "6px",
  border: "1px solid var(--border)",
  fontSize: "12px",
  fontWeight: 500,
  lineHeight: 1.4,
  cursor: "pointer",
};

const unpinnedStyle: CSSProperties = {
  ...basePinButtonStyle,
  backgroundColor: "var(--card)",
  color: "var(--card-foreground)",
};

const pinnedStyle: CSSProperties = {
  ...basePinButtonStyle,
  borderColor: "var(--primary)",
  backgroundColor: "var(--primary)",
  color: "var(--primary-foreground)",
};

/**
 * Toggle button for pinning or unpinning a chart on the Patchboard.
 * Automatically hides when the `pinToBoard` feature flag is disabled.
 */
export function PinButton({
  pinned,
  onToggle,
  label,
  disabled = false,
  enabled,
  className,
  style,
}: PinButtonProps): ReactElement | null {
  const features = useBiFeatures();
  const isEnabled = enabled ?? features.pinToBoard;

  if (!isEnabled) return null;

  const buttonText = label ?? (pinned ? "Pinned" : "Pin");

  return (
    <button
      type="button"
      aria-pressed={pinned}
      disabled={disabled}
      onClick={onToggle}
      className={className}
      style={{
        ...(pinned ? pinnedStyle : unpinnedStyle),
        opacity: disabled ? 0.55 : 1,
        cursor: disabled ? "not-allowed" : "pointer",
        ...style,
      }}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        width="13"
        height="13"
        viewBox="0 0 16 16"
        fill={pinned ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9.5 2.5L13.5 6.5L11 9L11.5 11.5L9.5 13.5L6.5 10.5L2.5 14.5L5.5 10.5L2.5 7.5L4.5 5.5L7 6L9.5 2.5Z" />
      </svg>
      <span>{buttonText}</span>
    </button>
  );
}
