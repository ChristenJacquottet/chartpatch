import type { ChartDataset } from "@chartpatch/core";
import type {
  AnswerRef,
  AuthContext,
  FetchResourceOptions,
  FetchResourceResult,
  ThoughtSpotAdapterOptions,
  ThoughtSpotCapabilities,
  ThoughtSpotResource,
} from "../types.js";
import {
  type SpotterStream,
  type StartConversationInput,
  type StreamConversationOptions,
  startConversation,
  stopGeneration,
  streamConversation,
} from "./conversations/api.js";
import { fetchGeneratedAnswer } from "./conversations/generated-answer.js";
import { fetchPages } from "./data-pages.js";
import { ThoughtSpotError } from "./errors.js";
import { compileRuntimeFilter } from "./filters.js";
import { parseFieldMap } from "./normalize/field-map.js";
import { normalizeJsonTable } from "./normalize/json-table.js";
import { createTransport, type Transport, type TransportOptions } from "./transport/transport.js";
import {
  AnswerDataResponseSchema,
  type DataContent,
  LiveboardDataResponseSchema,
  parseUpstream,
} from "./upstream-schemas/data.js";

export type FetchResult = FetchResourceResult<ChartDataset>;

export interface ThoughtSpotAdapter {
  readonly transport: Transport;
  /** Fetch one registered resource and return a validated ChartDataset. */
  fetchResource(
    context: AuthContext,
    resource: ThoughtSpotResource,
    options?: FetchResourceOptions,
  ): Promise<FetchResult>;
  /** Check reachability and report declared capabilities. */
  probeCapabilities(
    context: AuthContext,
    options?: { signal?: AbortSignal },
  ): Promise<ThoughtSpotCapabilities>;
  /** Create a Spotter conversation bound to configured data sources. Never retried. */
  startConversation(
    context: AuthContext,
    input: StartConversationInput,
  ): Promise<{ conversationId: string }>;
  /** Send one question and stream Chartpatch items (V1 protocol). Never retried. */
  streamConversation(
    context: AuthContext,
    conversationId: string,
    message: string,
    options: StreamConversationOptions,
  ): Promise<SpotterStream>;
  /** Ask upstream to stop the active generation. 204 means "stop requested". */
  stopGeneration(
    context: AuthContext,
    conversationId: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ status: "stop-requested" }>;
  /**
   * Fetch a generated answer's data through the CSV export. The caller must first check that
   * `ref` belongs to this subject's active conversation (SPEC.md §13.7 steps 1-2).
   */
  resolveGeneratedAnswer(
    context: AuthContext,
    ref: AnswerRef,
    options?: FetchResourceOptions,
  ): Promise<FetchResult>;
}

/** Conservative defaults: only the documented data routes are assumed. */
export const DEFAULT_CAPABILITIES: ThoughtSpotCapabilities = {
  savedAnswerData: true,
  liveboardVisualizationData: true,
  conversationStreaming: false,
  spotterProtocol: "unavailable",
  generatedAnswerCsv: false,
  serverFilters: true,
  stopGeneration: false,
};

export type AdapterOptions = ThoughtSpotAdapterOptions &
  Pick<
    TransportOptions,
    "now" | "random" | "sleep" | "maxRetries" | "baseBackoffMs" | "maxJitterMs"
  >;

/** Create the server-side adapter (SPEC.md §13.3). */
export function createThoughtSpotAdapter(options: AdapterOptions): ThoughtSpotAdapter {
  const transport = createTransport(options);
  const now = options.now ?? Date.now;

  async function fetchResource(
    context: AuthContext,
    resource: ThoughtSpotResource,
    opts: FetchResourceOptions = {},
  ): Promise<FetchResult> {
    const fieldMap = parseFieldMap(opts.fieldMap);
    const datasetId = opts.datasetId ?? globalThis.crypto.randomUUID();
    const common = {
      ...(opts.signal ? { signal: opts.signal } : {}),
      ...(opts.pageSize !== undefined ? { pageSize: opts.pageSize } : {}),
      ...(opts.rowLimit !== undefined ? { rowLimit: opts.rowLimit } : {}),
    };

    switch (resource?.kind) {
      case "saved-answer": {
        const answerId = requireId(resource.answerId, "answer-data");
        const runtimeFilter = compileRuntimeFilter(
          opts.filters,
          opts.allowedFilters,
          "answer-data",
        );
        const table = await fetchPages(transport, context, {
          route: "answer-data",
          endpoint: "answer-data",
          body: {
            metadata_identifier: answerId,
            ...(runtimeFilter ? { runtime_filter: runtimeFilter } : {}),
          },
          select: selectAnswerContent,
          ...common,
        });
        return finish(table, "answer-data");
      }
      case "liveboard-viz": {
        const liveboardId = requireId(resource.liveboardId, "liveboard-data");
        const visualizationId = requireId(resource.visualizationId, "liveboard-data");
        const runtimeFilter = compileRuntimeFilter(
          opts.filters,
          opts.allowedFilters,
          "liveboard-data",
        );
        const table = await fetchPages(transport, context, {
          route: "liveboard-data",
          endpoint: "liveboard-data",
          body: {
            metadata_identifier: liveboardId,
            visualization_identifiers: [visualizationId],
            ...(runtimeFilter ? { runtime_filter: runtimeFilter } : {}),
          },
          select: (json) => selectVisualization(json, visualizationId),
          ...common,
        });
        return finish(table, "liveboard-data");
      }
      case "generated-answer": {
        if (opts.filters && opts.filters.length > 0) {
          throw new ThoughtSpotError(
            "CAPABILITY_UNAVAILABLE",
            { endpoint: "report-answer", reason: "filters-unsupported" },
            { message: "Filters cannot be applied to a generated answer. Ask a new question." },
          );
        }
        return fetchGeneratedAnswer(transport, context, resource, {
          ...(fieldMap ? { fieldMap } : {}),
          ...(opts.signal ? { signal: opts.signal } : {}),
          ...(opts.rowLimit !== undefined ? { rowLimit: opts.rowLimit } : {}),
          datasetId,
          ...(opts.resourceRef ? { resourceRef: opts.resourceRef } : {}),
          retrievedAt: new Date(now()).toISOString(),
        });
      }
      default:
        throw new ThoughtSpotError(
          "RESOURCE_NOT_FOUND",
          { endpoint: "system", reason: "unknown-resource-kind" },
          { message: "Unknown resource type." },
        );
    }

    function finish(
      table: Awaited<ReturnType<typeof fetchPages>>,
      endpoint: "answer-data" | "liveboard-data",
    ): FetchResult {
      const dataset = normalizeJsonTable({
        endpoint,
        columnNames: table.columnNames,
        rows: table.rows,
        ...(fieldMap ? { fieldMap } : {}),
        completeness: table.completeness,
        warnings: table.warnings,
        datasetId,
        ...(opts.resourceRef ? { resourceRef: opts.resourceRef } : {}),
        retrievedAt: new Date(now()).toISOString(),
      });
      return { dataset, warnings: dataset.warnings, preferTable: false };
    }
  }

  async function probeCapabilities(
    context: AuthContext,
    probeOptions: { signal?: AbortSignal } = {},
  ): Promise<ThoughtSpotCapabilities> {
    // Reachability and credential check only. The release-version field of `GET /system` is
    // not documented in prose, so `tenantRelease` comes only from declared configuration.
    await transport.requestJson(context, {
      route: "system",
      ...(probeOptions.signal ? { signal: probeOptions.signal } : {}),
    });
    return { ...DEFAULT_CAPABILITIES, ...options.declaredCapabilities };
  }

  return {
    transport,
    fetchResource,
    probeCapabilities,
    startConversation: (context, input) => startConversation(transport, context, input),
    streamConversation: (context, conversationId, message, streamOptions) =>
      streamConversation(transport, context, conversationId, message, streamOptions),
    stopGeneration: (context, conversationId, stopOptions) =>
      stopGeneration(transport, context, conversationId, stopOptions),
    resolveGeneratedAnswer: (context, ref, fetchOptions) =>
      fetchResource(
        context,
        {
          kind: "generated-answer",
          conversationId: ref.conversationId,
          sessionId: ref.sessionId,
          generationNumber: ref.generationNumber,
        },
        fetchOptions,
      ),
  };
}

/** `answer/data` must return exactly one content block; anything else is not merged. */
export function selectAnswerContent(json: unknown): DataContent {
  const response = parseUpstream(AnswerDataResponseSchema, json, "answer-data");
  if (response.contents.length !== 1) {
    throw new ThoughtSpotError("UPSTREAM_SCHEMA_UNSUPPORTED", {
      endpoint: "answer-data",
      reason: "content-count",
    });
  }
  return response.contents[0] as DataContent;
}

/** Select exactly the requested visualization; never flatten or merge visualizations. */
export function selectVisualization(json: unknown, visualizationId: string): DataContent {
  const response = parseUpstream(LiveboardDataResponseSchema, json, "liveboard-data");
  const matches = response.contents.filter((c) => c.visualization_id === visualizationId);
  if (matches.length === 0) {
    throw new ThoughtSpotError("RESOURCE_NOT_FOUND", {
      endpoint: "liveboard-data",
      reason: "visualization-missing",
    });
  }
  if (matches.length > 1) {
    throw new ThoughtSpotError("UPSTREAM_SCHEMA_UNSUPPORTED", {
      endpoint: "liveboard-data",
      reason: "visualization-duplicated",
    });
  }
  return matches[0] as DataContent;
}

function requireId(value: unknown, endpoint: "answer-data" | "liveboard-data"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 256 || /\s/.test(value)) {
    throw new ThoughtSpotError("RESOURCE_NOT_FOUND", { endpoint, reason: "bad-id" });
  }
  return value;
}
