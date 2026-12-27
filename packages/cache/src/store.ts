import { CacheValidationError } from "./errors.js";

/**
 * Reserved key prefix for shared store-backed scope generation tokens.
 * Stores must treat these keys as metadata (never evicted by dataset LRU limits or short TTLs).
 */
export const GENERATION_KEY_PREFIX = "__chartpatch_gen__:";

export function isGenerationKey(key: string): boolean {
  return key.startsWith(GENERATION_KEY_PREFIX);
}

export interface GenerationTokenValue {
  generation: number;
  token?: string;
}

export function extractGenerationToken(entry: CacheEntry<unknown> | null | undefined): {
  generation: number;
  token: string;
} {
  if (!entry || typeof entry.value !== "object" || entry.value === null) {
    return { generation: 0, token: "" };
  }
  const raw = entry.value as { generation?: unknown; token?: unknown };
  const generation =
    typeof raw.generation === "number" && Number.isInteger(raw.generation) && raw.generation >= 0
      ? raw.generation
      : 0;
  const token = typeof raw.token === "string" && raw.token.length > 0 ? raw.token : "";
  return { generation, token };
}

export interface CacheEntry<T = unknown> {
  value: T;
  cachedAt: number;
  expiresAt: number;
  staleUntil: number;
  keyHash: string;
  tags: string[];
  tenantId?: string;
  scope?: string;
  resourceKey?: string;
  subjectId?: string;
  authRevision?: string;
  namespace?: string;
  tenantGeneration?: number;
  resourceGeneration?: number;
  scopeGeneration?: number;
  keyGeneration?: number;
  sizeBytes?: number;
}

export type CacheEnvelope<T = unknown> = CacheEntry<T>;

export interface CacheStoreStats {
  entries: number;
  bytes: number;
  evictions: number;
}

export type BypassSwapOutcome = "committed" | "conflict" | "rejected";

export interface BypassSwapParams {
  genKey: string;
  expectedGeneration: number;
  expectedToken: string;
  nextGenEntry: CacheEntry<GenerationTokenValue>;
  genTtlMs: number;
  prevStorageKey: string;
  nextStorageKey: string;
  nextEntry: CacheEntry<unknown>;
  entryTtlMs: number;
}

export interface DatasetCacheStore {
  get<T = unknown>(key: string): Promise<CacheEntry<T> | null> | CacheEntry<T> | null;
  set<T = unknown>(key: string, entry: CacheEntry<T>, ttlMs: number): Promise<void> | void;
  delete(key: string, tags?: readonly string[]): Promise<void> | void;
  deleteByTag?(tag: string): Promise<number> | number;
  /**
   * Atomically publish `nextEntry` at generation key `key` ONLY when the currently stored
   * generation matches `expectedGeneration` (and optional `expectedToken`) and
   * `nextEntry.value.generation` is strictly greater than the currently stored generation.
   * Returns `true` when published, `false` when another writer moved the generation first.
   */
  compareAndSwapGeneration?(
    key: string,
    expectedGeneration: number,
    nextEntry: CacheEntry<GenerationTokenValue>,
    ttlMs: number,
    expectedToken?: string,
  ): Promise<boolean> | boolean;
  /**
   * Atomically advance a generation key to at least `minNextGeneration`, guaranteed strictly
   * greater than any currently stored generation (never regressing a higher generation).
   * Returns the newly stored generation number.
   */
  advanceGeneration?(
    key: string,
    minNextGeneration: number,
    entryFactory: (nextGeneration: number) => CacheEntry<GenerationTokenValue>,
    ttlMs: number,
  ): Promise<number> | number;
  /**
   * Atomically verify the generation still matches, validate entry size/TTL before any eviction,
   * swap `prevStorageKey` -> `nextStorageKey` in place (avoiding temporary double-occupancy under
   * tight `maxEntries`), and publish `nextGenEntry`.
   */
  commitBypassSwap?(params: BypassSwapParams): Promise<BypassSwapOutcome> | BypassSwapOutcome;
  clear?(): Promise<void> | void;
  size?(): Promise<number> | number;
  stats?(): Promise<CacheStoreStats> | CacheStoreStats;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isNonNegativeGeneration(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * Serializes a CacheEntry into JSON for external string-backed stores (KV, Redis, Upstash).
 */
export function serializeCacheEntry<T>(entry: CacheEntry<T>): string {
  try {
    const serialized = JSON.stringify(entry);
    if (typeof serialized !== "string") {
      throw new CacheValidationError(
        "CACHE_VALUE_INVALID",
        "Cache entry could not be serialized to JSON",
      );
    }
    return serialized;
  } catch (err) {
    if (err instanceof CacheValidationError) {
      throw err;
    }
    throw new CacheValidationError(
      "CACHE_VALUE_INVALID",
      "Cache entry could not be serialized to JSON",
    );
  }
}

/**
 * Validates and parses a raw value read from an external store into a CacheEntry envelope.
 * Returns null if the raw payload is malformed or corrupted.
 */
export function parseCacheEntry<T>(raw: unknown): CacheEntry<T> | null {
  let candidate: unknown = raw;
  if (typeof raw === "string") {
    try {
      candidate = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) {
    return null;
  }

  const record = candidate as Record<string, unknown>;
  if (
    !("value" in record) ||
    typeof record.cachedAt !== "number" ||
    !Number.isFinite(record.cachedAt) ||
    typeof record.expiresAt !== "number" ||
    !Number.isFinite(record.expiresAt) ||
    typeof record.staleUntil !== "number" ||
    !Number.isFinite(record.staleUntil) ||
    !isNonEmptyString(record.keyHash) ||
    !Array.isArray(record.tags) ||
    !record.tags.every((tag) => typeof tag === "string")
  ) {
    return null;
  }

  if (record.tenantId !== undefined && !isNonEmptyString(record.tenantId)) {
    return null;
  }
  if (record.scope !== undefined && !isNonEmptyString(record.scope)) {
    return null;
  }
  if (record.resourceKey !== undefined && !isNonEmptyString(record.resourceKey)) {
    return null;
  }
  if (record.subjectId !== undefined && !isNonEmptyString(record.subjectId)) {
    return null;
  }
  if (record.authRevision !== undefined && !isNonEmptyString(record.authRevision)) {
    return null;
  }
  if (record.namespace !== undefined && !isNonEmptyString(record.namespace)) {
    return null;
  }
  if (record.tenantGeneration !== undefined && !isNonNegativeGeneration(record.tenantGeneration)) {
    return null;
  }
  if (
    record.resourceGeneration !== undefined &&
    !isNonNegativeGeneration(record.resourceGeneration)
  ) {
    return null;
  }
  if (record.scopeGeneration !== undefined && !isNonNegativeGeneration(record.scopeGeneration)) {
    return null;
  }
  if (record.keyGeneration !== undefined && !isNonNegativeGeneration(record.keyGeneration)) {
    return null;
  }
  if (
    record.sizeBytes !== undefined &&
    (typeof record.sizeBytes !== "number" || !Number.isFinite(record.sizeBytes))
  ) {
    return null;
  }

  return {
    value: record.value as T,
    cachedAt: record.cachedAt,
    expiresAt: record.expiresAt,
    staleUntil: record.staleUntil,
    keyHash: record.keyHash,
    tags: [...record.tags],
    ...(record.tenantId !== undefined ? { tenantId: record.tenantId } : {}),
    ...(record.scope !== undefined ? { scope: record.scope } : {}),
    ...(record.resourceKey !== undefined ? { resourceKey: record.resourceKey } : {}),
    ...(record.subjectId !== undefined ? { subjectId: record.subjectId } : {}),
    ...(record.authRevision !== undefined ? { authRevision: record.authRevision } : {}),
    ...(record.namespace !== undefined ? { namespace: record.namespace } : {}),
    ...(record.tenantGeneration !== undefined ? { tenantGeneration: record.tenantGeneration } : {}),
    ...(record.resourceGeneration !== undefined
      ? { resourceGeneration: record.resourceGeneration }
      : {}),
    ...(record.scopeGeneration !== undefined ? { scopeGeneration: record.scopeGeneration } : {}),
    ...(record.keyGeneration !== undefined ? { keyGeneration: record.keyGeneration } : {}),
    ...(record.sizeBytes !== undefined ? { sizeBytes: record.sizeBytes } : {}),
  };
}
