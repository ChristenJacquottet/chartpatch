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

export type AdapterResult = Result<ChartDataset>;
