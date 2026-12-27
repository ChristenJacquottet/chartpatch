import { describe, expect, it } from "vitest";
import { CacheValidationError } from "../src/errors.js";
import {
  buildScopedCacheKey,
  type CacheScopeInput,
  canonicalizeValue,
  canonicalJson,
  resourceTag,
  scopeTag,
  tenantTag,
} from "../src/key.js";

describe("mandatory scope enforcement", () => {
  const validBase: CacheScopeInput = {
    tenantId: "tenant-alpha",
    scope: "bi:read",
    resourceKey: "revenue-by-region",
  };

  it("refuses missing, empty, whitespace-only, or non-string required scope fields", () => {
    const invalidValues: unknown[] = [undefined, null, "", "   ", "\t\n", 123, {}];

    for (const field of ["tenantId", "scope", "resourceKey"] as const) {
      for (const bad of invalidValues) {
        const input = { ...validBase, [field]: bad } as unknown as CacheScopeInput;
        try {
          buildScopedCacheKey(input);
          expect.unreachable(`Expected ${field}=${String(bad)} to throw`);
        } catch (err) {
          expect(err).toBeInstanceOf(CacheValidationError);
          const validationErr = err as CacheValidationError;
          expect(validationErr.code).toBe("CACHE_SCOPE_REQUIRED");
          expect(validationErr.field).toBe(field);
        }
      }
    }
  });

  it("refuses control characters and delimiter injection characters in identifiers", () => {
    const injected = ["tenant\nother", "tenant\rother", "tenant\0other", "tenant\tother"];
    for (const bad of injected) {
      expect(() => buildScopedCacheKey({ ...validBase, tenantId: bad })).toThrowError(
        CacheValidationError,
      );
      expect(() => buildScopedCacheKey({ ...validBase, scope: bad })).toThrowError(
        CacheValidationError,
      );
      expect(() => buildScopedCacheKey({ ...validBase, resourceKey: bad })).toThrowError(
        CacheValidationError,
      );
      expect(() => buildScopedCacheKey({ ...validBase, subjectId: bad })).toThrowError(
        CacheValidationError,
      );
      expect(() => buildScopedCacheKey({ ...validBase, authRevision: bad })).toThrowError(
        CacheValidationError,
      );
    }
    expect(() => buildScopedCacheKey({ ...validBase, authRevision: "   " })).toThrowError(
      CacheValidationError,
    );
  });

  it("prevents delimiter collisions between tenantId, scope, resourceKey, and tags", () => {
    const k1 = buildScopedCacheKey({
      tenantId: "a:b",
      scope: "c",
      resourceKey: "d",
    });
    const k2 = buildScopedCacheKey({
      tenantId: "a",
      scope: "b:c",
      resourceKey: "d",
    });
    const k3 = buildScopedCacheKey({
      tenantId: "a%3Ab",
      scope: "c",
      resourceKey: "d",
    });

    expect(k1.key).not.toBe(k2.key);
    expect(k1.keyHash).not.toBe(k2.keyHash);
    expect(k1.key).not.toBe(k3.key);
    expect(k1.keyHash).not.toBe(k3.keyHash);
    expect(k1.key).toContain(":t:a%3Ab:s:c:r:d:");
    expect(k2.key).toContain(":t:a:s:b%3Ac:r:d:");

    // Tag helpers must also never collide across delimiter boundaries.
    expect(tenantTag("a:r:b")).not.toBe(resourceTag("a", "b"));
    expect(tenantTag("a:s:b")).not.toBe(scopeTag("a", "b"));
    expect(resourceTag("a:b", "c")).not.toBe(resourceTag("a", "b:c"));
  });

  it("produces tenant, resource, and scope tags automatically", () => {
    const scoped = buildScopedCacheKey(validBase);
    expect(scoped.tags).toEqual([
      tenantTag("tenant-alpha"),
      resourceTag("tenant-alpha", "revenue-by-region"),
      scopeTag("tenant-alpha", "bi:read"),
    ]);
  });

  it("isolates optional scope dimensions (subjectId, authRevision, schemaVersion, locale, timeZone, namespace)", () => {
    const base = buildScopedCacheKey(validBase);
    const withSubject = buildScopedCacheKey({ ...validBase, subjectId: "user-1" });
    const withAuthRev1 = buildScopedCacheKey({ ...validBase, authRevision: "rev-1" });
    const withAuthRev2 = buildScopedCacheKey({ ...validBase, authRevision: "rev-2" });
    const withSchema = buildScopedCacheKey({ ...validBase, schemaVersion: "v2" });
    const withLocale = buildScopedCacheKey({ ...validBase, locale: "fr-FR" });
    const withTz = buildScopedCacheKey({ ...validBase, timeZone: "Europe/Zurich" });
    const withNs = buildScopedCacheKey({ ...validBase, namespace: "custom-ns" });

    const hashes = new Set([
      base.keyHash,
      withSubject.keyHash,
      withAuthRev1.keyHash,
      withAuthRev2.keyHash,
      withSchema.keyHash,
      withLocale.keyHash,
      withTz.keyHash,
      withNs.keyHash,
    ]);
    expect(hashes.size).toBe(8);
    expect(withAuthRev1.authRevision).toBe("rev-1");
    expect(withAuthRev2.authRevision).toBe("rev-2");
    expect(withNs.key.startsWith("custom-ns:t:")).toBe(true);
  });
});

describe("canonical filter hashing and value normalization", () => {
  const baseScope: CacheScopeInput = {
    tenantId: "tenant-1",
    scope: "read",
    resourceKey: "sales",
  };

  it("produces identical hashes regardless of nested object key order", () => {
    const a = buildScopedCacheKey({
      ...baseScope,
      filters: { a: 1, b: { y: 2, x: 3 } },
    });
    const b = buildScopedCacheKey({
      ...baseScope,
      filters: { b: { x: 3, y: 2 }, a: 1 },
    });

    expect(a.canonical).toBe(b.canonical);
    expect(a.keyHash).toBe(b.keyHash);
    expect(a.key).toBe(b.key);
  });

  it("ignores undefined object keys and normalizes omitted/null filters to {}", () => {
    const kOmitted = buildScopedCacheKey(baseScope);
    const kNull = buildScopedCacheKey({ ...baseScope, filters: null });
    const kEmpty = buildScopedCacheKey({ ...baseScope, filters: {} });
    const kUndefinedKeys = buildScopedCacheKey({
      ...baseScope,
      filters: { region: undefined, nested: { a: undefined } },
    });
    const kNestedEmpty = buildScopedCacheKey({
      ...baseScope,
      filters: { nested: {} },
    });

    expect(kOmitted.keyHash).toBe(kNull.keyHash);
    expect(kOmitted.keyHash).toBe(kEmpty.keyHash);
    expect(kUndefinedKeys.keyHash).toBe(kNestedEmpty.keyHash);

    const k1 = buildScopedCacheKey({
      ...baseScope,
      filters: { a: 1, omitted: undefined },
    });
    const k2 = buildScopedCacheKey({
      ...baseScope,
      filters: { a: 1 },
    });
    expect(k1.keyHash).toBe(k2.keyHash);
  });

  it("distinguishes null, empty string, 0, false, '0', empty object, and array order", () => {
    const variants = [
      { a: null },
      { a: "" },
      { a: 0 },
      { a: false },
      { a: "0" },
      {},
      { a: [1, null] },
      { a: [1, ""] },
      { a: [1, 2] },
      { a: [2, 1] },
    ];

    const hashes = variants.map(
      (filters) => buildScopedCacheKey({ ...baseScope, filters }).keyHash,
    );
    expect(new Set(hashes).size).toBe(variants.length);
  });

  it("canonicalizes Date objects disjointly from strings and plain objects, and rejects invalid Dates", () => {
    const iso = "2026-06-15T12:00:00.000Z";
    const asDate = buildScopedCacheKey({
      ...baseScope,
      filters: { since: new Date(iso) },
    });
    const asString = buildScopedCacheKey({
      ...baseScope,
      filters: { since: iso },
    });
    const asLookalikeObject = buildScopedCacheKey({
      ...baseScope,
      filters: { since: { __type: "Date", iso } },
    });
    const asLookalikeTuple = buildScopedCacheKey({
      ...baseScope,
      filters: { since: ["D", iso] },
    });

    expect(canonicalizeValue(new Date(iso))).toEqual(["D", iso]);
    expect(canonicalJson(new Date("2026-01-01T00:00:00.000Z"))).not.toBe(
      canonicalJson({ __type: "Date", iso: "2026-01-01T00:00:00.000Z" }),
    );
    expect(asDate.canonical).not.toBe(asLookalikeObject.canonical);
    expect(asDate.keyHash).not.toBe(asLookalikeObject.keyHash);
    expect(asDate.canonical).not.toBe(asLookalikeTuple.canonical);
    expect(asDate.keyHash).not.toBe(asLookalikeTuple.keyHash);
    expect(asDate.keyHash).not.toBe(asString.keyHash);

    expect(() =>
      buildScopedCacheKey({
        ...baseScope,
        filters: { since: new Date("not-a-date") },
      }),
    ).toThrowError(CacheValidationError);
  });

  it("allows shared non-circular DAG references while rejecting circular structures", () => {
    const shared = { b: 2, a: 1 };
    expect(canonicalJson({ first: shared, second: shared })).toBe(
      '["O",[["first",["O",[["a",["N",1]],["b",["N",2]]]]],["second",["O",[["a",["N",1]],["b",["N",2]]]]]]]',
    );

    const cyclicObj: Record<string, unknown> = { name: "loop" };
    cyclicObj.self = cyclicObj;
    expect(() => canonicalJson(cyclicObj)).toThrowError(CacheValidationError);

    const cyclicArr: unknown[] = [];
    cyclicArr.push(cyclicArr);
    expect(() => canonicalJson(cyclicArr)).toThrowError(CacheValidationError);
  });

  it("rejects NaN, Infinity, -Infinity, functions, symbols, and prototype-polluting keys", () => {
    const badInputs: Record<string, unknown>[] = [
      { n: Number.NaN },
      { n: Number.POSITIVE_INFINITY },
      { n: Number.NEGATIVE_INFINITY },
      { fn: () => 1 },
      { sym: Symbol("secret") },
      { constructor: "evil" },
      { prototype: "evil" },
      JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>,
      { ["__proto__"]: { polluted: true } },
    ];

    for (const filters of badInputs) {
      try {
        buildScopedCacheKey({ ...baseScope, filters });
        expect.unreachable("Expected invalid filter payload to throw");
      } catch (err) {
        expect(err).toBeInstanceOf(CacheValidationError);
        expect((err as CacheValidationError).code).toBe("CACHE_KEY_INVALID");
        // Safe error message must not leak secret filter values.
        expect((err as CacheValidationError).message).not.toContain("evil");
        expect((err as CacheValidationError).message).not.toContain("secret");
      }
    }
  });
});
