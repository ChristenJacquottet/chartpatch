import type { ChartDataset, Field } from "@chartpatch/core";
import { parseDataset } from "@chartpatch/core";
import detail from "@/fixtures/datasets/retail-detail.json";

export interface LiveboardTenantFixture {
  readonly id: string;
  readonly label: string;
  readonly scope: string;
  readonly currency: "USD" | "EUR";
  readonly description: string;
}

export interface LiveboardFetchResourceInput {
  tenantId: string;
  scope: string;
  resourceKey: string;
  filters: Record<string, string | undefined>;
  drillPath?: readonly { dimensionField: string; value: string }[];
  signal?: AbortSignal;
}

export interface LiveboardFetchDetailInput {
  tenantId: string;
  scope: string;
  filters: Record<string, string | undefined>;
  signal?: AbortSignal;
}

interface CubeRow {
  month: string;
  region: string;
  channel: string;
  revenue: number;
  orders: number;
  note: string;
}

type RawDetailRow = {
  month: string;
  region: string;
  channel: string;
  revenue: number;
  orders: number;
};

const BASE_ROWS = (detail as unknown as { rows: RawDetailRow[] }).rows;
const RETRIEVED_AT = "2026-10-31T12:00:00Z";
const PERIOD_LABEL = "Nov 2025 – Oct 2026";
const SIMULATED_LATENCY_MS = 15;

const EMEA_REGION_MAP: Record<string, string> = {
  East: "DACH",
  West: "UK & Ireland",
  Central: "Nordics",
};

/**
 * Two isolated synthetic tenant cubes derived deterministically from `retail-detail.json`.
 * Tenant A uses North America regions in USD; Tenant B uses EMEA regions in EUR so any
 * cross-tenant cache bleed would be immediately visible.
 */
export const LIVEBOARD_TENANTS: readonly LiveboardTenantFixture[] = [
  {
    id: "tenant-na",
    label: "Demo Tenant A — North America",
    scope: "retail:na",
    currency: "USD",
    description: "Sample data · North America retail cube (USD)",
  },
  {
    id: "tenant-na",
    label: "Demo Tenant A — NA (Online scope)",
    scope: "retail:na:online",
    currency: "USD",
    description: "Sample data · North America Online-only scope (USD)",
  },
  {
    id: "tenant-emea",
    label: "Demo Tenant B — EMEA",
    scope: "retail:emea",
    currency: "EUR",
    description: "Sample data · EMEA retail cube (EUR)",
  },
];

const NA_CUBE: readonly CubeRow[] = BASE_ROWS.map((row) => ({
  ...row,
  // Leading '+' exercises formula-safe CSV neutralization in the Underlying Data Drawer.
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

const MONTH_FIELD: Field = {
  id: "month",
  label: "Month",
  type: "date",
  role: "dimension",
  nullable: false,
  timeGrain: "month",
};

const REGION_FIELD: Field = {
  id: "region",
  label: "Region",
  type: "string",
  role: "dimension",
  nullable: false,
};

const CHANNEL_FIELD: Field = {
  id: "channel",
  label: "Channel",
  type: "string",
  role: "dimension",
  nullable: false,
};

const ORDERS_FIELD: Field = {
  id: "orders",
  label: "Orders",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "count",
  aggregation: "sum",
};

const NOTE_FIELD: Field = {
  id: "note",
  label: "Campaign note",
  type: "string",
  role: "dimension",
  nullable: false,
};

function currencyRevenueField(currency: "USD" | "EUR"): Field {
  return {
    id: "revenue",
    label: "Revenue",
    type: "number",
    role: "measure",
    nullable: false,
    unit: "currency",
    currency,
    aggregation: "sum",
  };
}

function currencyAovField(currency: "USD" | "EUR"): Field {
  return {
    id: "aov",
    label: "Average order value (revenue ÷ orders)",
    type: "number",
    role: "measure",
    nullable: false,
    unit: "currency",
    currency,
    aggregation: "avg",
  };
}

function sanitizeIdPart(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || "all";
}

function getTenantContext(
  tenantId: string,
  scope: string,
): {
  tenant: LiveboardTenantFixture;
  rows: readonly CubeRow[];
} {
  const tenant =
    LIVEBOARD_TENANTS.find((item) => item.id === tenantId && item.scope === scope) ??
    LIVEBOARD_TENANTS.find((item) => item.id === tenantId) ??
    LIVEBOARD_TENANTS[0]!;
  if (tenant.id === "tenant-emea") {
    return { tenant, rows: EMEA_CUBE };
  }
  if (tenant.scope === "retail:na:online") {
    return { tenant, rows: NA_CUBE.filter((row) => row.channel === "Online") };
  }
  return { tenant, rows: NA_CUBE };
}

function applyRowFilters(
  rows: readonly CubeRow[],
  filters: Record<string, string | undefined>,
  drillPath?: readonly { dimensionField: string; value: string }[],
): CubeRow[] {
  const active: Record<string, string> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value && value.length > 0) {
      active[key] = value;
    }
  }
  for (const step of drillPath ?? []) {
    if (step.dimensionField && step.value) {
      active[step.dimensionField] = step.value;
    }
  }

  return rows.filter((row) => {
    if (active.region && row.region !== active.region) return false;
    if (active.channel && row.channel !== active.channel) return false;
    if (active.month && row.month !== active.month) return false;
    return true;
  });
}

function groupSumRevenue(
  rows: readonly CubeRow[],
  keyField: "month" | "region" | "channel",
): Record<string, string | number>[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const key = row[keyField];
    totals.set(key, (totals.get(key) ?? 0) + row.revenue);
  }
  const entries = [...totals.entries()].map(([key, revenue]) => ({
    [keyField]: key,
    revenue,
  }));
  if (keyField === "month") {
    entries.sort((a, b) => String(a.month).localeCompare(String(b.month)));
  } else {
    entries.sort((a, b) => Number(b.revenue) - Number(a.revenue));
  }
  return entries;
}

function buildDataset(
  tenant: LiveboardTenantFixture,
  resourceKey: string,
  label: string,
  fields: Field[],
  rows: Record<string, string | number>[],
  primaryKey: string[],
  scopeParts: string[],
): ChartDataset {
  const suffix = scopeParts.length > 0 ? `--${scopeParts.map(sanitizeIdPart).join("--")}` : "";
  const scopeLabel = scopeParts.length > 0 ? ` · ${scopeParts.join(" / ")}` : "";
  return parseDataset({
    schemaVersion: "1",
    id: `${sanitizeIdPart(tenant.id)}--${sanitizeIdPart(resourceKey)}${suffix}`,
    fields,
    rows,
    grain: "aggregated",
    primaryKey,
    completeness: {
      status: "complete",
      returnedRows: rows.length,
      totalRows: rows.length,
    },
    source: {
      provider: "fixture",
      resourceLabel: `${label} (${tenant.currency})${scopeLabel}`,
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

function simulateLatency(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, SIMULATED_LATENCY_MS);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function activeScopeParts(
  filters: Record<string, string | undefined>,
  drillPath?: readonly { dimensionField: string; value: string }[],
): string[] {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(filters)) {
    if (value) parts.push(`${key}:${value}`);
  }
  for (const step of drillPath ?? []) {
    if (step.value) parts.push(`${step.dimensionField}:${step.value}`);
  }
  return parts;
}

/**
 * Deterministic async fixture resource resolver with tiny latency so singleflight
 * coalescing and SWR cache transitions behave realistically in browser demos and E2E tests.
 */
export async function fetchLiveboardResource(
  input: LiveboardFetchResourceInput,
): Promise<ChartDataset> {
  await simulateLatency(input.signal);
  const { tenant, rows: tenantRows } = getTenantContext(input.tenantId, input.scope);
  const filtered = applyRowFilters(tenantRows, input.filters, input.drillPath);
  const scopeParts = activeScopeParts(input.filters, input.drillPath);
  const revenueField = currencyRevenueField(tenant.currency);

  switch (input.resourceKey) {
    case "kpi-revenue": {
      const revenue = filtered.reduce((sum, row) => sum + row.revenue, 0);
      return buildDataset(
        tenant,
        input.resourceKey,
        `Sample total revenue, ${PERIOD_LABEL}`,
        [revenueField],
        [{ revenue }],
        [],
        scopeParts,
      );
    }
    case "kpi-orders": {
      const orders = filtered.reduce((sum, row) => sum + row.orders, 0);
      return buildDataset(
        tenant,
        input.resourceKey,
        `Sample total orders, ${PERIOD_LABEL}`,
        [ORDERS_FIELD],
        [{ orders }],
        [],
        scopeParts,
      );
    }
    case "kpi-aov": {
      const revenue = filtered.reduce((sum, row) => sum + row.revenue, 0);
      const orders = filtered.reduce((sum, row) => sum + row.orders, 0);
      const aov = orders > 0 ? Math.round((revenue / orders) * 100) / 100 : 0;
      return buildDataset(
        tenant,
        input.resourceKey,
        `Sample average order value, ${PERIOD_LABEL}`,
        [currencyAovField(tenant.currency)],
        [{ aov }],
        [],
        scopeParts,
      );
    }
    case "monthly-revenue":
      return buildDataset(
        tenant,
        input.resourceKey,
        "Sample monthly revenue",
        [MONTH_FIELD, revenueField],
        groupSumRevenue(filtered, "month"),
        ["month"],
        scopeParts,
      );
    case "revenue-by-channel":
      return buildDataset(
        tenant,
        input.resourceKey,
        "Sample revenue by channel",
        [CHANNEL_FIELD, revenueField],
        groupSumRevenue(filtered, "channel"),
        ["channel"],
        scopeParts,
      );
    case "revenue-by-region": {
      const drilledRegion = input.drillPath?.find((step) => step.dimensionField === "region");
      if (drilledRegion) {
        return buildDataset(
          tenant,
          "revenue-by-region-drill",
          `Sample channel revenue in ${drilledRegion.value}`,
          [CHANNEL_FIELD, revenueField],
          groupSumRevenue(filtered, "channel"),
          ["channel"],
          scopeParts,
        );
      }
      return buildDataset(
        tenant,
        input.resourceKey,
        "Sample revenue by region",
        [REGION_FIELD, revenueField],
        groupSumRevenue(filtered, "region"),
        ["region"],
        scopeParts,
      );
    }
    default:
      throw new Error(`Unknown liveboard resource "${input.resourceKey}".`);
  }
}

/**
 * Returns the exact authorized underlying rows for the Underlying Data Drawer and exports.
 */
export async function fetchLiveboardUnderlyingDetail(
  input: LiveboardFetchDetailInput,
): Promise<ChartDataset> {
  await simulateLatency(input.signal);
  const { tenant, rows: tenantRows } = getTenantContext(input.tenantId, input.scope);
  const filtered = applyRowFilters(tenantRows, input.filters);
  const scopeParts = activeScopeParts(input.filters);
  const revenueField = currencyRevenueField(tenant.currency);

  return buildDataset(
    tenant,
    "underlying-detail",
    "Sample retail detail",
    [MONTH_FIELD, REGION_FIELD, CHANNEL_FIELD, revenueField, ORDERS_FIELD, NOTE_FIELD],
    filtered.map((row) => ({
      month: row.month,
      region: row.region,
      channel: row.channel,
      revenue: row.revenue,
      orders: row.orders,
      note: row.note,
    })),
    ["month", "region", "channel"],
    scopeParts,
  );
}
