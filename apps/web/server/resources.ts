import "server-only";
import type { ChartDataset, Field } from "@chartpatch/core";
import { parseDataset } from "@chartpatch/core";
import detail from "@/fixtures/datasets/retail-detail.json";

/**
 * Registered fixture resources. The browser only ever sends these keys plus allowlisted
 * filters; the server resolves them. In fixture mode the "query" aggregates the synthetic
 * retail cube here, on the server, so it behaves like a governed backend query.
 */
export const REGIONS = ["East", "West", "Central"] as const;
export type Region = (typeof REGIONS)[number];
export interface ResourceFilters {
  region?: Region;
}

type Row = { month: string; region: string; channel: string; revenue: number; orders: number };
const cube = (detail as unknown as { rows: Row[] }).rows;
const RETRIEVED = "2026-10-31T12:00:00Z";
const PERIOD = "Nov 2025 – Oct 2026";

const MONTH: Field = {
  id: "month",
  label: "Month",
  type: "date",
  role: "dimension",
  nullable: false,
  timeGrain: "month",
};
const REGION: Field = {
  id: "region",
  label: "Region",
  type: "string",
  role: "dimension",
  nullable: false,
};
const CHANNEL: Field = {
  id: "channel",
  label: "Channel",
  type: "string",
  role: "dimension",
  nullable: false,
};
const REVENUE: Field = {
  id: "revenue",
  label: "Revenue",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "currency",
  currency: "USD",
  aggregation: "sum",
};
const ORDERS: Field = {
  id: "orders",
  label: "Orders",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "count",
  aggregation: "sum",
};

function dataset(
  id: string,
  label: string,
  fields: Field[],
  rows: Record<string, string | number>[],
  primaryKey: string[],
  filters: ResourceFilters,
): ChartDataset {
  const scope = filters.region ? ` · ${filters.region}` : "";
  return parseDataset({
    schemaVersion: "1",
    id: filters.region ? `${id}--${filters.region.toLowerCase()}` : id,
    fields,
    rows,
    grain: "aggregated",
    primaryKey,
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: {
      provider: "fixture",
      resourceLabel: `${label}${scope}`,
      resourceRef: id,
      retrievedAt: RETRIEVED,
    },
    warnings: [],
  });
}

function sumBy(rows: Row[], keys: (keyof Row)[], measures: ("revenue" | "orders")[]) {
  const map = new Map<string, Record<string, string | number>>();
  for (const r of rows) {
    const k = keys.map((key) => r[key]).join("|");
    const cur =
      map.get(k) ??
      Object.fromEntries([...keys.map((key) => [key, r[key]]), ...measures.map((m) => [m, 0])]);
    for (const m of measures) cur[m] = (cur[m] as number) + r[m];
    map.set(k, cur);
  }
  return [...map.values()];
}

const RESOURCES = {
  "overview-revenue": (rows: Row[], f: ResourceFilters) =>
    dataset(
      "overview-revenue",
      `Sample total revenue, ${PERIOD}`,
      [{ ...REVENUE, label: "Revenue" }],
      [{ revenue: rows.reduce((n, r) => n + r.revenue, 0) }],
      [],
      f,
    ),
  "overview-orders": (rows: Row[], f: ResourceFilters) =>
    dataset(
      "overview-orders",
      `Sample total orders, ${PERIOD}`,
      [ORDERS],
      [{ orders: rows.reduce((n, r) => n + r.orders, 0) }],
      [],
      f,
    ),
  "overview-aov": (rows: Row[], f: ResourceFilters) => {
    const revenue = rows.reduce((n, r) => n + r.revenue, 0);
    const orders = rows.reduce((n, r) => n + r.orders, 0);
    return dataset(
      "overview-aov",
      `Sample average order value, ${PERIOD}`,
      [
        {
          id: "aov",
          label: "Average order value (revenue ÷ orders)",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "avg",
        },
      ],
      [{ aov: Math.round((revenue / orders) * 100) / 100 }],
      [],
      f,
    );
  },
  "overview-monthly-revenue": (rows: Row[], f: ResourceFilters) =>
    dataset(
      "overview-monthly-revenue",
      "Sample monthly revenue",
      [MONTH, REVENUE],
      sumBy(rows, ["month"], ["revenue"]),
      ["month"],
      f,
    ),
  "overview-revenue-by-region": (rows: Row[], f: ResourceFilters) =>
    dataset(
      "overview-revenue-by-region",
      "Sample revenue by region",
      [REGION, REVENUE],
      sumBy(rows, ["region"], ["revenue"]),
      ["region"],
      f,
    ),
  "overview-revenue-by-channel": (rows: Row[], f: ResourceFilters) =>
    dataset(
      "overview-revenue-by-channel",
      "Sample revenue by channel",
      [CHANNEL, REVENUE],
      sumBy(rows, ["channel"], ["revenue"]),
      ["channel"],
      f,
    ),
  "overview-detail": (rows: Row[], f: ResourceFilters) =>
    dataset(
      "overview-detail",
      "Sample retail detail",
      [MONTH, REGION, CHANNEL, REVENUE, ORDERS],
      rows.map((r) => ({ ...r })),
      ["month", "region", "channel"],
      f,
    ),
} as const;

export type ResourceKey = keyof typeof RESOURCES;
export const RESOURCE_KEYS = Object.keys(RESOURCES) as ResourceKey[];

export function isResourceKey(key: unknown): key is ResourceKey {
  return typeof key === "string" && Object.hasOwn(RESOURCES, key);
}

/** Resolve a registered resource with allowlisted filters. Unknown filters were rejected earlier. */
export function resolveFixtureResource(key: ResourceKey, filters: ResourceFilters): ChartDataset {
  const rows = filters.region ? cube.filter((r) => r.region === filters.region) : cube;
  return RESOURCES[key](rows, filters);
}
