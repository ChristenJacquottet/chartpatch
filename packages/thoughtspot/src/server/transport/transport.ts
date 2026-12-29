import type { AuthContext, EndpointCategory, GetToken } from "../../types.js";
import { SessionBusyError, ThoughtSpotError } from "../errors.js";
import { classifyErrorBody, type KnownUpstreamCode } from "../upstream-schemas/errors.js";
import { buildPath, CONVERSATION_ID_PATTERN, ROUTES, type RouteName } from "./routes.js";
import { assertAuthContext, TokenCache } from "./token-cache.js";

export const PACKAGE_VERSION = "0.1.0-preview.3";
export const DEFAULT_USER_AGENT = `chartpatch/${PACKAGE_VERSION} (+https://github.com/christenjacquottet/chartpatch)`;
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
/** SPEC.md §15.3: at most two retries for read-only operations. */
export const MAX_RETRIES = 2;
const ERROR_BODY_MAX_BYTES = 16 * 1024;
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

export interface TransportOptions {
  /** Trusted server configuration: an `https://` origin. */
  host: string;
  getToken: GetToken;
  fetch?: typeof fetch;
  requestTimeoutMs?: number;
  maxResponseBytes?: number;
  userAgent?: string;
  /** Retries for read-only routes, capped at 2. */
  maxRetries?: number;
  /** Backoff when no Retry-After is sent: base × 2^attempt. Default 500 ms. */
  baseBackoffMs?: number;
  /** Upper bound of the random jitter added to each delay. Default 250 ms. */
  maxJitterMs?: number;
  /** Test seams. */
  now?: () => number;
  random?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  tokenCache?: TokenCache;
}

export interface CallInit {
  route: RouteName;
  conversationId?: string;
  /** JSON request body. */
  body?: unknown;
  signal?: AbortSignal;
  /** Override the per-response byte limit (never above the configured limit). */
  maxBytes?: number;
}

export interface BufferedResponse {
  status: number;
  contentType: string;
  bytes: Uint8Array;
}

export interface StreamResponse {
  status: number;
  contentType: string;
  body: ReadableStream<Uint8Array> | null;
  /** Aborted when the caller's signal aborts or `abort()` is called. */
  signal: AbortSignal;
  abort(): void;
  /** Detach from the caller's signal. Call once the stream is finished. */
  release(): void;
}

export interface Transport {
  readonly maxResponseBytes: number;
  readonly tokenCache: TokenCache;
  request(context: AuthContext, init: CallInit): Promise<BufferedResponse>;
  requestJson(context: AuthContext, init: CallInit): Promise<{ status: number; json: unknown }>;
  openStream(context: AuthContext, init: CallInit): Promise<StreamResponse>;
}

/**
 * Server-to-server transport (SPEC.md §13, §15.3, §17.1). Requests go only to the configured
 * host, through fixed route templates; redirects are refused; a 401 re-mints the token once
 * under the same identity (read-only routes); 429 and transient 5xx retry at most twice,
 * only for read-only routes; errors are ThoughtSpotErrors with safe messages.
 */
export function createTransport(options: TransportOptions): Transport {
  const origin = parseHost(options.host);
  const fetchImpl = options.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new ThoughtSpotError(
      "CONFIG_MISSING",
      { endpoint: "system", reason: "fetch-missing" },
      { message: "No fetch implementation is available." },
    );
  }
  const timeoutMs = positive(options.requestTimeoutMs, DEFAULT_REQUEST_TIMEOUT_MS);
  const maxResponseBytes = positive(options.maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES);
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const maxRetries = Math.min(Math.max(0, options.maxRetries ?? MAX_RETRIES), MAX_RETRIES);
  const baseBackoffMs = options.baseBackoffMs ?? 500;
  const maxJitterMs = options.maxJitterMs ?? 250;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? abortableSleep;
  const tokenCache = options.tokenCache ?? new TokenCache({ getToken: options.getToken, now });

  async function execute<T>(
    context: AuthContext,
    init: CallInit,
    onOk: (response: Response, attempt: Attempt) => Promise<T>,
  ): Promise<T> {
    assertAuthContext(context);
    const route = ROUTES[init.route];
    const category = route.category;
    if (
      route.path.includes("{conversationId}") &&
      !CONVERSATION_ID_PATTERN.test(init.conversationId ?? "")
    ) {
      throw new ThoughtSpotError("RESOURCE_NOT_FOUND", { endpoint: category, reason: "bad-id" });
    }
    const url = `${origin}${buildPath(route, { conversationId: init.conversationId })}`;
    const deadline = now() + timeoutMs;
    let refreshed = false;
    let retries = 0;

    for (;;) {
      throwIfCancelled(init.signal, category);
      const token = await tokenCache.get(context);
      throwIfCancelled(init.signal, category);
      const attempt = new Attempt(init.signal, Math.max(1, deadline - now()));
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        Accept: route.accept,
        "User-Agent": userAgent,
      };
      if (init.body !== undefined) headers["Content-Type"] = "application/json";

      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: route.method,
          headers,
          ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
          redirect: "manual",
          signal: attempt.signal,
        });
      } catch {
        attempt.release();
        throw attempt.failure(category, init.signal);
      }

      const status = response.status;
      if (
        response.type === "opaqueredirect" ||
        (status >= 300 && status < 400) ||
        (response.url !== "" && !response.url.startsWith(`${origin}/`))
      ) {
        await discard(response);
        attempt.release();
        throw new ThoughtSpotError(
          "INTERNAL_ERROR",
          { endpoint: category, status, reason: "redirect-refused" },
          { message: "The data source redirected the request; redirects are not followed." },
        );
      }

      if (status >= 200 && status < 300) {
        try {
          return await onOk(response, attempt);
        } catch (error) {
          attempt.release();
          if (error instanceof ThoughtSpotError) throw error;
          throw attempt.failure(category, init.signal);
        }
      }

      let upstreamCode: KnownUpstreamCode | undefined;
      try {
        const bytes = await readLimited(response, ERROR_BODY_MAX_BYTES, attempt.signal, category, {
          truncate: true,
        });
        upstreamCode = classifyErrorBody(parseJsonSafe(bytes));
      } catch {
        // An unreadable error body changes nothing: the status decides.
      }
      attempt.release();

      if (status === 401) {
        tokenCache.invalidate(context, token);
        // Re-mint once under the same identity. Stateful routes are never resent.
        if (!refreshed && route.readOnly) {
          refreshed = true;
          continue;
        }
      }

      if (route.readOnly && RETRYABLE_STATUSES.has(status) && retries < maxRetries) {
        const retryAfter = parseRetryAfter(response.headers.get("retry-after"), now());
        const base = retryAfter ?? baseBackoffMs * 2 ** retries;
        const delay = base + Math.floor(random() * maxJitterMs);
        if (now() + delay < deadline) {
          retries++;
          try {
            await sleep(delay, init.signal);
          } catch {
            throw cancelled(category);
          }
          continue;
        }
      }
      throw statusError(category, status, upstreamCode);
    }
  }

  return {
    maxResponseBytes,
    tokenCache,
    request(context, init) {
      const limit = Math.min(init.maxBytes ?? maxResponseBytes, maxResponseBytes);
      return execute(context, init, async (response, attempt) => {
        const bytes = await readLimited(
          response,
          limit,
          attempt.signal,
          ROUTES[init.route].category,
        );
        attempt.release();
        return {
          status: response.status,
          contentType: response.headers.get("content-type") ?? "",
          bytes,
        };
      });
    },
    async requestJson(context, init) {
      const result = await this.request(context, init);
      if (result.status === 204 || result.bytes.byteLength === 0) {
        return { status: result.status, json: undefined };
      }
      const json = parseJsonSafe(result.bytes);
      if (json === INVALID_JSON) {
        throw new ThoughtSpotError("UPSTREAM_SCHEMA_UNSUPPORTED", {
          endpoint: ROUTES[init.route].category,
          status: result.status,
          reason: "invalid-json",
        });
      }
      return { status: result.status, json };
    },
    openStream(context, init) {
      return execute(context, init, async (response, attempt) => {
        // Headers arrived: the request timeout no longer applies. The caller owns idle and
        // total-duration timeouts for the body (SPEC.md §15.3).
        attempt.clearTimer();
        return {
          status: response.status,
          contentType: response.headers.get("content-type") ?? "",
          body: response.body,
          signal: attempt.signal,
          abort: () => attempt.abort(),
          release: () => attempt.release(),
        };
      });
    },
  };
}

/** One HTTP attempt: its own controller, linked to the caller's signal and a deadline. */
class Attempt {
  readonly #controller = new AbortController();
  readonly #external: AbortSignal | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #timedOut = false;
  readonly #onAbort = () => this.#controller.abort();

  constructor(external: AbortSignal | undefined, timeoutMs: number) {
    this.#external = external;
    if (external?.aborted) this.#controller.abort();
    else external?.addEventListener("abort", this.#onAbort, { once: true });
    this.#timer = setTimeout(() => {
      this.#timedOut = true;
      this.#controller.abort();
    }, timeoutMs);
  }

  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  abort(): void {
    this.#controller.abort();
  }

  clearTimer(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  release(): void {
    this.clearTimer();
    this.#external?.removeEventListener("abort", this.#onAbort);
  }

  /** Map a failed fetch or body read to a safe error. Never attaches the original error. */
  failure(endpoint: EndpointCategory, external: AbortSignal | undefined): ThoughtSpotError {
    if (external?.aborted) return cancelled(endpoint);
    if (this.#timedOut) return new ThoughtSpotError("UPSTREAM_TIMEOUT", { endpoint });
    return new ThoughtSpotError(
      "INTERNAL_ERROR",
      { endpoint, reason: "network" },
      { message: "Could not reach the data source.", retryable: true },
    );
  }
}

export function cancelled(endpoint: EndpointCategory): ThoughtSpotError {
  return new ThoughtSpotError("CANCELLED", { endpoint });
}

function throwIfCancelled(signal: AbortSignal | undefined, endpoint: EndpointCategory): void {
  if (signal?.aborted) throw cancelled(endpoint);
}

export function statusError(
  endpoint: EndpointCategory,
  status: number,
  upstreamCode?: KnownUpstreamCode,
): ThoughtSpotError {
  const diagnostics = { endpoint, status, ...(upstreamCode ? { upstreamCode } : {}) };
  if (upstreamCode === "SESSION_EXPIRED" || upstreamCode === "CONVERSATION_NOT_FOUND") {
    return new ThoughtSpotError("RESOURCE_NOT_FOUND", diagnostics, {
      message: "The conversation has expired or does not exist.",
      action: "Start a new conversation.",
    });
  }
  if (upstreamCode === "RATE_LIMIT_EXCEEDED") {
    return new ThoughtSpotError("UPSTREAM_RATE_LIMITED", diagnostics);
  }
  switch (status) {
    case 401:
      return new ThoughtSpotError("AUTH_REQUIRED", diagnostics, { retryable: true });
    case 403:
      return new ThoughtSpotError("ACCESS_DENIED", diagnostics);
    case 404:
      return new ThoughtSpotError("RESOURCE_NOT_FOUND", diagnostics);
    case 409:
      if (endpoint.startsWith("conversation-")) return new SessionBusyError(diagnostics);
      break;
    case 413:
      return new ThoughtSpotError("RESULT_TOO_LARGE", diagnostics);
    case 429:
      return new ThoughtSpotError("UPSTREAM_RATE_LIMITED", diagnostics);
    case 408:
    case 504:
      return new ThoughtSpotError("UPSTREAM_TIMEOUT", diagnostics);
  }
  if (status >= 500) {
    return new ThoughtSpotError("INTERNAL_ERROR", diagnostics, {
      message: "The data source returned an error.",
      retryable: true,
    });
  }
  return new ThoughtSpotError("INTERNAL_ERROR", diagnostics, {
    message: "The data source rejected the request.",
    retryable: false,
  });
}

/** Read a body up to `max` bytes. Over the limit: cancel and throw RESULT_TOO_LARGE. */
export async function readLimited(
  response: Response,
  max: number,
  signal: AbortSignal,
  endpoint: EndpointCategory,
  options: { truncate?: boolean } = {},
): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length"));
  if (!options.truncate && Number.isFinite(declared) && declared > max) {
    await discard(response);
    throw tooLarge(endpoint, response.status);
  }
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await readChunk(reader, signal);
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => {});
        if (options.truncate) break;
        throw tooLarge(endpoint, response.status);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return concat(chunks);
}

function tooLarge(endpoint: EndpointCategory, status: number): ThoughtSpotError {
  return new ThoughtSpotError(
    "RESULT_TOO_LARGE",
    { endpoint, status, reason: "byte-limit" },
    { message: "The data source returned more data than the configured limit." },
  );
}

/** `reader.read()` that rejects promptly when `signal` aborts, cancelling the reader. */
export function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (signal.aborted) {
    reader.cancel().catch(() => {});
    return Promise.reject(new Error("aborted"));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reader.cancel().catch(() => {});
      reject(new Error("aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    reader.read().then(
      (result) => {
        signal.removeEventListener("abort", onAbort);
        resolve(result);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

export function concat(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function discard(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => {});
}

export const INVALID_JSON: unique symbol = Symbol("invalid-json");

export function parseJsonSafe(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return INVALID_JSON;
  }
}

/** Retry-After as delta-seconds or an HTTP date. Returns ms, or undefined if unusable. */
export function parseRetryAfter(value: string | null, nowMs: number): number | undefined {
  if (value === null) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - nowMs);
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("aborted"));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** The host must be a bare `https://` origin from trusted server configuration. */
export function parseHost(host: string): string {
  let url: URL;
  try {
    url = new URL(host);
  } catch {
    throw configError();
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== "" ||
    (url.pathname !== "/" && url.pathname !== "")
  ) {
    throw configError();
  }
  return url.origin;
}

function configError(): ThoughtSpotError {
  return new ThoughtSpotError(
    "CONFIG_MISSING",
    { endpoint: "system", reason: "host-invalid" },
    { message: "The data source host must be an https:// origin set in server configuration." },
  );
}
