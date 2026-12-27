import { CacheValidationError } from "../errors.js";
import {
  type CacheEntry,
  type DatasetCacheStore,
  extractGenerationToken,
  type GenerationTokenValue,
  isGenerationKey,
  parseCacheEntry,
  serializeCacheEntry,
} from "../store.js";

export type RedisSetMode = "ioredis" | "node-redis" | "upstash";

/**
 * Structural client interface for `ioredis` (positional `set(..., "PX", ms)` and `eval(script, numKeys, ...args)`).
 */
export interface IoredisClientLike {
  get(key: string): Promise<unknown>;
  set(key: string, value: string, mode: "PX", ttlMs: number): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  /** Required atomic Lua EVAL for server-side generation CAS and monotonic advancement. */
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
  sadd?: (key: string, member: string) => Promise<unknown>;
  srem?: (key: string, member: string) => Promise<unknown>;
  smembers?: (key: string) => Promise<string[]>;
  status?: string;
}

/**
 * Structural client interface for `node-redis` (`set(..., { PX })` and `eval(script, { keys, arguments })`).
 */
export interface NodeRedisClientLike {
  get(key: string): Promise<unknown>;
  set(key: string, value: string, options: { PX: number }): Promise<unknown>;
  del(keys: string | string[]): Promise<unknown>;
  /** Required atomic Lua EVAL for server-side generation CAS and monotonic advancement. */
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
  sAdd?: (key: string, member: string) => Promise<unknown>;
  sRem?: (key: string, member: string) => Promise<unknown>;
  sMembers?: (key: string) => Promise<string[]>;
  isOpen?: boolean;
}

/**
 * Structural client interface for `@upstash/redis` (`set(..., { px })` and `eval(script, keys, args)`).
 */
export interface UpstashRedisClientLike {
  get(key: string): Promise<unknown>;
  set(key: string, value: string, options: { px: number }): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  /** Required atomic Lua EVAL for server-side generation CAS and monotonic advancement. */
  eval(script: string, keys: string[], args: string[]): Promise<unknown>;
  sadd?: (key: string, member: string) => Promise<unknown>;
  srem?: (key: string, member: string) => Promise<unknown>;
  smembers?: (key: string) => Promise<string[]>;
  requester?: unknown;
}

/**
 * Mode-specific structural Redis client union compatible with ioredis, node-redis, and @upstash/redis.
 * All clients MUST implement atomic Lua `eval()` for server-side generation updates.
 */
export type RedisClientLike = IoredisClientLike | NodeRedisClientLike | UpstashRedisClientLike;

export interface RedisStoreAdapterOptions {
  keyPrefix?: string;
  setMode?: RedisSetMode;
  now?: () => number;
}

const LUA_CAS_GENERATION = [
  "local raw = redis.call('GET', KEYS[1])",
  "local curGen = 0",
  "local curTok = ''",
  "if raw then",
  "  local g = string.match(raw, '\"generation\":(%d+)')",
  "  if g then curGen = tonumber(g) end",
  '  local t = string.match(raw, \'"token":"([^"]*)"\')',
  "  if t then curTok = t end",
  "end",
  "local expGen = tonumber(ARGV[1])",
  "local expTok = ARGV[2]",
  "local nextGen = tonumber(ARGV[3])",
  "if curGen ~= expGen or curTok ~= expTok or nextGen <= curGen then",
  "  return 0",
  "end",
  "redis.call('SET', KEYS[1], ARGV[4], 'PX', tonumber(ARGV[5]))",
  "return 1",
].join("\n");

const LUA_ADVANCE_GENERATION = [
  "local raw = redis.call('GET', KEYS[1])",
  "local curGen = 0",
  "if raw then",
  "  local g = string.match(raw, '\"generation\":(%d+)')",
  "  if g then curGen = tonumber(g) end",
  "end",
  "local minNext = tonumber(ARGV[1])",
  "local nextGen = math.max(curGen + 1, minNext)",
  "local payload = string.gsub(ARGV[2], '__NEXT_GEN__', tostring(nextGen), 1)",
  "redis.call('SET', KEYS[1], payload, 'PX', tonumber(ARGV[3]))",
  "return nextGen",
].join("\n");

const LUA_SET_GENERATION_IF_HIGHER = [
  "local raw = redis.call('GET', KEYS[1])",
  "local curGen = 0",
  "if raw then",
  "  local g = string.match(raw, '\"generation\":(%d+)')",
  "  if g then curGen = tonumber(g) end",
  "end",
  "local nextGen = tonumber(ARGV[1])",
  "if curGen > 0 and nextGen <= curGen then",
  "  return 0",
  "end",
  "redis.call('SET', KEYS[1], ARGV[2], 'PX', tonumber(ARGV[3]))",
  "return 1",
].join("\n");

function detectSetMode(client: RedisClientLike): RedisSetMode {
  if ("requester" in client && client.requester !== undefined) {
    return "upstash";
  }
  if (
    ("sAdd" in client && typeof client.sAdd === "function") ||
    ("sMembers" in client && typeof client.sMembers === "function") ||
    ("sRem" in client && typeof client.sRem === "function") ||
    ("isOpen" in client && typeof client.isOpen === "boolean")
  ) {
    return "node-redis";
  }
  if ("status" in client && typeof client.status === "string") {
    return "ioredis";
  }
  return "ioredis";
}

/**
 * Wraps an ioredis, node-redis, or @upstash/redis client as a DatasetCacheStore,
 * with Redis Set-backed tag invalidation, SREM cleanup on delete/supersede, and
 * mandatory atomic Lua `eval()` generation compare-and-swap / monotonic advancement.
 */
export function createRedisStoreAdapter(
  client: RedisClientLike,
  options: RedisStoreAdapterOptions = {},
): DatasetCacheStore {
  if (typeof client.eval !== "function") {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "Redis client must implement eval() for atomic generation updates",
      "client",
    );
  }

  const prefix = options.keyPrefix ?? "";
  const mode = options.setMode ?? detectSetMode(client);
  const now = options.now ?? (() => Date.now());

  const formatKey = (key: string): string => `${prefix}${key}`;
  const formatTagKey = (tag: string): string => `${prefix}__tag__:${tag}`;

  const addTagMember =
    "sAdd" in client && typeof client.sAdd === "function"
      ? (tagKey: string, member: string) => client.sAdd!(tagKey, member)
      : "sadd" in client && typeof client.sadd === "function"
        ? (tagKey: string, member: string) => client.sadd!(tagKey, member)
        : undefined;

  const removeTagMember =
    "sRem" in client && typeof client.sRem === "function"
      ? (tagKey: string, member: string) => client.sRem!(tagKey, member)
      : "srem" in client && typeof client.srem === "function"
        ? (tagKey: string, member: string) => client.srem!(tagKey, member)
        : undefined;

  const getTagMembers =
    "sMembers" in client && typeof client.sMembers === "function"
      ? (tagKey: string) => client.sMembers!(tagKey)
      : "smembers" in client && typeof client.smembers === "function"
        ? (tagKey: string) => client.smembers!(tagKey)
        : undefined;

  const hasTagOps = Boolean(addTagMember && getTagMembers);

  async function runEval(script: string, storageKey: string, argv: string[]): Promise<unknown> {
    if (mode === "node-redis") {
      return (client as NodeRedisClientLike).eval(script, {
        keys: [storageKey],
        arguments: argv,
      });
    }
    if (mode === "upstash") {
      return (client as UpstashRedisClientLike).eval(script, [storageKey], argv);
    }
    return (client as IoredisClientLike).eval(script, 1, storageKey, ...argv);
  }

  async function setWithPx(storageKey: string, serialized: string, pxMs: number): Promise<void> {
    if (mode === "node-redis") {
      await (client as NodeRedisClientLike).set(storageKey, serialized, { PX: pxMs });
      return;
    }
    if (mode === "upstash") {
      await (client as UpstashRedisClientLike).set(storageKey, serialized, { px: pxMs });
      return;
    }
    await (client as IoredisClientLike).set(storageKey, serialized, "PX", pxMs);
  }

  async function delOne(storageKey: string): Promise<unknown> {
    if (mode === "node-redis") {
      return (client as NodeRedisClientLike).del(storageKey);
    }
    return (client as IoredisClientLike).del(storageKey);
  }

  async function delMany(storageKeys: string[]): Promise<number> {
    if (storageKeys.length === 0) {
      return 0;
    }
    let result: unknown;
    if (mode === "node-redis") {
      result = await (client as NodeRedisClientLike).del(storageKeys);
    } else {
      result = await (client as IoredisClientLike).del(...storageKeys);
    }
    return typeof result === "number" ? result : storageKeys.length;
  }

  async function removeTagsForStorageKey(
    storageKey: string,
    tags: readonly string[] | undefined,
  ): Promise<void> {
    if (!removeTagMember || !tags || tags.length === 0) {
      return;
    }
    const uniqueTags = [...new Set(tags)];
    for (const tag of uniqueTags) {
      await removeTagMember(formatTagKey(tag), storageKey);
    }
  }

  async function readEntry<T = unknown>(key: string): Promise<CacheEntry<T> | null> {
    const storageKey = formatKey(key);
    const raw = await client.get(storageKey);
    if (raw === null || raw === undefined) {
      return null;
    }

    const entry = parseCacheEntry<T>(raw);
    if (!entry) {
      await delOne(storageKey);
      return null;
    }

    if (now() > entry.staleUntil) {
      if (!isGenerationKey(key)) {
        await removeTagsForStorageKey(storageKey, entry.tags);
      }
      await delOne(storageKey);
      return null;
    }

    return entry;
  }

  const store: DatasetCacheStore = {
    get: readEntry,

    async set<T = unknown>(key: string, entry: CacheEntry<T>, ttlMs: number): Promise<void> {
      const storageKey = formatKey(key);
      if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
        if (!isGenerationKey(key)) {
          await removeTagsForStorageKey(storageKey, entry.tags);
        }
        await delOne(storageKey);
        return;
      }

      const serialized = serializeCacheEntry(entry);
      const pxMs = Math.max(1, Math.ceil(ttlMs));
      if (isGenerationKey(key)) {
        const incoming = extractGenerationToken(entry);
        await runEval(LUA_SET_GENERATION_IF_HIGHER, storageKey, [
          String(incoming.generation),
          serialized,
          String(pxMs),
        ]);
        return;
      }

      await setWithPx(storageKey, serialized, pxMs);

      if (addTagMember && entry.tags.length > 0) {
        const uniqueTags = [...new Set(entry.tags)];
        for (const tag of uniqueTags) {
          await addTagMember(formatTagKey(tag), storageKey);
        }
      }
    },

    async delete(key: string, tags?: readonly string[]): Promise<void> {
      const storageKey = formatKey(key);
      if (!isGenerationKey(key) && removeTagMember) {
        let tagsToRemove = tags;
        if (tagsToRemove === undefined) {
          const raw = await client.get(storageKey);
          const parsed = raw !== null && raw !== undefined ? parseCacheEntry(raw) : null;
          tagsToRemove = parsed?.tags;
        }
        await removeTagsForStorageKey(storageKey, tagsToRemove);
      }
      await delOne(storageKey);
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
      const nextGen = nextEntry.value.generation;
      if (!Number.isInteger(nextGen) || nextGen <= expectedGeneration) {
        return false;
      }
      const serialized = serializeCacheEntry(nextEntry);
      const pxMs = Math.max(1, Math.ceil(ttlMs));

      const res = await runEval(LUA_CAS_GENERATION, storageKey, [
        String(expectedGeneration),
        expectedToken,
        String(nextGen),
        serialized,
        String(pxMs),
      ]);
      return res === 1 || res === true || res === "1";
    },

    async advanceGeneration(
      key: string,
      minNextGeneration: number,
      entryFactory: (nextGeneration: number) => CacheEntry<GenerationTokenValue>,
      ttlMs: number,
    ): Promise<number> {
      const storageKey = formatKey(key);
      const pxMs = Math.max(1, Math.ceil(ttlMs));
      const minNext = Math.max(1, Math.trunc(minNextGeneration));
      const placeholder = 9_007_199_254_740_991;
      const template = serializeCacheEntry(entryFactory(placeholder)).replace(
        `"generation":${placeholder}`,
        '"generation":__NEXT_GEN__',
      );
      const res = await runEval(LUA_ADVANCE_GENERATION, storageKey, [
        String(minNext),
        template,
        String(pxMs),
      ]);
      const numeric = typeof res === "number" ? res : Number(res);
      if (Number.isInteger(numeric) && numeric >= minNext) {
        return numeric;
      }
      throw new Error("Redis EVAL advanceGeneration returned invalid generation");
    },
  };

  if (hasTagOps && getTagMembers) {
    store.deleteByTag = async (tag: string): Promise<number> => {
      const tagKey = formatTagKey(tag);
      const members = await getTagMembers(tagKey);
      if (!Array.isArray(members) || members.length === 0) {
        await delOne(tagKey);
        return 0;
      }
      const deleted = await delMany(members);
      await delOne(tagKey);
      return deleted;
    };
  }

  return store;
}
