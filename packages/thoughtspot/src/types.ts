/**
 * Shared ThoughtSpot adapter types (SPEC.md §13.3). Types only: nothing here holds a host,
 * token, secret, or client, so browser code may import it.
 */
import type {
  DataWarning,
  ErrorCode,
  Field,
  FieldType,
  SemanticRole,
  TimeGrain,
} from "@chartpatch/core";

/** A registered, server-resolved upstream resource. The three kinds use different routes. */
export type ThoughtSpotResource =
  | { kind: "saved-answer"; answerId: string }
  | { kind: "liveboard-viz"; liveboardId: string; visualizationId: string }
  | {
      kind: "generated-answer";
      conversationId: string;
      sessionId: string;
      generationNumber: number;
    };

export type ThoughtSpotResourceKind = ThoughtSpotResource["kind"];

/** Server-derived identity. Never accepted from a browser. */
export interface AuthContext {
  subjectId: string;
  tenantKey: string;
  /** Server-derived key for the authorization scope the token is minted for. */
  authorizationScopeKey: string;
}

export interface ThoughtSpotToken {
  token: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

export type GetToken = (context: AuthContext) => Promise<ThoughtSpotToken>;

export interface ThoughtSpotAdapterOptions {
  /** Trusted server configuration: an `https://` origin, for example `https://example.thoughtspot.cloud`. */
  host: string;
  getToken: GetToken;
  /** Injection for tests and runtime portability. Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Per-operation budget for data requests, including retries. Default 30 000 ms. */
  requestTimeoutMs?: number;
  /** Byte limit per upstream response (decompressed). Default 5 MiB. */
  maxResponseBytes?: number;
  /** Override the descriptive `User-Agent`. */
  userAgent?: string;
  /**
   * Capabilities the operator has verified for this tenant. The probe cannot read them from
   * the tenant because the prose docs do not document a release or privilege field.
   */
  declaredCapabilities?: Partial<ThoughtSpotCapabilities>;
}

export interface ThoughtSpotCapabilities {
  /** As reported by the tenant, never assumed from docs. */
  tenantRelease?: string;
  savedAnswerData: boolean;
  liveboardVisualizationData: boolean;
  conversationStreaming: boolean;
  spotterProtocol: "v1-array" | "v2-object" | "unavailable";
  /** Includes the download-privilege check. */
  generatedAnswerCsv: boolean;
  serverFilters: boolean;
  stopGeneration: boolean;
}

/** Trusted metadata for one upstream column, matched by its upstream column name. */
export interface FieldMapColumn {
  /** Upstream column name (`column_names` entry or CSV header). */
  column: string;
  id: string;
  label?: string;
  type: FieldType;
  role: SemanticRole;
  nullable?: boolean;
  unit?: Field["unit"];
  currency?: string;
  percentScale?: Field["percentScale"];
  timeGrain?: TimeGrain;
  /** IANA zone used to turn epoch dates into calendar dates. Default `UTC` (with a warning). */
  timeZone?: string;
  aggregation?: Field["aggregation"];
}

/** Trusted, per-resource field metadata. Metadata always wins over inference. */
export interface FieldMap {
  columns: FieldMapColumn[];
  grain?: "raw" | "aggregated" | "unknown";
  /** Trusted display label for the resource. */
  label?: string;
}

/** An application-level filter. Only allowlisted fields and operators compile upstream. */
export interface ApplicationFilter {
  fieldId: string;
  op: "in" | "between";
  values: (string | number)[];
}

/** Server-side allowlist entry that says how a filterable field maps upstream. */
export interface AllowedFilter {
  fieldId: string;
  /** Upstream column name used in `runtime_filter`. */
  column: string;
  ops: ApplicationFilter["op"][];
  valueType: "string" | "number" | "date";
  /** Default 100. */
  maxValues?: number;
}

export interface FetchResourceOptions {
  signal?: AbortSignal;
  filters?: ApplicationFilter[];
  allowedFilters?: AllowedFilter[];
  fieldMap?: FieldMap;
  /** Opaque, scoped dataset id. Defaults to a random UUID. */
  datasetId?: string;
  /** Opaque application-owned reference recorded as `source.resourceRef`. */
  resourceRef?: string;
  /** Rows per upstream page. Default 1000, never more than `rowLimit`. */
  pageSize?: number;
  /** Chartpatch row limit. Default and maximum 5000. */
  rowLimit?: number;
}

export interface FetchResourceResult<TDataset> {
  dataset: TDataset;
  warnings: DataWarning[];
  /** True when values could not be parsed safely and a table is the honest presentation. */
  preferTable: boolean;
  capabilities?: Partial<ThoughtSpotCapabilities>;
}

/** Endpoint categories used in diagnostics. Never a URL. */
export type EndpointCategory =
  | "answer-data"
  | "liveboard-data"
  | "report-answer"
  | "system"
  | "conversation-create"
  | "conversation-stream"
  | "conversation-stop"
  | "auth";

/** Safe, server-side diagnostics. Never tokens, bodies, URLs, or ids. */
export interface ThoughtSpotDiagnostics {
  endpoint: EndpointCategory;
  status?: number;
  /** A documented upstream error code from a fixed allowlist, when recognized. */
  upstreamCode?: string;
  reason?: string;
}

export interface ThoughtSpotErrorShape {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  diagnostics?: ThoughtSpotDiagnostics;
}

/** Conversation creation settings (snake_case upstream). `enableSaveChat` defaults to false. */
export interface ConversationSettings {
  enableSaveChat?: boolean;
  enableReasoning?: boolean;
  enableNaturalLanguageAnswerGeneration?: boolean;
  enableContextualChangeAnalysis?: boolean;
}

/** A final, visible Spotter answer the gateway resolves through the CSV export path. */
export interface AnswerRef {
  conversationId: string;
  sessionId: string;
  generationNumber: number;
  /** Untrusted display text. */
  title?: string;
  /** Untrusted display text for an "Interpreted as" line. Never re-executed. */
  sageQuery?: string;
}
