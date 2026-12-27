import {
  type CacheEntry,
  type DatasetCacheStore,
  extractGenerationToken,
  type GenerationTokenValue,
  isGenerationKey,
  parseCacheEntry,
  serializeCacheEntry,
} from "../store.js";

/**
 * Structural subset of Cloudflare Workers KVNamespace.
 */
export interface KvNamespaceLike {
  get(key: string, type?: "text" | "json"): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface KvStoreAdapterOptions {
  keyPrefix?: string;
  now?: () => number;
}

const KV_MIN_TTL_SECONDS = 60;

/**
 * Wraps a Cloudflare Workers KV namespace as a DatasetCacheStore.
 * Clamps KV's 60-second minimum expirationTtl while enforcing exact entry.staleUntil on reads.
 *
 * Consistency note: Cloudflare Workers KV is globally eventually consistent across edge PoPs
 * and does not offer multi-region server-side compare-and-swap. Generation writes are serialized
 * and guarded against local regression within an isolate, while cross-PoP invalidations propagate
 * asynchronously. For immediate permission revocation on KV, pass a strongly-consistent
 * `authRevision` (derived from an authoritative session/token or DB) in `CacheScopeInput`, or use
 * a strongly consistent store such as Redis or a Durable Object.
 */
export function createKvStoreAdapter(
  kv: KvNamespaceLike,
  options: KvStoreAdapterOptions = {},
): DatasetCacheStore {
  const prefix = options.keyPrefix ?? "";
  const now = options.now ?? (() => Date.now());
  const formatKey = (key: string): string => `${prefix}${key}`;

  // Per-generation-key in-isolate serializer prevents concurrent writes from regressing generations
  // without creating detached rejecting `.finally()` chains.
  const genLocks = new Map<string, Promise<void>>();
  function withGenLock<R>(storageKey: string, task: () => Promise<R>): Promise<R> {
    const prev = genLocks.get(storageKey) ?? Promise.resolve();
    const run = prev.then(task);
    const cleanup = (): void => {
      if (genLocks.get(storageKey) === tail) {
        genLocks.delete(storageKey);
      }
    };
    const tail = run.then(cleanup, cleanup);
    genLocks.set(storageKey, tail);
    return run;
  }

  async function readEntry<T = unknown>(key: string): Promise<CacheEntry<T> | null> {
    const storageKey = formatKey(key);
    const raw = await kv.get(storageKey, "text");
    if (raw === null || raw === undefined) {
      return null;
    }

    const entry = parseCacheEntry<T>(raw);
    if (!entry) {
      await kv.delete(storageKey);
      return null;
    }

    if (now() > entry.staleUntil) {
      await kv.delete(storageKey);
      return null;
    }

    return entry;
  }

  return {
    get: readEntry,

    async set<T = unknown>(key: string, entry: CacheEntry<T>, ttlMs: number): Promise<void> {
      const storageKey = formatKey(key);
      if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
        await kv.delete(storageKey);
        return;
      }

      const serialized = serializeCacheEntry(entry);
      if (isGenerationKey(key)) {
        // Persist scope generation tokens without a short dataset expiration TTL and never regress.
        await withGenLock(storageKey, async () => {
          const current = extractGenerationToken(await readEntry<GenerationTokenValue>(key));
          const incoming = extractGenerationToken(entry);
          if (current.generation > 0 && incoming.generation <= current.generation) {
            return;
          }
          await kv.put(storageKey, serialized);
        });
        return;
      }
      const expirationTtl = Math.max(KV_MIN_TTL_SECONDS, Math.ceil(ttlMs / 1000));
      await kv.put(storageKey, serialized, { expirationTtl });
    },

    async delete(key: string, _tags?: readonly string[]): Promise<void> {
      await kv.delete(formatKey(key));
    },

    async compareAndSwapGeneration(
      key: string,
      expectedGeneration: number,
      nextEntry: CacheEntry<GenerationTokenValue>,
      ttlMs: number,
      expectedToken = "",
    ): Promise<boolean> {
      if (!isGenerationKey(key) || !Number.isFinite(ttlMs) || ttlMs <= 0) {
        return false;
      }
      const storageKey = formatKey(key);
      return withGenLock(storageKey, async () => {
        const current = extractGenerationToken(await readEntry<GenerationTokenValue>(key));
        const nextGen = nextEntry.value.generation;
        if (
          current.generation !== expectedGeneration ||
          current.token !== expectedToken ||
          !Number.isInteger(nextGen) ||
          nextGen <= current.generation
        ) {
          return false;
        }
        await kv.put(storageKey, serializeCacheEntry(nextEntry));
        return true;
      });
    },

    async advanceGeneration(
      key: string,
      minNextGeneration: number,
      entryFactory: (nextGeneration: number) => CacheEntry<GenerationTokenValue>,
      ttlMs: number,
    ): Promise<number> {
      const storageKey = formatKey(key);
      return withGenLock(storageKey, async () => {
        const current = extractGenerationToken(await readEntry<GenerationTokenValue>(key));
        const nextGen = Math.max(current.generation + 1, Math.trunc(minNextGeneration));
        if (Number.isFinite(ttlMs) && ttlMs > 0) {
          await kv.put(storageKey, serializeCacheEntry(entryFactory(nextGen)));
        }
        return nextGen;
      });
    },
  };
}
