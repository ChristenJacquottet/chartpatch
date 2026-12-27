import { CacheValidationError, toSafeCacheError } from "./errors.js";
import {
  buildScopedCacheKey,
  type CacheScopeInput,
  resourceTag,
  type ScopedCacheKey,
  tenantTag,
} from "./key.js";
import { createMemoryLruStore } from "./memory-lru.js";
import { sha256Hex } from "./sha256.js";
import {
  type CacheEntry,
  type DatasetCacheStore,
  extractGenerationToken,
  GENERATION_KEY_PREFIX,
  type GenerationTokenValue,
} from "./store.js";

export type CacheStatus = "hit" | "stale" | "miss" | "bypass";

export interface CacheMetadata {
  status: CacheStatus;
  keyHash: string;
  cachedAt: number;
  ageMs: number;
  expiresAt: number;
  staleUntil: number;
  coalesced: boolean;
  revalidating?: boolean;
  revalidationError?: string;
  staleErrorCode?: string;
}

export interface CachedDatasetResult<T> {
  dataset: T;
  cache: CacheMetadata;
}

export interface CacheTelemetry {
  hits: number;
  misses: number;
  staleHits: number;
  bypasses: number;
  coalesced: number;
  evictions: number;
  revalidations: number;
  revalidationErrors: number;
  invalidations: number;
  hitRate: number;
}

export type CacheEvent =
  | {
      type: "read";
      status: CacheStatus;
      keyHash: string;
      ageMs: number;
      coalesced: boolean;
      revalidating?: boolean;
    }
  | {
      type: "revalidation_start";
      keyHash: string;
    }
  | {
      type: "revalidation_success";
      keyHash: string;
      durationMs: number;
    }
  | {
      type: "revalidation_error";
      keyHash: string;
      durationMs: number;
      errorCode: string;
      errorMessage: string;
    }
  | {
      type: "corrupt_entry";
      keyHash: string;
    }
  | {
      type: "invalidate";
      target: "key" | "tenant" | "resource" | "tag";
      count: number;
      keyHash?: string;
    };

export interface DatasetCacheOptions<T = unknown> {
  store?: DatasetCacheStore;
  ttlMs?: number;
  staleWhileRevalidateMs?: number;
  validate?: ((value: unknown) => value is T) | ((value: unknown) => boolean);
  now?: () => number;
  onTelemetry?: (event: CacheEvent) => void;
}

export interface GetOrFetchOptions {
  bypassCache?: boolean;
  ttlMs?: number;
  staleWhileRevalidateMs?: number;
}

type ResolvedDataset<T, V> = [V] extends [never] ? T : V;

export interface DatasetCache<T = unknown> {
  getOrFetch<V extends T = T>(
    scope: CacheScopeInput,
    fetcher: () => Promise<V> | V,
    options?: GetOrFetchOptions,
  ): Promise<CachedDatasetResult<ResolvedDataset<T, V>>>;
  invalidateKey(scope: CacheScopeInput): Promise<void>;
  invalidateTenant(tenantId: string): Promise<number>;
  invalidateResource(tenantId: string, resourceKey: string): Promise<number>;
  invalidateTag(tag: string): Promise<number>;
  getTelemetry(): CacheTelemetry;
  resetTelemetry(): void;
  flushRevalidations(): Promise<void>;
}

interface GenerationSnapshot {
  tenantGeneration: number;
  resourceGeneration: number;
  scopeGeneration: number;
  keyGeneration: number;
  keyToken: string;
}

let nextCacheInstanceCounter = 0;

interface InflightRecord {
  fetchSeq: number;
  promise: Promise<CachedDatasetResult<unknown>>;
}

interface RevalidationErrorRecord {
  errorCode: string;
  message: string;
  tags: string[];
  genFingerprint: string;
}

const DEFAULT_TTL_MS = 60_000;
const DEFAULT_SWR_MS = 0;
const MIN_GENERATION_TTL_MS = 365 * 24 * 60 * 60 * 1000;

function isPromiseLike<V>(value: Promise<V> | V): value is Promise<V> {
  return (
    typeof value === "object" &&
    value !== null &&
    "then" in value &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function assertNonNegativeFinite(value: number, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      `${field} must be a non-negative finite number`,
      field,
    );
  }
  return value;
}

function assertValidTag(tag: string): string {
  if (typeof tag !== "string" || tag.trim().length === 0) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "Cache tag must be a non-empty string",
      "tag",
    );
  }
  for (let i = 0; i < tag.length; i++) {
    const code = tag.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      throw new CacheValidationError(
        "CACHE_KEY_INVALID",
        "Cache tag contains invalid control characters",
        "tag",
      );
    }
  }
  return tag;
}

function tenantGenerationKey(tenantId: string): string {
  return `${GENERATION_KEY_PREFIX}tenant:${sha256Hex(tenantId)}`;
}

function resourceGenerationKey(tenantId: string, resourceKey: string): string {
  return `${GENERATION_KEY_PREFIX}resource:${sha256Hex(`${tenantId}\0${resourceKey}`)}`;
}

function scopeGenerationKey(tenantId: string, scope: string): string {
  return `${GENERATION_KEY_PREFIX}scope:${sha256Hex(`${tenantId}\0${scope}`)}`;
}

function keyGenerationKey(keyHash: string): string {
  return `${GENERATION_KEY_PREFIX}key:${keyHash}`;
}

function tagGenerationKey(tag: string): string {
  return `${GENERATION_KEY_PREFIX}tag:${sha256Hex(tag)}`;
}

/**
 * Maps canonical automatic tags (`t:...`, `t:...:r:...`, `t:...:s:...`) to their
 * corresponding shared generation key so `invalidateTag(scopeTag(...))` propagates
 * across instances even on stores without tag listing (e.g. Cloudflare KV).
 */
function resolveGenerationKeyForTag(tag: string): string {
  const parts = tag.split(":");
  try {
    if (parts.length === 2 && parts[0] === "t" && parts[1]) {
      return tenantGenerationKey(decodeURIComponent(parts[1]));
    }
    if (parts.length === 4 && parts[0] === "t" && parts[2] === "r" && parts[1] && parts[3]) {
      return resourceGenerationKey(decodeURIComponent(parts[1]), decodeURIComponent(parts[3]));
    }
    if (parts.length === 4 && parts[0] === "t" && parts[2] === "s" && parts[1] && parts[3]) {
      return scopeGenerationKey(decodeURIComponent(parts[1]), decodeURIComponent(parts[3]));
    }
  } catch {
    // Malformed percent-encoding falls through to generic tag generation key.
  }
  return tagGenerationKey(tag);
}

function generationsEqual(a: GenerationSnapshot, b: GenerationSnapshot): boolean {
  return (
    a.tenantGeneration === b.tenantGeneration &&
    a.resourceGeneration === b.resourceGeneration &&
    a.scopeGeneration === b.scopeGeneration &&
    a.keyGeneration === b.keyGeneration &&
    a.keyToken === b.keyToken
  );
}

function generationFingerprint(g: GenerationSnapshot): string {
  return `${g.tenantGeneration}:${g.resourceGeneration}:${g.scopeGeneration}:${g.keyGeneration}:${g.keyToken}`;
}

function physicalStorageKey(scoped: ScopedCacheKey, gens: GenerationSnapshot): string {
  const base = `${scoped.key}:g:${gens.tenantGeneration}:${gens.resourceGeneration}:${gens.scopeGeneration}:${gens.keyGeneration}`;
  return gens.keyToken ? `${base}:${gens.keyToken}` : base;
}

function buildFlightKey(scoped: ScopedCacheKey, gens: GenerationSnapshot): string {
  return JSON.stringify([
    scoped.key,
    scoped.keyHash,
    scoped.authRevision ?? null,
    gens.tenantGeneration,
    gens.resourceGeneration,
    gens.scopeGeneration,
    gens.keyGeneration,
    gens.keyToken,
  ]);
}

function hasValidEnvelopeIdentity(entry: CacheEntry<unknown>, scoped: ScopedCacheKey): boolean {
  if (entry.keyHash !== scoped.keyHash) return false;
  if (entry.tenantId !== scoped.tenantId) return false;
  if (entry.scope !== scoped.scope) return false;
  if (entry.resourceKey !== scoped.resourceKey) return false;
  if (entry.subjectId !== scoped.subjectId) return false;
  if ((entry.authRevision ?? null) !== (scoped.authRevision ?? null)) return false;
  if (entry.namespace !== scoped.namespace) return false;
  if (
    typeof entry.tenantGeneration !== "number" ||
    !Number.isInteger(entry.tenantGeneration) ||
    entry.tenantGeneration < 0
  ) {
    return false;
  }
  if (
    typeof entry.resourceGeneration !== "number" ||
    !Number.isInteger(entry.resourceGeneration) ||
    entry.resourceGeneration < 0
  ) {
    return false;
  }
  if (
    typeof entry.scopeGeneration !== "number" ||
    !Number.isInteger(entry.scopeGeneration) ||
    entry.scopeGeneration < 0
  ) {
    return false;
  }
  if (
    typeof entry.keyGeneration !== "number" ||
    !Number.isInteger(entry.keyGeneration) ||
    entry.keyGeneration < 0
  ) {
    return false;
  }
  return true;
}

function hasMatchingGenerations(entry: CacheEntry<unknown>, current: GenerationSnapshot): boolean {
  return (
    entry.tenantGeneration === current.tenantGeneration &&
    entry.resourceGeneration === current.resourceGeneration &&
    entry.scopeGeneration === current.scopeGeneration &&
    entry.keyGeneration === current.keyGeneration
  );
}

/**
 * Production tenant-safe caching engine with mandatory scope isolation,
 * strict envelope binding verification, shared store-backed scope generations,
 * singleflight request coalescing, stale-while-revalidate, read-boundary validation,
 * and privacy-safe telemetry.
 */
export function createDatasetCache<T = unknown>(
  options: DatasetCacheOptions<T> = {},
): DatasetCache<T> {
  const now = options.now ?? (() => Date.now());
  const store = options.store ?? createMemoryLruStore({ now });
  const defaultTtlMs = assertNonNegativeFinite(options.ttlMs ?? DEFAULT_TTL_MS, "ttlMs");
  const defaultSwrMs = assertNonNegativeFinite(
    options.staleWhileRevalidateMs ?? DEFAULT_SWR_MS,
    "staleWhileRevalidateMs",
  );
  const generationTtlMs = Math.max(MIN_GENERATION_TTL_MS, (defaultTtlMs + defaultSwrMs) * 2);
  const validate = options.validate;
  const onTelemetry = options.onTelemetry;

  // Singleflight in-flight miss fetches keyed unambiguously by [key, keyHash, authRevision, gens].
  const inflight = new Map<string, InflightRecord>();
  // Coalesced background SWR revalidations keyed unambiguously by [key, keyHash, authRevision, gens].
  const revalidationsInflight = new Map<string, Promise<void>>();
  // Total active flights (normal, coalesced, superseded, SWR, and bypass) so local invalidation
  // fences are never cleared until every prior flight has settled.
  let activeFlightsCount = 0;
  // Last background revalidation error per key (sanitized code + fixed message only).
  const revalidationErrorState = new Map<string, RevalidationErrorRecord>();
  // Per-instance monotonic floor so rapid invalidations never regress even if clock stands still.
  const localGenFloor = new Map<string, number>();
  // Per-instance unique token namespace so candidate bypass staging keys never collide across instances.
  nextCacheInstanceCounter += 1;
  const instanceTokenPrefix = `b${nextCacheInstanceCounter.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  let bypassTokenSeq = 0;
  // Per-genKey in-instance serializer for custom stores that do not implement atomic generation hooks.
  // Advances the internal tail with `.then(cleanup, cleanup)` so caught write failures never emit
  // Node.js `unhandledRejection` events.
  const fallbackGenLocks = new Map<string, Promise<void>>();
  function withFallbackGenLock<R>(genKey: string, task: () => Promise<R>): Promise<R> {
    const prev = fallbackGenLocks.get(genKey) ?? Promise.resolve();
    const run = prev.then(task);
    const cleanup = (): void => {
      if (fallbackGenLocks.get(genKey) === tail) {
        fallbackGenLocks.delete(genKey);
      }
    };
    const tail = run.then(cleanup, cleanup);
    fallbackGenLocks.set(genKey, tail);
    return run;
  }

  // Local fallback tag index used only when the configured store does not implement deleteByTag.
  const fallbackTagToKeys = new Map<string, Set<string>>();
  const fallbackKeyToTags = new Map<string, string[]>();

  // Scoped invalidation watermarks prevent stale in-flight fetches from resurrecting invalidated
  // keys/tags without blocking unrelated tenants' concurrent fetches.
  let opSeq = 0;
  const keyInvalidatedAt = new Map<string, number>();
  const tagInvalidatedAt = new Map<string, number>();

  function hasActiveFlights(): boolean {
    return activeFlightsCount > 0 || inflight.size > 0 || revalidationsInflight.size > 0;
  }

  function cleanupInvalidationWatermarks(): void {
    if (!hasActiveFlights()) {
      keyInvalidatedAt.clear();
      tagInvalidatedAt.clear();
    }
  }

  function isInvalidatedSince(key: string, tags: string[], sinceSeq: number): boolean {
    if ((keyInvalidatedAt.get(key) ?? 0) > sinceSeq) {
      return true;
    }
    for (const tag of tags) {
      if ((tagInvalidatedAt.get(tag) ?? 0) > sinceSeq) {
        return true;
      }
    }
    return false;
  }

  function readGenerationTokenSyncOrAsync(
    genKey: string,
  ): Promise<{ generation: number; token: string }> | { generation: number; token: string } {
    const raw = store.get<GenerationTokenValue>(genKey);
    if (isPromiseLike(raw)) {
      return raw.then(extractGenerationToken);
    }
    return extractGenerationToken(raw);
  }

  function readGenerationSyncOrAsync(genKey: string): Promise<number> | number {
    const res = readGenerationTokenSyncOrAsync(genKey);
    if (isPromiseLike(res)) {
      return res.then((v) => v.generation);
    }
    return res.generation;
  }

  function readGenerationsSyncOrAsync(
    scoped: ScopedCacheKey,
  ): Promise<GenerationSnapshot> | GenerationSnapshot {
    const t = readGenerationSyncOrAsync(tenantGenerationKey(scoped.tenantId));
    const r = readGenerationSyncOrAsync(resourceGenerationKey(scoped.tenantId, scoped.resourceKey));
    const s = readGenerationSyncOrAsync(scopeGenerationKey(scoped.tenantId, scoped.scope));
    const k = readGenerationTokenSyncOrAsync(keyGenerationKey(scoped.keyHash));
    if (isPromiseLike(t) || isPromiseLike(r) || isPromiseLike(s) || isPromiseLike(k)) {
      return Promise.all([t, r, s, k]).then(
        ([tenantGeneration, resourceGeneration, scopeGeneration, keyTok]) => ({
          tenantGeneration,
          resourceGeneration,
          scopeGeneration,
          keyGeneration: keyTok.generation,
          keyToken: keyTok.token,
        }),
      );
    }
    return {
      tenantGeneration: t,
      resourceGeneration: r,
      scopeGeneration: s,
      keyGeneration: k.generation,
      keyToken: k.token,
    };
  }

  function makeGenerationEntry(
    genKey: string,
    generation: number,
    token?: string,
  ): CacheEntry<GenerationTokenValue> {
    const currentNow = Math.max(0, Math.trunc(now()));
    return {
      value: token ? { generation, token } : { generation },
      cachedAt: currentNow,
      expiresAt: Number.MAX_SAFE_INTEGER,
      staleUntil: Number.MAX_SAFE_INTEGER,
      keyHash: sha256Hex(genKey),
      tags: [],
    };
  }

  async function bumpGeneration(genKey: string): Promise<number> {
    const currentNow = Math.max(0, Math.trunc(now()));
    const minNext = Math.max((localGenFloor.get(genKey) ?? 0) + 1, currentNow, 1);

    if (typeof store.advanceGeneration === "function") {
      const maybeNext = store.advanceGeneration(
        genKey,
        minNext,
        (nextGeneration) => makeGenerationEntry(genKey, nextGeneration),
        generationTtlMs,
      );
      const published = isPromiseLike(maybeNext) ? await maybeNext : maybeNext;
      localGenFloor.set(genKey, Math.max(localGenFloor.get(genKey) ?? 0, published));
      return published;
    }

    return withFallbackGenLock(genKey, async () => {
      const maybeStored = readGenerationSyncOrAsync(genKey);
      const storedGen = isPromiseLike(maybeStored) ? await maybeStored : maybeStored;
      const floor = Math.max(storedGen, localGenFloor.get(genKey) ?? 0);
      const nextGen = Math.max(floor + 1, currentNow, 1);
      localGenFloor.set(genKey, nextGen);
      await store.set(genKey, makeGenerationEntry(genKey, nextGen), generationTtlMs);
      return nextGen;
    });
  }

  async function compareAndSwapKeyGeneration(
    genKey: string,
    expectedGeneration: number,
    expectedToken: string,
    candidateGeneration: number,
    candidateToken: string,
  ): Promise<boolean> {
    const nextEntry = makeGenerationEntry(genKey, candidateGeneration, candidateToken);

    if (typeof store.compareAndSwapGeneration === "function") {
      const maybeOk = store.compareAndSwapGeneration(
        genKey,
        expectedGeneration,
        nextEntry,
        generationTtlMs,
        expectedToken,
      );
      const ok = isPromiseLike(maybeOk) ? await maybeOk : maybeOk;
      if (ok) {
        localGenFloor.set(genKey, Math.max(localGenFloor.get(genKey) ?? 0, candidateGeneration));
      }
      return ok;
    }

    return withFallbackGenLock(genKey, async () => {
      const maybeCurrent = readGenerationTokenSyncOrAsync(genKey);
      const current = isPromiseLike(maybeCurrent) ? await maybeCurrent : maybeCurrent;
      if (
        current.generation !== expectedGeneration ||
        current.token !== expectedToken ||
        candidateGeneration <= current.generation
      ) {
        return false;
      }
      localGenFloor.set(genKey, Math.max(localGenFloor.get(genKey) ?? 0, candidateGeneration));
      await store.set(genKey, nextEntry, generationTtlMs);
      return true;
    });
  }

  const counters = {
    hits: 0,
    misses: 0,
    staleHits: 0,
    bypasses: 0,
    coalesced: 0,
    revalidations: 0,
    revalidationErrors: 0,
    invalidations: 0,
  };

  function readStoreEvictions(): number {
    if (typeof store.stats !== "function") {
      return 0;
    }
    const maybeStats = store.stats();
    if (
      maybeStats &&
      typeof maybeStats === "object" &&
      "evictions" in maybeStats &&
      typeof maybeStats.evictions === "number"
    ) {
      return maybeStats.evictions;
    }
    return 0;
  }

  let evictionsBaseline = readStoreEvictions();

  function isValidValue(value: unknown): boolean {
    if (!validate) {
      return true;
    }
    try {
      return validate(value) === true;
    } catch {
      return false;
    }
  }

  function trackFallbackTags(key: string, tags: string[]): void {
    if (typeof store.deleteByTag === "function") {
      return;
    }
    untrackFallbackTags(key);
    const uniqueTags = [...new Set(tags)];
    fallbackKeyToTags.set(key, uniqueTags);
    for (const tag of uniqueTags) {
      let bucket = fallbackTagToKeys.get(tag);
      if (!bucket) {
        bucket = new Set<string>();
        fallbackTagToKeys.set(tag, bucket);
      }
      bucket.add(key);
    }
  }

  function untrackFallbackTags(key: string): void {
    const existingTags = fallbackKeyToTags.get(key);
    if (!existingTags) {
      return;
    }
    fallbackKeyToTags.delete(key);
    for (const tag of existingTags) {
      const bucket = fallbackTagToKeys.get(tag);
      if (bucket) {
        bucket.delete(key);
        if (bucket.size === 0) {
          fallbackTagToKeys.delete(tag);
        }
      }
    }
  }

  function emit(event: CacheEvent): void {
    onTelemetry?.(event);
  }

  async function evictInvalidOrStaleKey(
    storageKey: string,
    logicalKey: string,
    tags?: readonly string[],
  ): Promise<void> {
    await store.delete(storageKey, tags);
    untrackFallbackTags(storageKey);
    revalidationErrorState.delete(logicalKey);
  }

  async function safeDeleteOrphan(storageKey: string, tags: readonly string[]): Promise<void> {
    try {
      await store.delete(storageKey, tags);
    } catch {
      // Best-effort cleanup of an unpublished staged payload.
    }
    untrackFallbackTags(storageKey);
  }

  function buildCacheEntry<V>(
    scoped: ScopedCacheKey,
    dataset: V,
    cachedAt: number,
    expiresAt: number,
    staleUntil: number,
    targetGens: GenerationSnapshot,
  ): CacheEntry<V> {
    return {
      value: dataset,
      cachedAt,
      expiresAt,
      staleUntil,
      keyHash: scoped.keyHash,
      tags: scoped.tags,
      tenantId: scoped.tenantId,
      scope: scoped.scope,
      resourceKey: scoped.resourceKey,
      ...(scoped.subjectId !== undefined ? { subjectId: scoped.subjectId } : {}),
      ...(scoped.authRevision !== undefined ? { authRevision: scoped.authRevision } : {}),
      namespace: scoped.namespace,
      tenantGeneration: targetGens.tenantGeneration,
      resourceGeneration: targetGens.resourceGeneration,
      scopeGeneration: targetGens.scopeGeneration,
      keyGeneration: targetGens.keyGeneration,
    };
  }

  async function writeEntry<V>(
    scoped: ScopedCacheKey,
    dataset: V,
    ttlMs: number,
    swrMs: number,
    startGens: GenerationSnapshot,
    fetchSeq: number,
    options?: { advanceKeyGeneration?: boolean },
  ): Promise<{ entry: CacheEntry<V>; written: boolean }> {
    const cachedAt = now();
    const expiresAt = cachedAt + ttlMs;
    const staleUntil = expiresAt + swrMs;
    const totalTtlMs = ttlMs + swrMs;

    // Re-read current shared generations immediately before persisting so any
    // invalidation during flight (local or from another instance) blocks stale writes.
    const maybeEndGens = readGenerationsSyncOrAsync(scoped);
    const endGens = isPromiseLike(maybeEndGens) ? await maybeEndGens : maybeEndGens;

    const fencedBeforeWrite =
      isInvalidatedSince(scoped.key, scoped.tags, fetchSeq) ||
      !generationsEqual(startGens, endGens);

    if (options?.advanceKeyGeneration) {
      if (fencedBeforeWrite) {
        return {
          entry: buildCacheEntry(scoped, dataset, cachedAt, expiresAt, staleUntil, endGens),
          written: false,
        };
      }

      const keyGenKey = keyGenerationKey(scoped.keyHash);
      const currentNow = Math.max(0, Math.trunc(now()));
      const floor = Math.max(startGens.keyGeneration, localGenFloor.get(keyGenKey) ?? 0);
      const candidateKeyGen = Math.max(floor + 1, currentNow, 1);
      localGenFloor.set(keyGenKey, candidateKeyGen);
      bypassTokenSeq += 1;
      const candidateToken = `${instanceTokenPrefix}_${bypassTokenSeq.toString(36)}`;
      const candidateGens: GenerationSnapshot = {
        ...startGens,
        keyGeneration: candidateKeyGen,
        keyToken: candidateToken,
      };
      const candidateEntry = buildCacheEntry(
        scoped,
        dataset,
        cachedAt,
        expiresAt,
        staleUntil,
        candidateGens,
      );
      const candidateStorageKey = physicalStorageKey(scoped, candidateGens);
      const prevStorageKey = physicalStorageKey(scoped, startGens);

      // Fast atomic swap path (e.g. MemoryLruStore): verifies generation, validates size/TTL
      // BEFORE any eviction, swaps prevStorageKey -> candidateStorageKey in place (avoiding
      // temporary double-occupancy under maxEntries: 1), and publishes the new generation atomically.
      if (totalTtlMs > 0 && typeof store.commitBypassSwap === "function") {
        const nextGenEntry = makeGenerationEntry(keyGenKey, candidateKeyGen, candidateToken);
        const maybeOutcome = store.commitBypassSwap({
          genKey: keyGenKey,
          expectedGeneration: startGens.keyGeneration,
          expectedToken: startGens.keyToken,
          nextGenEntry,
          genTtlMs: generationTtlMs,
          prevStorageKey,
          nextStorageKey: candidateStorageKey,
          nextEntry: candidateEntry,
          entryTtlMs: totalTtlMs,
        });
        const outcome = isPromiseLike(maybeOutcome) ? await maybeOutcome : maybeOutcome;
        if (outcome !== "committed") {
          return { entry: candidateEntry, written: false };
        }
        localGenFloor.set(keyGenKey, Math.max(localGenFloor.get(keyGenKey) ?? 0, candidateKeyGen));
        trackFallbackTags(candidateStorageKey, scoped.tags);
        untrackFallbackTags(prevStorageKey);
        revalidationErrorState.delete(scoped.key);

        // Verify outer scope generations didn't advance concurrently during swap.
        const maybePostSwapGens = readGenerationsSyncOrAsync(scoped);
        const postSwapGens = isPromiseLike(maybePostSwapGens)
          ? await maybePostSwapGens
          : maybePostSwapGens;
        if (
          isInvalidatedSince(scoped.key, scoped.tags, fetchSeq) ||
          postSwapGens.tenantGeneration !== startGens.tenantGeneration ||
          postSwapGens.resourceGeneration !== startGens.resourceGeneration ||
          postSwapGens.scopeGeneration !== startGens.scopeGeneration
        ) {
          await safeDeleteOrphan(candidateStorageKey, scoped.tags);
          return { entry: candidateEntry, written: false };
        }
        return { entry: candidateEntry, written: true };
      }

      // 1. Stage the bypass payload FIRST under its unique candidate generation key.
      //    If this write fails, neither the generation counter nor the previous good entry is touched.
      if (totalTtlMs > 0) {
        await store.set(candidateStorageKey, candidateEntry, totalTtlMs);
        trackFallbackTags(candidateStorageKey, scoped.tags);
      }

      // 2. Re-verify tenant/resource/scope generations and local fences before publishing.
      const maybePrePublishGens = readGenerationsSyncOrAsync(scoped);
      const prePublishGens = isPromiseLike(maybePrePublishGens)
        ? await maybePrePublishGens
        : maybePrePublishGens;
      if (
        isInvalidatedSince(scoped.key, scoped.tags, fetchSeq) ||
        !generationsEqual(startGens, prePublishGens)
      ) {
        if (totalTtlMs > 0) {
          await safeDeleteOrphan(candidateStorageKey, scoped.tags);
        }
        return { entry: candidateEntry, written: false };
      }

      // 3. Atomically publish the candidate generation ONLY conditional on startGens still matching.
      let published = false;
      try {
        published = await compareAndSwapKeyGeneration(
          keyGenKey,
          startGens.keyGeneration,
          startGens.keyToken,
          candidateKeyGen,
          candidateToken,
        );
      } catch (err) {
        if (totalTtlMs > 0) {
          await safeDeleteOrphan(candidateStorageKey, scoped.tags);
        }
        throw err;
      }

      if (!published) {
        if (totalTtlMs > 0) {
          await safeDeleteOrphan(candidateStorageKey, scoped.tags);
        }
        return { entry: candidateEntry, written: false };
      }

      // 4. Verify outer scope generations didn't advance concurrently during keyGen CAS.
      const maybePostPublishGens = readGenerationsSyncOrAsync(scoped);
      const postPublishGens = isPromiseLike(maybePostPublishGens)
        ? await maybePostPublishGens
        : maybePostPublishGens;
      if (
        isInvalidatedSince(scoped.key, scoped.tags, fetchSeq) ||
        postPublishGens.tenantGeneration !== startGens.tenantGeneration ||
        postPublishGens.resourceGeneration !== startGens.resourceGeneration ||
        postPublishGens.scopeGeneration !== startGens.scopeGeneration
      ) {
        if (totalTtlMs > 0) {
          await safeDeleteOrphan(candidateStorageKey, scoped.tags);
        }
        return { entry: candidateEntry, written: false };
      }

      // 5. ONLY AFTER both staging and atomic generation publish succeeded, clean up superseded key
      //    and remove it from tag sets so tag cardinality stays bounded to live entries.
      await evictInvalidOrStaleKey(prevStorageKey, scoped.key, scoped.tags);
      return { entry: candidateEntry, written: totalTtlMs > 0 };
    }

    const entry = buildCacheEntry(scoped, dataset, cachedAt, expiresAt, staleUntil, endGens);
    const written = totalTtlMs > 0 && !fencedBeforeWrite;

    if (written) {
      const storageKey = physicalStorageKey(scoped, endGens);
      await store.set(storageKey, entry, totalTtlMs);
      trackFallbackTags(storageKey, scoped.tags);
    }

    return { entry, written };
  }

  function triggerRevalidation<V extends T>(
    scoped: ScopedCacheKey,
    fetcher: () => Promise<V> | V,
    ttlMs: number,
    swrMs: number,
    startGens: GenerationSnapshot,
  ): void {
    const revalKey = buildFlightKey(scoped, startGens);
    if (revalidationsInflight.has(revalKey)) {
      return;
    }

    const fetchSeq = opSeq;
    const startedAt = now();
    const genFp = generationFingerprint(startGens);
    activeFlightsCount += 1;
    counters.revalidations += 1;
    emit({ type: "revalidation_start", keyHash: scoped.keyHash });

    const promise = Promise.resolve()
      .then(() => fetcher())
      .then(async (fresh) => {
        if (!isValidValue(fresh)) {
          throw new CacheValidationError(
            "CACHE_VALUE_INVALID",
            "Revalidated cache value failed validation",
          );
        }
        const { written } = await writeEntry(scoped, fresh, ttlMs, swrMs, startGens, fetchSeq);
        if (written) {
          revalidationErrorState.delete(scoped.key);
        }
        emit({
          type: "revalidation_success",
          keyHash: scoped.keyHash,
          durationMs: Math.max(0, now() - startedAt),
        });
      })
      .catch(async (err: unknown) => {
        counters.revalidationErrors += 1;
        const safeErr = toSafeCacheError(err);
        const maybeEndGens = readGenerationsSyncOrAsync(scoped);
        const endGens = isPromiseLike(maybeEndGens) ? await maybeEndGens : maybeEndGens;
        if (
          !isInvalidatedSince(scoped.key, scoped.tags, fetchSeq) &&
          generationsEqual(startGens, endGens)
        ) {
          revalidationErrorState.set(scoped.key, {
            errorCode: safeErr.errorCode,
            message: safeErr.safeMessage,
            tags: scoped.tags,
            genFingerprint: genFp,
          });
        }
        emit({
          type: "revalidation_error",
          keyHash: scoped.keyHash,
          durationMs: Math.max(0, now() - startedAt),
          errorCode: safeErr.errorCode,
          errorMessage: safeErr.safeMessage,
        });
      })
      .finally(() => {
        if (revalidationsInflight.get(revalKey) === promise) {
          revalidationsInflight.delete(revalKey);
        }
        activeFlightsCount -= 1;
        cleanupInvalidationWatermarks();
      });

    revalidationsInflight.set(revalKey, promise);
  }

  async function getOrFetch<V extends T = T>(
    scope: CacheScopeInput,
    fetcher: () => Promise<V> | V,
    callOptions: GetOrFetchOptions = {},
  ): Promise<CachedDatasetResult<ResolvedDataset<T, V>>> {
    type Output = ResolvedDataset<T, V>;
    // Fail fast on invalid or missing tenant/scope/resourceKey before touching store or upstream.
    const scoped = buildScopedCacheKey(scope);
    const effectiveTtlMs = assertNonNegativeFinite(callOptions.ttlMs ?? defaultTtlMs, "ttlMs");
    const effectiveSwrMs = assertNonNegativeFinite(
      callOptions.staleWhileRevalidateMs ?? defaultSwrMs,
      "staleWhileRevalidateMs",
    );

    activeFlightsCount += 1;
    try {
      if (callOptions.bypassCache) {
        const fetchSeq = opSeq;
        const maybeStartGens = readGenerationsSyncOrAsync(scoped);
        const startGens = isPromiseLike(maybeStartGens) ? await maybeStartGens : maybeStartGens;
        counters.bypasses += 1;
        const dataset = (await Promise.resolve().then(() => fetcher())) as Output;
        if (!isValidValue(dataset)) {
          throw new CacheValidationError(
            "CACHE_VALUE_INVALID",
            "Fetched cache value failed validation",
          );
        }
        const { entry, written } = await writeEntry(
          scoped,
          dataset,
          effectiveTtlMs,
          effectiveSwrMs,
          startGens,
          fetchSeq,
          { advanceKeyGeneration: true },
        );
        if (written) {
          revalidationErrorState.delete(scoped.key);
        }
        emit({
          type: "read",
          status: "bypass",
          keyHash: scoped.keyHash,
          ageMs: 0,
          coalesced: false,
        });
        return {
          dataset,
          cache: {
            status: "bypass",
            keyHash: scoped.keyHash,
            cachedAt: entry.cachedAt,
            ageMs: 0,
            expiresAt: entry.expiresAt,
            staleUntil: entry.staleUntil,
            coalesced: false,
          },
        };
      }

      let fetchSeq = opSeq;
      const maybeInitialGens = readGenerationsSyncOrAsync(scoped);
      let currentGens = isPromiseLike(maybeInitialGens) ? await maybeInitialGens : maybeInitialGens;
      let storageKey = physicalStorageKey(scoped, currentGens);
      let existing: CacheEntry<Output> | null = null;

      // Re-read and verify ALL generation counters AFTER async payload GET returns so an
      // invalidation or bypass occurring while GET is suspended never serves a stale payload.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        fetchSeq = opSeq;
        storageKey = physicalStorageKey(scoped, currentGens);
        const maybeExisting = store.get<Output>(storageKey);
        existing = isPromiseLike(maybeExisting) ? await maybeExisting : maybeExisting;

        const maybePostReadGens = readGenerationsSyncOrAsync(scoped);
        const postReadGens = isPromiseLike(maybePostReadGens)
          ? await maybePostReadGens
          : maybePostReadGens;

        if (
          !isInvalidatedSince(scoped.key, scoped.tags, fetchSeq) &&
          generationsEqual(currentGens, postReadGens)
        ) {
          break;
        }

        // Generation advanced during GET: discard the fetched payload and retry once against
        // the latest generation (or fall through to a fresh miss on the second change).
        existing = null;
        currentGens = postReadGens;
        fetchSeq = opSeq;
      }

      if (existing !== null) {
        let evicted = false;
        if (!hasValidEnvelopeIdentity(existing, scoped)) {
          await evictInvalidOrStaleKey(storageKey, scoped.key, scoped.tags);
          evicted = true;
          emit({ type: "corrupt_entry", keyHash: scoped.keyHash });
        } else if (!hasMatchingGenerations(existing, currentGens)) {
          await evictInvalidOrStaleKey(storageKey, scoped.key, scoped.tags);
          evicted = true;
        } else if (!isValidValue(existing.value)) {
          await evictInvalidOrStaleKey(storageKey, scoped.key, scoped.tags);
          evicted = true;
          emit({ type: "corrupt_entry", keyHash: scoped.keyHash });
        } else {
          const currentNow = now();
          const ageMs = Math.max(0, currentNow - existing.cachedAt);

          if (currentNow <= existing.expiresAt) {
            counters.hits += 1;
            emit({
              type: "read",
              status: "hit",
              keyHash: scoped.keyHash,
              ageMs,
              coalesced: false,
            });
            return {
              dataset: existing.value,
              cache: {
                status: "hit",
                keyHash: existing.keyHash,
                cachedAt: existing.cachedAt,
                ageMs,
                expiresAt: existing.expiresAt,
                staleUntil: existing.staleUntil,
                coalesced: false,
              },
            };
          }

          if (currentNow <= existing.staleUntil) {
            counters.staleHits += 1;
            const genFp = generationFingerprint(currentGens);
            const storedError = revalidationErrorState.get(scoped.key);
            const priorError = storedError?.genFingerprint === genFp ? storedError : undefined;
            triggerRevalidation(scoped, fetcher, effectiveTtlMs, effectiveSwrMs, currentGens);
            emit({
              type: "read",
              status: "stale",
              keyHash: scoped.keyHash,
              ageMs,
              coalesced: false,
              revalidating: true,
            });
            return {
              dataset: existing.value,
              cache: {
                status: "stale",
                keyHash: existing.keyHash,
                cachedAt: existing.cachedAt,
                ageMs,
                expiresAt: existing.expiresAt,
                staleUntil: existing.staleUntil,
                coalesced: false,
                revalidating: true,
                ...(priorError !== undefined
                  ? {
                      revalidationError: priorError.message,
                      staleErrorCode: priorError.errorCode,
                    }
                  : {}),
              },
            };
          }
        }

        if (evicted) {
          fetchSeq = opSeq;
          const maybeRefreshedGens = readGenerationsSyncOrAsync(scoped);
          currentGens = isPromiseLike(maybeRefreshedGens)
            ? await maybeRefreshedGens
            : maybeRefreshedGens;
        }
      }

      // Singleflight coalescing on cache miss or hard expiration, strictly fenced by shared
      // [tenantGen, resourceGen, scopeGen, keyGen] and authRevision.
      const flightKey = buildFlightKey(scoped, currentGens);
      const pending = inflight.get(flightKey);
      if (pending && !isInvalidatedSince(scoped.key, scoped.tags, pending.fetchSeq)) {
        counters.coalesced += 1;
        const leaderResult = (await pending.promise) as CachedDatasetResult<Output>;
        emit({
          type: "read",
          status: "miss",
          keyHash: scoped.keyHash,
          ageMs: leaderResult.cache.ageMs,
          coalesced: true,
        });
        return {
          dataset: leaderResult.dataset,
          cache: {
            ...leaderResult.cache,
            coalesced: true,
          },
        };
      }

      counters.misses += 1;
      const startGens = currentGens;

      const flightRecord: InflightRecord = {
        fetchSeq,
        promise: Promise.resolve()
          .then(() => fetcher())
          .then(async (rawDataset) => {
            const dataset = rawDataset as Output;
            if (!isValidValue(dataset)) {
              throw new CacheValidationError(
                "CACHE_VALUE_INVALID",
                "Fetched cache value failed validation",
              );
            }
            const { entry, written } = await writeEntry(
              scoped,
              dataset,
              effectiveTtlMs,
              effectiveSwrMs,
              startGens,
              fetchSeq,
            );
            if (written) {
              revalidationErrorState.delete(scoped.key);
            }
            return {
              dataset,
              cache: {
                status: "miss" as const,
                keyHash: scoped.keyHash,
                cachedAt: entry.cachedAt,
                ageMs: 0,
                expiresAt: entry.expiresAt,
                staleUntil: entry.staleUntil,
                coalesced: false,
              },
            };
          })
          .finally(() => {
            if (inflight.get(flightKey) === flightRecord) {
              inflight.delete(flightKey);
            }
          }),
      };

      inflight.set(flightKey, flightRecord);

      const result = (await flightRecord.promise) as CachedDatasetResult<Output>;
      emit({
        type: "read",
        status: "miss",
        keyHash: scoped.keyHash,
        ageMs: 0,
        coalesced: false,
      });
      return result;
    } finally {
      activeFlightsCount -= 1;
      cleanupInvalidationWatermarks();
    }
  }

  async function invalidateKey(scope: CacheScopeInput): Promise<void> {
    const scoped = buildScopedCacheKey(scope);
    const maybePrevGens = readGenerationsSyncOrAsync(scoped);
    const prevGens = isPromiseLike(maybePrevGens) ? await maybePrevGens : maybePrevGens;
    const prevStorageKey = physicalStorageKey(scoped, prevGens);
    opSeq += 1;
    if (hasActiveFlights()) {
      keyInvalidatedAt.set(scoped.key, opSeq);
    }
    await bumpGeneration(keyGenerationKey(scoped.keyHash));
    await store.delete(prevStorageKey, scoped.tags);
    untrackFallbackTags(prevStorageKey);
    revalidationErrorState.delete(scoped.key);
    counters.invalidations += 1;
    emit({
      type: "invalidate",
      target: "key",
      count: 1,
      keyHash: scoped.keyHash,
    });
  }

  async function invalidateByTagInternal(
    tag: string,
    target: "tenant" | "resource" | "tag",
    genKey: string,
  ): Promise<number> {
    opSeq += 1;
    if (hasActiveFlights()) {
      tagInvalidatedAt.set(tag, opSeq);
    }

    await bumpGeneration(genKey);

    let deletedCount = 0;

    if (typeof store.deleteByTag === "function") {
      deletedCount = await store.deleteByTag(tag);
    } else {
      const keys = fallbackTagToKeys.get(tag);
      if (keys && keys.size > 0) {
        for (const key of [...keys]) {
          await store.delete(key);
          untrackFallbackTags(key);
          deletedCount += 1;
        }
      }
    }

    for (const [key, state] of [...revalidationErrorState.entries()]) {
      if (state.tags.includes(tag)) {
        revalidationErrorState.delete(key);
      }
    }

    counters.invalidations += 1;
    emit({
      type: "invalidate",
      target,
      count: deletedCount,
    });
    return deletedCount;
  }

  async function invalidateTenant(tenantId: string): Promise<number> {
    const tag = tenantTag(tenantId);
    return invalidateByTagInternal(tag, "tenant", tenantGenerationKey(tenantId));
  }

  async function invalidateResource(tenantId: string, resourceKey: string): Promise<number> {
    const tag = resourceTag(tenantId, resourceKey);
    return invalidateByTagInternal(tag, "resource", resourceGenerationKey(tenantId, resourceKey));
  }

  async function invalidateTag(tag: string): Promise<number> {
    const validTag = assertValidTag(tag);
    return invalidateByTagInternal(validTag, "tag", resolveGenerationKeyForTag(validTag));
  }

  function getTelemetry(): CacheTelemetry {
    const totalReads = counters.hits + counters.staleHits + counters.misses;
    const hitRate = totalReads === 0 ? 0 : (counters.hits + counters.staleHits) / totalReads;
    const evictions = Math.max(0, readStoreEvictions() - evictionsBaseline);
    return {
      hits: counters.hits,
      misses: counters.misses,
      staleHits: counters.staleHits,
      bypasses: counters.bypasses,
      coalesced: counters.coalesced,
      evictions,
      revalidations: counters.revalidations,
      revalidationErrors: counters.revalidationErrors,
      invalidations: counters.invalidations,
      hitRate,
    };
  }

  function resetTelemetry(): void {
    counters.hits = 0;
    counters.misses = 0;
    counters.staleHits = 0;
    counters.bypasses = 0;
    counters.coalesced = 0;
    counters.revalidations = 0;
    counters.revalidationErrors = 0;
    counters.invalidations = 0;
    evictionsBaseline = readStoreEvictions();
  }

  async function flushRevalidations(): Promise<void> {
    while (revalidationsInflight.size > 0) {
      await Promise.allSettled([...revalidationsInflight.values()]);
    }
  }

  return {
    getOrFetch,
    invalidateKey,
    invalidateTenant,
    invalidateResource,
    invalidateTag,
    getTelemetry,
    resetTelemetry,
    flushRevalidations,
  };
}
