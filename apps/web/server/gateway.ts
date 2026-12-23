import "server-only";
import {
  type ChartDataset,
  type ChartSuggestion,
  type ErrorCode,
  errorShape,
  suggestCharts,
} from "@chartpatch/core";
import type { ApplicationFilter, AuthContext } from "@chartpatch/thoughtspot";
import {
  createThoughtSpotAdapter,
  isThoughtSpotError,
  type ThoughtSpotAdapter,
} from "@chartpatch/thoughtspot/server";
import { type LiveConfig, liveConfig } from "@/server/live-config";
import {
  isResourceKey,
  REGIONS,
  type ResourceFilters,
  resolveFixtureResource,
} from "@/server/resources";
import { createTokenProvider } from "@/server/tokens";

export type GatewayMode = "fixture" | "thoughtspot";

export type GatewayResult =
  | {
      ok: true;
      status: 200;
      body: { dataset: ChartDataset; suggestions: ChartSuggestion[]; mode: GatewayMode };
    }
  | { ok: false; status: number; body: { error: ReturnType<typeof errorShape> } };

export interface Gateway {
  mode: GatewayMode;
  query(request: Request, ctx: AuthContext, correlationId: string): Promise<GatewayResult>;
  capabilities(): { mode: GatewayMode; configured: boolean; features: Record<string, boolean> };
}

const MAX_BODY_BYTES = 4096;

/**
 * POST /api/chartpatch/query (SPEC.md §15). The browser sends a registered resource key and
 * allowlisted filters only, never hosts, URLs, users, or raw expressions. The caller's
 * identity is resolved on the server and authorized on every request.
 *
 * Fixture mode never calls ThoughtSpot, even when credentials are present (SPEC.md §16.3).
 */
export function createGateway(options: {
  mode: GatewayMode;
  live?: { config: LiveConfig; adapter: ThoughtSpotAdapter } | null;
}): Gateway {
  const { mode, live } = options;
  return {
    mode,
    capabilities: () => ({
      mode,
      configured: mode === "fixture" || !!live,
      features: {
        savedAnswerData: mode === "fixture" || !!live,
        serverFilters: true,
        conversations: false,
      },
    }),
    async query(request, ctx, correlationId) {
      const parsed = await parseRequest(request, correlationId);
      if ("error" in parsed) return parsed.error;
      const { resource, filters } = parsed;
      if (mode === "fixture") {
        if (!isResourceKey(resource)) return fail(404, "RESOURCE_NOT_FOUND", correlationId);
        const scoped = authorizeFixture(ctx, filters);
        if (!scoped) return fail(403, "ACCESS_DENIED", correlationId);
        const dataset = resolveFixtureResource(resource, scoped);
        return ok(dataset, "fixture");
      }
      if (!live)
        return fail(
          503,
          "CONFIG_MISSING",
          correlationId,
          "Live mode is not configured on this server.",
        );
      const registered = live.config.resources.find((r) => r.key === resource);
      if (!registered) return fail(404, "RESOURCE_NOT_FOUND", correlationId);
      if (
        !registered.tenants.includes(ctx.tenantKey) ||
        !registered.scopes.includes(ctx.authorizationScopeKey)
      ) {
        return fail(403, "ACCESS_DENIED", correlationId);
      }
      const appFilters: ApplicationFilter[] = filters.region
        ? [{ fieldId: "region", op: "in", values: [filters.region] }]
        : [];
      try {
        const result = await live.adapter.fetchResource(ctx, registered.resource, {
          signal: request.signal,
          filters: appFilters,
          allowedFilters: registered.allowedFilters ?? [],
          fieldMap: registered.fieldMap,
          datasetId: registered.key,
          resourceRef: registered.key,
        });
        return ok(result.dataset, "thoughtspot");
      } catch (error) {
        if (isThoughtSpotError(error)) {
          const shape = error.toJSON();
          return {
            ok: false,
            status: statusFor(shape.code),
            body: { error: { ...shape, correlationId } },
          };
        }
        return fail(500, "INTERNAL_ERROR", correlationId);
      }
    },
  };
}

/**
 * Fixture policy that mirrors what the live tenant would enforce, so isolation is testable
 * without credentials: tenant B has no access to tenant A's sample data, and the East analyst
 * only ever receives East rows (the filter is applied on the server, not trusted from the browser).
 */
function authorizeFixture(ctx: AuthContext, filters: ResourceFilters): ResourceFilters | null {
  if (ctx.tenantKey !== "tenant-a") return null;
  if (ctx.authorizationScopeKey === "retail:east") {
    if (filters.region && filters.region !== "East") return null;
    return { region: "East" };
  }
  return ctx.authorizationScopeKey === "retail:all" ? filters : null;
}

async function parseRequest(
  request: Request,
  correlationId: string,
): Promise<{ resource: unknown; filters: ResourceFilters } | { error: GatewayResult }> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES)
    return { error: fail(413, "RESULT_TOO_LARGE", correlationId, "The request is too large.") };
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { error: fail(400, "DATA_INVALID", correlationId, "The request body must be JSON.") };
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { error: fail(400, "DATA_INVALID", correlationId, "Invalid request.") };
  }
  const { resource, filters, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length > 0)
    return { error: fail(400, "DATA_INVALID", correlationId, "Unknown request fields.") };
  const parsed = parseFilters(filters);
  if (!parsed) return { error: fail(422, "DATA_INVALID", correlationId, "Unsupported filter.") };
  return { resource, filters: parsed };
}

function parseFilters(input: unknown): ResourceFilters | null {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) return null;
  const { region, ...rest } = input as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  if (region === undefined || region === null) return {};
  return (REGIONS as readonly unknown[]).includes(region)
    ? { region: region as ResourceFilters["region"] & string }
    : null;
}

function ok(dataset: ChartDataset, mode: GatewayMode): GatewayResult {
  return {
    ok: true,
    status: 200,
    body: { dataset, suggestions: suggestCharts(dataset, { maxSuggestions: 3 }), mode },
  };
}

function fail(
  status: number,
  code: ErrorCode,
  correlationId: string,
  message?: string,
): GatewayResult {
  return {
    ok: false,
    status,
    body: { error: errorShape(code, { correlationId, ...(message ? { message } : {}) }) },
  };
}

export function statusFor(code: ErrorCode): number {
  switch (code) {
    case "AUTH_REQUIRED":
      return 401;
    case "ACCESS_DENIED":
      return 403;
    case "RESOURCE_NOT_FOUND":
      return 404;
    case "DATA_INVALID":
    case "CHART_INVALID":
    case "MAPPING_REQUIRED":
      return 422;
    case "RESULT_TOO_LARGE":
      return 413;
    case "UPSTREAM_RATE_LIMITED":
      return 429;
    case "UPSTREAM_TIMEOUT":
      return 504;
    case "CONFIG_MISSING":
    case "CAPABILITY_UNAVAILABLE":
      return 503;
    case "UPSTREAM_SCHEMA_UNSUPPORTED":
      return 502;
    default:
      return 500;
  }
}

export function currentMode(): GatewayMode {
  return process.env.CHARTPATCH_MODE === "thoughtspot" ? "thoughtspot" : "fixture";
}

let setup: { config: LiveConfig; adapter: ThoughtSpotAdapter } | null | undefined;
/** The configured live adapter, or null. Created once per process; never in fixture mode. */
export function liveSetup() {
  if (setup !== undefined) return setup;
  const config = currentMode() === "thoughtspot" ? liveConfig() : null;
  setup = config
    ? {
        config,
        adapter: createThoughtSpotAdapter({
          host: config.host,
          getToken: createTokenProvider(config),
        }),
      }
    : null;
  return setup;
}

let shared: Gateway | undefined;
/** The process-wide gateway, from environment configuration. */
export function gateway(): Gateway {
  shared ??= createGateway({ mode: currentMode(), live: liveSetup() });
  return shared;
}
