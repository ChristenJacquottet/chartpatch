import { describe, expect, it } from "vitest";
import { createKvStoreAdapter, type KvNamespaceLike } from "../src/adapters/kv.js";
import { type CacheEvent, createDatasetCache } from "../src/cache.js";
import { CacheValidationError } from "../src/errors.js";
import { buildScopedCacheKey, type CacheScopeInput, scopeTag } from "../src/key.js";
import { createMemoryLruStore } from "../src/memory-lru.js";
import type { CacheEntry, DatasetCacheStore } from "../src/store.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("createDatasetCache", () => {
  it("enforces strict cross-tenant isolation and scoped invalidation", async () => {
    const cache = createDatasetCache<{ tenant: string; resource: string; rev: number }>({
      ttlMs: 60_000,
    });

    const sharedParams = {
      scope: "analytics:read",
      resourceKey: "revenue",
      filters: { quarter: "2026-Q1" },
    };

    const tenantAScope: CacheScopeInput = { tenantId: "tenant-a", ...sharedParams };
    const tenantBScope: CacheScopeInput = { tenantId: "tenant-b", ...sharedParams };
    const tenantAOther: CacheScopeInput = {
      tenantId: "tenant-a",
      scope: "analytics:read",
      resourceKey: "headcount",
      filters: { quarter: "2026-Q1" },
    };

    let fetchCount = 0;
    const rA1 = await cache.getOrFetch(tenantAScope, async () => {
      fetchCount += 1;
      return { tenant: "tenant-a", resource: "revenue", rev: fetchCount };
    });
    const rB1 = await cache.getOrFetch(tenantBScope, async () => {
      fetchCount += 1;
      return { tenant: "tenant-b", resource: "revenue", rev: fetchCount };
    });
    await cache.getOrFetch(tenantAOther, async () => {
      fetchCount += 1;
      return { tenant: "tenant-a", resource: "headcount", rev: fetchCount };
    });

    expect(rA1.dataset.tenant).toBe("tenant-a");
    expect(rB1.dataset.tenant).toBe("tenant-b");
    expect(rA1.cache.keyHash).not.toBe(rB1.cache.keyHash);

    // Invalidating tenant-a's "revenue" resource leaves tenant-a's "headcount" and tenant-b's "revenue" cached.
    expect(await cache.invalidateResource("tenant-a", "revenue")).toBe(1);

    const rBHit = await cache.getOrFetch(tenantBScope, async () => {
      throw new Error("tenant-b should stay cached");
    });
    expect(rBHit.cache.status).toBe("hit");
    expect(rBHit.dataset.tenant).toBe("tenant-b");

    const rAOtherHit = await cache.getOrFetch(tenantAOther, async () => {
      throw new Error("tenant-a headcount should stay cached");
    });
    expect(rAOtherHit.cache.status).toBe("hit");

    // Re-populate tenant-a revenue, then invalidate all of tenant-a.
    await cache.getOrFetch(tenantAScope, async () => ({
      tenant: "tenant-a",
      resource: "revenue",
      rev: 99,
    }));
    expect(await cache.invalidateTenant("tenant-a")).toBe(2);

    // Tenant B is STILL untouched!
    const rBStillCached = await cache.getOrFetch(tenantBScope, async () => {
      throw new Error("invalidateTenant('tenant-a') must never evict tenant-b");
    });
    expect(rBStillCached.cache.status).toBe("hit");
    expect(rBStillCached.dataset.tenant).toBe("tenant-b");

    // Tenant A now misses.
    const rAMiss = await cache.getOrFetch(tenantAScope, async () => ({
      tenant: "tenant-a",
      resource: "revenue",
      rev: 100,
    }));
    expect(rAMiss.cache.status).toBe("miss");
    expect(rAMiss.dataset.rev).toBe(100);
  });

  it("fails fast on missing scope before invoking fetcher", async () => {
    const cache = createDatasetCache();
    let called = false;

    await expect(
      cache.getOrFetch({ tenantId: "  ", scope: "read", resourceKey: "sales" }, async () => {
        called = true;
        return { ok: true };
      }),
    ).rejects.toMatchObject({
      name: "CacheValidationError",
      code: "CACHE_SCOPE_REQUIRED",
      field: "tenantId",
    });

    expect(called).toBe(false);
  });

  it("coalesces 20 concurrent misses into a single upstream fetch (singleflight)", async () => {
    const cache = createDatasetCache<{ total: number }>({ ttlMs: 60_000 });
    const scope: CacheScopeInput = {
      tenantId: "tenant-coalesce",
      scope: "read",
      resourceKey: "kpi-summary",
      filters: { region: "EMEA" },
    };

    const gate = deferred<{ total: number }>();
    let fetcherCount = 0;

    const pending = Array.from({ length: 20 }, () =>
      cache.getOrFetch(scope, () => {
        fetcherCount += 1;
        return gate.promise;
      }),
    );

    // Release the single upstream fetch after all 20 callers are waiting.
    await Promise.resolve();
    gate.resolve({ total: 4_200 });

    const results = await Promise.all(pending);

    expect(fetcherCount).toBe(1);
    const leaders = results.filter((r) => !r.cache.coalesced);
    const followers = results.filter((r) => r.cache.coalesced);
    expect(leaders).toHaveLength(1);
    expect(followers).toHaveLength(19);
    for (const r of results) {
      expect(r.dataset).toEqual({ total: 4_200 });
      expect(r.cache.status).toBe("miss");
    }

    const telemetry = cache.getTelemetry();
    expect(telemetry.misses).toBe(1);
    expect(telemetry.coalesced).toBe(19);
  });

  it("propagates singleflight errors to all waiting callers and never caches errors", async () => {
    const cache = createDatasetCache<{ ok: boolean }>({ ttlMs: 60_000 });
    const scope: CacheScopeInput = {
      tenantId: "tenant-err",
      scope: "read",
      resourceKey: "flaky",
    };

    const gate = deferred<{ ok: boolean }>();
    let calls = 0;

    const batch = Array.from({ length: 5 }, () =>
      cache.getOrFetch(scope, () => {
        calls += 1;
        return gate.promise;
      }),
    );

    await Promise.resolve();
    gate.reject(new Error("upstream 503"));

    const settled = await Promise.allSettled(batch);
    expect(calls).toBe(1);
    expect(settled.every((s) => s.status === "rejected")).toBe(true);

    // Next call must NOT get a cached error — it retries and succeeds.
    const recovered = await cache.getOrFetch(scope, async () => {
      calls += 1;
      return { ok: true };
    });
    expect(calls).toBe(2);
    expect(recovered.dataset).toEqual({ ok: true });
    expect(recovered.cache.status).toBe("miss");
  });

  it("supports stale-while-revalidate with coalesced background refresh and resilient error handling", async () => {
    let clock = 10_000;
    const cache = createDatasetCache<{ version: number }>({
      ttlMs: 1_000,
      staleWhileRevalidateMs: 5_000,
      now: () => clock,
    });

    const scope: CacheScopeInput = {
      tenantId: "tenant-swr",
      scope: "read",
      resourceKey: "live-sales",
    };

    // Initial miss at t=10_000 (expiresAt=11_000, staleUntil=16_000).
    const initial = await cache.getOrFetch(scope, async () => ({ version: 1 }));
    expect(initial.cache.status).toBe("miss");
    expect(initial.dataset.version).toBe(1);

    // Fresh hit at t=10_500.
    clock = 10_500;
    const freshHit = await cache.getOrFetch(scope, async () => ({ version: 999 }));
    expect(freshHit.cache.status).toBe("hit");
    expect(freshHit.cache.ageMs).toBe(500);
    expect(freshHit.dataset.version).toBe(1);

    // Move into stale window (t=12_000). Multiple concurrent stale reads trigger ONLY 1 refresh.
    clock = 12_000;
    const refreshGate = deferred<{ version: number }>();
    let refreshCalls = 0;

    const [stale1, stale2, stale3] = await Promise.all([
      cache.getOrFetch(scope, () => {
        refreshCalls += 1;
        return refreshGate.promise;
      }),
      cache.getOrFetch(scope, () => {
        refreshCalls += 1;
        return refreshGate.promise;
      }),
      cache.getOrFetch(scope, () => {
        refreshCalls += 1;
        return refreshGate.promise;
      }),
    ]);

    expect(refreshCalls).toBe(1);
    for (const s of [stale1, stale2, stale3]) {
      expect(s.cache.status).toBe("stale");
      expect(s.cache.revalidating).toBe(true);
      expect(s.dataset.version).toBe(1);
    }

    // Complete background refresh -> subsequent read gets fresh version 2!
    clock = 12_200;
    refreshGate.resolve({ version: 2 });
    await cache.flushRevalidations();

    const afterRefresh = await cache.getOrFetch(scope, async () => ({ version: 999 }));
    expect(afterRefresh.cache.status).toBe("hit");
    expect(afterRefresh.dataset.version).toBe(2);

    // Move into next stale window (expiresAt=13_200, staleUntil=18_200). Simulate upstream failure!
    clock = 14_000;
    const staleBeforeFail = await cache.getOrFetch(scope, async () => {
      throw new Error("warehouse timeout");
    });
    expect(staleBeforeFail.cache.status).toBe("stale");
    expect(staleBeforeFail.dataset.version).toBe(2);
    await cache.flushRevalidations();

    expect(cache.getTelemetry().revalidationErrors).toBe(1);

    // Stale entry MUST remain intact and surface sanitized error metadata on subsequent stale reads.
    clock = 14_500;
    const retryGate = deferred<{ version: number }>();
    const staleWithErr = await cache.getOrFetch(scope, () => retryGate.promise);
    expect(staleWithErr.cache.status).toBe("stale");
    expect(staleWithErr.dataset.version).toBe(2);
    expect(staleWithErr.cache.staleErrorCode).toBe("UPSTREAM_ERROR");
    expect(staleWithErr.cache.revalidationError).toBe("Upstream fetch failed.");
    expect(staleWithErr.cache.revalidationError).not.toContain("warehouse timeout");

    // Once retry succeeds, fresh data is cached and revalidationError is cleared.
    clock = 14_600;
    retryGate.resolve({ version: 3 });
    await cache.flushRevalidations();

    const recovered = await cache.getOrFetch(scope, async () => ({ version: 999 }));
    expect(recovered.cache.status).toBe("hit");
    expect(recovered.dataset.version).toBe(3);
    expect(recovered.cache.revalidationError).toBeUndefined();
    expect(recovered.cache.staleErrorCode).toBeUndefined();

    // Past staleUntil (14_600 + 6_000 = 20_600) -> hard miss.
    clock = 21_000;
    const hardMiss = await cache.getOrFetch(scope, async () => ({ version: 4 }));
    expect(hardMiss.cache.status).toBe("miss");
    expect(hardMiss.dataset.version).toBe(4);
  });

  it("enforces read-boundary and write-boundary validate() and evicts corrupted entries", async () => {
    let clock = 1_000;
    const events: CacheEvent[] = [];
    const store = createMemoryLruStore({ now: () => clock });
    const cache = createDatasetCache<{ count: number }>({
      store,
      ttlMs: 60_000,
      now: () => clock,
      validate: (v) =>
        typeof v === "object" &&
        v !== null &&
        "count" in v &&
        typeof (v as { count: unknown }).count === "number",
      onTelemetry: (e) => events.push(e),
    });

    const scope: CacheScopeInput = {
      tenantId: "tenant-val",
      scope: "read",
      resourceKey: "metrics",
    };

    // Write boundary rejects invalid upstream value and does not cache it.
    await expect(
      cache.getOrFetch(scope, async () => ({ count: "bad" }) as unknown as { count: number }),
    ).rejects.toMatchObject({
      name: "CacheValidationError",
      code: "CACHE_VALUE_INVALID",
    });
    expect(store.size()).toBe(0);

    // Corrupt an existing entry directly in the backing store.
    const scoped = buildScopedCacheKey(scope);
    const corruptEntry: CacheEntry<unknown> = {
      value: { count: "corrupted" },
      cachedAt: clock,
      expiresAt: clock + 60_000,
      staleUntil: clock + 60_000,
      keyHash: scoped.keyHash,
      tags: scoped.tags,
      tenantId: scoped.tenantId,
      scope: scoped.scope,
      resourceKey: scoped.resourceKey,
      namespace: scoped.namespace,
      tenantGeneration: 0,
      resourceGeneration: 0,
      scopeGeneration: 0,
      keyGeneration: 0,
    };
    store.set(`${scoped.key}:g:0:0:0:0`, corruptEntry, 60_000);

    // Read boundary detects corruption, deletes it, emits corrupt_entry, and re-fetches cleanly.
    const healed = await cache.getOrFetch(scope, async () => ({ count: 42 }));
    expect(healed.cache.status).toBe("miss");
    expect(healed.dataset).toEqual({ count: 42 });
    expect(events.some((e) => e.type === "corrupt_entry")).toBe(true);

    // Next read hits the healed entry.
    const hit = await cache.getOrFetch(scope, async () => ({ count: 0 }));
    expect(hit.cache.status).toBe("hit");
    expect(hit.dataset).toEqual({ count: 42 });
    clock += 1;
  });

  it("supports explicit bypassCache refresh without caching bypass errors", async () => {
    const cache = createDatasetCache<{ rev: number }>({ ttlMs: 60_000 });
    const scope: CacheScopeInput = {
      tenantId: "tenant-bypass",
      scope: "read",
      resourceKey: "dashboard",
    };

    await cache.getOrFetch(scope, async () => ({ rev: 1 }));

    // Failed bypass does not overwrite or cache errors.
    await expect(
      cache.getOrFetch(
        scope,
        async () => {
          throw new Error("refresh failed");
        },
        { bypassCache: true },
      ),
    ).rejects.toThrow("refresh failed");

    // Original cached entry is still valid.
    const stillV1 = await cache.getOrFetch(scope, async () => ({ rev: 99 }));
    expect(stillV1.cache.status).toBe("hit");
    expect(stillV1.dataset.rev).toBe(1);

    // Successful bypass refreshes cache and returns status: "bypass".
    const refreshed = await cache.getOrFetch(scope, async () => ({ rev: 2 }), {
      bypassCache: true,
    });
    expect(refreshed.cache.status).toBe("bypass");
    expect(refreshed.dataset.rev).toBe(2);

    const hitV2 = await cache.getOrFetch(scope, async () => ({ rev: 99 }));
    expect(hitV2.cache.status).toBe("hit");
    expect(hitV2.dataset.rev).toBe(2);
    expect(cache.getTelemetry().bypasses).toBe(2);
  });

  it("supports fallback tag invalidation on stores without deleteByTag (e.g. KV adapter)", async () => {
    const kvBacking = new Map<string, string>();
    const kv: KvNamespaceLike = {
      async get(key) {
        return kvBacking.get(key) ?? null;
      },
      async put(key, value) {
        kvBacking.set(key, value);
      },
      async delete(key) {
        kvBacking.delete(key);
      },
    };

    const cache = createDatasetCache<{ v: string }>({
      store: createKvStoreAdapter(kv),
      ttlMs: 60_000,
    });

    const scopeA: CacheScopeInput = { tenantId: "a", scope: "s1", resourceKey: "r1" };
    const scopeB: CacheScopeInput = { tenantId: "b", scope: "s1", resourceKey: "r1" };

    await cache.getOrFetch(scopeA, async () => ({ v: "A" }));
    await cache.getOrFetch(scopeB, async () => ({ v: "B" }));

    expect(await cache.invalidateTag(scopeTag("a", "s1"))).toBe(1);

    // Tenant A was invalidated via fallback tag index, Tenant B stayed cached.
    const resB = await cache.getOrFetch(scopeB, async () => ({ v: "B2" }));
    expect(resB.cache.status).toBe("hit");
    expect(resB.dataset.v).toBe("B");

    const resA = await cache.getOrFetch(scopeA, async () => ({ v: "A2" }));
    expect(resA.cache.status).toBe("miss");
    expect(resA.dataset.v).toBe("A2");

    await cache.invalidateKey(scopeA);
    const resA3 = await cache.getOrFetch(scopeA, async () => ({ v: "A3" }));
    expect(resA3.cache.status).toBe("miss");
  });

  it("prevents invalidated in-flight fetches from resurrecting data without blocking other tenants", async () => {
    const cache = createDatasetCache<{ v: string }>({ ttlMs: 60_000 });
    const scopeA: CacheScopeInput = { tenantId: "a", scope: "read", resourceKey: "r" };
    const scopeB: CacheScopeInput = { tenantId: "b", scope: "read", resourceKey: "r" };

    const gateA = deferred<{ v: string }>();
    const gateB = deferred<{ v: string }>();

    const pA = cache.getOrFetch(scopeA, () => gateA.promise);
    const pB = cache.getOrFetch(scopeB, () => gateB.promise);
    await Promise.resolve();

    // Invalidate tenant A while both A and B are in flight.
    await cache.invalidateTenant("a");

    gateA.resolve({ v: "stale-a" });
    gateB.resolve({ v: "fresh-b" });
    await Promise.all([pA, pB]);

    // Tenant B MUST have been cached normally!
    const hitB = await cache.getOrFetch(scopeB, async () => ({ v: "unexpected" }));
    expect(hitB.cache.status).toBe("hit");
    expect(hitB.dataset.v).toBe("fresh-b");

    // Tenant A MUST NOT have resurrected its invalidated in-flight value!
    const missA = await cache.getOrFetch(scopeA, async () => ({ v: "new-a" }));
    expect(missA.cache.status).toBe("miss");
    expect(missA.dataset.v).toBe("new-a");
  });

  it("tracks privacy-safe telemetry, hitRate, store evictions, and resetTelemetry()", async () => {
    const events: CacheEvent[] = [];
    const store = createMemoryLruStore({ maxEntries: 1 });
    const cache = createDatasetCache<{ secretRevenue: number }>({
      store,
      ttlMs: 60_000,
      onTelemetry: (e) => events.push(e),
    });

    const s1: CacheScopeInput = {
      tenantId: "t1",
      scope: "read",
      resourceKey: "r1",
      filters: { secretToken: "top-secret-filter-value" },
    };
    const s2: CacheScopeInput = {
      tenantId: "t1",
      scope: "read",
      resourceKey: "r2",
    };

    await cache.getOrFetch(s1, async () => ({ secretRevenue: 999_999 }));
    await cache.getOrFetch(s1, async () => ({ secretRevenue: 0 }));
    // Second distinct key forces an LRU eviction in store (maxEntries: 1).
    await cache.getOrFetch(s2, async () => ({ secretRevenue: 123_456 }));

    const stats = cache.getTelemetry();
    expect(stats.misses).toBe(2);
    expect(stats.hits).toBe(1);
    expect(stats.evictions).toBe(1);
    expect(stats.hitRate).toBeCloseTo(1 / 3);

    // Telemetry events must never leak dataset contents or raw filter secrets.
    const serializedEvents = JSON.stringify(events);
    expect(serializedEvents).not.toContain("top-secret-filter-value");
    expect(serializedEvents).not.toContain("999999");

    cache.resetTelemetry();
    expect(cache.getTelemetry()).toEqual({
      hits: 0,
      misses: 0,
      staleHits: 0,
      bypasses: 0,
      coalesced: 0,
      evictions: 0,
      revalidations: 0,
      revalidationErrors: 0,
      invalidations: 0,
      hitRate: 0,
    });
  });

  it("validates invalid cache configuration cleanly", () => {
    expect(() => createDatasetCache({ ttlMs: -1 })).toThrowError(CacheValidationError);
    expect(() => createDatasetCache({ staleWhileRevalidateMs: Number.NaN })).toThrowError(
      CacheValidationError,
    );
  });

  it("rejects and evicts a Tenant A envelope manually planted under Tenant B's key", async () => {
    const events: CacheEvent[] = [];
    const store = createMemoryLruStore();
    const cache = createDatasetCache<{ tenant: string; secret: string }>({
      store,
      ttlMs: 60_000,
      onTelemetry: (e) => events.push(e),
    });

    const scopeA: CacheScopeInput = {
      tenantId: "tenant-a",
      scope: "analytics:read",
      resourceKey: "revenue",
      subjectId: "user-a",
    };
    const scopeB: CacheScopeInput = {
      tenantId: "tenant-b",
      scope: "analytics:read",
      resourceKey: "revenue",
      subjectId: "user-b",
    };

    await cache.getOrFetch(scopeA, async () => ({ tenant: "tenant-a", secret: "a-only-rows" }));

    const keyA = buildScopedCacheKey(scopeA);
    const keyB = buildScopedCacheKey(scopeB);
    const physKeyA = `${keyA.key}:g:0:0:0:0`;
    const physKeyB = `${keyB.key}:g:0:0:0:0`;
    const envelopeA = store.get(physKeyA);
    expect(envelopeA).not.toBeNull();

    // Plant Tenant A's exact envelope directly under Tenant B's physical storage key.
    store.set(physKeyB, envelopeA!, 60_000);

    // Tenant B MUST NOT receive Tenant A's payload; envelope must be rejected and evicted.
    const resB = await cache.getOrFetch(scopeB, async () => ({
      tenant: "tenant-b",
      secret: "b-fresh-rows",
    }));
    expect(resB.cache.status).toBe("miss");
    expect(resB.dataset).toEqual({ tenant: "tenant-b", secret: "b-fresh-rows" });
    expect(events.some((e) => e.type === "corrupt_entry" && e.keyHash === keyB.keyHash)).toBe(true);

    // Also test a forged envelope whose keyHash matches B but whose tenantId is still A.
    store.set(physKeyB, { ...envelopeA!, keyHash: keyB.keyHash }, 60_000);
    const resB2 = await cache.getOrFetch(scopeB, async () => ({
      tenant: "tenant-b",
      secret: "b-verified-rows",
    }));
    expect(resB2.cache.status).toBe("miss");
    expect(resB2.dataset).toEqual({ tenant: "tenant-b", secret: "b-verified-rows" });
  });

  it("prevents post-invalidation callers from joining revoked in-flight requests or storing stale payloads", async () => {
    const cache = createDatasetCache<{ version: string }>({ ttlMs: 60_000 });
    const scopeA: CacheScopeInput = {
      tenantId: "tenant-race",
      scope: "read",
      resourceKey: "sales",
    };

    const preInvalidationGate = deferred<{ version: string }>();
    let fetchCount = 0;

    // 1. Start a slow fetch BEFORE invalidation.
    const preFlight = cache.getOrFetch(scopeA, () => {
      fetchCount += 1;
      return preInvalidationGate.promise;
    });
    await Promise.resolve();
    expect(fetchCount).toBe(1);

    // 2. Invalidate tenant while preFlight is still in flight.
    await cache.invalidateTenant("tenant-race");

    // 3. A new caller arrives AFTER invalidation — it MUST NOT coalesce onto preFlight!
    const postFlight = await cache.getOrFetch(scopeA, async () => {
      fetchCount += 1;
      return { version: "post-invalidation-fresh" };
    });
    expect(fetchCount).toBe(2);
    expect(postFlight.cache.status).toBe("miss");
    expect(postFlight.cache.coalesced).toBe(false);
    expect(postFlight.dataset.version).toBe("post-invalidation-fresh");

    // 4. Now the slow pre-invalidation fetch finally resolves — it MUST NOT overwrite the store!
    preInvalidationGate.resolve({ version: "stale-pre-invalidation" });
    await preFlight;

    // 5. Subsequent reads MUST hit the fresh post-invalidation entry, never the stale one.
    const verified = await cache.getOrFetch(scopeA, async () => {
      fetchCount += 1;
      return { version: "unexpected-refetch" };
    });
    expect(verified.cache.status).toBe("hit");
    expect(verified.dataset.version).toBe("post-invalidation-fresh");
  });

  it("prevents an in-flight bypassCache fetch started before invalidation from restoring stale data", async () => {
    const cache = createDatasetCache<{ version: string }>({ ttlMs: 60_000 });
    const scope: CacheScopeInput = {
      tenantId: "tenant-bypass-fence",
      scope: "read",
      resourceKey: "ledger",
    };

    await cache.getOrFetch(scope, async () => ({ version: "v1" }));

    // Start a slow bypassCache refresh before invalidation.
    const bypassGate = deferred<{ version: string }>();
    const bypassPromise = cache.getOrFetch(scope, () => bypassGate.promise, {
      bypassCache: true,
    });
    await Promise.resolve();

    // Invalidate tenant while bypass refresh is in flight.
    await cache.invalidateTenant("tenant-bypass-fence");

    // Slow bypass finishes with pre-invalidation data -> MUST NOT write into cache!
    bypassGate.resolve({ version: "stale-bypass-v1" });
    await bypassPromise;

    // Next read MUST miss and load fresh post-invalidation data.
    const fresh = await cache.getOrFetch(scope, async () => ({ version: "v2-fresh" }));
    expect(fresh.cache.status).toBe("miss");
    expect(fresh.dataset.version).toBe("v2-fresh");
  });

  it("never leaks upstream error messages or secrets into telemetry or stale metadata", async () => {
    let clock = 10_000;
    const events: CacheEvent[] = [];
    const cache = createDatasetCache<{ rows: number }>({
      ttlMs: 1_000,
      staleWhileRevalidateMs: 10_000,
      now: () => clock,
      onTelemetry: (e) => events.push(e),
    });

    const scope: CacheScopeInput = {
      tenantId: "tenant-sec",
      scope: "read",
      resourceKey: "finance",
    };

    await cache.getOrFetch(scope, async () => ({ rows: 5 }));

    // Advance into SWR stale window and fail background refresh with secret-laden message.
    clock = 12_000;
    const secretCanary = "db password=hunter2-canary";
    await cache.getOrFetch(scope, async () => {
      throw new Error(`SELECT * failed: ${secretCanary}`);
    });
    await cache.flushRevalidations();

    // Subsequent stale read exposes safe error code/message only.
    clock = 12_500;
    const retryGate = deferred<{ rows: number }>();
    const staleRes = await cache.getOrFetch(scope, () => retryGate.promise);
    expect(staleRes.cache.status).toBe("stale");
    expect(staleRes.cache.staleErrorCode).toBe("UPSTREAM_ERROR");
    expect(staleRes.cache.revalidationError).toBe("Upstream fetch failed.");

    const serializedEvents = JSON.stringify(events);
    const serializedMeta = JSON.stringify(staleRes.cache);
    expect(serializedEvents).not.toContain(secretCanary);
    expect(serializedEvents).not.toContain("hunter2-canary");
    expect(serializedMeta).not.toContain(secretCanary);
    expect(serializedMeta).not.toContain("hunter2-canary");

    const revalErrEvent = events.find((e) => e.type === "revalidation_error");
    expect(revalErrEvent).toMatchObject({
      type: "revalidation_error",
      errorCode: "UPSTREAM_ERROR",
      errorMessage: "Upstream fetch failed.",
    });

    // ChartpatchError-shaped upstream error preserves only its safe allowlisted code.
    const typedErr = Object.assign(new Error(`timeout with ${secretCanary}`), {
      name: "ChartpatchError",
      code: "UPSTREAM_TIMEOUT",
    });
    retryGate.reject(typedErr);
    await cache.flushRevalidations();

    clock = 13_000;
    const retryGate2 = deferred<{ rows: number }>();
    const staleRes2 = await cache.getOrFetch(scope, () => retryGate2.promise);
    expect(staleRes2.cache.staleErrorCode).toBe("UPSTREAM_TIMEOUT");
    expect(staleRes2.cache.revalidationError).toBe("Upstream fetch failed.");
    expect(JSON.stringify(events)).not.toContain("hunter2-canary");
    expect(JSON.stringify(staleRes2.cache)).not.toContain("hunter2-canary");

    retryGate2.resolve({ rows: 6 });
    await cache.flushRevalidations();
  });

  it("cleans up singleflight state cleanly when fetcher throws synchronously", async () => {
    const cache = createDatasetCache<{ ok: boolean }>({ ttlMs: 60_000 });
    const scope: CacheScopeInput = {
      tenantId: "tenant-sync-throw",
      scope: "read",
      resourceKey: "orders",
    };

    let attempts = 0;
    await expect(
      cache.getOrFetch(scope, () => {
        attempts += 1;
        throw new Error("synchronous boom");
      }),
    ).rejects.toThrow("synchronous boom");
    expect(attempts).toBe(1);

    // Very next call MUST NOT receive a stuck rejected promise — it re-invokes fetcher and succeeds!
    const recovered = await cache.getOrFetch(scope, () => {
      attempts += 1;
      return { ok: true };
    });
    expect(attempts).toBe(2);
    expect(recovered.cache.status).toBe("miss");
    expect(recovered.dataset).toEqual({ ok: true });
  });

  it("cleans up SWR background revalidation on sync throw and keeps generation tokens across LRU evictions", async () => {
    let clock = 20_000;
    const store = createMemoryLruStore({ maxEntries: 1, now: () => clock });
    const cache = createDatasetCache<{ v: number }>({
      store,
      ttlMs: 1_000,
      staleWhileRevalidateMs: 10_000,
      now: () => clock,
    });

    const scopeA: CacheScopeInput = { tenantId: "t-lru", scope: "read", resourceKey: "a" };
    const scopeB: CacheScopeInput = { tenantId: "t-lru", scope: "read", resourceKey: "b" };

    await cache.getOrFetch(scopeA, async () => ({ v: 1 }));
    clock = 22_000;

    // Synchronous throw inside SWR background revalidation must not escape or wedge revalidationsInflight.
    let swrCalls = 0;
    const stale1 = await cache.getOrFetch(scopeA, () => {
      swrCalls += 1;
      throw new Error("sync swr boom");
    });
    expect(stale1.cache.status).toBe("stale");
    await cache.flushRevalidations();
    expect(swrCalls).toBe(1);

    // Next stale read retries SWR cleanly and succeeds.
    clock = 22_500;
    const stale2 = await cache.getOrFetch(scopeA, () => {
      swrCalls += 1;
      return { v: 2 };
    });
    expect(stale2.cache.status).toBe("stale");
    expect(stale2.cache.staleErrorCode).toBe("UPSTREAM_ERROR");
    await cache.flushRevalidations();
    expect(swrCalls).toBe(2);

    const hit2 = await cache.getOrFetch(scopeA, async () => ({ v: 999 }));
    expect(hit2.cache.status).toBe("hit");
    expect(hit2.dataset.v).toBe(2);

    // Invalidate tenant and verify generation token survives subsequent LRU eviction pressure (maxEntries: 1).
    await cache.invalidateTenant("t-lru");
    await cache.getOrFetch(scopeB, async () => ({ v: 10 }));
    const aAfter = await cache.getOrFetch(scopeA, async () => ({ v: 3 }));
    expect(aAfter.cache.status).toBe("miss");
    expect(aAfter.dataset.v).toBe(3);
  });

  it("fences superseded flight A after invalidateKey even when replacement B finishes before A settles", async () => {
    const cache = createDatasetCache<{ version: string }>({ ttlMs: 60_000 });
    const scope: CacheScopeInput = {
      tenantId: "tenant-key-fence",
      scope: "read",
      resourceKey: "metrics",
    };

    const gateA = deferred<{ version: string }>();
    let fetchCount = 0;

    // 1. Start slow flight A.
    const flightA = cache.getOrFetch(scope, () => {
      fetchCount += 1;
      return gateA.promise;
    });
    await Promise.resolve();
    expect(fetchCount).toBe(1);

    // 2. Invalidate the exact key while flight A is still running.
    await cache.invalidateKey(scope);

    // 3. Start and finish replacement flight B completely BEFORE A settles.
    const resultB = await cache.getOrFetch(scope, async () => {
      fetchCount += 1;
      return { version: "B-fresh" };
    });
    expect(fetchCount).toBe(2);
    expect(resultB.cache.status).toBe("miss");
    expect(resultB.cache.coalesced).toBe(false);
    expect(resultB.dataset.version).toBe("B-fresh");

    // 4. Now flight A finishes late — it MUST NOT overwrite B in the store!
    gateA.resolve({ version: "A-stale" });
    await flightA;

    // 5. Next read MUST return B (never A!).
    const nextRead = await cache.getOrFetch(scope, async () => {
      fetchCount += 1;
      return { version: "unexpected-C" };
    });
    expect(nextRead.cache.status).toBe("hit");
    expect(nextRead.dataset.version).toBe("B-fresh");
    expect(fetchCount).toBe(2);
  });

  it("fences bypassCache and SWR background refresh across invalidateKey", async () => {
    let clock = 10_000;
    const cache = createDatasetCache<{ version: string }>({
      ttlMs: 1_000,
      staleWhileRevalidateMs: 10_000,
      now: () => clock,
    });
    const scope: CacheScopeInput = {
      tenantId: "tenant-swr-key-fence",
      scope: "read",
      resourceKey: "summary",
    };

    // Populate v1, enter stale window, start slow SWR refresh A.
    await cache.getOrFetch(scope, async () => ({ version: "v1" }));
    clock = 12_000;
    const swrGateA = deferred<{ version: string }>();
    const staleRes = await cache.getOrFetch(scope, () => swrGateA.promise);
    expect(staleRes.cache.status).toBe("stale");

    // Invalidate key and populate replacement B before SWR A finishes.
    await cache.invalidateKey(scope);
    const resultB = await cache.getOrFetch(scope, async () => ({ version: "B-post-invalidate" }));
    expect(resultB.cache.status).toBe("miss");
    expect(resultB.dataset.version).toBe("B-post-invalidate");

    // Late SWR refresh A finishes -> MUST NOT overwrite B!
    swrGateA.resolve({ version: "A-stale-swr" });
    await cache.flushRevalidations();

    const afterSwr = await cache.getOrFetch(scope, async () => ({ version: "unexpected" }));
    expect(afterSwr.cache.status).toBe("hit");
    expect(afterSwr.dataset.version).toBe("B-post-invalidate");

    // Also test bypassCache started before invalidateKey -> replacement B -> bypass settles late.
    const bypassGateA = deferred<{ version: string }>();
    const bypassA = cache.getOrFetch(scope, () => bypassGateA.promise, { bypassCache: true });
    await Promise.resolve();

    await cache.invalidateKey(scope);
    const resultC = await cache.getOrFetch(scope, async () => ({ version: "C-post-invalidate" }));
    expect(resultC.cache.status).toBe("miss");

    bypassGateA.resolve({ version: "A-stale-bypass" });
    await bypassA;

    const afterBypass = await cache.getOrFetch(scope, async () => ({ version: "unexpected" }));
    expect(afterBypass.cache.status).toBe("hit");
    expect(afterBypass.dataset.version).toBe("C-post-invalidate");
  });

  it("enforces strict authRevision checks on cache hits, planted envelopes, and singleflight coalescing", async () => {
    const store = createMemoryLruStore();
    const cache = createDatasetCache<{ version: string }>({ store, ttlMs: 60_000 });

    const rev1Scope: CacheScopeInput = {
      tenantId: "tenant-auth",
      scope: "role:analyst",
      resourceKey: "revenue",
      authRevision: "rev-1",
    };
    const rev2Scope: CacheScopeInput = {
      tenantId: "tenant-auth",
      scope: "role:analyst",
      resourceKey: "revenue",
      authRevision: "rev-2",
    };

    // Singleflight: in-flight rev-1 fetch MUST NOT be joined by rev-2 caller.
    const rev1Gate = deferred<{ version: string }>();
    let fetchCount = 0;
    const flight1 = cache.getOrFetch(rev1Scope, () => {
      fetchCount += 1;
      return rev1Gate.promise;
    });
    const res2 = await cache.getOrFetch(rev2Scope, async () => {
      fetchCount += 1;
      return { version: "rev-2-fresh" };
    });
    expect(fetchCount).toBe(2);
    expect(res2.cache.coalesced).toBe(false);
    expect(res2.dataset.version).toBe("rev-2-fresh");

    rev1Gate.resolve({ version: "rev-1-old" });
    await flight1;

    // Plant a stale rev-1 envelope directly under rev-2's physical storage key -> MUST reject & evict.
    const key1 = buildScopedCacheKey(rev1Scope);
    const key2 = buildScopedCacheKey(rev2Scope);
    const env1 = store.get(`${key1.key}:g:0:0:0:0`);
    expect(env1?.authRevision).toBe("rev-1");
    store.set(`${key2.key}:g:0:0:0:0`, { ...env1!, keyHash: key2.keyHash }, 60_000);

    const verified = await cache.getOrFetch(rev2Scope, async () => ({
      version: "rev-2-healed",
    }));
    expect(verified.cache.status).toBe("miss");
    expect(verified.dataset.version).toBe("rev-2-healed");
  });

  it("prevents a paused store.set from overwriting a post-invalidateKey replacement (generation-specific keys)", async () => {
    const inner = createMemoryLruStore();
    const pausedSetGate = deferred<void>();
    const pausedSetEntered = deferred<void>();
    let pausedFirstDataWrite = false;

    const pausingStore: DatasetCacheStore = {
      get: (key) => inner.get(key),
      async set(key, entry, ttlMs) {
        if (!key.startsWith("__chartpatch_gen__:") && !pausedFirstDataWrite) {
          pausedFirstDataWrite = true;
          pausedSetEntered.resolve();
          await pausedSetGate.promise;
        }
        inner.set(key, entry, ttlMs);
      },
      delete: (key) => inner.delete(key),
      deleteByTag: (tag) => inner.deleteByTag!(tag),
    };

    const cache = createDatasetCache<{ version: string }>({
      store: pausingStore,
      ttlMs: 60_000,
    });
    const scope: CacheScopeInput = {
      tenantId: "tenant-paused-set",
      scope: "read",
      resourceKey: "revenue",
    };

    // 1. Flight A passes writeEntry fence check and pauses INSIDE store.set().
    const flightA = cache.getOrFetch(scope, async () => ({ version: "A-stale-paused-set" }));
    await pausedSetEntered.promise;

    // 2. While A's store.set is suspended, invalidateKey bumps keyGen and replacement B completes.
    await cache.invalidateKey(scope);
    const resB = await cache.getOrFetch(scope, async () => ({ version: "B-fresh-replacement" }));
    expect(resB.cache.status).toBe("miss");
    expect(resB.dataset.version).toBe("B-fresh-replacement");

    // 3. Now release A's paused store.set so it writes AFTER B!
    pausedSetGate.resolve();
    await flightA;

    // 4. Next read MUST still hit B (never overwritten or invalidated by A's late store.set).
    const afterRace = await cache.getOrFetch(scope, async () => ({
      version: "unexpected-refetch",
    }));
    expect(afterRace.cache.status).toBe("hit");
    expect(afterRace.dataset.version).toBe("B-fresh-replacement");
  });

  it("advances keyGen on bypassCache so an older miss (even paused inside store.set) never overwrites a completed bypass", async () => {
    const inner = createMemoryLruStore();
    const pausedSetGate = deferred<void>();
    const pausedSetEntered = deferred<void>();
    let pauseNextDataWrite = true;

    const pausingStore: DatasetCacheStore = {
      get: (key) => inner.get(key),
      async set(key, entry, ttlMs) {
        if (!key.startsWith("__chartpatch_gen__:") && pauseNextDataWrite) {
          pauseNextDataWrite = false;
          pausedSetEntered.resolve();
          await pausedSetGate.promise;
        }
        inner.set(key, entry, ttlMs);
      },
      delete: (key) => inner.delete(key),
      deleteByTag: (tag) => inner.deleteByTag!(tag),
    };

    const cache = createDatasetCache<{ version: string }>({
      store: pausingStore,
      ttlMs: 60_000,
    });
    const scope: CacheScopeInput = {
      tenantId: "tenant-bypass-race",
      scope: "read",
      resourceKey: "orders",
    };

    // Case 1: Older miss A is paused INSIDE store.set while bypassCache B completes.
    const olderMissPausedSet = cache.getOrFetch(scope, async () => ({
      version: "A-older-miss-paused-set",
    }));
    await pausedSetEntered.promise;

    const bypassB = await cache.getOrFetch(scope, async () => ({ version: "B-completed-bypass" }), {
      bypassCache: true,
    });
    expect(bypassB.cache.status).toBe("bypass");
    expect(bypassB.dataset.version).toBe("B-completed-bypass");

    // Release older miss A's paused store.set AFTER bypass B completed.
    pausedSetGate.resolve();
    await olderMissPausedSet;

    const readAfterPausedRace = await cache.getOrFetch(scope, async () => ({
      version: "unexpected-refetch-1",
    }));
    expect(readAfterPausedRace.cache.status).toBe("hit");
    expect(readAfterPausedRace.dataset.version).toBe("B-completed-bypass");

    // Case 2: Older miss C is still in fetcher while bypassCache D completes (without pausing set).
    await cache.invalidateKey(scope);
    const slowFetchGate = deferred<{ version: string }>();
    const slowMissC = cache.getOrFetch(scope, () => slowFetchGate.promise);
    await Promise.resolve();

    const bypassD = await cache.getOrFetch(scope, async () => ({ version: "D-completed-bypass" }), {
      bypassCache: true,
    });
    expect(bypassD.cache.status).toBe("bypass");

    slowFetchGate.resolve({ version: "C-older-miss-fetcher" });
    await slowMissC;

    const readAfterSlowMiss = await cache.getOrFetch(scope, async () => ({
      version: "unexpected-refetch-2",
    }));
    expect(readAfterSlowMiss.cache.status).toBe("hit");
    expect(readAfterSlowMiss.dataset.version).toBe("D-completed-bypass");
  });

  it("stages bypass payload first and uses conditional atomic generation publish so a delayed metadata write can never regress a higher generation", async () => {
    let clock = 50_000;
    const inner = createMemoryLruStore({ now: () => clock });
    const casPaused = deferred<void>();
    const casRelease = deferred<void>();
    let pauseNextCas = true;

    const delayedMetaStore: DatasetCacheStore = {
      get: (key) => inner.get(key),
      set: (key, entry, ttlMs) => inner.set(key, entry, ttlMs),
      delete: (key, tags) => inner.delete(key, tags),
      deleteByTag: (tag) => inner.deleteByTag(tag),
      advanceGeneration: (key, minNext, factory, ttlMs) =>
        inner.advanceGeneration(key, minNext, factory, ttlMs),
      async compareAndSwapGeneration(key, expectedGen, nextEntry, ttlMs, expectedToken) {
        if (pauseNextCas) {
          pauseNextCas = false;
          casPaused.resolve();
          await casRelease.promise;
        }
        return inner.compareAndSwapGeneration(key, expectedGen, nextEntry, ttlMs, expectedToken);
      },
    };

    const cache = createDatasetCache<{ version: string }>({
      store: delayedMetaStore,
      ttlMs: 60_000,
      now: () => clock,
    });
    const scope: CacheScopeInput = {
      tenantId: "tenant-delayed-meta",
      scope: "read",
      resourceKey: "metrics",
    };

    // 1. Seed initial v1 at gen 0.
    await cache.getOrFetch(scope, async () => ({ version: "v1-initial" }));

    // 2. Start bypassCache returning v2: stages payload under unique candidate key, then pauses at CAS.
    const bypassPromise = cache.getOrFetch(scope, async () => ({ version: "v2-stale-bypass" }), {
      bypassCache: true,
    });
    await casPaused.promise;

    // 3. While bypass metadata publish is paused, advance clock & invalidateKey -> publishes a HIGHER gen
    //    and populates fresh replacement v3!
    clock = 55_000;
    await cache.invalidateKey(scope);
    const v3 = await cache.getOrFetch(scope, async () => ({ version: "v3-post-invalidate" }));
    expect(v3.cache.status).toBe("miss");
    expect(v3.dataset.version).toBe("v3-post-invalidate");

    // 4. Release bypass's delayed generation CAS -> MUST fail cleanly (never regress gen 55000 to 50000)
    //    and clean up its orphaned staged v2 entry!
    casRelease.resolve();
    await bypassPromise;

    // 5. Store must contain ONLY the 1 live v3 entry, and next read MUST hit v3!
    expect(inner.size()).toBe(1);
    const after = await cache.getOrFetch(scope, async () => ({ version: "unexpected-refetch" }));
    expect(after.cache.status).toBe("hit");
    expect(after.dataset.version).toBe("v3-post-invalidate");

    // 6. Also verify raw delayed generation set() on a store WITHOUT compareAndSwapGeneration
    //    never regresses a higher generation in MemoryLruStore.
    const rawStore = createMemoryLruStore({ now: () => clock });
    const delayedRawSetPaused = deferred<void>();
    const delayedRawSetRelease = deferred<void>();
    let pausedRawGen = false;

    const rawOnlyWrapper: DatasetCacheStore = {
      get: (key) => rawStore.get(key),
      async set(key, entry, ttlMs) {
        if (key.startsWith("__chartpatch_gen__:") && !pausedRawGen) {
          pausedRawGen = true;
          delayedRawSetPaused.resolve();
          await delayedRawSetRelease.promise;
        }
        rawStore.set(key, entry, ttlMs);
      },
      delete: (key, tags) => rawStore.delete(key, tags),
    };

    const inst1 = createDatasetCache<{ version: string }>({
      store: rawOnlyWrapper,
      ttlMs: 60_000,
      now: () => clock,
    });
    const inst2 = createDatasetCache<{ version: string }>({
      store: rawStore,
      ttlMs: 60_000,
      now: () => clock,
    });

    await inst1.getOrFetch(scope, async () => ({ version: "raw-v1" }));
    const rawBypass = inst1.getOrFetch(scope, async () => ({ version: "raw-v2-stale" }), {
      bypassCache: true,
    });
    await delayedRawSetPaused.promise;

    clock = 60_000;
    await inst2.invalidateKey(scope);
    const rawV3 = await inst2.getOrFetch(scope, async () => ({ version: "raw-v3-fresh" }));
    expect(rawV3.cache.status).toBe("miss");

    delayedRawSetRelease.resolve();
    await rawBypass;

    const rawAfter = await inst2.getOrFetch(scope, async () => ({ version: "unexpected" }));
    expect(rawAfter.cache.status).toBe("hit");
    expect(rawAfter.dataset.version).toBe("raw-v3-fresh");
  });

  it("re-reads and verifies all generation counters AFTER an asynchronous payload GET returns", async () => {
    const inner = createMemoryLruStore();
    const getEntered = deferred<void>();
    const getRelease = deferred<void>();
    let pauseNextPayloadGet = false;

    const delayedGetStore: DatasetCacheStore = {
      async get<T = unknown>(key: string) {
        if (!key.startsWith("__chartpatch_gen__:") && pauseNextPayloadGet) {
          pauseNextPayloadGet = false;
          const snapshot = inner.get<T>(key);
          getEntered.resolve();
          await getRelease.promise;
          return snapshot;
        }
        return inner.get<T>(key);
      },
      set: (key, entry, ttlMs) => inner.set(key, entry, ttlMs),
      delete: (key, tags) => inner.delete(key, tags),
      deleteByTag: (tag) => inner.deleteByTag(tag),
      compareAndSwapGeneration: (key, expGen, nextEntry, ttlMs, expTok) =>
        inner.compareAndSwapGeneration(key, expGen, nextEntry, ttlMs, expTok),
      advanceGeneration: (key, minNext, factory, ttlMs) =>
        inner.advanceGeneration(key, minNext, factory, ttlMs),
    };

    const cache = createDatasetCache<{ version: string }>({
      store: delayedGetStore,
      ttlMs: 60_000,
    });
    const scope: CacheScopeInput = {
      tenantId: "tenant-delayed-get",
      scope: "read",
      resourceKey: "revenue",
    };

    // 1. Seed v1.
    await cache.getOrFetch(scope, async () => ({ version: "v1-revoked" }));

    // 2. Start a normal read that pauses inside async payload GET after snapshot captured v1.
    pauseNextPayloadGet = true;
    const delayedRead = cache.getOrFetch(scope, async () => ({ version: "v2-fresh-after-get" }));
    await getEntered.promise;

    // 3. While payload GET is suspended, invalidateTenant bumps tenant generation!
    await cache.invalidateTenant("tenant-delayed-get");

    // 4. Release delayed payload GET returning old v1 -> cache MUST detect generation change,
    //    discard v1, and fetch fresh v2 (never returning revoked v1)!
    getRelease.resolve();
    const result = await delayedRead;
    expect(result.cache.status).toBe("miss");
    expect(result.dataset.version).toBe("v2-fresh-after-get");
  });

  it("preserves the previous good cached entry if a bypass payload write or generation publish fails", async () => {
    const inner = createMemoryLruStore();
    let failNextDataSet = false;
    let failNextCas = false;

    const flakyStore: DatasetCacheStore = {
      get: (key) => inner.get(key),
      set(key, entry, ttlMs) {
        if (!key.startsWith("__chartpatch_gen__:") && failNextDataSet) {
          failNextDataSet = false;
          throw new Error("simulated transient store write failure");
        }
        inner.set(key, entry, ttlMs);
      },
      delete: (key, tags) => inner.delete(key, tags),
      deleteByTag: (tag) => inner.deleteByTag(tag),
      compareAndSwapGeneration(key, expGen, nextEntry, ttlMs, expTok) {
        if (failNextCas) {
          failNextCas = false;
          throw new Error("simulated transient CAS failure");
        }
        return inner.compareAndSwapGeneration(key, expGen, nextEntry, ttlMs, expTok);
      },
      advanceGeneration: (key, minNext, factory, ttlMs) =>
        inner.advanceGeneration(key, minNext, factory, ttlMs),
    };

    const cache = createDatasetCache<{ version: string }>({
      store: flakyStore,
      ttlMs: 60_000,
    });
    const scope: CacheScopeInput = {
      tenantId: "tenant-failed-bypass",
      scope: "read",
      resourceKey: "pipeline",
    };

    // 1. Seed good v1.
    await cache.getOrFetch(scope, async () => ({ version: "v1-good" }));
    expect(inner.size()).toBe(1);

    // 2. Bypass fails during staged payload write -> v1 MUST remain intact and live!
    failNextDataSet = true;
    await expect(
      cache.getOrFetch(scope, async () => ({ version: "v2-failed-write" }), { bypassCache: true }),
    ).rejects.toThrow("simulated transient store write failure");

    const hitAfterSetFail = await cache.getOrFetch(scope, async () => ({
      version: "unexpected-refetch-1",
    }));
    expect(hitAfterSetFail.cache.status).toBe("hit");
    expect(hitAfterSetFail.dataset.version).toBe("v1-good");
    expect(inner.size()).toBe(1);

    // 3. Bypass stages payload then fails during CAS publish -> orphan cleaned up, v1 STILL intact!
    failNextCas = true;
    await expect(
      cache.getOrFetch(scope, async () => ({ version: "v3-failed-cas" }), { bypassCache: true }),
    ).rejects.toThrow("simulated transient CAS failure");

    const hitAfterCasFail = await cache.getOrFetch(scope, async () => ({
      version: "unexpected-refetch-2",
    }));
    expect(hitAfterCasFail.cache.status).toBe("hit");
    expect(hitAfterCasFail.dataset.version).toBe("v1-good");
    expect(inner.size()).toBe(1);
  });

  it("never emits unhandledRejection when fallback generation serialization encounters a store write failure", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const inner = createMemoryLruStore();
      let failNextGenSet = false;
      const customStoreNoCas: DatasetCacheStore = {
        get: (key) => inner.get(key),
        async set(key, entry, ttlMs) {
          if (key.startsWith("__chartpatch_gen__:") && failNextGenSet) {
            failNextGenSet = false;
            throw new Error("fallback gen write failure");
          }
          inner.set(key, entry, ttlMs);
        },
        delete: (key, tags) => inner.delete(key, tags),
      };

      const cache = createDatasetCache<{ v: number }>({
        store: customStoreNoCas,
        ttlMs: 60_000,
      });
      const scope: CacheScopeInput = {
        tenantId: "tenant-unhandled",
        scope: "read",
        resourceKey: "r",
      };

      await cache.getOrFetch(scope, async () => ({ v: 1 }));
      failNextGenSet = true;
      await expect(cache.invalidateKey(scope)).rejects.toThrow("fallback gen write failure");

      failNextGenSet = true;
      await expect(
        cache.getOrFetch(scope, async () => ({ v: 2 }), { bypassCache: true }),
      ).rejects.toThrow("fallback gen write failure");

      // Subsequent write after failure still runs cleanly on the same lock key.
      const recovered = await cache.getOrFetch(scope, async () => ({ v: 3 }), {
        bypassCache: true,
      });
      expect(recovered.dataset.v).toBe(3);

      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("preserves the previous good entry when an oversized bypass exceeds maxBytes", async () => {
    const store = createMemoryLruStore({ maxEntries: 10, maxBytes: 850 });
    const cache = createDatasetCache<{ payload: string }>({
      store,
      ttlMs: 60_000,
    });
    const scope: CacheScopeInput = {
      tenantId: "tenant-oversized",
      scope: "read",
      resourceKey: "metrics",
    };

    // 1. Seed a normal valid entry that fits well within maxBytes.
    await cache.getOrFetch(scope, async () => ({ payload: "good-small-v1" }));
    expect(store.size()).toBe(1);

    // 2. Run a bypassCache whose payload exceeds maxBytes -> must return fresh payload to caller
    //    WITHOUT evicting good-small-v1 or advancing generation to an empty slot!
    const huge = "x".repeat(2_000);
    const bypassRes = await cache.getOrFetch(scope, async () => ({ payload: huge }), {
      bypassCache: true,
    });
    expect(bypassRes.cache.status).toBe("bypass");
    expect(bypassRes.dataset.payload).toBe(huge);

    // 3. Previous good entry MUST still be live and hit cleanly!
    expect(store.size()).toBe(1);
    const afterOversized = await cache.getOrFetch(scope, async () => ({
      payload: "unexpected-refetch",
    }));
    expect(afterOversized.cache.status).toBe("hit");
    expect(afterOversized.dataset.payload).toBe("good-small-v1");
  });

  it("commits concurrent bypasses atomically under maxEntries: 1 so a valid hit always remains", async () => {
    const store = createMemoryLruStore({ maxEntries: 1 });
    const cache = createDatasetCache<{ version: string }>({
      store,
      ttlMs: 60_000,
    });
    const scope: CacheScopeInput = {
      tenantId: "tenant-max1",
      scope: "read",
      resourceKey: "summary",
    };

    // 1. Seed v0 under maxEntries: 1.
    await cache.getOrFetch(scope, async () => ({ version: "v0" }));
    expect(store.size()).toBe(1);

    // 2. Launch TWO concurrent bypasses from the exact same starting generation (gen 0).
    const gate1 = deferred<{ version: string }>();
    const gate2 = deferred<{ version: string }>();

    const bypass1 = cache.getOrFetch(scope, () => gate1.promise, { bypassCache: true });
    const bypass2 = cache.getOrFetch(scope, () => gate2.promise, { bypassCache: true });
    await Promise.resolve();

    // Resolve both concurrently.
    gate1.resolve({ version: "v1-bypass" });
    gate2.resolve({ version: "v2-bypass" });
    await Promise.all([bypass1, bypass2]);

    // 3. Cache MUST contain 1 live entry and serve a valid HIT (never a miss!).
    expect(store.size()).toBe(1);
    const read = await cache.getOrFetch(scope, async () => ({ version: "unexpected-miss" }));
    expect(read.cache.status).toBe("hit");
    expect(["v1-bypass", "v2-bypass"]).toContain(read.dataset.version);
  });
});
