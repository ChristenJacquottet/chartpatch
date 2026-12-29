import type { Result } from "../errors.js";
import type {
  ChartDataset,
  DataWarning,
  Field,
  FieldType,
  SemanticRole,
  TimeGrain,
} from "../schemas/dataset.js";

export type FieldOverride = Partial<
  Pick<
    Field,
    | "label"
    | "type"
    | "role"
    | "nullable"
    | "unit"
    | "currency"
    | "percentScale"
    | "timeZone"
    | "timeGrain"
    | "aggregation"
    | "originalColumnId"
  >
>;

export interface AdapterOptions {
  /** Stable dataset id (defaults to "dataset"). */
  id?: string;
  grain?: ChartDataset["grain"];
  primaryKey?: string[];
  /** Explicit per-field metadata overrides keyed by field id or original column name. */
  fields?: Record<string, FieldOverride>;
  /** Completeness overrides. */
  completeness?: Partial<ChartDataset["completeness"]>;
  /** Source metadata overrides. */
  source?: Partial<Omit<ChartDataset["source"], "provider">> & {
    provider?: ChartDataset["source"]["provider"];
  };
  /** Extra warnings to attach. */
  warnings?: DataWarning[];
  /** Explicit retrievedAt ISO timestamp (defaults to current UTC ISO instant). */
  retrievedAt?: string;
}

export interface ColumnarColumn {
  name: string;
  label?: string;
  type?: FieldType | string;
  role?: SemanticRole;
  nullable?: boolean;
  unit?: Field["unit"];
  currency?: string;
  percentScale?: Field["percentScale"];
  timeZone?: string;
  timeGrain?: TimeGrain;
  aggregation?: Field["aggregation"];
  originalColumnId?: string;
  values: readonly unknown[] | ArrayLike<unknown>;
}

export interface CubeAnnotationMember {
  title?: string;
  shortTitle?: string;
  type?: string;
  format?: string;
  aggType?: string;
  currency?: string;
}

export interface CubeResultSet {
  data: readonly Record<string, unknown>[];
  annotation?: {
    measures?: Record<string, CubeAnnotationMember>;
    dimensions?: Record<string, CubeAnnotationMember>;
    timeDimensions?: Record<string, CubeAnnotationMember>;
  };
  query?: {
    limit?: number;
    offset?: number;
    timezone?: string;
    timeDimensions?: readonly { dimension: string; granularity?: string }[];
  };
  total?: number;
}

export interface MetabaseColumn {
  name: string;
  display_name?: string;
  base_type?: string;
  effective_type?: string;
  semantic_type?: string | null;
  unit?: string | null;
  field_ref?: unknown;
  settings?: {
    currency?: string;
    number_style?: string;
  };
}

export interface MetabaseDatasetPayload {
  data: {
    cols: readonly MetabaseColumn[];
    rows: readonly (readonly unknown[])[];
    rows_truncated?: number;
    results_timezone?: string;
  };
  row_count?: number;
  status?: string;
}

export interface SnowflakeRowType {
  name: string;
  type: string;
  length?: number | null;
  precision?: number | null;
  scale?: number | null;
  nullable?: boolean;
  byteLength?: number | null;
  collation?: string | null;
  database?: string;
  schema?: string;
  table?: string;
}

export interface SnowflakePartitionInfo {
  rowCount: number;
  uncompressedSize?: number;
  compressedSize?: number;
}

/**
 * Verified query metadata extracted from a Snowflake Cortex Analyst REST response
 * (`POST /api/v2/cortex/analyst/message`), where it resides at
 * `message.content[].confidence.verified_query_used`.
 */
export interface SnowflakeCortexVerifiedQuery {
  name?: string;
  question?: string;
  sql?: string;
  verifiedBy?: string;
  verified_by?: string;
  verifiedAt?: number;
  verified_at?: number;
}

export interface SnowflakeResultSetMetaData {
  numRows?: number;
  format?: string;
  rowType: readonly SnowflakeRowType[];
  partitionInfo?: readonly SnowflakePartitionInfo[];
}

/**
 * Executed Snowflake SQL REST API v2 response (`POST /api/v2/statements`), optionally
 * enriched with provenance extracted from a preceding Cortex Analyst response
 * (`POST /api/v2/cortex/analyst/message`: top-level `request_id`,
 * `message.content[].statement`, and `message.content[].confidence.verified_query_used`).
 * Raw `sql` is never copied into client-facing `dataset.source.resourceLabel`.
 */
export interface SnowflakeSqlResult {
  resultSetMetaData?: SnowflakeResultSetMetaData;
  data?: readonly (readonly (string | number | boolean | null)[])[];
  code?: string;
  sqlState?: string;
  statementHandle?: string;
  statementStatusUrl?: string;
  message?: string;
  createdOn?: number;
  /**
   * Optional SQL extracted from `message.content[].statement`. Kept server-side
   * (used only to detect Cortex Analyst context; never copied to `dataset.source.resourceLabel`).
   */
  sql?: string;
  /**
   * Optional verified query metadata extracted from
   * `message.content[].confidence.verified_query_used`.
   */
  verifiedQueryUsed?: SnowflakeCortexVerifiedQuery | boolean | string | null;
  /** Optional Cortex Analyst request identifier extracted from top-level `request_id`. */
  requestId?: string;
  /** Optional snake_case alias for `verifiedQueryUsed`. */
  verified_query_used?: SnowflakeCortexVerifiedQuery | boolean | string | null;
  /** Optional snake_case alias for `requestId`. */
  request_id?: string;
}

export interface DatabricksColumnInfo {
  name: string;
  position?: number;
  type_name?: string;
  type_text?: string;
  type_precision?: number;
  type_scale?: number;
  type_interval_type?: string;
}

export interface DatabricksChunkInfo {
  chunk_index?: number;
  row_offset?: number;
  row_count?: number;
  byte_count?: number;
}

export interface DatabricksManifest {
  format?: string;
  schema: {
    column_count?: number;
    columns: readonly DatabricksColumnInfo[];
  };
  total_row_count?: number;
  total_chunk_count?: number;
  total_byte_count?: number;
  truncated?: boolean;
  chunks?: readonly DatabricksChunkInfo[];
}

export interface DatabricksStatementStatus {
  state: string;
  error?: {
    error_code?: string;
    message?: string;
  };
}

export interface DatabricksResultData {
  chunk_index?: number;
  row_offset?: number;
  row_count?: number;
  data_array?: readonly (readonly (string | number | boolean | null)[])[];
  next_chunk_index?: number;
  next_chunk_internal_link?: string;
  external_links?: readonly unknown[];
}

export interface DatabricksStatementResponse {
  statement_id?: string;
  status?: DatabricksStatementStatus;
  manifest?: DatabricksManifest;
  result?: DatabricksResultData;
}

/**
 * Accepts either a Databricks AI/BI Genie attachment query-result envelope
 * (`{ statement_response }`) or a direct Databricks SQL Statement Execution API v2 response.
 */
export type DatabricksGenieQueryResult =
  | {
      statement_response: DatabricksStatementResponse;
    }
  | DatabricksStatementResponse;

export interface BigQueryFieldSchema {
  name: string;
  type: string;
  mode?: string;
  description?: string;
  precision?: string | number;
  scale?: string | number;
  fields?: readonly BigQueryFieldSchema[];
}

export interface BigQueryTableCell {
  v: unknown;
}

export interface BigQueryTableRow {
  f: readonly BigQueryTableCell[];
}

export interface BigQueryErrorProto {
  reason?: string;
  location?: string;
  debugInfo?: string;
  message?: string;
}

export interface BigQueryJobReference {
  projectId?: string;
  jobId?: string;
  location?: string;
}

export interface BigQueryQueryResultsPayload {
  kind?: string;
  etag?: string;
  schema?: {
    fields: readonly BigQueryFieldSchema[];
  };
  jobReference?: BigQueryJobReference;
  totalRows?: string | number;
  pageToken?: string;
  rows?: readonly BigQueryTableRow[];
  jobComplete?: boolean;
  cacheHit?: boolean;
  errors?: readonly BigQueryErrorProto[];
  error?: {
    code?: number;
    message?: string;
    errors?: readonly BigQueryErrorProto[];
  };
  status?: {
    state?: string;
    errorResult?: BigQueryErrorProto;
    errors?: readonly BigQueryErrorProto[];
  };
}

export type BigQueryTimestampFormat = "FLOAT64" | "INT64" | "ISO8601_STRING";

export interface BigQueryAdapterOptions extends AdapterOptions {
  /**
   * Table schema supplied separately for `tabledata.list` REST responses, which omit
   * `schema` on the wire. Accepts either `{ fields: [...] }` or a field array directly.
   */
  schema?: { fields: readonly BigQueryFieldSchema[] } | readonly BigQueryFieldSchema[];
  /**
   * Matches BigQuery REST `formatOptions.useInt64Timestamp`. When `true`, integer
   * `TIMESTAMP` values are decoded consistently as microseconds since the Unix epoch.
   */
  useInt64Timestamp?: boolean;
  /**
   * Matches BigQuery REST `formatOptions.timestampOutputFormat` (`"FLOAT64"`, `"INT64"`,
   * or `"ISO8601_STRING"`). Defaults to `"FLOAT64"` (or `"INT64"` when
   * `useInt64Timestamp: true`).
   */
  timestampOutputFormat?: BigQueryTimestampFormat;
}

export type AdapterResult = Result<ChartDataset>;
