import {
  buildChartToolResult,
  type CompleteChartToolResult,
  chartSystemPrompt,
  MAX_ERROR_ISSUES,
  type ToolIssue,
} from "@chartpatch/agent";
import {
  applyChartEdit,
  type ChartDataset,
  ChartpatchError,
  type ChartSpec,
  type ErrorCode,
  errorShape,
  type Issue,
  type ModelInsightDescriptor,
  ModelInsightDescriptorSchema,
  suggestCharts,
  summarizeInsights,
  validateChart,
  validateDataset,
} from "@chartpatch/core";
import { renderChartAppHtml, renderChartAppShellHtml } from "./html.js";
import {
  toModelSafeDataset,
  toModelSafeIssues,
  toModelSafeSuggestion,
  toModelSafeToolResult,
} from "./model-safe.js";
import { assertValidPrincipal, normalizePrincipal } from "./principal.js";
import {
  buildToolDefinitions,
  ChartEditInputSchema,
  ChartInsightsByResultSchema,
  ChartInsightsBySpecSchema,
  ChartProposeInputSchema,
  ChartSuggestInputSchema,
} from "./schemas.js";
import {
  DEFAULT_MAX_STORED_RESULTS,
  isAppShellResourceUri,
  parseChartResourceUri,
  ResultStore,
  type StoredChartEntry,
  toChartResourceUri,
} from "./store.js";
import {
  CHART_RESOURCE_URI_TEMPLATE,
  type ChartInsightsPayload,
  type ChartProposePayload,
  type ChartpatchMcpServer,
  type ChartpatchMcpServerOptions,
  type ChartSuggestPayload,
  JSONRPC_ERROR_CODES,
  type JsonRpcId,
  type JsonRpcResponse,
  MCP_APP_MIME_TYPE,
  MCP_APP_VIEW_URI,
  MCP_PROTOCOL_VERSION,
  type McpCallOptions,
  type McpPrincipal,
  type McpResourceContent,
  type McpResourceDescriptor,
  type McpResourceTemplate,
  type McpToolCallResult,
  type ModelSafeIssue,
  type ResolveDatasetContext,
  type ResolveDatasetOperation,
} from "./types.js";

const DEFAULT_SERVER_NAME = "chartpatch-mcp";
const DEFAULT_SERVER_VERSION = "0.1.0-preview.3";

const APP_SHELL_RESOURCE: McpResourceDescriptor = {
  uri: MCP_APP_VIEW_URI,
  name: "Chartpatch MCP App",
  description:
    "Preloadable, CSP-safe Chartpatch MCP Apps view that loads authorized chart marks and exact tables via resources/read.",
  mimeType: MCP_APP_MIME_TYPE,
};

const RESOURCE_TEMPLATE: McpResourceTemplate = {
  uriTemplate: CHART_RESOURCE_URI_TEMPLATE,
  name: "Chartpatch chart view",
  description:
    "Self-contained, CSP-safe SVG chart and exact-value table for a validated Chartpatch result.",
  mimeType: MCP_APP_MIME_TYPE,
};

/**
 * Create a spec-compliant, zero-row, principal-isolated Chartpatch MCP server with
 * MCP Apps (`ui://`) resources.
 *
 * Every tool resolves datasets strictly on the server for the authenticated principal and
 * returns only allowlisted structural metadata, counts, structural specs, repairable issues,
 * structural `modelDescriptors`, and opaque `ui://` URIs. Stored results are partitioned by
 * principal and reauthorized on every read, edit, list, insight, and undo operation.
 */
export function createChartpatchMcpServer(
  options: ChartpatchMcpServerOptions = {},
): ChartpatchMcpServer {
  const serverName = options.name ?? DEFAULT_SERVER_NAME;
  const serverVersion = options.version ?? DEFAULT_SERVER_VERSION;
  const staticDatasets = toDatasetMap(options.datasets);
  const defaultPrincipal =
    options.defaultPrincipal !== undefined
      ? assertValidPrincipal(options.defaultPrincipal, "defaultPrincipal")
      : undefined;
  const store = new ResultStore(options.maxStoredResults ?? DEFAULT_MAX_STORED_RESULTS);
  const nextResultId = options.createResultId ?? (() => `cp-${globalThis.crypto.randomUUID()}`);
  const computeInsights = options.computeInsights ?? summarizeInsights;
  const tools = buildToolDefinitions();

  function resolvePrincipal(
    explicitPrincipal: McpPrincipal | undefined,
    hasExplicitProp: boolean,
  ): McpPrincipal | null {
    if (hasExplicitProp && explicitPrincipal !== undefined) {
      return normalizePrincipal(explicitPrincipal);
    }
    return defaultPrincipal ?? null;
  }

  async function resolveDataset(
    datasetId: string,
    context: ResolveDatasetContext,
  ): Promise<{ ok: true; value: unknown } | { ok: false; code: ErrorCode }> {
    const staticHit = staticDatasets.get(datasetId);
    if (staticHit !== undefined) return { ok: true, value: staticHit };
    if (!options.resolveDataset) {
      return { ok: false, code: "RESOURCE_NOT_FOUND" };
    }
    try {
      const value = await options.resolveDataset(datasetId, context);
      if (value === undefined || value === null) {
        return { ok: false, code: "RESOURCE_NOT_FOUND" };
      }
      return { ok: true, value };
    } catch (cause) {
      return {
        ok: false,
        code: cause instanceof ChartpatchError ? cause.code : "INTERNAL_ERROR",
      };
    }
  }

  type ReauthorizedEntry =
    | {
        ok: true;
        dataset: ChartDataset;
        spec: ChartSpec;
        warnings: Issue[];
        expectedRevision: number;
      }
    | {
        ok: false;
        code: ErrorCode;
        issues?: Issue[];
        dataset?: ChartDataset;
      };

  function toBoundedToolWarnings(warnings: readonly Issue[]): ToolIssue[] {
    return warnings.slice(0, MAX_ERROR_ISSUES).map((w) => ({
      code: w.code.slice(0, 100) || "DATA_WARNING",
      message: w.message.slice(0, 2000) || "Chart warning.",
      ...(w.path ? { path: w.path.slice(0, 20) } : {}),
      ...(w.fieldId ? { fieldId: w.fieldId } : {}),
    }));
  }

  /**
   * Re-resolve and re-validate a principal-owned stored entry using its EXACT original
   * `datasetKey` (never substituting `dataset.id`). Re-validates both the fresh authorized
   * dataset AND the stored spec against that fresh dataset. If access is revoked or narrowing
   * invalidates the dataset or spec, immediately evicts the stored entry — never serving stale rows.
   */
  async function reauthorizeStoredEntry(
    entry: StoredChartEntry,
    operation: ResolveDatasetOperation,
    requestId?: JsonRpcId,
  ): Promise<ReauthorizedEntry> {
    const expectedRevision = entry.revision;
    const expectedSpec = entry.spec;
    const toolName =
      operation === "chart_propose" ||
      operation === "chart_suggest" ||
      operation === "chart_edit" ||
      operation === "chart_insights"
        ? operation
        : undefined;
    const resolved = await resolveDataset(entry.datasetKey, {
      operation,
      ...(toolName ? { toolName } : {}),
      principal: entry.principal,
      ...(requestId !== undefined ? { requestId } : {}),
      reauthorize: true,
    });
    // Recheck exact stored entry identity and revision AFTER async re-resolution so a pending
    // call finishing after concurrent eviction or mutation never serves stale rows or mutates.
    if (!store.isCurrent(entry, expectedRevision)) {
      return { ok: false, code: "RESOURCE_NOT_FOUND" };
    }
    if (!resolved.ok) {
      store.deleteIfCurrent(entry);
      return { ok: false, code: resolved.code };
    }
    const checkedDataset = validateDataset(resolved.value);
    if (!checkedDataset.ok) {
      store.deleteIfCurrent(entry);
      const tooLarge = checkedDataset.issues.some((i) => i.code === "result-too-large");
      return {
        ok: false,
        code: tooLarge ? "RESULT_TOO_LARGE" : "DATA_INVALID",
        issues: checkedDataset.issues,
      };
    }
    const checkedSpec = validateChart(checkedDataset.value, expectedSpec);
    if (!checkedSpec.ok) {
      store.deleteIfCurrent(entry);
      return {
        ok: false,
        code: "CHART_INVALID",
        issues: checkedSpec.issues,
        dataset: checkedDataset.value,
      };
    }
    if (!store.isCurrent(entry, expectedRevision)) {
      return { ok: false, code: "RESOURCE_NOT_FOUND" };
    }
    return {
      ok: true,
      dataset: checkedDataset.value,
      spec: checkedSpec.value,
      warnings: checkedSpec.warnings,
      expectedRevision,
    };
  }

  function safeDescriptors(
    dataset: ChartDataset,
    spec: CompleteChartToolResult["spec"],
  ): ModelInsightDescriptor[] {
    const computed = computeInsights(dataset, spec);
    // Boundary check: only allow schema-defined structural tags in model-facing output.
    return computed.modelDescriptors.filter(
      (tag): tag is ModelInsightDescriptor => ModelInsightDescriptorSchema.safeParse(tag).success,
    );
  }

  async function listResourcesForPrincipal(
    principal: McpPrincipal,
    requestId?: JsonRpcId,
  ): Promise<McpResourceDescriptor[]> {
    const out: McpResourceDescriptor[] = [APP_SHELL_RESOURCE];
    const entries = store.list(principal);
    for (const entry of entries) {
      const auth = await reauthorizeStoredEntry(entry, "resources/list", requestId);
      if (!auth.ok || !store.isCurrent(entry, auth.expectedRevision)) continue;
      // Model-safe metadata only: never expose free-text spec.title in resources/list.
      out.push({
        uri: toChartResourceUri(entry.resultId),
        name: `${auth.spec.type} chart (${entry.resultId})`,
        description: `${auth.spec.type} chart for dataset ${auth.dataset.id}`,
        mimeType: MCP_APP_MIME_TYPE,
      });
    }
    return out;
  }

  async function listResources(principal?: McpPrincipal): Promise<McpResourceDescriptor[]> {
    const effective = resolvePrincipal(principal, principal !== undefined);
    if (!effective) return [];
    return listResourcesForPrincipal(effective);
  }

  async function readResourceForPrincipal(
    uri: string,
    principal: McpPrincipal,
    requestId?: JsonRpcId,
  ): Promise<McpResourceContent | null> {
    if (isAppShellResourceUri(uri)) {
      return {
        uri,
        mimeType: MCP_APP_MIME_TYPE,
        text: renderChartAppShellHtml(),
      };
    }
    const resultId = parseChartResourceUri(uri);
    if (!resultId) return null;
    const entry = store.get(principal, resultId);
    if (!entry) return null;
    const auth = await reauthorizeStoredEntry(entry, "resources/read", requestId);
    if (!auth.ok || !store.isCurrent(entry, auth.expectedRevision)) return null;
    const freshResult: CompleteChartToolResult = {
      schemaVersion: "1",
      resultId: entry.resultId,
      status: "complete",
      dataset: auth.dataset,
      spec: auth.spec,
      ...(auth.warnings.length > 0 ? { warnings: toBoundedToolWarnings(auth.warnings) } : {}),
    };
    const insights = computeInsights(auth.dataset, auth.spec);
    return {
      uri,
      mimeType: MCP_APP_MIME_TYPE,
      text: renderChartAppHtml(freshResult, { insights }),
    };
  }

  async function readResource(
    uri: string,
    principal?: McpPrincipal,
  ): Promise<McpResourceContent | null> {
    const effective = resolvePrincipal(principal, principal !== undefined);
    if (!effective) return null;
    return readResourceForPrincipal(uri, effective);
  }

  async function undoResult(resultId: string, principal?: McpPrincipal): Promise<ChartSpec | null> {
    const effective = resolvePrincipal(principal, principal !== undefined);
    if (!effective) return null;
    const entry = store.get(effective, resultId);
    if (!entry) return null;
    const auth = await reauthorizeStoredEntry(entry, "undo");
    if (!auth.ok || !store.isCurrent(entry, auth.expectedRevision)) return null;
    const previousSpec = entry.pastSpecs[entry.pastSpecs.length - 1];
    if (!previousSpec) return null;
    const checkedPrevious = validateChart(auth.dataset, previousSpec);
    if (!checkedPrevious.ok) {
      store.deleteIfCurrent(entry);
      return null;
    }
    return (
      store.undo(effective, resultId, { entry, revision: auth.expectedRevision })?.spec ?? null
    );
  }

  async function callChartPropose(
    args: unknown,
    principal: McpPrincipal,
    requestId?: JsonRpcId,
  ): Promise<McpToolCallResult> {
    const parsed = ChartProposeInputSchema.safeParse(args);
    const resultId = nextResultId();
    if (!parsed.success) {
      return toolErrorPayload(
        resultId,
        "CHART_INVALID",
        toModelSafeIssues(parsed.error.issues, "error"),
        "Invalid arguments for chart_propose. Provide `datasetId` and optional `spec` or `preferredType`.",
      );
    }

    const requestedDatasetKey = parsed.data.datasetId;
    const resolved = await resolveDataset(requestedDatasetKey, {
      operation: "chart_propose",
      toolName: "chart_propose",
      principal,
      ...(requestId !== undefined ? { requestId } : {}),
    });
    if (!resolved.ok) {
      return toolErrorPayload(resultId, resolved.code);
    }

    const result = buildChartToolResult(resolved.value, {
      resultId,
      ...(parsed.data.spec !== undefined ? { spec: parsed.data.spec } : {}),
      ...(parsed.data.preferredType ? { preferredType: parsed.data.preferredType } : {}),
    });

    if (result.status === "complete") {
      store.set(principal, {
        resultId: result.resultId,
        datasetKey: requestedDatasetKey,
        spec: result.spec,
      });
      const uiResourceUri = toChartResourceUri(result.resultId);
      const modelDescriptors = safeDescriptors(result.dataset, result.spec);
      const payload: ChartProposePayload = {
        ...toModelSafeToolResult(result),
        uiResourceUri,
        modelDescriptors,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload as unknown as Record<string, unknown>,
        _meta: { ui: { resourceUri: uiResourceUri } },
      };
    }

    const safePayload = toModelSafeToolResult(result);
    return {
      content: [{ type: "text", text: JSON.stringify(safePayload) }],
      structuredContent: safePayload as unknown as Record<string, unknown>,
      ...(result.status === "error" ? { isError: true } : {}),
    };
  }

  async function callChartSuggest(
    args: unknown,
    principal: McpPrincipal,
    requestId?: JsonRpcId,
  ): Promise<McpToolCallResult> {
    const parsed = ChartSuggestInputSchema.safeParse(args);
    if (!parsed.success) {
      return toolErrorPayload(
        "suggest",
        "CHART_INVALID",
        toModelSafeIssues(parsed.error.issues, "error"),
        "Invalid arguments for chart_suggest. Provide `datasetId` and optional `preferredType` / `maxSuggestions`.",
      );
    }

    const resolved = await resolveDataset(parsed.data.datasetId, {
      operation: "chart_suggest",
      toolName: "chart_suggest",
      principal,
      ...(requestId !== undefined ? { requestId } : {}),
    });
    if (!resolved.ok) {
      return toolErrorPayload("suggest", resolved.code);
    }

    const checked = validateDataset(resolved.value);
    if (!checked.ok) {
      const tooLarge = checked.issues.some((i) => i.code === "result-too-large");
      return toolErrorPayload(
        "suggest",
        tooLarge ? "RESULT_TOO_LARGE" : "DATA_INVALID",
        toModelSafeIssues(checked.issues, "error"),
      );
    }

    const dataset = checked.value;
    const suggestions = suggestCharts(dataset, {
      preferredType: parsed.data.preferredType ?? "auto",
      ...(parsed.data.maxSuggestions !== undefined
        ? { maxSuggestions: parsed.data.maxSuggestions }
        : {}),
    });

    const payload: ChartSuggestPayload = {
      schemaVersion: "1",
      dataset: toModelSafeDataset(dataset),
      suggestions: suggestions.map((s) => toModelSafeSuggestion(s, dataset)),
    };
    return {
      content: [{ type: "text", text: JSON.stringify(payload) }],
      structuredContent: payload as unknown as Record<string, unknown>,
    };
  }

  async function callChartEdit(
    args: unknown,
    principal: McpPrincipal,
    requestId?: JsonRpcId,
  ): Promise<McpToolCallResult> {
    const parsed = ChartEditInputSchema.safeParse(args);
    if (!parsed.success || parsed.data.edit === undefined) {
      return toolErrorPayload(
        "edit",
        "CHART_INVALID",
        parsed.success
          ? [{ code: "invalid_type", message: "Invalid argument type.", path: ["edit"] }]
          : toModelSafeIssues(parsed.error.issues, "error"),
        "Invalid arguments for chart_edit. Provide `resultId` and a valid `edit` operation.",
      );
    }

    const { resultId, edit } = parsed.data;
    const entry = store.get(principal, resultId);
    if (!entry) {
      return toolErrorPayload(resultId, "RESOURCE_NOT_FOUND");
    }

    const auth = await reauthorizeStoredEntry(entry, "chart_edit", requestId);
    if (!auth.ok) {
      const declaredFields = auth.dataset
        ? new Set(auth.dataset.fields.map((f) => f.id))
        : undefined;
      return toolErrorPayload(
        resultId,
        auth.code,
        auth.issues ? toModelSafeIssues(auth.issues, "error", declaredFields) : undefined,
      );
    }

    const declaredFieldIds = new Set(auth.dataset.fields.map((f) => f.id));
    const applied = applyChartEdit(auth.dataset, auth.spec, edit);
    if (!applied.ok) {
      // Previous spec stays completely intact in the store.
      return toolErrorPayload(
        resultId,
        "CHART_INVALID",
        toModelSafeIssues(applied.issues, "error", declaredFieldIds),
        "The chart edit is not valid for this result. The previous spec is unchanged; fix the listed issues and try again.",
      );
    }

    const updated = store.applyRevision(principal, resultId, applied.value, {
      entry,
      revision: auth.expectedRevision,
    });
    if (!updated) {
      return toolErrorPayload(resultId, "RESOURCE_NOT_FOUND");
    }
    const nextResult: CompleteChartToolResult = {
      schemaVersion: "1",
      resultId,
      status: "complete",
      dataset: auth.dataset,
      spec: applied.value,
      ...(applied.warnings.length > 0 ? { warnings: toBoundedToolWarnings(applied.warnings) } : {}),
    };

    const uiResourceUri = toChartResourceUri(resultId);
    const modelDescriptors = safeDescriptors(auth.dataset, applied.value);
    const payload: ChartProposePayload = {
      ...toModelSafeToolResult(nextResult),
      uiResourceUri,
      modelDescriptors,
    };
    return {
      content: [{ type: "text", text: JSON.stringify(payload) }],
      structuredContent: payload as unknown as Record<string, unknown>,
      _meta: { ui: { resourceUri: uiResourceUri } },
    };
  }

  async function callChartInsights(
    args: unknown,
    principal: McpPrincipal,
    requestId?: JsonRpcId,
  ): Promise<McpToolCallResult> {
    const byResult = ChartInsightsByResultSchema.safeParse(args);
    if (byResult.success) {
      const entry = store.get(principal, byResult.data.resultId);
      if (!entry) {
        return toolErrorPayload(byResult.data.resultId, "RESOURCE_NOT_FOUND");
      }
      const auth = await reauthorizeStoredEntry(entry, "chart_insights", requestId);
      if (!auth.ok || !store.isCurrent(entry, auth.expectedRevision)) {
        const declaredFields =
          !auth.ok && auth.dataset ? new Set(auth.dataset.fields.map((f) => f.id)) : undefined;
        return toolErrorPayload(
          byResult.data.resultId,
          auth.ok ? "RESOURCE_NOT_FOUND" : auth.code,
          !auth.ok && auth.issues
            ? toModelSafeIssues(auth.issues, "error", declaredFields)
            : undefined,
        );
      }
      const modelDescriptors = safeDescriptors(auth.dataset, auth.spec);
      const uiResourceUri = toChartResourceUri(entry.resultId);
      const payload: ChartInsightsPayload = {
        schemaVersion: "1",
        datasetId: auth.dataset.id,
        specId: auth.spec.id,
        modelDescriptors,
        uiResourceUri,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload as unknown as Record<string, unknown>,
      };
    }

    const bySpec = ChartInsightsBySpecSchema.safeParse(args);
    if (bySpec.success && bySpec.data.spec !== undefined) {
      const resolved = await resolveDataset(bySpec.data.datasetId, {
        operation: "chart_insights",
        toolName: "chart_insights",
        principal,
        ...(requestId !== undefined ? { requestId } : {}),
      });
      if (!resolved.ok) {
        return toolErrorPayload("insights", resolved.code);
      }
      const checked = validateDataset(resolved.value);
      if (!checked.ok) {
        const tooLarge = checked.issues.some((i) => i.code === "result-too-large");
        return toolErrorPayload(
          "insights",
          tooLarge ? "RESULT_TOO_LARGE" : "DATA_INVALID",
          toModelSafeIssues(checked.issues, "error"),
        );
      }
      const declaredFieldIds = new Set(checked.value.fields.map((f) => f.id));
      const validatedSpec = validateChart(checked.value, bySpec.data.spec);
      if (!validatedSpec.ok) {
        return toolErrorPayload(
          "insights",
          "CHART_INVALID",
          toModelSafeIssues(validatedSpec.issues, "error", declaredFieldIds),
          "The chart spec is not valid for this dataset. Fix the listed issues and call chart_insights again.",
        );
      }
      const modelDescriptors = safeDescriptors(checked.value, validatedSpec.value);
      const payload: ChartInsightsPayload = {
        schemaVersion: "1",
        datasetId: checked.value.id,
        specId: validatedSpec.value.id,
        modelDescriptors,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload as unknown as Record<string, unknown>,
      };
    }

    return toolErrorPayload(
      "insights",
      "CHART_INVALID",
      [
        {
          code: "invalid_arguments",
          message: "Invalid tool arguments.",
        },
      ],
      "Invalid arguments for chart_insights. Provide either `resultId` or both `datasetId` and `spec`.",
    );
  }

  async function handleMessage(
    message: unknown,
    callOptions?: McpCallOptions,
  ): Promise<JsonRpcResponse | null> {
    if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      return errorResponse(
        extractId(message),
        JSONRPC_ERROR_CODES.INVALID_REQUEST,
        "Invalid JSON-RPC 2.0 request.",
      );
    }

    const hasId = Object.hasOwn(message, "id") && message.id !== undefined;
    const id: JsonRpcId = hasId ? extractId(message) : null;
    const method = message.method;
    const params = message.params;

    if (params !== undefined && !isRecord(params)) {
      if (!hasId) return null;
      return errorResponse(
        id,
        JSONRPC_ERROR_CODES.INVALID_PARAMS,
        "JSON-RPC `params` must be an object.",
      );
    }

    const hasExplicitPrincipal =
      callOptions !== undefined &&
      Object.hasOwn(callOptions, "principal") &&
      callOptions.principal !== undefined;
    if (hasExplicitPrincipal && normalizePrincipal(callOptions.principal) === null) {
      if (!hasId) return null;
      return errorResponse(
        id,
        JSONRPC_ERROR_CODES.UNAUTHORIZED,
        "Invalid authentication principal.",
      );
    }

    // Notifications (no `id`) receive no response.
    if (!hasId) {
      if (method === "notifications/initialized" || method === "notifications/cancelled") {
        return null;
      }
      return null;
    }

    const principal = resolvePrincipal(callOptions?.principal, hasExplicitPrincipal);

    switch (method) {
      case "initialize":
        return successResponse(id, {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: {
            name: serverName,
            version: serverVersion,
          },
          instructions: chartSystemPrompt({ toolName: "chart_propose" }),
        });

      case "ping":
        return successResponse(id, {});

      case "tools/list":
        return successResponse(id, { tools });

      case "tools/call": {
        if (!principal) {
          return errorResponse(
            id,
            JSONRPC_ERROR_CODES.UNAUTHORIZED,
            "Authentication principal is required.",
          );
        }
        const name = params?.name;
        if (typeof name !== "string" || !name) {
          return errorResponse(id, JSONRPC_ERROR_CODES.INVALID_PARAMS, "Missing tool `name`.");
        }
        const toolArgs = params?.arguments ?? {};
        if (!isRecord(toolArgs)) {
          return errorResponse(
            id,
            JSONRPC_ERROR_CODES.INVALID_PARAMS,
            "Tool `arguments` must be an object.",
          );
        }
        switch (name) {
          case "chart_propose":
            return successResponse(id, await callChartPropose(toolArgs, principal, id));
          case "chart_suggest":
            return successResponse(id, await callChartSuggest(toolArgs, principal, id));
          case "chart_edit":
            return successResponse(id, await callChartEdit(toolArgs, principal, id));
          case "chart_insights":
            return successResponse(id, await callChartInsights(toolArgs, principal, id));
          default:
            return errorResponse(id, JSONRPC_ERROR_CODES.INVALID_PARAMS, `Unknown tool "${name}".`);
        }
      }

      case "resources/list": {
        if (!principal) {
          return errorResponse(
            id,
            JSONRPC_ERROR_CODES.UNAUTHORIZED,
            "Authentication principal is required.",
          );
        }
        return successResponse(id, {
          resources: await listResourcesForPrincipal(principal, id),
        });
      }

      case "resources/templates/list":
        return successResponse(id, { resourceTemplates: [RESOURCE_TEMPLATE] });

      case "resources/read": {
        if (!principal) {
          return errorResponse(
            id,
            JSONRPC_ERROR_CODES.UNAUTHORIZED,
            "Authentication principal is required.",
          );
        }
        const uri = params?.uri;
        if (typeof uri !== "string" || !uri) {
          return errorResponse(id, JSONRPC_ERROR_CODES.INVALID_PARAMS, "Missing resource `uri`.");
        }
        const content = await readResourceForPrincipal(uri, principal, id);
        if (!content) {
          return errorResponse(id, JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND, "Resource not found.");
        }
        return successResponse(id, { contents: [content] });
      }

      default:
        return errorResponse(
          id,
          JSONRPC_ERROR_CODES.METHOD_NOT_FOUND,
          `Method "${method}" is not supported.`,
        );
    }
  }

  return {
    handleMessage,
    listResources,
    readResource,
    undoResult,
  };
}

function toDatasetMap(
  datasets?: ReadonlyMap<string, ChartDataset> | Readonly<Record<string, ChartDataset>>,
): Map<string, ChartDataset> {
  if (!datasets) return new Map();
  if (datasets instanceof Map) return new Map(datasets);
  return new Map(Object.entries(datasets));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractId(message: unknown): JsonRpcId {
  if (!isRecord(message)) return null;
  const id = message.id;
  if (typeof id === "string" || typeof id === "number" || id === null) return id;
  return null;
}

function successResponse(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function errorResponse(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function toolErrorPayload(
  resultId: string,
  code: ErrorCode,
  issues?: ModelSafeIssue[],
  messageOverride?: string,
): McpToolCallResult {
  const shape = errorShape(code, messageOverride ? { message: messageOverride } : {});
  const payload: ChartProposePayload = {
    schemaVersion: "1",
    resultId,
    status: "error",
    error: {
      code: shape.code,
      message: shape.message,
      retryable: shape.retryable,
      ...(issues && issues.length > 0 ? { issues: issues.slice(0, MAX_ERROR_ISSUES) } : {}),
    },
  };
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload as unknown as Record<string, unknown>,
    isError: true,
  };
}
