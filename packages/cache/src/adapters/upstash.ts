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

export interface UpstashFetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type UpstashFetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  },
) => Promise<UpstashFetchResponseLike>;

export interface UpstashRestStoreOptions {
  url: string;
  token: string;
  fetch?: UpstashFetchLike;
  keyPrefix?: string;
  now?: () => number;
}

const LOCAL_HTTP_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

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

function validateUpstashUrl(rawUrl: string): string {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "Upstash REST URL must be a non-empty https:// URL",
      "url",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "Upstash REST URL is not a valid URL",
      "url",
    );
  }

  const isHttps = parsed.protocol === "https:";
  const isLocalHttp = parsed.protocol === "http:" && LOCAL_HTTP_HOSTS.has(parsed.hostname);
  if (!isHttps && !isLocalHttp) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "Upstash REST URL must use https:// (or http://localhost / http://127.0.0.1 for local testing)",
      "url",
    );
  }

  return rawUrl.replace(/\/+$/, "");
}

function validateUpstashToken(token: string): string {
  if (typeof token !== "string" || token.trim().length === 0) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "Upstash REST token must be a non-empty string",
      "token",
    );
  }
  return token;
}

/**
 * Zero-dependency Upstash Redis REST API store adapter with Set-based tag invalidation,
 * SREM cleanup on delete/supersede, and server-side Lua EVAL atomic generation CAS.
 * Compatible with Node.js, Edge runtimes, Cloudflare Workers, and browsers.
 */
export function createUpstashRestStore(options: UpstashRestStoreOptions): DatasetCacheStore {
  const endpoint = validateUpstashUrl(options.url);
  const token = validateUpstashToken(options.token);
  const prefix = options.keyPrefix ?? "";
  const now = options.now ?? (() => Date.now());
  const candidateFetch: UpstashFetchLike | undefined =
    options.fetch ??
    (typeof globalThis.fetch === "function"
      ? (input, init) => globalThis.fetch(input, init)
      : undefined);

  if (!candidateFetch) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "A fetch implementation is required for Upstash REST store",
      "fetch",
    );
  }
  const fetchImpl: UpstashFetchLike = candidateFetch;

  const formatKey = (key: string): string => `${prefix}${key}`;
  const formatTagKey = (tag: string): string => `${prefix}__tag__:${tag}`;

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

  async function exec(command: (string | number)[]): Promise<unknown> {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
    });

    if (!response.ok) {
      throw new Error(`Upstash REST request failed with HTTP ${response.status}`);
    }

    const payload = (await response.json()) as unknown;
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      throw new Error("Upstash REST returned an invalid response envelope");
    }

    const body = payload as Record<string, unknown>;
    if ("error" in body && body.error) {
      throw new Error("Upstash REST command failed");
    }

    return body.result;
  }

  async function removeTagsForStorageKey(
    storageKey: string,
    tags: readonly string[] | undefined,
  ): Promise<void> {
    if (!tags || tags.length === 0) {
      return;
    }
    const uniqueTags = [...new Set(tags)];
    for (const tag of uniqueTags) {
      await exec(["SREM", formatTagKey(tag), storageKey]);
    }
  }

  async function readEntry<T = unknown>(key: string): Promise<CacheEntry<T> | null> {
    const storageKey = formatKey(key);
    const raw = await exec(["GET", storageKey]);
    if (raw === null || raw === undefined) {
      return null;
    }

    const entry = parseCacheEntry<T>(raw);
    if (!entry) {
      await exec(["DEL", storageKey]);
      return null;
    }

    if (now() > entry.staleUntil) {
      if (!isGenerationKey(key)) {
        await removeTagsForStorageKey(storageKey, entry.tags);
      }
      await exec(["DEL", storageKey]);
      return null;
    }

    return entry;
  }

  return {
    get: readEntry,

    async set<T = unknown>(key: string, entry: CacheEntry<T>, ttlMs: number): Promise<void> {
      const storageKey = formatKey(key);
      if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
        if (!isGenerationKey(key)) {
          await removeTagsForStorageKey(storageKey, entry.tags);
        }
        await exec(["DEL", storageKey]);
        return;
      }

      const serialized = serializeCacheEntry(entry);
      const pxMs = Math.max(1, Math.ceil(ttlMs));
      if (isGenerationKey(key)) {
        await withGenLock(storageKey, async () => {
          const current = extractGenerationToken(await readEntry<GenerationTokenValue>(key));
          const incoming = extractGenerationToken(entry);
          if (current.generation > 0 && incoming.generation <= current.generation) {
            return;
          }
          await exec(["SET", storageKey, serialized, "PX", pxMs]);
        });
        return;
      }

      await exec(["SET", storageKey, serialized, "PX", pxMs]);

      if (entry.tags.length > 0) {
        const uniqueTags = [...new Set(entry.tags)];
        for (const tag of uniqueTags) {
          await exec(["SADD", formatTagKey(tag), storageKey]);
        }
      }
    },

    async delete(key: string, tags?: readonly string[]): Promise<void> {
      const storageKey = formatKey(key);
      if (!isGenerationKey(key)) {
        let tagsToRemove = tags;
        if (tagsToRemove === undefined) {
          const raw = await exec(["GET", storageKey]);
          const parsed = raw !== null && raw !== undefined ? parseCacheEntry(raw) : null;
          tagsToRemove = parsed?.tags;
        }
        await removeTagsForStorageKey(storageKey, tagsToRemove);
      }
      await exec(["DEL", storageKey]);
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
      const res = await exec([
        "EVAL",
        LUA_CAS_GENERATION,
        1,
        storageKey,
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
      const res = await exec([
        "EVAL",
        LUA_ADVANCE_GENERATION,
        1,
        storageKey,
        String(minNext),
        template,
        String(pxMs),
      ]);
      const numeric = typeof res === "number" ? res : Number(res);
      if (Number.isInteger(numeric) && numeric >= minNext) {
        return numeric;
      }
      throw new Error("Upstash REST EVAL returned invalid generation");
    },

    async deleteByTag(tag: string): Promise<number> {
      const tagKey = formatTagKey(tag);
      const rawMembers = await exec(["SMEMBERS", tagKey]);
      const members = Array.isArray(rawMembers)
        ? rawMembers.filter((m): m is string => typeof m === "string")
        : [];

      if (members.length === 0) {
        await exec(["DEL", tagKey]);
        return 0;
      }

      const deleted = await exec(["DEL", ...members]);
      await exec(["DEL", tagKey]);
      return typeof deleted === "number" ? deleted : members.length;
    },
  };
}
