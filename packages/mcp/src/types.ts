import type {
  ChartDataset,
  ChartInsights,
  ChartSpec,
  ChartType,
  ErrorCode,
  Field,
  ModelInsightDescriptor,
  Palette,
  SortSpec,
  Variant,
} from "@chartpatch/core";

export const MCP_PROTOCOL_VERSION = "2025-03-26" as const;
export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app" as const;
export const MCP_APP_VIEW_URI = "ui://chartpatch/app" as const;
export const CHART_RESOURCE_URI_PREFIX = "ui://chartpatch/chart/" as const;
export const CHART_RESOURCE_URI_TEMPLATE = "ui://chartpatch/chart/{resultId}" as const;

export const JSONRPC_ERROR_CODES = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  UNAUTHORIZED: -32001,
  RESOURCE_NOT_FOUND: -32002,
} as const;

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcSuccessResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  error: JsonRpcErrorObject;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

/**
 * Authenticated caller identity used to isolate stored chart results and reauthorize
 * dataset access across tenants, users, and scopes.
 */
export interface McpPrincipal {
  tenantId: string;
  subjectId: string;
  scope: string;
}

/** Dedicated principal used by local stdio transport when no custom principal is supplied. */
export const LOCAL_STDIO_PRINCIPAL: Readonly<McpPrincipal> = Object.freeze({
  tenantId: "local-stdio",
  subjectId: "stdio",
  scope: "local",
});

export interface McpCallOptions {
  /** Authenticated principal for this MCP message. */
  principal?: McpPrincipal;
}

export type ResolveDatasetOperation =
  | "chart_propose"
  | "chart_suggest"
  | "chart_edit"
  | "chart_insights"
  | "resources/list"
  | "resources/read"
  | "undo";

export interface ResolveDatasetContext {
  /** MCP tool or operation triggering dataset resolution or reauthorization. */
  operation: ResolveDatasetOperation;
  /** Tool name when triggered by a `tools/call` operation. */
  toolName?: "chart_propose" | "chart_suggest" | "chart_edit" | "chart_insights";
  /** Authenticated caller principal. */
  principal: McpPrincipal;
  requestId?: JsonRpcId;
  /** True when re-verifying authorization for an already stored `resultId`. */
  reauthorize?: boolean;
}

export type ResolveDatasetFn = (
  datasetId: string,
  context: ResolveDatasetContext,
) => unknown | Promise<unknown>;

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  _meta?: {
    ui?: {
      resourceUri: string;
    };
  };
}

export interface McpResourceDescriptor {
  uri: string;
  name: string;
  description?: string;
  mimeType: string;
}

export interface McpResourceTemplate {
  uriTemplate: string;
  name: string;
  description?: string;
  mimeType: string;
}

export interface McpResourceContent {
  uri: string;
  mimeType: string;
  text: string;
}

export interface McpToolCallResult {
  content: [{ type: "text"; text: string }];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: {
    ui?: {
      resourceUri: string;
    };
  };
}

/** Strictly allowlisted field metadata safe to send to a model (no free-text labels). */
export interface ModelSafeFieldSummary {
  id: string;
  type: Field["type"];
  role: Field["role"];
  nullable: boolean;
  unit?: Field["unit"];
  currency?: string;
  percentScale?: Field["percentScale"];
  timeZone?: string;
  timeGrain?: Field["timeGrain"];
  aggregation?: Field["aggregation"];
}

/** Strictly allowlisted dataset warning (code + optional fieldId only; no free-text message). */
export interface ModelSafeDatasetWarning {
  code: string;
  fieldId?: string;
}

/** Strictly allowlisted dataset metadata safe to send to a model (zero rows, zero free-text). */
export interface ModelSafeDatasetSummary {
  id: string;
  fields: ModelSafeFieldSummary[];
  rowCount: number;
  grain: ChartDataset["grain"];
  completeness: {
    status: ChartDataset["completeness"]["status"];
    returnedRows: number;
    totalRows?: number;
    reason?: ChartDataset["completeness"]["reason"];
  };
  warnings: ModelSafeDatasetWarning[];
}

/** Strictly allowlisted presentation keys (strips free-text `series` labels/keys). */
export interface ModelSafePresentation {
  palette?: Palette;
  variant?: Variant;
  legend?: "auto" | "show" | "hide";
  height?: number;
  showGrid?: boolean;
  showLabels?: boolean;
  sort?: SortSpec;
}

interface ModelSafeSpecBase {
  schemaVersion: "1";
  id: string;
  datasetId: string;
  type: ChartType;
  presentation?: ModelSafePresentation;
}

/**
 * Strictly structural ChartSpec safe to send to a model: strips free-text `title`,
 * `description`, `barAxisLabel`, `lineAxisLabel`, and `presentation.series`.
 */
export type ModelSafeChartSpec =
  | (ModelSafeSpecBase & {
      type: "bar";
      category: string;
      measures: string[];
      series?: string;
      orientation: "vertical" | "horizontal";
      stacking: "none" | "normal";
    })
  | (ModelSafeSpecBase & {
      type: "line" | "area";
      x: string;
      measures: string[];
      series?: string;
      connectNulls?: false;
    })
  | (ModelSafeSpecBase & {
      type: "donut";
      category: string;
      value: string;
    })
  | (ModelSafeSpecBase & {
      type: "scatter";
      x: string;
      y: string;
      color?: string;
      label?: string;
    })
  | (ModelSafeSpecBase & {
      type: "kpi";
      value: string;
      trend?: { x: string; value: string };
    })
  | (ModelSafeSpecBase & {
      type: "table";
      columns: string[];
    })
  | (ModelSafeSpecBase & {
      type: "combo";
      category: string;
      barMeasures: string[];
      lineMeasures: string[];
      dualAxis?: boolean;
      connectNulls?: false;
    })
  | (ModelSafeSpecBase & {
      type: "funnel";
      stage: string;
      value: string;
      showConversion?: boolean;
    })
  | (ModelSafeSpecBase & {
      type: "waterfall";
      category: string;
      value: string;
      roleField?: string;
    })
  | (ModelSafeSpecBase & {
      type: "heatmap";
      x: string;
      y: string;
      value: string;
      scale?: "sequential" | "diverging";
    });

/** Model-safe validation or lint issue with fixed template messaging. */
export interface ModelSafeIssue {
  code: string;
  message: string;
  path?: (string | number)[];
  fieldId?: string;
}

/** Model-safe suggestion summary (structural spec + fixed template reasons/warning codes). */
export interface ModelSafeSuggestion {
  spec: ModelSafeChartSpec;
  reasons: string[];
  warningCodes: string[];
  warnings: string[];
  requiresConfirmation: boolean;
}

export interface ModelSafeToolError {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  issues?: ModelSafeIssue[];
}

export interface ChartProposePayload {
  schemaVersion: "1";
  resultId: string;
  status: "complete" | "needs-mapping" | "error";
  dataset?: ModelSafeDatasetSummary;
  spec?: ModelSafeChartSpec;
  warnings?: ModelSafeIssue[];
  suggestions?: ModelSafeSuggestion[];
  error?: ModelSafeToolError;
  uiResourceUri?: string;
  modelDescriptors?: ModelInsightDescriptor[];
}

export interface ChartSuggestPayload {
  schemaVersion: "1";
  dataset: ModelSafeDatasetSummary;
  suggestions: ModelSafeSuggestion[];
}

export interface ChartInsightsPayload {
  schemaVersion: "1";
  datasetId: string;
  specId: string;
  modelDescriptors: ModelInsightDescriptor[];
  uiResourceUri?: string;
}

export interface ChartpatchMcpServerOptions {
  /**
   * Resolve a dataset on the server by id, after your own per-principal authorization.
   * Return `undefined` or `null` (or throw `ChartpatchError("ACCESS_DENIED")`) when unknown
   * or unauthorized.
   */
  resolveDataset?: ResolveDatasetFn;
  /** Static datasets keyed by dataset id. Checked before `resolveDataset` when both are provided. */
  datasets?: ReadonlyMap<string, ChartDataset> | Readonly<Record<string, ChartDataset>>;
  /**
   * Optional default principal for direct in-process `handleMessage` / helper calls.
   * HTTP transport (`createHttpHandler`) ALWAYS requires an explicit `resolvePrincipal(request)`
   * and never falls back to `defaultPrincipal`.
   */
  defaultPrincipal?: McpPrincipal;
  /** Server name announced in `initialize`. Defaults to `"chartpatch-mcp"`. */
  name?: string;
  /** Server version announced in `initialize`. Defaults to `"0.1.0-preview.3"`. */
  version?: string;
  /** Maximum number of validated results kept in the bounded LRU store. Defaults to 50. */
  maxStoredResults?: number;
  /** Custom opaque result id generator. Defaults to `"cp-<uuid>"`. */
  createResultId?: () => string;
  /** Optional hook for computing chart insights (defaults to `@chartpatch/core`'s `summarizeInsights`). */
  computeInsights?: (dataset: ChartDataset, spec: ChartSpec) => ChartInsights;
}

export interface ChartpatchMcpServer {
  /** Handle one MCP JSON-RPC 2.0 request or notification. Returns `null` for notifications. */
  handleMessage(message: unknown, callOptions?: McpCallOptions): Promise<JsonRpcResponse | null>;
  /** List MCP Apps resources available to the authenticated principal (with reauthorization). */
  listResources(principal?: McpPrincipal): Promise<McpResourceDescriptor[]>;
  /** Read the preloadable MCP App shell or an authorized `ui://chartpatch/chart/<resultId>` view. */
  readResource(uri: string, principal?: McpPrincipal): Promise<McpResourceContent | null>;
  /** Undo the latest presentation edit on an authorized stored result. Returns restored spec, or `null`. */
  undoResult(resultId: string, principal?: McpPrincipal): Promise<ChartSpec | null>;
}
