export type CacheErrorCode = "CACHE_SCOPE_REQUIRED" | "CACHE_KEY_INVALID" | "CACHE_VALUE_INVALID";

export const SAFE_UPSTREAM_ERROR_CODE = "UPSTREAM_ERROR" as const;
export const SAFE_UPSTREAM_ERROR_MESSAGE = "Upstream fetch failed." as const;

const SAFE_CHARTPATCH_ERROR_CODES = new Set<string>([
  "CONFIG_MISSING",
  "AUTH_REQUIRED",
  "ACCESS_DENIED",
  "CAPABILITY_UNAVAILABLE",
  "RESOURCE_NOT_FOUND",
  "UPSTREAM_RATE_LIMITED",
  "UPSTREAM_TIMEOUT",
  "UPSTREAM_SCHEMA_UNSUPPORTED",
  "RESULT_TOO_LARGE",
  "DATA_INVALID",
  "MAPPING_REQUIRED",
  "CHART_INVALID",
  "STREAM_INTERRUPTED",
  "CANCELLED",
  "INTERNAL_ERROR",
]);

/**
 * Validation error thrown at cache key, configuration, or payload boundaries.
 * Messages are intentionally generic and never echo filter values, tokens, or upstream data.
 */
export class CacheValidationError extends Error {
  readonly code: CacheErrorCode;
  readonly field?: string;

  constructor(code: CacheErrorCode, message: string, field?: string) {
    super(message);
    this.name = "CacheValidationError";
    this.code = code;
    if (field !== undefined) {
      this.field = field;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isCacheValidationError(value: unknown): value is CacheValidationError {
  return value instanceof CacheValidationError;
}

/**
 * Maps an arbitrary thrown error to a fixed, privacy-safe error code and message for
 * telemetry events and stale-on-error metadata. Never echoes raw upstream error messages,
 * credentials, SQL snippets, or dataset rows.
 */
export function toSafeCacheError(err: unknown): {
  errorCode: string;
  safeMessage: string;
} {
  if (err instanceof CacheValidationError) {
    return {
      errorCode: err.code,
      safeMessage:
        err.code === "CACHE_VALUE_INVALID"
          ? "Revalidated cache value failed validation."
          : "Cache validation failed.",
    };
  }
  if (
    err instanceof Error &&
    err.name === "ChartpatchError" &&
    "code" in err &&
    typeof (err as { code?: unknown }).code === "string" &&
    SAFE_CHARTPATCH_ERROR_CODES.has((err as { code: string }).code)
  ) {
    return {
      errorCode: (err as { code: string }).code,
      safeMessage: SAFE_UPSTREAM_ERROR_MESSAGE,
    };
  }
  return {
    errorCode: SAFE_UPSTREAM_ERROR_CODE,
    safeMessage: SAFE_UPSTREAM_ERROR_MESSAGE,
  };
}
