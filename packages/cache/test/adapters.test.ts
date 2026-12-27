import { describe, expect, it } from "vitest";
import { createKvStoreAdapter, type KvNamespaceLike } from "../src/adapters/kv.js";
import {
  createRedisStoreAdapter,
  type IoredisClientLike,
  type NodeRedisClientLike,
  type RedisClientLike,
  type UpstashRedisClientLike,
} from "../src/adapters/redis.js";
import { createUpstashRestStore, type UpstashFetchLike } from "../src/adapters/upstash.js";
import { createDatasetCache } from "../src/cache.js";
import { CacheValidationError } from "../src/errors.js";
import { buildScopedCacheKey, type CacheScopeInput, scopeTag } from "../src/key.js";
import { type CacheEntry, GENERATION_KEY_PREFIX } from "../src/store.js";

function makeEntry<T>(
  value: T,
  nowMs: number,
  ttlMs: number,
  tags: string[] = ["t:tenant-1"],
): CacheEntry<T> {
  return {
    value,
    cachedAt: nowMs,
    expiresAt: nowMs + ttlMs,
    staleUntil: nowMs + ttlMs,
    keyHash: "b".repeat(64),
    tags,
  };
}

describe("createKvStoreAdapter (Cloudflare Workers KV)", () => {
  it("clamps minimum expirationTtl to 60s while enforcing exact staleUntil on get()", async () => {
    let clock = 10_000;
    const backing = new Map<string, { value: string; expirationTtl?: number }>();
    const deleted: string[] = [];

    const kv: KvNamespaceLike = {
      async get(key) {
        return backing.get(key)?.value ?? null;
      },
      async put(key, value, opts) {
        backing.set(key, { value, expirationTtl: opts?.expirationTtl });
      },
      async delete(key) {
        deleted.push(key);
        backing.delete(key);
      },
    };

    const store = createKvStoreAdapter(kv, { keyPrefix: "cp:", now: () => clock });
    const entry = makeEntry({ rows: 3 }, clock, 5_000);

    await store.set("k1", entry, 5_000);
    // 5 seconds must be clamped up to Cloudflare KV's 60-second minimum.
    expect(backing.get("cp:k1")?.expirationTtl).toBe(60);

    // Still valid within exact staleUntil.
    expect((await store.get("k1"))?.value).toEqual({ rows: 3 });

    // Longer TTLs round up cleanly.
    await store.set("k2", makeEntry({ rows: 9 }, clock, 90_100), 90_100);
    expect(backing.get("cp:k2")?.expirationTtl).toBe(91);

    // Past exact staleUntil (even though KV TTL is 60s) must return null and delete key.
    clock = 15_001;
    expect(await store.get("k1")).toBeNull();
    expect(deleted).toContain("cp:k1");

    // Corrupted JSON is cleaned up safely.
    backing.set("cp:bad", { value: "{corrupted" });
    expect(await store.get("bad")).toBeNull();
    expect(deleted).toContain("cp:bad");
  });

  it("propagates invalidateTenant, invalidateResource, and scope tag invalidation across two instances sharing KV", async () => {
    let clock = 50_000;
    const backing = new Map<string, { value: string; expirationTtl?: number }>();

    const sharedKv: KvNamespaceLike = {
      async get(key) {
        return backing.get(key)?.value ?? null;
      },
      async put(key, value, opts) {
        backing.set(key, { value, expirationTtl: opts?.expirationTtl });
      },
      async delete(key) {
        backing.delete(key);
      },
    };

    const cacheInstance1 = createDatasetCache<{ v: string }>({
      store: createKvStoreAdapter(sharedKv, { keyPrefix: "edge:", now: () => clock }),
      ttlMs: 60_000,
      now: () => clock,
    });
    const cacheInstance2 = createDatasetCache<{ v: string }>({
      store: createKvStoreAdapter(sharedKv, { keyPrefix: "edge:", now: () => clock }),
      ttlMs: 60_000,
      now: () => clock,
    });

    const tenantARev: CacheScopeInput = {
      tenantId: "tenant-a",
      scope: "role:analyst",
      resourceKey: "revenue",
    };
    const tenantAOrders: CacheScopeInput = {
      tenantId: "tenant-a",
      scope: "role:analyst",
      resourceKey: "orders",
    };
    const tenantBRev: CacheScopeInput = {
      tenantId: "tenant-b",
      scope: "role:analyst",
      resourceKey: "revenue",
    };

    // Instance 1 populates KV for tenant-a (2 resources) and tenant-b (1 resource).
    await cacheInstance1.getOrFetch(tenantARev, async () => ({ v: "a-rev-1" }));
    await cacheInstance1.getOrFetch(tenantAOrders, async () => ({ v: "a-orders-1" }));
    await cacheInstance1.getOrFetch(tenantBRev, async () => ({ v: "b-rev-1" }));

    // Instance 2 invalidates ONLY tenant-a's "revenue" resource!
    await cacheInstance2.invalidateResource("tenant-a", "revenue");

    // Verify generation key stored in KV without short dataset expirationTtl.
    const genEntries = [...backing.entries()].filter(([k]) =>
      k.startsWith(`edge:${GENERATION_KEY_PREFIX}`),
    );
    expect(genEntries.length).toBeGreaterThanOrEqual(1);
    for (const [, record] of genEntries) {
      expect(record.expirationTtl).toBeUndefined();
    }

    // Instance 1 MUST miss on tenant-a/revenue while still hitting tenant-a/orders and tenant-b/revenue!
    const revMiss = await cacheInstance1.getOrFetch(tenantARev, async () => ({ v: "a-rev-2" }));
    expect(revMiss.cache.status).toBe("miss");
    expect(revMiss.dataset.v).toBe("a-rev-2");

    const ordersHit = await cacheInstance1.getOrFetch(tenantAOrders, async () => ({
      v: "unexpected",
    }));
    expect(ordersHit.cache.status).toBe("hit");
    expect(ordersHit.dataset.v).toBe("a-orders-1");

    const tenantBHit = await cacheInstance1.getOrFetch(tenantBRev, async () => ({
      v: "unexpected",
    }));
    expect(tenantBHit.cache.status).toBe("hit");
    expect(tenantBHit.dataset.v).toBe("b-rev-1");

    // Instance 2 invalidates the ENTIRE tenant-a -> BOTH tenant-a entries on Instance 1 immediately miss!
    await cacheInstance2.invalidateTenant("tenant-a");

    const revAfterTenantInv = await cacheInstance1.getOrFetch(tenantARev, async () => ({
      v: "a-rev-3",
    }));
    expect(revAfterTenantInv.cache.status).toBe("miss");
    expect(revAfterTenantInv.dataset.v).toBe("a-rev-3");

    const ordersAfterTenantInv = await cacheInstance1.getOrFetch(tenantAOrders, async () => ({
      v: "a-orders-2",
    }));
    expect(ordersAfterTenantInv.cache.status).toBe("miss");
    expect(ordersAfterTenantInv.dataset.v).toBe("a-orders-2");

    // Tenant B is STILL untouched!
    const tenantBStillHit = await cacheInstance1.getOrFetch(tenantBRev, async () => ({
      v: "unexpected",
    }));
    expect(tenantBStillHit.cache.status).toBe("hit");
    expect(tenantBStillHit.dataset.v).toBe("b-rev-1");

    // Instance 2 invalidates tenant-b's scope tag -> propagates to Instance 1!
    await cacheInstance2.invalidateTag(scopeTag("tenant-b", "role:analyst"));
    const tenantBMiss = await cacheInstance1.getOrFetch(tenantBRev, async () => ({ v: "b-rev-2" }));
    expect(tenantBMiss.cache.status).toBe("miss");
    expect(tenantBMiss.dataset.v).toBe("b-rev-2");

    clock += 100;
  });

  it("prevents instance 1 callers from joining stale flight A after instance 2 calls invalidateKey on shared KV", async () => {
    const clock = 60_000;
    const backing = new Map<string, { value: string; expirationTtl?: number }>();
    const sharedKv: KvNamespaceLike = {
      async get(key) {
        return backing.get(key)?.value ?? null;
      },
      async put(key, value, opts) {
        backing.set(key, { value, expirationTtl: opts?.expirationTtl });
      },
      async delete(key) {
        backing.delete(key);
      },
    };

    const instance1 = createDatasetCache<{ version: string }>({
      store: createKvStoreAdapter(sharedKv, { keyPrefix: "kv:", now: () => clock }),
      ttlMs: 60_000,
      now: () => clock,
    });
    const instance2 = createDatasetCache<{ version: string }>({
      store: createKvStoreAdapter(sharedKv, { keyPrefix: "kv:", now: () => clock }),
      ttlMs: 60_000,
      now: () => clock,
    });

    const scope: CacheScopeInput = {
      tenantId: "tenant-x",
      scope: "role:analyst",
      resourceKey: "pipeline",
    };

    let resolveA!: (value: { version: string }) => void;
    const promiseA = new Promise<{ version: string }>((res) => {
      resolveA = res;
    });
    let fetcherAStarted!: () => void;
    const fetcherAReady = new Promise<void>((res) => {
      fetcherAStarted = res;
    });

    let fetches = 0;
    // 1. Instance 1 starts flight A and enters fetcher.
    const flightA = instance1.getOrFetch(scope, () => {
      fetches += 1;
      fetcherAStarted();
      return promiseA;
    });
    await fetcherAReady;
    expect(fetches).toBe(1);

    // 2. Instance 2 invalidates the exact key on the shared KV store!
    await instance2.invalidateKey(scope);

    // 3. New caller arrives on Instance 1 -> MUST NOT join flight A; fetches fresh B!
    const resultB = await instance1.getOrFetch(scope, async () => {
      fetches += 1;
      return { version: "B-fresh-after-remote-invalidate" };
    });
    expect(fetches).toBe(2);
    expect(resultB.cache.status).toBe("miss");
    expect(resultB.cache.coalesced).toBe(false);
    expect(resultB.dataset.version).toBe("B-fresh-after-remote-invalidate");

    // 4. Flight A settles late -> MUST NOT overwrite B in shared KV!
    resolveA({ version: "A-stale-pre-invalidate" });
    await flightA;

    // 5. Subsequent reads on BOTH instances MUST return B (never A!).
    const read1 = await instance1.getOrFetch(scope, async () => ({ version: "unexpected-1" }));
    const read2 = await instance2.getOrFetch(scope, async () => ({ version: "unexpected-2" }));
    expect(read1.cache.status).toBe("hit");
    expect(read1.dataset.version).toBe("B-fresh-after-remote-invalidate");
    expect(read2.cache.status).toBe("hit");
    expect(read2.dataset.version).toBe("B-fresh-after-remote-invalidate");
  });

  it("forces an immediate hard miss on a lagging KV replica when the caller passes a bumped authRevision", async () => {
    const clock = 70_000;
    const primaryBacking = new Map<string, string>();
    const laggingReplicaBacking = new Map<string, string>();

    const primaryKv: KvNamespaceLike = {
      async get(key) {
        return primaryBacking.get(key) ?? null;
      },
      async put(key, value) {
        primaryBacking.set(key, value);
      },
      async delete(key) {
        primaryBacking.delete(key);
      },
    };

    const primaryCache = createDatasetCache<{ rows: string[] }>({
      store: createKvStoreAdapter(primaryKv, { keyPrefix: "kv:", now: () => clock }),
      ttlMs: 60_000,
      now: () => clock,
    });

    const rev1Scope: CacheScopeInput = {
      tenantId: "tenant-kv-lag",
      scope: "role:analyst",
      resourceKey: "revenue",
      authRevision: "rev-1",
    };

    // 1. Populate primary KV with authRevision: "rev-1" and replicate snapshot to lagging PoP.
    await primaryCache.getOrFetch(rev1Scope, async () => ({ rows: ["secret-row-rev-1"] }));
    for (const [k, v] of primaryBacking.entries()) {
      laggingReplicaBacking.set(k, v);
    }

    // 2. Permissions change -> primary invalidates tenant (bumps generation on primary ONLY;
    //    laggingReplicaBacking STILL holds the pre-invalidation generation=0 and old entry!).
    await primaryCache.invalidateTenant("tenant-kv-lag");

    const laggingKv: KvNamespaceLike = {
      async get(key) {
        return laggingReplicaBacking.get(key) ?? null;
      },
      async put(key, value) {
        laggingReplicaBacking.set(key, value);
      },
      async delete(key) {
        laggingReplicaBacking.delete(key);
      },
    };
    const laggingCache = createDatasetCache<{ rows: string[] }>({
      store: createKvStoreAdapter(laggingKv, { keyPrefix: "kv:", now: () => clock }),
      ttlMs: 60_000,
      now: () => clock,
    });

    // 3. Caller on the lagging replica passes bumped strongly-consistent authRevision: "rev-2".
    const rev2Scope: CacheScopeInput = {
      tenantId: "tenant-kv-lag",
      scope: "role:analyst",
      resourceKey: "revenue",
      authRevision: "rev-2",
    };
    const fresh = await laggingCache.getOrFetch(rev2Scope, async () => ({
      rows: ["authorized-row-rev-2"],
    }));
    expect(fresh.cache.status).toBe("miss");
    expect(fresh.dataset.rows).toEqual(["authorized-row-rev-2"]);

    // 4. Even if a lagging/misrouted KV replica returns a stale rev-1 envelope under rev-2's physical key
    //    with stale generation=0, strict envelope authRevision verification evicts & misses!
    const rev1Key = `kv:${buildScopedCacheKey(rev1Scope).key}:g:0:0:0:0`;
    const rev2Key = `kv:${buildScopedCacheKey(rev2Scope).key}:g:0:0:0:0`;
    const staleRev1Serialized = laggingReplicaBacking.get(rev1Key)!;
    const staleEnvelope = JSON.parse(staleRev1Serialized) as CacheEntry<{ rows: string[] }>;
    laggingReplicaBacking.set(
      rev2Key,
      JSON.stringify({
        ...staleEnvelope,
        keyHash: buildScopedCacheKey(rev2Scope).keyHash,
        authRevision: "rev-1",
      }),
    );

    const evictedAndRefetched = await laggingCache.getOrFetch(rev2Scope, async () => ({
      rows: ["authorized-row-rev-2-refetched"],
    }));
    expect(evictedAndRefetched.cache.status).toBe("miss");
    expect(evictedAndRefetched.dataset.rows).toEqual(["authorized-row-rev-2-refetched"]);
  });
});

describe("createRedisStoreAdapter (ioredis, node-redis, @upstash/redis)", () => {
  function runMockRedisEval(
    kv: Map<string, string>,
    script: string,
    key: string,
    argv: string[],
  ): number {
    const raw = kv.get(key);
    let curGen = 0;
    let curTok = "";
    if (raw) {
      const gMatch = raw.match(/"generation":(\d+)/);
      if (gMatch) curGen = Number(gMatch[1]);
      const tMatch = raw.match(/"token":"([^"]*)"/);
      if (tMatch) curTok = tMatch[1] ?? "";
    }
    if (script.includes("expGen")) {
      const expGen = Number(argv[0]);
      const expTok = argv[1] ?? "";
      const nextGen = Number(argv[2]);
      const payload = argv[3] ?? "";
      if (curGen !== expGen || curTok !== expTok || nextGen <= curGen) {
        return 0;
      }
      kv.set(key, payload);
      return 1;
    }
    if (script.includes("__NEXT_GEN__")) {
      const minNext = Number(argv[0]);
      const nextGen = Math.max(curGen + 1, minNext);
      const template = argv[1] ?? "";
      kv.set(key, template.replace("__NEXT_GEN__", String(nextGen)));
      return nextGen;
    }
    const nextGen = Number(argv[0]);
    const payload = argv[1] ?? "";
    if (curGen > 0 && nextGen <= curGen) {
      return 0;
    }
    kv.set(key, payload);
    return 1;
  }

  it("rejects Redis clients without atomic eval() instead of falling back to non-atomic GET+SET", () => {
    const noEvalClient = {
      async get() {
        return null;
      },
      async set() {
        return "OK";
      },
      async del() {
        return 0;
      },
    } as unknown as RedisClientLike;

    expect(() => createRedisStoreAdapter(noEvalClient)).toThrowError(CacheValidationError);
  });

  it("works in ioredis mode with strict positional eval, PX arguments, and lowercase sadd/smembers tag invalidation", async () => {
    const clock = 1_000;
    const kv = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    const setCalls: unknown[][] = [];
    const evalCalls: unknown[][] = [];

    const ioredisClient: IoredisClientLike = {
      status: "ready",
      async get(key) {
        return kv.get(key) ?? null;
      },
      async set(key: string, value: string, mode: "PX", ttlMs: number) {
        setCalls.push([key, value, mode, ttlMs]);
        kv.set(key, value);
        return "OK";
      },
      async del(...keys: string[]) {
        let n = 0;
        for (const k of keys) {
          if (kv.delete(k) || sets.delete(k)) n += 1;
        }
        return n;
      },
      async eval(script: string, numKeys: number, ...args: string[]) {
        evalCalls.push([numKeys, args[0]]);
        return runMockRedisEval(kv, script, args[0] ?? "", args.slice(1));
      },
      async sadd(key, member) {
        let s = sets.get(key);
        if (!s) {
          s = new Set();
          sets.set(key, s);
        }
        s.add(member);
        return 1;
      },
      async smembers(key) {
        return [...(sets.get(key) ?? [])];
      },
    };

    const store = createRedisStoreAdapter(ioredisClient, {
      keyPrefix: "app:",
      now: () => clock,
    });
    await store.set("k1", makeEntry({ v: 1 }, clock, 12_000, ["t:a"]), 12_000);
    await store.set("k2", makeEntry({ v: 2 }, clock, 12_000, ["t:b"]), 12_000);

    expect(setCalls[0]?.[0]).toBe("app:k1");
    expect(setCalls[0]?.[2]).toBe("PX");
    expect(setCalls[0]?.[3]).toBe(12_000);
    expect((await store.get("k1"))?.value).toEqual({ v: 1 });

    // Generation updates MUST use atomic eval().
    const advanced = await store.advanceGeneration?.(
      `${GENERATION_KEY_PREFIX}tenant:abc`,
      5,
      (g) => makeEntry({ generation: g }, clock, 60_000, []),
      60_000,
    );
    expect(advanced).toBe(5);
    expect(evalCalls).toHaveLength(1);
    expect(evalCalls[0]).toEqual([1, `app:${GENERATION_KEY_PREFIX}tenant:abc`]);

    expect(store.deleteByTag).toBeDefined();
    expect(await store.deleteByTag?.("t:a")).toBe(1);
    expect(await store.get("k1")).toBeNull();
    expect((await store.get("k2"))?.value).toEqual({ v: 2 });
  });

  it("works in node-redis mode with strict options eval({ keys, arguments }), { PX }, and camelCase sAdd/sMembers", async () => {
    const clock = 1_000;
    const kv = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    const setOptions: unknown[] = [];
    const evalKeys: string[][] = [];

    const nodeRedisClient: NodeRedisClientLike = {
      isOpen: true,
      async get(key) {
        return kv.get(key) ?? null;
      },
      async set(key: string, value: string, opts: { PX: number }) {
        setOptions.push(opts);
        kv.set(key, value);
        return "OK";
      },
      async del(keys: string | string[]) {
        const list = Array.isArray(keys) ? keys : [keys];
        let n = 0;
        for (const k of list) {
          if (kv.delete(k) || sets.delete(k)) n += 1;
        }
        return n;
      },
      async eval(script: string, options: { keys: string[]; arguments: string[] }) {
        evalKeys.push(options.keys);
        return runMockRedisEval(kv, script, options.keys[0] ?? "", options.arguments);
      },
      async sAdd(key, member) {
        let s = sets.get(key);
        if (!s) {
          s = new Set();
          sets.set(key, s);
        }
        s.add(member);
        return 1;
      },
      async sMembers(key) {
        return [...(sets.get(key) ?? [])];
      },
    };

    const store = createRedisStoreAdapter(nodeRedisClient, { now: () => clock });
    await store.set("k1", makeEntry("hello", clock, 3_500, ["t:nr"]), 3_500);

    const casOk = await store.compareAndSwapGeneration?.(
      `${GENERATION_KEY_PREFIX}key:nr`,
      0,
      makeEntry({ generation: 1, token: "tok1" }, clock, 60_000, []),
      60_000,
      "",
    );
    expect(casOk).toBe(true);
    expect(evalKeys).toEqual([[`${GENERATION_KEY_PREFIX}key:nr`]]);

    expect(setOptions).toEqual([{ PX: 3_500 }]);
    expect((await store.get("k1"))?.value).toBe("hello");
    expect(await store.deleteByTag?.("t:nr")).toBe(1);
    expect(await store.get("k1")).toBeNull();
  });

  it("works in @upstash/redis mode with strict tuple eval(script, keys, args), { px }, and pre-parsed JSON get()", async () => {
    const clock = 1_000;
    const kv = new Map<string, string>();
    const setOptions: unknown[] = [];
    const evalCalls: Array<{ keys: string[]; args: string[] }> = [];

    const upstashClient: UpstashRedisClientLike = {
      requester: {},
      async get(key) {
        // @upstash/redis auto-deserializes JSON values on get().
        const raw = kv.get(key);
        return typeof raw === "string" ? JSON.parse(raw) : null;
      },
      async set(key: string, value: string, opts: { px: number }) {
        setOptions.push(opts);
        kv.set(key, value);
        return "OK";
      },
      async del(...keys: string[]) {
        let n = 0;
        for (const k of keys) {
          if (kv.delete(k)) n += 1;
        }
        return n;
      },
      async eval(script: string, keys: string[], args: string[]) {
        evalCalls.push({ keys, args });
        return runMockRedisEval(kv, script, keys[0] ?? "", args);
      },
    };

    const store = createRedisStoreAdapter(upstashClient, { now: () => clock });
    await store.set("k1", makeEntry({ ok: true }, clock, 4_000), 4_000);

    const advanced = await store.advanceGeneration?.(
      `${GENERATION_KEY_PREFIX}key:up`,
      3,
      (g) => makeEntry({ generation: g }, clock, 60_000, []),
      60_000,
    );
    expect(advanced).toBe(3);
    expect(evalCalls[0]?.keys).toEqual([`${GENERATION_KEY_PREFIX}key:up`]);

    expect(setOptions).toEqual([{ px: 4_000 }]);
    expect((await store.get("k1"))?.value).toEqual({ ok: true });
    // Client did not expose set commands, so deleteByTag is intentionally omitted.
    expect(store.deleteByTag).toBeUndefined();
  });
});

describe("createUpstashRestStore (zero-dep REST adapter)", () => {
  it("validates URL scheme and token without leaking secrets", () => {
    expect(() =>
      createUpstashRestStore({ url: "http://evil.example.com", token: "tok-1" }),
    ).toThrowError(CacheValidationError);
    expect(() => createUpstashRestStore({ url: "not-a-url", token: "tok-1" })).toThrowError(
      CacheValidationError,
    );
    expect(() =>
      createUpstashRestStore({ url: "https://cache.upstash.io", token: "   " }),
    ).toThrowError(CacheValidationError);

    // Localhost HTTP is permitted for local testing.
    const localMockFetch: UpstashFetchLike = async () => ({
      ok: true,
      status: 200,
      async json() {
        return { result: null };
      },
    });
    expect(() =>
      createUpstashRestStore({
        url: "http://127.0.0.1:8079",
        token: "local-tok",
        fetch: localMockFetch,
      }),
    ).not.toThrow();
  });

  it("sends Bearer auth header and exact REST commands for GET, SET, SADD, SMEMBERS, DEL", async () => {
    const clock = 2_000;
    const kv = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    const recorded: Array<{ url: string; auth?: string; command: unknown[] }> = [];

    const mockFetch: UpstashFetchLike = async (url, init) => {
      const command = JSON.parse(init?.body ?? "[]") as unknown[];
      recorded.push({
        url,
        auth: init?.headers?.Authorization,
        command,
      });

      const op = String(command[0]);
      if (op === "GET") {
        const key = String(command[1]);
        return { ok: true, status: 200, json: async () => ({ result: kv.get(key) ?? null }) };
      }
      if (op === "SET") {
        const key = String(command[1]);
        const val = String(command[2]);
        kv.set(key, val);
        return { ok: true, status: 200, json: async () => ({ result: "OK" }) };
      }
      if (op === "SADD") {
        const key = String(command[1]);
        const member = String(command[2]);
        let s = sets.get(key);
        if (!s) {
          s = new Set();
          sets.set(key, s);
        }
        s.add(member);
        return { ok: true, status: 200, json: async () => ({ result: 1 }) };
      }
      if (op === "SMEMBERS") {
        const key = String(command[1]);
        return {
          ok: true,
          status: 200,
          json: async () => ({ result: [...(sets.get(key) ?? [])] }),
        };
      }
      if (op === "DEL") {
        let deleted = 0;
        for (const k of command.slice(1)) {
          const ks = String(k);
          if (kv.delete(ks) || sets.delete(ks)) deleted += 1;
        }
        return { ok: true, status: 200, json: async () => ({ result: deleted }) };
      }
      return { ok: false, status: 400, json: async () => ({ error: "unsupported" }) };
    };

    const store = createUpstashRestStore({
      url: "https://cache.upstash.example/",
      token: "tok-upstash-1",
      keyPrefix: "prod:",
      fetch: mockFetch,
      now: () => clock,
    });

    await store.set("k1", makeEntry({ revenue: 42 }, clock, 15_000, ["t:acme"]), 15_000);
    const loaded = await store.get<{ revenue: number }>("k1");
    expect(loaded?.value).toEqual({ revenue: 42 });

    const removed = await store.deleteByTag?.("t:acme");
    expect(removed).toBe(1);
    expect(await store.get("k1")).toBeNull();

    // Every request must go to the normalized endpoint with the Bearer header.
    expect(recorded.length).toBeGreaterThanOrEqual(5);
    for (const req of recorded) {
      expect(req.url).toBe("https://cache.upstash.example");
      expect(req.auth).toBe("Bearer tok-upstash-1");
    }

    // Verify SET payload format: ["SET", key, serialized, "PX", ttlMs]
    const setReq = recorded.find((r) => r.command[0] === "SET");
    expect(setReq?.command[1]).toBe("prod:k1");
    expect(setReq?.command[3]).toBe("PX");
    expect(setReq?.command[4]).toBe(15_000);

    // Verify SADD payload format
    const saddReq = recorded.find((r) => r.command[0] === "SADD");
    expect(saddReq?.command).toEqual(["SADD", "prod:__tag__:t:acme", "prod:k1"]);
  });

  it("throws safe errors on HTTP failures without exposing the token", async () => {
    const mockFetch: UpstashFetchLike = async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: "unauthorized" }),
    });

    const store = createUpstashRestStore({
      url: "https://cache.upstash.example",
      token: "tok-secret-9",
      fetch: mockFetch,
    });

    await expect(store.get("k1")).rejects.toThrow("HTTP 401");
    await expect(store.get("k1")).rejects.not.toThrow("tok-secret-9");
  });

  it("keeps tag set cardinality bounded to 1 live entry across 100 bypasses on Redis and Upstash REST (plus atomic EVAL CAS)", async () => {
    const clock = 100_000;
    const scope: CacheScopeInput = {
      tenantId: "tenant-card",
      scope: "role:analyst",
      resourceKey: "revenue",
    };

    // Helper simulating Redis Lua EVAL for LUA_CAS_GENERATION and LUA_ADVANCE_GENERATION.
    function simulateLuaEval(
      kv: Map<string, string>,
      script: string,
      key: string,
      argv: string[],
    ): number {
      const raw = kv.get(key);
      let curGen = 0;
      let curTok = "";
      if (raw) {
        const gMatch = raw.match(/"generation":(\d+)/);
        if (gMatch) curGen = Number(gMatch[1]);
        const tMatch = raw.match(/"token":"([^"]*)"/);
        if (tMatch) curTok = tMatch[1] ?? "";
      }
      if (script.includes("expGen")) {
        const expGen = Number(argv[0]);
        const expTok = argv[1] ?? "";
        const nextGen = Number(argv[2]);
        const payload = argv[3] ?? "";
        if (curGen !== expGen || curTok !== expTok || nextGen <= curGen) {
          return 0;
        }
        kv.set(key, payload);
        return 1;
      }
      const minNext = Number(argv[0]);
      const nextGen = Math.max(curGen + 1, minNext);
      const template = argv[1] ?? "";
      kv.set(key, template.replace("__NEXT_GEN__", String(nextGen)));
      return nextGen;
    }

    // --- 1. Redis (ioredis) with srem + eval ---
    const redisKv = new Map<string, string>();
    const redisSets = new Map<string, Set<string>>();
    let redisEvalCalls = 0;
    const redisClient: IoredisClientLike = {
      status: "ready",
      async get(key) {
        return redisKv.get(key) ?? null;
      },
      async set(key: string, value: string, _mode: "PX", _ttlMs: number) {
        redisKv.set(key, value);
        return "OK";
      },
      async del(...keys: string[]) {
        let n = 0;
        for (const k of keys) {
          if (redisKv.delete(k) || redisSets.delete(k)) n += 1;
        }
        return n;
      },
      async sadd(key, member) {
        let s = redisSets.get(key);
        if (!s) {
          s = new Set();
          redisSets.set(key, s);
        }
        s.add(member);
        return 1;
      },
      async srem(key, member) {
        const s = redisSets.get(key);
        if (!s) return 0;
        const removed = s.delete(member) ? 1 : 0;
        return removed;
      },
      async smembers(key) {
        return [...(redisSets.get(key) ?? [])];
      },
      async eval(script: string, _numKeys: number, ...args: string[]) {
        redisEvalCalls += 1;
        return simulateLuaEval(redisKv, script, args[0] ?? "", args.slice(1));
      },
    };

    const redisCache = createDatasetCache<{ seq: number }>({
      store: createRedisStoreAdapter(redisClient, { keyPrefix: "r:", now: () => clock }),
      ttlMs: 60_000,
      now: () => clock,
    });

    await redisCache.getOrFetch(scope, async () => ({ seq: 0 }));
    for (let i = 1; i <= 100; i += 1) {
      await redisCache.getOrFetch(scope, async () => ({ seq: i }), { bypassCache: true });
    }

    expect(redisEvalCalls).toBe(100);
    // Every tag set MUST have exactly 1 live member (NOT 101!).
    expect(redisSets.size).toBe(3);
    for (const members of redisSets.values()) {
      expect(members.size).toBe(1);
    }
    const redisHit = await redisCache.getOrFetch(scope, async () => ({ seq: -1 }));
    expect(redisHit.cache.status).toBe("hit");
    expect(redisHit.dataset.seq).toBe(100);

    // --- 2. Upstash REST with SREM + EVAL ---
    const upstashKv = new Map<string, string>();
    const upstashSets = new Map<string, Set<string>>();
    let upstashEvalCalls = 0;
    const upstashFetch: UpstashFetchLike = async (_url, init) => {
      const cmd = JSON.parse(init?.body ?? "[]") as unknown[];
      const op = String(cmd[0]);
      if (op === "GET") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ result: upstashKv.get(String(cmd[1])) ?? null }),
        };
      }
      if (op === "SET") {
        upstashKv.set(String(cmd[1]), String(cmd[2]));
        return { ok: true, status: 200, json: async () => ({ result: "OK" }) };
      }
      if (op === "SADD") {
        const k = String(cmd[1]);
        let s = upstashSets.get(k);
        if (!s) {
          s = new Set();
          upstashSets.set(k, s);
        }
        s.add(String(cmd[2]));
        return { ok: true, status: 200, json: async () => ({ result: 1 }) };
      }
      if (op === "SREM") {
        const s = upstashSets.get(String(cmd[1]));
        const removed = s?.delete(String(cmd[2])) ? 1 : 0;
        return { ok: true, status: 200, json: async () => ({ result: removed }) };
      }
      if (op === "SMEMBERS") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ result: [...(upstashSets.get(String(cmd[1])) ?? [])] }),
        };
      }
      if (op === "DEL") {
        let deleted = 0;
        for (const k of cmd.slice(1)) {
          const ks = String(k);
          if (upstashKv.delete(ks) || upstashSets.delete(ks)) deleted += 1;
        }
        return { ok: true, status: 200, json: async () => ({ result: deleted }) };
      }
      if (op === "EVAL") {
        upstashEvalCalls += 1;
        const result = simulateLuaEval(
          upstashKv,
          String(cmd[1]),
          String(cmd[3]),
          cmd.slice(4).map(String),
        );
        return { ok: true, status: 200, json: async () => ({ result }) };
      }
      return { ok: false, status: 400, json: async () => ({ error: `unsupported ${op}` }) };
    };

    const upstashCache = createDatasetCache<{ seq: number }>({
      store: createUpstashRestStore({
        url: "https://cache.upstash.example",
        token: "tok-card",
        keyPrefix: "u:",
        fetch: upstashFetch,
        now: () => clock,
      }),
      ttlMs: 60_000,
      now: () => clock,
    });

    await upstashCache.getOrFetch(scope, async () => ({ seq: 0 }));
    for (let i = 1; i <= 100; i += 1) {
      await upstashCache.getOrFetch(scope, async () => ({ seq: i }), { bypassCache: true });
    }

    expect(upstashEvalCalls).toBe(100);
    // Every Upstash tag set MUST have exactly 1 live member (NOT 101!).
    expect(upstashSets.size).toBe(3);
    for (const members of upstashSets.values()) {
      expect(members.size).toBe(1);
    }
    const upstashHit = await upstashCache.getOrFetch(scope, async () => ({ seq: -1 }));
    expect(upstashHit.cache.status).toBe("hit");
    expect(upstashHit.dataset.seq).toBe(100);

    // Invalidating tenant removes the single live key cleanly.
    const removedCount = await upstashCache.invalidateTenant("tenant-card");
    expect(removedCount).toBe(1);
  });

  it("never emits Node unhandledRejection when KV, Redis, or Upstash serialized generation writes reject", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const clock = 10_000;
      const genKey = `${GENERATION_KEY_PREFIX}tenant:fail`;
      const genEntry = makeEntry({ generation: 1 }, clock, 60_000, []);

      // 1. KV failing generation put()
      const failingKvStore = createKvStoreAdapter({
        async get() {
          return null;
        },
        async put() {
          throw new Error("kv write failed");
        },
        async delete() {},
      });
      await expect(failingKvStore.set(genKey, genEntry, 60_000)).rejects.toThrow("kv write failed");
      await expect(
        failingKvStore.compareAndSwapGeneration?.(genKey, 0, genEntry, 60_000, ""),
      ).rejects.toThrow("kv write failed");
      await expect(
        failingKvStore.advanceGeneration?.(genKey, 1, () => genEntry, 60_000),
      ).rejects.toThrow("kv write failed");

      // 2. Upstash failing generation set() (serialized via withGenLock) & EVAL
      const failingUpstashStore = createUpstashRestStore({
        url: "https://cache.upstash.example",
        token: "tok-err",
        fetch: async (_url, init) => {
          const cmd = JSON.parse(init?.body ?? "[]") as unknown[];
          if (cmd[0] === "GET") {
            return { ok: true, status: 200, json: async () => ({ result: null }) };
          }
          return { ok: false, status: 503, json: async () => ({ error: "unavailable" }) };
        },
      });
      await expect(failingUpstashStore.set(genKey, genEntry, 60_000)).rejects.toThrow("HTTP 503");
      await expect(
        failingUpstashStore.compareAndSwapGeneration?.(genKey, 0, genEntry, 60_000, ""),
      ).rejects.toThrow("HTTP 503");

      // 3. Redis failing eval()
      const failingRedisStore = createRedisStoreAdapter({
        status: "ready",
        async get() {
          return null;
        },
        async set() {
          return "OK";
        },
        async del() {
          return 0;
        },
        async eval() {
          throw new Error("redis eval failed");
        },
      });
      await expect(failingRedisStore.set(genKey, genEntry, 60_000)).rejects.toThrow(
        "redis eval failed",
      );
      await expect(
        failingRedisStore.compareAndSwapGeneration?.(genKey, 0, genEntry, 60_000, ""),
      ).rejects.toThrow("redis eval failed");

      // Flush macrotasks so any detached rejected `.finally()` chain would surface.
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
