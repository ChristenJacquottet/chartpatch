import { ChartpatchError } from "@chartpatch/core";
import { normalizePrincipal } from "./principal.js";
import { type ChartpatchMcpServer, JSONRPC_ERROR_CODES, type McpPrincipal } from "./types.js";

export const DEFAULT_MAX_BODY_BYTES = 1_048_576; // 1 MiB
export const DEFAULT_MAX_BATCH_SIZE = 20;

export type OriginMatcher =
  | readonly string[]
  | ReadonlySet<string>
  | ((origin: string, request: Request) => boolean);

export type ResolvePrincipalFn = (
  request: Request,
) => McpPrincipal | null | undefined | Promise<McpPrincipal | null | undefined>;

export interface HttpHandlerOptions {
  /**
   * Resolve the authenticated principal for every HTTP request.
   * REQUIRED: requests without a valid principal are rejected with HTTP 401.
   */
  resolvePrincipal: ResolvePrincipalFn;
  /**
   * Allowed `Origin` header values for browser requests. When an `Origin` header is present,
   * requests from any origin not matching `allowedOrigins` (or localhost when
   * `allowLocalhostOrigins` is enabled) are rejected with HTTP 403.
   */
  allowedOrigins?: OriginMatcher;
  /** Allow `http(s)://localhost`, `127.0.0.1`, and `[::1]` origins for local dev. Defaults to `false`. */
  allowLocalhostOrigins?: boolean;
  /** Reject requests that omit an `Origin` header with HTTP 403. Defaults to `false`. */
  requireOrigin?: boolean;
  /** Maximum accepted JSON-RPC request body size in bytes. Defaults to 1 MiB. */
  maxBodyBytes?: number;
  /** Maximum number of JSON-RPC messages permitted in one batch array. Defaults to 20. */
  maxBatchSize?: number;
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
} as const;

function jsonRpcErrorResponse(
  status: number,
  code: number,
  message: string,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code, message },
    }),
    {
      status,
      headers: extraHeaders ? { ...JSON_HEADERS, ...extraHeaders } : JSON_HEADERS,
    },
  );
}

function isLocalhostOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return false;
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  } catch {
    return false;
  }
}

function isOriginAllowed(
  origin: string,
  request: Request,
  options: Partial<HttpHandlerOptions>,
): boolean {
  if (!origin || origin === "null") return false;
  const matcher = options.allowedOrigins;
  if (typeof matcher === "function") {
    if (matcher(origin, request) === true) return true;
  } else if (matcher instanceof Set) {
    if (matcher.has(origin)) return true;
  } else if (Array.isArray(matcher)) {
    if (matcher.includes(origin)) return true;
  }
  if (options.allowLocalhostOrigins === true && isLocalhostOrigin(origin)) {
    return true;
  }
  return false;
}

function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const [rawMediaType, ...rawParams] = contentType.split(";");
  const mediaType = rawMediaType?.trim().toLowerCase();
  if (mediaType !== "application/json") return false;
  for (const param of rawParams) {
    const trimmed = param.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) return false;
    const key = trimmed.slice(0, eq).trim().toLowerCase();
    const rawVal = trimmed.slice(eq + 1).trim();
    const val =
      rawVal.length >= 2 && rawVal.startsWith('"') && rawVal.endsWith('"')
        ? rawVal.slice(1, -1).toLowerCase()
        : rawVal.toLowerCase();
    if (key === "charset" && val !== "utf-8" && val !== "utf8") {
      return false;
    }
  }
  return true;
}

/**
 * Incrementally read a request body stream while enforcing `maxBodyBytes`.
 * Cancels the stream immediately once the cumulative byte count exceeds `maxBodyBytes`.
 */
async function readBoundedText(
  request: Request,
  maxBodyBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; status: 413 }> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const trimmed = contentLengthHeader.trim();
    if (/^\d+$/.test(trimmed) && Number(trimmed) > maxBodyBytes) {
      await request.body?.cancel().catch(() => {});
      return { ok: false, status: 413 };
    }
  }

  if (!request.body) {
    return { ok: true, text: "" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBodyBytes) {
        await reader.cancel("Request body exceeds the maximum allowed size.").catch(() => {});
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder("utf-8").decode(combined) };
}

/**
 * Create a hardened Web Fetch `(request: Request) => Promise<Response>` handler implementing MCP
 * Streamable HTTP JSON-RPC transport with mandatory principal authentication, `Origin` checks,
 * strict `Content-Type` validation, streaming body-size enforcement, and bounded batch sizes.
 */
export function createHttpHandler(
  server: ChartpatchMcpServer,
  options: HttpHandlerOptions,
): (request: Request) => Promise<Response> {
  const safeOptions: Partial<HttpHandlerOptions> = options ?? {};
  const maxBodyBytes = Math.max(64, Math.floor(safeOptions.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES));
  const maxBatchSize = Math.max(1, Math.floor(safeOptions.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE));

  return async (request: Request): Promise<Response> => {
    if (request.method.toUpperCase() !== "POST") {
      return jsonRpcErrorResponse(
        405,
        JSONRPC_ERROR_CODES.INVALID_REQUEST,
        "Only HTTP POST is supported for MCP JSON-RPC requests.",
        { allow: "POST" },
      );
    }

    // 1. Validate Origin to defend against DNS rebinding and cross-origin CSRF.
    const origin = request.headers.get("origin");
    if (origin === null) {
      if (safeOptions.requireOrigin === true) {
        return jsonRpcErrorResponse(
          403,
          JSONRPC_ERROR_CODES.INVALID_REQUEST,
          "Origin header is required.",
        );
      }
    } else if (!isOriginAllowed(origin, request, safeOptions)) {
      return jsonRpcErrorResponse(
        403,
        JSONRPC_ERROR_CODES.INVALID_REQUEST,
        "Origin is not allowed.",
      );
    }

    // 2. Require explicit principal authentication on every HTTP request.
    if (typeof safeOptions.resolvePrincipal !== "function") {
      return jsonRpcErrorResponse(
        401,
        JSONRPC_ERROR_CODES.UNAUTHORIZED,
        "Authentication is required.",
      );
    }
    let resolvedPrincipal: unknown;
    try {
      resolvedPrincipal = await safeOptions.resolvePrincipal(request);
    } catch (cause) {
      if (cause instanceof ChartpatchError && cause.code === "ACCESS_DENIED") {
        return jsonRpcErrorResponse(403, JSONRPC_ERROR_CODES.UNAUTHORIZED, "Access denied.");
      }
      if (cause instanceof ChartpatchError && cause.code === "AUTH_REQUIRED") {
        return jsonRpcErrorResponse(
          401,
          JSONRPC_ERROR_CODES.UNAUTHORIZED,
          "Authentication is required.",
        );
      }
      return jsonRpcErrorResponse(401, JSONRPC_ERROR_CODES.UNAUTHORIZED, "Authentication failed.");
    }
    // Byte-exact principal validation: rejects leading/trailing whitespace, control chars, or empty parts.
    const principal = normalizePrincipal(resolvedPrincipal);
    if (!principal) {
      return jsonRpcErrorResponse(
        401,
        JSONRPC_ERROR_CODES.UNAUTHORIZED,
        "Authentication is required.",
      );
    }

    // 3. Enforce application/json Content-Type.
    if (!isJsonContentType(request.headers.get("content-type"))) {
      return jsonRpcErrorResponse(
        415,
        JSONRPC_ERROR_CODES.INVALID_REQUEST,
        "Unsupported Media Type: Content-Type must be application/json.",
      );
    }

    // 4. Enforce maxBodyBytes incrementally while streaming chunks.
    const bodyResult = await readBoundedText(request, maxBodyBytes);
    if (!bodyResult.ok) {
      return jsonRpcErrorResponse(
        413,
        JSONRPC_ERROR_CODES.INVALID_REQUEST,
        "Request body exceeds the maximum allowed size.",
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyResult.text);
    } catch {
      return jsonRpcErrorResponse(
        400,
        JSONRPC_ERROR_CODES.PARSE_ERROR,
        "Parse error: invalid JSON.",
      );
    }

    // 5. Enforce bounded JSON-RPC batch size.
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) {
        return jsonRpcErrorResponse(
          400,
          JSONRPC_ERROR_CODES.INVALID_REQUEST,
          "Empty JSON-RPC batch is not allowed.",
        );
      }
      if (parsed.length > maxBatchSize) {
        return jsonRpcErrorResponse(
          400,
          JSONRPC_ERROR_CODES.INVALID_REQUEST,
          "JSON-RPC batch size exceeds limit.",
        );
      }
      const responses = [];
      for (const item of parsed) {
        const res = await server.handleMessage(item, { principal });
        if (res !== null) responses.push(res);
      }
      if (responses.length === 0) {
        return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
      }
      return new Response(JSON.stringify(responses), { status: 200, headers: JSON_HEADERS });
    }

    const response = await server.handleMessage(parsed, { principal });
    if (response === null) {
      return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
    }
    return new Response(JSON.stringify(response), { status: 200, headers: JSON_HEADERS });
  };
}
