import type { ChartDataset, Field } from "@chartpatch/core";
import { parseDataset } from "@chartpatch/core";
import detail from "@/fixtures/datasets/retail-detail.json";

/** The only fields a request may group, filter, or drill by. Anything else is refused. */
export const PATCHBOARD_DIMENSION_IDS = ["region", "channel", "month"] as const;
export type PatchboardDimensionId = (typeof PATCHBOARD_DIMENSION_IDS)[number];

export interface PatchboardTenantFixture {
  readonly id: string;
  readonly label: string;
  readonly scope: string;
  readonly currency: "USD" | "EUR";
  /** Starting goals, keyed by tile. */
  readonly goals: Readonly<Record<string, { value: number; label: string }>>;
}

export interface PatchboardFetchDetailInput {
  tenantId: string;
  scope: string;
  filters: Record<string, string | undefined>;
  /** Values to leave out, by field. */
  excludeFilters?: Record<string, readonly string[]>;
  signal?: AbortSignal;
}

export interface PatchboardFetchResourceInput extends PatchboardFetchDetailInput {
  resourceKey: string;
  /** Break the measure down by this field instead of the resource's own. */
  groupBy?: string;
  drillPath?: readonly { dimensionField: string; value: string }[];
}

interface CubeRow {
  month: string;
  region: string;
  channel: string;
  revenue: number;
  orders: number;
  note: string;
}

const BASE_ROWS = (detail as unknown as { rows: Omit<CubeRow, "note">[] }).rows;
const RETRIEVED_AT = "2026-10-31T12:00:00Z";
const SIMULATED_LATENCY_MS = 15;

const EMEA_REGION_MAP: Record<string, string> = {
  East: "DACH",
  West: "UK & Ireland",
  Central: "Nordics",
};

const NA_GOALS = {
  region: { value: 1_400_000, label: "Goal" },
  monthly: { value: 350_000, label: "Goal" },
};

/**
 * Three isolated synthetic scopes derived from `retail-detail.json`. North America is in USD and
 * EMEA in EUR with its own regions, so any row that crossed a tenant would be easy to see.
 */
export const PATCHBOARD_TENANTS: readonly PatchboardTenantFixture[] = [
  { id: "tenant-na", label: "NA Retail", scope: "retail:na", currency: "USD", goals: NA_GOALS },
  {
    id: "tenant-na",
    label: "NA Online",
    scope: "retail:na:online",
    currency: "USD",
    goals: {
      region: { value: 500_000, label: "Goal" },
      monthly: { value: 130_000, label: "Goal" },
    },
  },
  {
    id: "tenant-emea",
    label: "EMEA Retail",
    scope: "retail:emea",
    currency: "EUR",
    goals: {
      region: { value: 1_050_000, label: "Goal" },
      monthly: { value: 270_000, label: "Goal" },
    },
  },
];

const NA_CUBE: readonly CubeRow[] = BASE_ROWS.map((row) => ({
  ...row,
  // The leading "+" gives the formula-safe CSV export something to neutralize.
  note: row.month === "2025-11-01" && row.channel === "Online" ? "+Holiday promo" : "Standard",
}));

const EMEA_CUBE: readonly CubeRow[] = BASE_ROWS.map((row) => ({
  month: row.month,
  region: EMEA_REGION_MAP[row.region] ?? row.region,
  channel: row.channel,
  revenue: Math.round(row.revenue * 0.78),
  orders: Math.round(row.orders * 0.82),
  note: row.month === "2025-11-01" && row.channel === "Online" ? "+Autumn campaign" : "Standard",
}));

const DIMENSION_FIELDS: Record<PatchboardDimensionId, Field> = {
  region: { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
  channel: { id: "channel", label: "Channel", type: "string", role: "dimension", nullable: false },
  month: {
    id: "month",
    label: "Month",
    type: "date",
    role: "dimension",
    nullable: false,
    timeGrain: "month",
  },
};

const NOTE_FIELD: Field = {
  id: "note",
  label: "Campaign note",
  type: "string",
  role: "dimension",
  nullable: false,
};

type Measure = "revenue" | "orders" | "aov";

function measureField(measure: Measure, currency: "USD" | "EUR"): Field {
  if (measure === "orders") {
    return {
      id: "orders",
      label: "Orders",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "count",
      aggregation: "sum",
    };
  }
  return {
    id: measure,
    label: measure === "aov" ? "Average order" : "Revenue",
    type: "number",
    role: "measure",
    nullable: false,
    unit: "currency",
    currency,
    // An average never adds up to a whole, so nothing downstream may turn it into a share.
    aggregation: measure === "aov" ? "avg" : "sum",
  };
}

/** The measure of a group of detail rows. The average is always revenue over orders. */
function measureRows(rows: readonly CubeRow[], measure: Measure): number {
  const revenue = rows.reduce((sum, row) => sum + row.revenue, 0);
  const orders = rows.reduce((sum, row) => sum + row.orders, 0);
  if (measure === "revenue") return revenue;
  if (measure === "orders") return orders;
  return orders > 0 ? Math.round((revenue / orders) * 100) / 100 : 0;
}

const RESOURCES: Record<
  string,
  { label: string; measure: Measure; groupBy?: PatchboardDimensionId }
> = {
  "kpi-revenue": { label: "Sample revenue", measure: "revenue" },
  "kpi-orders": { label: "Sample orders", measure: "orders" },
  "kpi-aov": { label: "Sample average order", measure: "aov" },
  "revenue-by-region": {
    label: "Sample revenue by region",
    measure: "revenue",
    groupBy: "region",
  },
  "revenue-by-channel": {
    label: "Sample revenue by channel",
    measure: "revenue",
    groupBy: "channel",
  },
  "monthly-revenue": { label: "Sample monthly revenue", measure: "revenue", groupBy: "month" },
};

function assertDimension(field: string): PatchboardDimensionId {
  const known = PATCHBOARD_DIMENSION_IDS.find((id) => id === field);
  if (!known) throw new Error(`"${field}" is not a field this resource can use.`);
  return known;
}

function authorizedRows(
  tenantId: string,
  scope: string,
): {
  tenant: PatchboardTenantFixture;
  rows: readonly CubeRow[];
} {
  const tenant = PATCHBOARD_TENANTS.find((item) => item.id === tenantId && item.scope === scope);
  // An unknown pair gets nothing. It must never fall back to some other tenant's rows.
  if (!tenant) throw new Error("This tenant and scope are not authorized.");
  if (tenant.id === "tenant-emea") return { tenant, rows: EMEA_CUBE };
  if (tenant.scope === "retail:na:online") {
    return { tenant, rows: NA_CUBE.filter((row) => row.channel === "Online") };
  }
  return { tenant, rows: NA_CUBE };
}

interface Condition {
  field: PatchboardDimensionId;
  values: readonly string[];
  exclude: boolean;
}

function readConditions(
  input: Pick<PatchboardFetchResourceInput, "filters" | "excludeFilters" | "drillPath">,
): Condition[] {
  const conditions: Condition[] = [];
  for (const [field, value] of Object.entries(input.filters)) {
    if (value) conditions.push({ field: assertDimension(field), values: [value], exclude: false });
  }
  for (const step of input.drillPath ?? []) {
    conditions.push({
      field: assertDimension(step.dimensionField),
      values: [step.value],
      exclude: false,
    });
  }
  for (const [field, values] of Object.entries(input.excludeFilters ?? {})) {
    if (values.length > 0) {
      conditions.push({ field: assertDimension(field), values, exclude: true });
    }
  }
  return conditions;
}

function applyConditions(rows: readonly CubeRow[], conditions: readonly Condition[]): CubeRow[] {
  return rows.filter((row) =>
    conditions.every(({ field, values, exclude }) => values.includes(row[field]) !== exclude),
  );
}

function groupRows(
  rows: readonly CubeRow[],
  field: PatchboardDimensionId,
  measure: Measure,
): Record<string, string | number>[] {
  const groups = new Map<string, CubeRow[]>();
  for (const row of rows) {
    const group = groups.get(row[field]);
    if (group) group.push(row);
    else groups.set(row[field], [row]);
  }
  const entries = [...groups.entries()].map(([value, members]) => ({
    value,
    measure: measureRows(members, measure),
  }));
  entries.sort((a, b) =>
    field === "month" ? a.value.localeCompare(b.value) : b.measure - a.measure,
  );
  return entries.map((entry) => ({ [field]: entry.value, [measure]: entry.measure }));
}

/** A short stable suffix, so a long filter list can never overflow the dataset ID limit. */
function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function buildDataset(
  tenant: PatchboardTenantFixture,
  resourceKey: string,
  label: string,
  fields: Field[],
  rows: Record<string, string | number>[],
  primaryKey: string[],
  conditions: readonly Condition[],
): ChartDataset {
  return parseDataset({
    schemaVersion: "1",
    id: `${resourceKey}--${shortHash(JSON.stringify([tenant.id, tenant.scope, primaryKey, conditions]))}`,
    fields,
    rows,
    grain: "aggregated",
    primaryKey,
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: {
      provider: "fixture",
      resourceLabel: `${label} (${tenant.currency})`,
      resourceRef: `${tenant.scope}/${resourceKey}`,
      retrievedAt: RETRIEVED_AT,
    },
    warnings: [],
  });
}

function createAbortError(): Error {
  const err = new Error("Request aborted");
  err.name = "AbortError";
  return err;
}

/** Behave like a small network: a short delay, an abort signal, and a failure when offline. */
function simulateRequest(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        reject(new Error("The browser is offline."));
        return;
      }
      resolve();
    }, SIMULATED_LATENCY_MS);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** One aggregated result, computed from the detail rows the tenant and scope may read. */
export async function fetchPatchboardResource(
  input: PatchboardFetchResourceInput,
): Promise<ChartDataset> {
  await simulateRequest(input.signal);
  const resource = RESOURCES[input.resourceKey];
  if (!resource) throw new Error(`Unknown resource "${input.resourceKey}".`);
  const { tenant, rows } = authorizedRows(input.tenantId, input.scope);
  const conditions = readConditions(input);
  const filtered = applyConditions(rows, conditions);
  const groupBy = input.groupBy ? assertDimension(input.groupBy) : resource.groupBy;
  const measure = measureField(resource.measure, tenant.currency);

  return buildDataset(
    tenant,
    input.resourceKey,
    resource.label,
    groupBy ? [DIMENSION_FIELDS[groupBy], measure] : [measure],
    groupBy
      ? groupRows(filtered, groupBy, resource.measure)
      : [{ [resource.measure]: measureRows(filtered, resource.measure) }],
    groupBy ? [groupBy] : [],
    conditions,
  );
}

/** The exact rows the tenant and scope may read, for the underlying data rail and exports. */
export async function fetchPatchboardUnderlyingDetail(
  input: PatchboardFetchDetailInput,
): Promise<ChartDataset> {
  await simulateRequest(input.signal);
  const { tenant, rows } = authorizedRows(input.tenantId, input.scope);
  const conditions = readConditions(input);
  return buildDataset(
    tenant,
    "underlying-detail",
    "Sample retail detail",
    [
      DIMENSION_FIELDS.month,
      DIMENSION_FIELDS.region,
      DIMENSION_FIELDS.channel,
      measureField("revenue", tenant.currency),
      measureField("orders", tenant.currency),
      NOTE_FIELD,
    ],
    applyConditions(rows, conditions).map((row) => ({ ...row })),
    ["month", "region", "channel"],
    conditions,
  );
}
