import { describe, expect, it } from "vitest";
import { createMemoryLruStore, type MemoryLruEvictionReason } from "../src/memory-lru.js";
import type { CacheEntry } from "../src/store.js";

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
    keyHash: "a".repeat(64),
    tags,
  };
}

describe("createMemoryLruStore", () => {
  it("evicts least-recently-used entries and promotes entries on get()", () => {
    let clock = 1_000;
    const evicted: Array<{ key: string; reason: MemoryLruEvictionReason }> = [];
    const store = createMemoryLruStore({
      maxEntries: 2,
      now: () => clock,
      onEvict: (key, reason) => evicted.push({ key, reason }),
    });

    store.set("k1", makeEntry("v1", clock, 10_000), 10_000);
    store.set("k2", makeEntry("v2", clock, 10_000), 10_000);

    // Reading k1 promotes it ahead of k2.
    expect(store.get("k1")?.value).toBe("v1");

    // Inserting k3 should evict k2 (the least recently used), not k1.
    store.set("k3", makeEntry("v3", clock, 10_000), 10_000);

    expect(store.get("k1")?.value).toBe("v1");
    expect(store.get("k2")).toBeNull();
    expect(store.get("k3")?.value).toBe("v3");
    expect(evicted).toEqual([{ key: "k2", reason: "lru" }]);
    expect(store.stats().entries).toBe(2);
    expect(store.stats().evictions).toBe(1);
    clock += 1;
  });

  it("enforces maxBytes budget and protects cache from oversized single entries", () => {
    const clock = 1_000;
    const evicted: Array<{ key: string; reason: MemoryLruEvictionReason }> = [];
    const store = createMemoryLruStore({
      maxEntries: 50,
      maxBytes: 420,
      now: () => clock,
      onEvict: (key, reason) => evicted.push({ key, reason }),
    });

    store.set("k1", makeEntry("a".repeat(40), clock, 10_000), 10_000);
    store.set("k2", makeEntry("b".repeat(40), clock, 10_000), 10_000);
    expect(store.size()).toBe(2);
    expect(store.stats().bytes).toBeLessThanOrEqual(420);

    // Oversized entry (> maxBytes) must be skipped without wiping k1 or k2 (even when targeting k1 itself).
    store.set("huge", makeEntry("z".repeat(1_000), clock, 10_000), 10_000);
    store.set("k1", makeEntry("z".repeat(1_000), clock, 10_000), 10_000);
    expect(store.get("huge")).toBeNull();
    expect(store.get("k1")?.value).toBe("a".repeat(40));
    expect(store.get("k2")?.value).toBe("b".repeat(40));
    expect(evicted).toContainEqual({ key: "huge", reason: "size" });
    expect(evicted).toContainEqual({ key: "k1", reason: "size" });

    // Adding a third normal entry exceeding maxBytes evicts the oldest entry (k1).
    store.set("k3", makeEntry("c".repeat(40), clock, 10_000), 10_000);
    expect(store.get("k1")).toBeNull();
    expect(store.get("k2")?.value).toBe("b".repeat(40));
    expect(store.get("k3")?.value).toBe("c".repeat(40));
    expect(store.stats().bytes).toBeLessThanOrEqual(420);
  });

  it("expires entries based on injectable clock and respects ttlMs and staleUntil", () => {
    let clock = 5_000;
    const evicted: Array<{ key: string; reason: MemoryLruEvictionReason }> = [];
    const store = createMemoryLruStore({
      now: () => clock,
      onEvict: (key, reason) => evicted.push({ key, reason }),
    });

    store.set("short-ttl", makeEntry("v1", clock, 10_000), 1_000);
    store.set("short-stale", makeEntry("v2", clock, 500), 10_000);

    clock = 5_500;
    expect(store.get("short-stale")?.value).toBe("v2");
    expect(store.get("short-ttl")?.value).toBe("v1");

    clock = 5_501;
    expect(store.get("short-stale")).toBeNull();
    expect(store.get("short-ttl")?.value).toBe("v1");

    clock = 6_001;
    expect(store.get("short-ttl")).toBeNull();
    expect(store.size()).toBe(0);
    expect(store.stats().bytes).toBe(0);
    expect(evicted).toEqual([
      { key: "short-stale", reason: "expired" },
      { key: "short-ttl", reason: "expired" },
    ]);
  });

  it("supports O(k) deleteByTag and keeps bytes and tag indices accurate", () => {
    const clock = 1_000;
    const evicted: Array<{ key: string; reason: MemoryLruEvictionReason }> = [];
    const store = createMemoryLruStore({
      now: () => clock,
      onEvict: (key, reason) => evicted.push({ key, reason }),
    });

    store.set("a1", makeEntry("a1", clock, 10_000, ["t:a", "t:a:r:rev"]), 10_000);
    store.set("a2", makeEntry("a2", clock, 10_000, ["t:a", "t:a:r:users"]), 10_000);
    store.set("b1", makeEntry("b1", clock, 10_000, ["t:b", "t:b:r:rev"]), 10_000);

    const bytesBefore = store.stats().bytes;
    expect(store.deleteByTag("t:a")).toBe(2);
    expect(store.deleteByTag("t:a")).toBe(0);
    expect(store.get("a1")).toBeNull();
    expect(store.get("a2")).toBeNull();
    expect(store.get("b1")?.value).toBe("b1");
    expect(store.size()).toBe(1);
    expect(store.stats().bytes).toBeGreaterThan(0);
    expect(store.stats().bytes).toBeLessThan(bytesBefore);
    expect(evicted).toEqual([
      { key: "a1", reason: "tag" },
      { key: "a2", reason: "tag" },
    ]);

    store.clear();
    expect(store.size()).toBe(0);
    expect(store.stats().bytes).toBe(0);
  });
});
