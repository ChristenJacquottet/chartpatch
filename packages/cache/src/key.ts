import { CacheValidationError } from "./errors.js";
import { sha256Hex } from "./sha256.js";

export interface CacheScopeInput {
  tenantId: string;
  scope: string;
  resourceKey: string;
  filters?: Record<string, unknown> | null;
  subjectId?: string;
  authRevision?: string;
  schemaVersion?: string;
  locale?: string;
  timeZone?: string;
  namespace?: string;
}

export interface ScopedCacheKey {
  key: string;
  keyHash: string;
  canonical: string;
  tags: string[];
  tenantId: string;
  scope: string;
  resourceKey: string;
  subjectId?: string;
  authRevision?: string;
  namespace: string;
}

const DEFAULT_NAMESPACE = "chartpatch";
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
// ASCII control characters 0x00-0x1F and DEL 0x7F (includes \0, \n, \r, \t).
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

function assertRequiredIdentifier(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new CacheValidationError(
      "CACHE_SCOPE_REQUIRED",
      `Required cache scope field "${field}" must be a non-empty string`,
      field,
    );
  }
  if (hasControlChars(value)) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      `Cache scope field "${field}" contains invalid control characters`,
      field,
    );
  }
  return value;
}

function assertOptionalIdentifier(value: unknown, field: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      `Optional cache scope field "${field}" must be a non-empty string when provided`,
      field,
    );
  }
  if (hasControlChars(value)) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      `Cache scope field "${field}" contains invalid control characters`,
      field,
    );
  }
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function canonicalizeInternal(value: unknown, seen: Set<object>): unknown {
  if (value === null) {
    return ["Z"];
  }

  if (typeof value === "boolean") {
    return ["B", value];
  }

  if (typeof value === "string") {
    return ["S", value];
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new CacheValidationError(
        "CACHE_KEY_INVALID",
        "Cache key cannot contain non-finite numbers",
      );
    }
    return ["N", Object.is(value, -0) ? 0 : value];
  }

  if (typeof value === "undefined") {
    return undefined;
  }

  if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      `Cache key cannot contain values of type "${typeof value}"`,
    );
  }

  if (value instanceof Date) {
    const time = value.getTime();
    if (Number.isNaN(time)) {
      throw new CacheValidationError(
        "CACHE_KEY_INVALID",
        "Cache key cannot contain an invalid Date",
      );
    }
    return ["D", value.toISOString()];
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) {
      throw new CacheValidationError(
        "CACHE_KEY_INVALID",
        "Cache key cannot contain circular references",
      );
    }
    seen.add(value);
    try {
      const out: unknown[] = new Array(value.length);
      for (let i = 0; i < value.length; i++) {
        const elem = value[i];
        out[i] = elem === undefined ? ["U"] : canonicalizeInternal(elem, seen);
      }
      return ["A", out];
    } finally {
      seen.delete(value);
    }
  }

  if (!isPlainObject(value)) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "Cache key contains an unsupported or non-plain object",
    );
  }

  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "Cache key objects cannot contain symbol keys",
    );
  }

  if (seen.has(value)) {
    throw new CacheValidationError(
      "CACHE_KEY_INVALID",
      "Cache key cannot contain circular references",
    );
  }

  seen.add(value);
  try {
    const keys = Object.keys(value).sort();
    const entries: Array<[string, unknown]> = [];
    for (const key of keys) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new CacheValidationError(
          "CACHE_KEY_INVALID",
          "Cache key contains a forbidden property name",
        );
      }
      const prop = value[key];
      if (prop === undefined) {
        continue;
      }
      entries.push([key, canonicalizeInternal(prop, seen)]);
    }
    return ["O", entries];
  } finally {
    seen.delete(value);
  }
}

/**
 * Recursively normalizes a JSON-compatible value into deterministic key order.
 * Rejects non-finite numbers, functions, symbols, circular references, invalid Dates,
 * non-plain objects, and prototype-polluting keys.
 */
export function canonicalizeValue(value: unknown): unknown {
  return canonicalizeInternal(value, new Set<object>());
}

/**
 * Produces a deterministic canonical JSON representation of a value.
 */
export function canonicalJson(value: unknown): string {
  const normalized = canonicalizeValue(value);
  if (normalized === undefined) {
    throw new CacheValidationError("CACHE_KEY_INVALID", "Cache key root value cannot be undefined");
  }
  return JSON.stringify(normalized);
}

/**
 * Produces a tenant-scoped invalidation tag.
 */
export function tenantTag(tenantId: string): string {
  const validTenant = assertRequiredIdentifier(tenantId, "tenantId");
  return `t:${encodeSegment(validTenant)}`;
}

/**
 * Produces a tenant-and-resource-scoped invalidation tag.
 */
export function resourceTag(tenantId: string, resourceKey: string): string {
  const validTenant = assertRequiredIdentifier(tenantId, "tenantId");
  const validResource = assertRequiredIdentifier(resourceKey, "resourceKey");
  return `t:${encodeSegment(validTenant)}:r:${encodeSegment(validResource)}`;
}

/**
 * Produces a tenant-and-scope-scoped invalidation tag.
 */
export function scopeTag(tenantId: string, scope: string): string {
  const validTenant = assertRequiredIdentifier(tenantId, "tenantId");
  const validScope = assertRequiredIdentifier(scope, "scope");
  return `t:${encodeSegment(validTenant)}:s:${encodeSegment(validScope)}`;
}

/**
 * Builds a collision-resistant, mandatory-scope-bound cache key and invalidation tag set.
 */
export function buildScopedCacheKey(input: CacheScopeInput): ScopedCacheKey {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new CacheValidationError("CACHE_SCOPE_REQUIRED", "Cache scope input is required");
  }

  const tenantId = assertRequiredIdentifier(input.tenantId, "tenantId");
  const scope = assertRequiredIdentifier(input.scope, "scope");
  const resourceKey = assertRequiredIdentifier(input.resourceKey, "resourceKey");

  const namespace = assertOptionalIdentifier(input.namespace, "namespace");
  const subjectId = assertOptionalIdentifier(input.subjectId, "subjectId");
  const authRevision = assertOptionalIdentifier(input.authRevision, "authRevision");
  const schemaVersion = assertOptionalIdentifier(input.schemaVersion, "schemaVersion");
  const locale = assertOptionalIdentifier(input.locale, "locale");
  const timeZone = assertOptionalIdentifier(input.timeZone, "timeZone");

  let filters: Record<string, unknown> = {};
  if (input.filters !== undefined && input.filters !== null) {
    if (!isPlainObject(input.filters)) {
      throw new CacheValidationError(
        "CACHE_KEY_INVALID",
        "Cache filters must be a plain object",
        "filters",
      );
    }
    filters = input.filters;
  }

  const ns = namespace ?? DEFAULT_NAMESPACE;
  const canonicalInput: Record<string, unknown> = {
    tenantId,
    scope,
    resourceKey,
    filters,
  };
  if (namespace !== undefined) canonicalInput.namespace = namespace;
  if (subjectId !== undefined) canonicalInput.subjectId = subjectId;
  if (authRevision !== undefined) canonicalInput.authRevision = authRevision;
  if (schemaVersion !== undefined) canonicalInput.schemaVersion = schemaVersion;
  if (locale !== undefined) canonicalInput.locale = locale;
  if (timeZone !== undefined) canonicalInput.timeZone = timeZone;

  const canonical = canonicalJson(canonicalInput);
  const keyHash = sha256Hex(canonical);
  const key = `${encodeSegment(ns)}:t:${encodeSegment(tenantId)}:s:${encodeSegment(scope)}:r:${encodeSegment(resourceKey)}:${keyHash}`;
  const tags = [tenantTag(tenantId), resourceTag(tenantId, resourceKey), scopeTag(tenantId, scope)];

  return {
    key,
    keyHash,
    canonical,
    tags,
    tenantId,
    scope,
    resourceKey,
    ...(subjectId !== undefined ? { subjectId } : {}),
    ...(authRevision !== undefined ? { authRevision } : {}),
    namespace: ns,
  };
}
