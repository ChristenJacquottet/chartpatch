import { CacheValidationError } from "./errors.js";
import { utf8ByteLength } from "./sha256.js";
import {
  type BypassSwapOutcome,
  type BypassSwapParams,
  type CacheEntry,
  type CacheStoreStats,
  type DatasetCacheStore,
  extractGenerationToken,
  type GenerationTokenValue,
  isGenerationKey,
  serializeCacheEntry,
} from "./store.js";

export type MemoryLruEvictionReason = "lru" | "expired" | "size" | "tag";

export interface MemoryLruStoreOptions {
  maxEntries?: number;
  maxBytes?: number;
  now?: () => number;
  onEvict?: (key: string, reason: MemoryLruEvictionReason) => void;
}

export interface MemoryLruStore extends DatasetCacheStore {
  get<T = unknown>(key: string): CacheEntry<T> | null;
  set<T = unknown>(key: string, entry: CacheEntry<T>, ttlMs: number): void;
  delete(key: string, tags?: readonly string[]): void;
  deleteByTag(tag: string): number;
  compareAndSwapGeneration(
    key: string,
    expectedGeneration: number,
    nextEntry: CacheEntry<GenerationTokenValue>,
    ttlMs: number,
    expectedToken?: string,
  ): boolean;
  advanceGeneration(
    key: string,
    minNextGeneration: number,
    entryFactory: (nextGeneration: number) => CacheEntry<GenerationTokenValue>,
    ttlMs: number,
  ): number;
  commitBypassSwap(params: BypassSwapParams): BypassSwapOutcome;
  clear(): void;
  size(): number;
  stats(): CacheStoreStats;
}

interface InternalRecord {
  entry: CacheEntry<unknown>;
  sizeBytes: number;
  hardExpiresAt: number;
  tags: string[];
}

const DEFAULT_MAX_ENTRIES = 500;
const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Bounded in-memory LRU cache store with byte budget enforcement, TTL expiration,
 * and O(k) tag-indexed invalidation.
 */
export function createMemoryLruStore(options: MemoryLruStoreOptions = {}): MemoryLruStore {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const now = options.now ?? (() => Date.now());
  const onEvict = options.onEvict;

  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "maxEntries must be a positive integer",
      "maxEntries",
    );
  }
  if (typeof maxBytes !== "number" || !Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "maxBytes must be a positive finite number",
      "maxBytes",
    );
  }

  const entries = new Map<string, InternalRecord>();
  const generations = new Map<string, CacheEntry<unknown>>();
  const tagIndex = new Map<string, Set<string>>();
  let totalBytes = 0;
  let evictions = 0;

  function removeInternal(key: string, reason?: MemoryLruEvictionReason): boolean {
    const existing = entries.get(key);
    if (!existing) {
      return false;
    }
    entries.delete(key);
    totalBytes = Math.max(0, totalBytes - existing.sizeBytes);
    for (const tag of existing.tags) {
      const bucket = tagIndex.get(tag);
      if (bucket) {
        bucket.delete(key);
        if (bucket.size === 0) {
          tagIndex.delete(tag);
        }
      }
    }
    if (reason !== undefined) {
      evictions += 1;
      onEvict?.(key, reason);
    }
    return true;
  }

  function pruneExpired(currentNow: number): void {
    for (const [key, record] of [...entries.entries()]) {
      if (currentNow > record.hardExpiresAt) {
        removeInternal(key, "expired");
      }
    }
  }

  function get<T = unknown>(key: string): CacheEntry<T> | null {
    if (isGenerationKey(key)) {
      const genEntry = generations.get(key);
      if (!genEntry) {
        return null;
      }
      if (now() > genEntry.staleUntil) {
        generations.delete(key);
        return null;
      }
      return genEntry as CacheEntry<T>;
    }
    const record = entries.get(key);
    if (!record) {
      return null;
    }
    if (now() > record.hardExpiresAt) {
      removeInternal(key, "expired");
      return null;
    }
    // Promote entry to most-recently-used position.
    entries.delete(key);
    entries.set(key, record);
    return record.entry as CacheEntry<T>;
  }

  function set<T = unknown>(key: string, entry: CacheEntry<T>, ttlMs: number): void {
    if (isGenerationKey(key)) {
      if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
        generations.delete(key);
        return;
      }
      // Never allow an equal or lower generation write to overwrite/regress a stored generation.
      const existing = extractGenerationToken(generations.get(key));
      const incoming = extractGenerationToken(entry);
      if (existing.generation > 0 && incoming.generation <= existing.generation) {
        return;
      }
      // Keep generation tokens isolated from dataset LRU eviction and byte budgets.
      generations.set(key, {
        ...entry,
        tags: [],
      });
      return;
    }

    const currentNow = now();
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      removeInternal(key);
      evictions += 1;
      onEvict?.(key, "expired");
      return;
    }

    const ttlDeadline = currentNow + ttlMs;
    const hardExpiresAt = Number.isFinite(entry.staleUntil)
      ? Math.min(ttlDeadline, entry.staleUntil)
      : ttlDeadline;

    if (currentNow > hardExpiresAt) {
      removeInternal(key);
      evictions += 1;
      onEvict?.(key, "expired");
      return;
    }

    const uniqueTags = [...new Set(entry.tags)];
    const serialized = serializeCacheEntry(entry);
    const sizeBytes = utf8ByteLength(key) + utf8ByteLength(serialized);

    // Check size budget BEFORE removing or evicting any existing entry so an oversized write
    // never destroys a previously valid cached value.
    if (sizeBytes > maxBytes) {
      evictions += 1;
      onEvict?.(key, "size");
      return;
    }

    // Remove previous record under the same key before recalculating budgets.
    removeInternal(key);
    pruneExpired(currentNow);

    while ((entries.size >= maxEntries || totalBytes + sizeBytes > maxBytes) && entries.size > 0) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const reason: MemoryLruEvictionReason = entries.size >= maxEntries ? "lru" : "size";
      removeInternal(oldestKey, reason);
    }

    const storedEntry: CacheEntry<T> = {
      ...entry,
      tags: uniqueTags,
      sizeBytes,
    };

    entries.set(key, {
      entry: storedEntry,
      sizeBytes,
      hardExpiresAt,
      tags: uniqueTags,
    });
    totalBytes += sizeBytes;

    for (const tag of uniqueTags) {
      let bucket = tagIndex.get(tag);
      if (!bucket) {
        bucket = new Set<string>();
        tagIndex.set(tag, bucket);
      }
      bucket.add(key);
    }
  }

  function deleteKey(key: string, _tags?: readonly string[]): void {
    if (isGenerationKey(key)) {
      generations.delete(key);
      return;
    }
    removeInternal(key);
  }

  function compareAndSwapGeneration(
    key: string,
    expectedGeneration: number,
    nextEntry: CacheEntry<GenerationTokenValue>,
    ttlMs: number,
    expectedToken = "",
  ): boolean {
    if (!isGenerationKey(key) || !Number.isFinite(ttlMs) || ttlMs <= 0) {
      return false;
    }
    const existingRaw = get<GenerationTokenValue>(key);
    const current = extractGenerationToken(existingRaw);
    const nextGen = nextEntry.value.generation;
    if (
      current.generation !== expectedGeneration ||
      current.token !== expectedToken ||
      !Number.isInteger(nextGen) ||
      nextGen <= current.generation
    ) {
      return false;
    }
    generations.set(key, {
      ...nextEntry,
      tags: [],
    });
    return true;
  }

  function advanceGeneration(
    key: string,
    minNextGeneration: number,
    entryFactory: (nextGeneration: number) => CacheEntry<GenerationTokenValue>,
    ttlMs: number,
  ): number {
    const existingRaw = get<GenerationTokenValue>(key);
    const current = extractGenerationToken(existingRaw);
    const nextGen = Math.max(current.generation + 1, Math.trunc(minNextGeneration));
    if (Number.isFinite(ttlMs) && ttlMs > 0) {
      generations.set(key, {
        ...entryFactory(nextGen),
        tags: [],
      });
    }
    return nextGen;
  }

  function deleteByTag(tag: string): number {
    const bucket = tagIndex.get(tag);
    if (!bucket || bucket.size === 0) {
      return 0;
    }
    const keys = [...bucket];
    let deleted = 0;
    for (const key of keys) {
      if (removeInternal(key, "tag")) {
        deleted += 1;
      }
    }
    return deleted;
  }

  function commitBypassSwap(params: BypassSwapParams): BypassSwapOutcome {
    const {
      genKey,
      expectedGeneration,
      expectedToken,
      nextGenEntry,
      genTtlMs,
      prevStorageKey,
      nextStorageKey,
      nextEntry,
      entryTtlMs,
    } = params;

    if (!isGenerationKey(genKey) || !Number.isFinite(genTtlMs) || genTtlMs <= 0) {
      return "rejected";
    }

    // 1. Verify expected generation still matches BEFORE touching any cached entries.
    const existingGenRaw = get<GenerationTokenValue>(genKey);
    const current = extractGenerationToken(existingGenRaw);
    const nextGen = nextGenEntry.value.generation;
    if (
      current.generation !== expectedGeneration ||
      current.token !== expectedToken ||
      !Number.isInteger(nextGen) ||
      nextGen <= current.generation
    ) {
      return "conflict";
    }

    // 2. Validate TTL and byte budget BEFORE evicting prevStorageKey or publishing generation.
    const currentNow = now();
    if (!Number.isFinite(entryTtlMs) || entryTtlMs <= 0) {
      evictions += 1;
      onEvict?.(nextStorageKey, "expired");
      return "rejected";
    }
    const ttlDeadline = currentNow + entryTtlMs;
    const hardExpiresAt = Number.isFinite(nextEntry.staleUntil)
      ? Math.min(ttlDeadline, nextEntry.staleUntil)
      : ttlDeadline;
    if (currentNow > hardExpiresAt) {
      evictions += 1;
      onEvict?.(nextStorageKey, "expired");
      return "rejected";
    }

    const uniqueTags = [...new Set(nextEntry.tags)];
    const serialized = serializeCacheEntry(nextEntry);
    const sizeBytes = utf8ByteLength(nextStorageKey) + utf8ByteLength(serialized);
    if (sizeBytes > maxBytes) {
      evictions += 1;
      onEvict?.(nextStorageKey, "size");
      return "rejected";
    }

    // 3. Atomically replace prevStorageKey -> nextStorageKey and publish generation.
    removeInternal(prevStorageKey);
    removeInternal(nextStorageKey);
    pruneExpired(currentNow);

    while ((entries.size >= maxEntries || totalBytes + sizeBytes > maxBytes) && entries.size > 0) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const reason: MemoryLruEvictionReason = entries.size >= maxEntries ? "lru" : "size";
      removeInternal(oldestKey, reason);
    }

    const storedEntry: CacheEntry<unknown> = {
      ...nextEntry,
      tags: uniqueTags,
      sizeBytes,
    };

    entries.set(nextStorageKey, {
      entry: storedEntry,
      sizeBytes,
      hardExpiresAt,
      tags: uniqueTags,
    });
    totalBytes += sizeBytes;

    for (const tag of uniqueTags) {
      let bucket = tagIndex.get(tag);
      if (!bucket) {
        bucket = new Set<string>();
        tagIndex.set(tag, bucket);
      }
      bucket.add(nextStorageKey);
    }

    generations.set(genKey, {
      ...nextGenEntry,
      tags: [],
    });

    return "committed";
  }

  function clear(): void {
    entries.clear();
    generations.clear();
    tagIndex.clear();
    totalBytes = 0;
  }

  function size(): number {
    pruneExpired(now());
    return entries.size;
  }

  function stats(): CacheStoreStats {
    pruneExpired(now());
    return {
      entries: entries.size,
      bytes: totalBytes,
      evictions,
    };
  }

  return {
    get,
    set,
    delete: deleteKey,
    deleteByTag,
    compareAndSwapGeneration,
    advanceGeneration,
    commitBypassSwap,
    clear,
    size,
    stats,
  };
}
