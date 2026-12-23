import type { AuthContext, GetToken, ThoughtSpotToken } from "../../types.js";
import { ThoughtSpotError } from "../errors.js";

export interface TokenCacheOptions {
  getToken: GetToken;
  now?: () => number;
  /** Treat a token as expired this many ms early. Default 30 000. */
  expirySkewMs?: number;
  /** Bound on cached identities. Default 1000; the oldest entry is evicted first. */
  maxEntries?: number;
}

/**
 * Token cache keyed by tenant, subject, and authorization scope (SPEC.md §13.5). A token is
 * never shared across identities. Concurrent requests for one identity share one mint.
 */
export class TokenCache {
  readonly #getToken: GetToken;
  readonly #now: () => number;
  readonly #skew: number;
  readonly #max: number;
  readonly #entries = new Map<string, ThoughtSpotToken>();
  readonly #inFlight = new Map<string, Promise<ThoughtSpotToken>>();

  constructor(options: TokenCacheOptions) {
    this.#getToken = options.getToken;
    this.#now = options.now ?? Date.now;
    this.#skew = options.expirySkewMs ?? 30_000;
    this.#max = options.maxEntries ?? 1000;
  }

  /** Return a valid token for exactly this identity, minting one when needed. */
  async get(context: AuthContext): Promise<string> {
    const key = cacheKey(context);
    const cached = this.#entries.get(key);
    if (cached && cached.expiresAt - this.#skew > this.#now()) return cached.token;
    return (await this.#mint(key, context)).token;
  }

  /** Drop the cached token for this identity if it is still `token`. */
  invalidate(context: AuthContext, token: string): void {
    const key = cacheKey(context);
    if (this.#entries.get(key)?.token === token) this.#entries.delete(key);
  }

  get size(): number {
    return this.#entries.size;
  }

  #mint(key: string, context: AuthContext): Promise<ThoughtSpotToken> {
    const pending = this.#inFlight.get(key);
    if (pending) return pending;
    const promise = this.#fetchToken(context)
      .then((token) => {
        this.#entries.delete(key);
        this.#entries.set(key, token);
        while (this.#entries.size > this.#max) {
          const oldest = this.#entries.keys().next().value;
          if (oldest === undefined) break;
          this.#entries.delete(oldest);
        }
        return token;
      })
      .finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, promise);
    return promise;
  }

  async #fetchToken(context: AuthContext): Promise<ThoughtSpotToken> {
    let result: unknown;
    try {
      // Pass a copy so a provider cannot mutate the identity used for the cache key.
      result = await this.#getToken({ ...context });
    } catch {
      // The provider's error may carry secrets; it is deliberately not attached as `cause`.
      throw new ThoughtSpotError(
        "AUTH_REQUIRED",
        { endpoint: "auth", reason: "token-provider-failed" },
        { message: "Could not obtain credentials for the data source.", retryable: true },
      );
    }
    const token = (result as Partial<ThoughtSpotToken> | null)?.token;
    const expiresAt = (result as Partial<ThoughtSpotToken> | null)?.expiresAt;
    if (typeof token !== "string" || token.length === 0 || /[\r\n]/.test(token)) {
      throw new ThoughtSpotError(
        "AUTH_REQUIRED",
        { endpoint: "auth", reason: "token-invalid" },
        { message: "The token provider returned an invalid token." },
      );
    }
    if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) {
      throw new ThoughtSpotError(
        "AUTH_REQUIRED",
        { endpoint: "auth", reason: "token-invalid" },
        { message: "The token provider returned no expiry." },
      );
    }
    return { token, expiresAt };
  }
}

export function cacheKey(context: AuthContext): string {
  return JSON.stringify([context.tenantKey, context.subjectId, context.authorizationScopeKey]);
}

/** Reject an incomplete identity before any upstream call. */
export function assertAuthContext(context: AuthContext): void {
  const ok =
    typeof context === "object" &&
    context !== null &&
    [context.subjectId, context.tenantKey, context.authorizationScopeKey].every(
      (v) => typeof v === "string" && v.length > 0 && v.length <= 512,
    );
  if (!ok) {
    throw new ThoughtSpotError(
      "AUTH_REQUIRED",
      { endpoint: "auth", reason: "auth-context-invalid" },
      { message: "An authenticated server-side identity is required." },
    );
  }
}
