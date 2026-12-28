import "server-only";
import type { ChartDataset, Field } from "@chartpatch/core";
import { parseDataset } from "@chartpatch/core";
import marketingArrBridge from "@/fixtures/datasets/marketing-arr-bridge-detail.json";
import marketingHeatmap from "@/fixtures/datasets/marketing-channel-heatmap-detail.json";
import marketingFunnel from "@/fixtures/datasets/marketing-funnel-detail.json";
import marketingPipeline from "@/fixtures/datasets/marketing-pipeline-detail.json";
import detail from "@/fixtures/datasets/retail-detail.json";
import supportDetail from "@/fixtures/datasets/support-tickets-detail.json";

/**
 * Registered fixture resources. The browser only ever sends these keys plus allowlisted
 * filters; the server resolves them. In fixture mode the "query" aggregates synthetic cubes
 * here, on the server, so it behaves like a governed backend query.
 */
export const REGIONS = ["East", "West", "Central"] as const;
export type Region = (typeof REGIONS)[number];
export interface ResourceFilters {
  region?: Region;
}

type Row = { month: string; region: string; channel: string; revenue: number; orders: number };
type SupportRow = {
  week: string;
  region: string;
  queue: string;
  open_tickets: number;
  resolved_tickets: number;
  first_response_sec: number;
  csat_score: number;
};
type FunnelRow = { region: string; stage: string; prospects: number };
type PipelineRow = {
  month: string;
  region: string;
  pipeline: number;
  opportunities: number;
  closed_won: number;
};
type ArrBridgeRow = { region: string; step: string; step_role: string; amount: number };
type HeatmapRow = {
  region: string;
  quarter: string;
  channel: string;
  leads: number;
  growth_rate: number;
};

const cube = (detail as unknown as { rows: Row[] }).rows;
const supportCube = (supportDetail as unknown as { rows: SupportRow[] }).rows;
const funnelCube = (marketingFunnel as unknown as { rows: FunnelRow[] }).rows;
const pipelineCube = (marketingPipeline as unknown as { rows: PipelineRow[] }).rows;
const arrBridgeCube = (marketingArrBridge as unknown as { rows: ArrBridgeRow[] }).rows;
const heatmapCube = (marketingHeatmap as unknown as { rows: HeatmapRow[] }).rows;

const RETRIEVED = "2026-10-31T12:00:00Z";
const PERIOD = "Nov 2025 – Oct 2026";
const LATEST_SUPPORT_WEEK = "2026-10-26";

const MONTH: Field = {
  id: "month",
  label: "Month",
  type: "date",
  role: "dimension",
  nullable: false,
  timeGrain: "month",
};
const WEEK: Field = {
  id: "week",
  label: "Week",
  type: "date",
  role: "dimension",
  nullable: false,
  timeGrain: "week",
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
const QUEUE: Field = {
  id: "queue",
  label: "Queue",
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
const OPEN_TICKETS: Field = {
  id: "open_tickets",
  label: "Open tickets",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "count",
  aggregation: "sum",
};
const RESOLVED_TICKETS: Field = {
  id: "resolved_tickets",
  label: "Resolved tickets",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "count",
  aggregation: "sum",
};
const FIRST_RESPONSE: Field = {
  id: "first_response_sec",
  label: "Median first response",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "duration",
  aggregation: "avg",
};
const CSAT_SCORE: Field = {
  id: "csat_score",
  label: "CSAT score",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "percent",
  percentScale: "fraction",
  aggregation: "avg",
};
const STAGE: Field = {
  id: "stage",
  label: "Stage",
  type: "string",
  role: "dimension",
  nullable: false,
};
const PROSPECTS: Field = {
  id: "prospects",
  label: "Accounts",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "count",
  aggregation: "sum",
};
const PIPELINE: Field = {
  id: "pipeline",
  label: "Qualified pipeline",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "currency",
  currency: "USD",
  aggregation: "sum",
};
const WIN_RATE: Field = {
  id: "win_rate",
  label: "Trial-to-paid rate",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "percent",
  percentScale: "fraction",
  aggregation: "avg",
};
const BRIDGE_STEP: Field = {
  id: "step",
  label: "ARR step",
  type: "string",
  role: "dimension",
  nullable: false,
};
const BRIDGE_ROLE: Field = {
  id: "step_role",
  label: "Step role",
  type: "string",
  role: "dimension",
  nullable: false,
};
const BRIDGE_AMOUNT: Field = {
  id: "amount",
  label: "ARR amount",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "currency",
  currency: "USD",
  aggregation: "sum",
};
const QUARTER: Field = {
  id: "quarter",
  label: "Quarter",
  type: "string",
  role: "dimension",
  nullable: false,
};
const GROWTH_RATE: Field = {
  id: "growth_rate",
  label: "QoQ pipeline growth",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "percent",
  percentScale: "fraction",
  aggregation: "avg",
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

function filterByRegion<T extends { region: string }>(rows: readonly T[], f: ResourceFilters): T[] {
  return f.region ? rows.filter((r) => r.region === f.region) : [...rows];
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

function aggregateSupportByWeek(rows: SupportRow[]) {
  const map = new Map<
    string,
    {
      week: string;
      open_tickets: number;
      resolved_tickets: number;
      weightedResponse: number;
      weightedCsat: number;
    }
  >();
  for (const r of rows) {
    const cur = map.get(r.week) ?? {
      week: r.week,
      open_tickets: 0,
      resolved_tickets: 0,
      weightedResponse: 0,
      weightedCsat: 0,
    };
    cur.open_tickets += r.open_tickets;
    cur.resolved_tickets += r.resolved_tickets;
    cur.weightedResponse += r.first_response_sec * r.resolved_tickets;
    cur.weightedCsat += r.csat_score * r.resolved_tickets;
    map.set(r.week, cur);
  }
  return [...map.values()]
    .sort((a, b) => a.week.localeCompare(b.week))
    .map((entry) => ({
      week: entry.week,
      open_tickets: entry.open_tickets,
      resolved_tickets: entry.resolved_tickets,
      first_response_sec: Math.round(entry.weightedResponse / entry.resolved_tickets),
      csat_score: Math.round((entry.weightedCsat / entry.resolved_tickets) * 1000) / 1000,
    }));
}

function sumSupportLatestBy(rows: SupportRow[], key: "queue" | "region") {
  const map = new Map<string, number>();
  for (const r of rows) {
    if (r.week !== LATEST_SUPPORT_WEEK) continue;
    map.set(r[key], (map.get(r[key]) ?? 0) + r.open_tickets);
  }
  return [...map.entries()].map(([k, open_tickets]) => ({ [key]: k, open_tickets }));
}

function aggregatePipelineByMonth(rows: PipelineRow[]) {
  const map = new Map<
    string,
    { month: string; pipeline: number; opportunities: number; closed_won: number }
  >();
  for (const r of rows) {
    const cur = map.get(r.month) ?? {
      month: r.month,
      pipeline: 0,
      opportunities: 0,
      closed_won: 0,
    };
    cur.pipeline += r.pipeline;
    cur.opportunities += r.opportunities;
    cur.closed_won += r.closed_won;
    map.set(r.month, cur);
  }
  return [...map.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((entry) => ({
      month: entry.month,
      pipeline: entry.pipeline,
      win_rate: Math.round((entry.closed_won / entry.opportunities) * 1000) / 1000,
    }));
}

const RESOURCES = {
  "overview-revenue": (f: ResourceFilters) => {
    const rows = filterByRegion(cube, f);
    return dataset(
      "overview-revenue",
      `Sample total revenue, ${PERIOD}`,
      [{ ...REVENUE, label: "Revenue" }],
      [{ revenue: rows.reduce((n, r) => n + r.revenue, 0) }],
      [],
      f,
    );
  },
  "overview-orders": (f: ResourceFilters) => {
    const rows = filterByRegion(cube, f);
    return dataset(
      "overview-orders",
      `Sample total orders, ${PERIOD}`,
      [ORDERS],
      [{ orders: rows.reduce((n, r) => n + r.orders, 0) }],
      [],
      f,
    );
  },
  "overview-aov": (f: ResourceFilters) => {
    const rows = filterByRegion(cube, f);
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
  "overview-monthly-revenue": (f: ResourceFilters) =>
    dataset(
      "overview-monthly-revenue",
      "Sample monthly revenue",
      [MONTH, REVENUE],
      sumBy(filterByRegion(cube, f), ["month"], ["revenue"]),
      ["month"],
      f,
    ),
  "overview-revenue-by-region": (f: ResourceFilters) =>
    dataset(
      "overview-revenue-by-region",
      "Sample revenue by region",
      [REGION, REVENUE],
      sumBy(filterByRegion(cube, f), ["region"], ["revenue"]),
      ["region"],
      f,
    ),
  "overview-revenue-by-channel": (f: ResourceFilters) =>
    dataset(
      "overview-revenue-by-channel",
      "Sample revenue by channel",
      [CHANNEL, REVENUE],
      sumBy(filterByRegion(cube, f), ["channel"], ["revenue"]),
      ["channel"],
      f,
    ),
  "overview-detail": (f: ResourceFilters) =>
    dataset(
      "overview-detail",
      "Sample retail detail",
      [MONTH, REGION, CHANNEL, REVENUE, ORDERS],
      filterByRegion(cube, f).map((r) => ({ ...r })),
      ["month", "region", "channel"],
      f,
    ),

  // Support tickets operations (/examples/dashboard multi-tenant RBAC story)
  "support-open-tickets-trend": (f: ResourceFilters) => {
    const weekly = aggregateSupportByWeek(filterByRegion(supportCube, f));
    return dataset(
      "support-open-tickets-trend",
      "Sample weekly open support tickets",
      [WEEK, OPEN_TICKETS],
      weekly.map(({ week, open_tickets }) => ({ week, open_tickets })),
      ["week"],
      f,
    );
  },
  "support-first-response-trend": (f: ResourceFilters) => {
    const weekly = aggregateSupportByWeek(filterByRegion(supportCube, f));
    return dataset(
      "support-first-response-trend",
      "Sample weekly first-response duration",
      [WEEK, FIRST_RESPONSE],
      weekly.map(({ week, first_response_sec }) => ({ week, first_response_sec })),
      ["week"],
      f,
    );
  },
  "support-csat-trend": (f: ResourceFilters) => {
    const weekly = aggregateSupportByWeek(filterByRegion(supportCube, f));
    return dataset(
      "support-csat-trend",
      "Sample weekly customer satisfaction",
      [WEEK, CSAT_SCORE],
      weekly.map(({ week, csat_score }) => ({ week, csat_score })),
      ["week"],
      f,
    );
  },
  "support-tickets-by-queue": (f: ResourceFilters) =>
    dataset(
      "support-tickets-by-queue",
      "Sample open tickets by queue",
      [QUEUE, OPEN_TICKETS],
      sumSupportLatestBy(filterByRegion(supportCube, f), "queue"),
      ["queue"],
      f,
    ),
  "support-tickets-by-region": (f: ResourceFilters) =>
    dataset(
      "support-tickets-by-region",
      "Sample open tickets by region",
      [REGION, OPEN_TICKETS],
      sumSupportLatestBy(filterByRegion(supportCube, f), "region"),
      ["region"],
      f,
    ),
  "support-weekly-volume": (f: ResourceFilters) => {
    const weekly = aggregateSupportByWeek(filterByRegion(supportCube, f));
    return dataset(
      "support-weekly-volume",
      "Sample weekly ticket volume",
      [WEEK, OPEN_TICKETS, RESOLVED_TICKETS],
      weekly.map(({ week, open_tickets, resolved_tickets }) => ({
        week,
        open_tickets,
        resolved_tickets,
      })),
      ["week"],
      f,
    );
  },

  // B2B marketing growth & funnel (/examples/workbench unique chart families)
  "marketing-qualified-pipeline": (f: ResourceFilters) => {
    const monthly = aggregatePipelineByMonth(filterByRegion(pipelineCube, f));
    return dataset(
      "marketing-qualified-pipeline",
      "Sample monthly qualified pipeline",
      [MONTH, PIPELINE],
      monthly.map(({ month, pipeline }) => ({ month, pipeline })),
      ["month"],
      f,
    );
  },
  "marketing-trial-conversion": (f: ResourceFilters) => {
    const monthly = aggregatePipelineByMonth(filterByRegion(pipelineCube, f));
    return dataset(
      "marketing-trial-conversion",
      "Sample monthly trial-to-paid conversion rate",
      [MONTH, WIN_RATE],
      monthly.map(({ month, win_rate }) => ({ month, win_rate })),
      ["month"],
      f,
    );
  },
  "marketing-funnel": (f: ResourceFilters) => {
    const rows = filterByRegion(funnelCube, f);
    const map = new Map<string, number>();
    for (const r of rows) {
      map.set(r.stage, (map.get(r.stage) ?? 0) + r.prospects);
    }
    return dataset(
      "marketing-funnel",
      "Sample B2B acquisition funnel",
      [STAGE, PROSPECTS],
      [...map.entries()].map(([stage, prospects]) => ({ stage, prospects })),
      ["stage"],
      f,
    );
  },
  "marketing-pipeline-combo": (f: ResourceFilters) => {
    const monthly = aggregatePipelineByMonth(filterByRegion(pipelineCube, f));
    return dataset(
      "marketing-pipeline-combo",
      "Sample pipeline and conversion rate",
      [MONTH, PIPELINE, WIN_RATE],
      monthly,
      ["month"],
      f,
    );
  },
  "marketing-arr-bridge": (f: ResourceFilters) => {
    const rows = filterByRegion(arrBridgeCube, f);
    const map = new Map<string, { step: string; step_role: string; amount: number }>();
    for (const r of rows) {
      const cur = map.get(r.step) ?? { step: r.step, step_role: r.step_role, amount: 0 };
      cur.amount += r.amount;
      map.set(r.step, cur);
    }
    return dataset(
      "marketing-arr-bridge",
      "Sample quarterly ARR bridge",
      [BRIDGE_STEP, BRIDGE_AMOUNT, BRIDGE_ROLE],
      [...map.values()],
      ["step"],
      f,
    );
  },
  "marketing-channel-heatmap": (f: ResourceFilters) => {
    const rows = filterByRegion(heatmapCube, f);
    const map = new Map<
      string,
      { quarter: string; channel: string; leads: number; weightedGrowth: number }
    >();
    for (const r of rows) {
      const key = `${r.channel}|${r.quarter}`;
      const cur = map.get(key) ?? {
        quarter: r.quarter,
        channel: r.channel,
        leads: 0,
        weightedGrowth: 0,
      };
      cur.leads += r.leads;
      cur.weightedGrowth += r.growth_rate * r.leads;
      map.set(key, cur);
    }
    return dataset(
      "marketing-channel-heatmap",
      "Sample channel pipeline growth matrix",
      [QUARTER, CHANNEL, GROWTH_RATE],
      [...map.values()].map((entry) => ({
        quarter: entry.quarter,
        channel: entry.channel,
        growth_rate: Math.round((entry.weightedGrowth / entry.leads) * 1000) / 1000,
      })),
      ["quarter", "channel"],
      f,
    );
  },
} as const;

export type ResourceKey = keyof typeof RESOURCES;
export const RESOURCE_KEYS = Object.keys(RESOURCES) as ResourceKey[];

export function isResourceKey(key: unknown): key is ResourceKey {
  return typeof key === "string" && Object.hasOwn(RESOURCES, key);
}

/** Resolve a registered resource with allowlisted filters. Unknown filters were rejected earlier. */
export function resolveFixtureResource(key: ResourceKey, filters: ResourceFilters): ChartDataset {
  return RESOURCES[key](filters);
}
