import { type ChartDataset, type ChartSpec, parseDataset } from "@chartpatch/core";

/**
 * Synthetic SaaS & retail executive fixtures validated at the boundary with `parseDataset`.
 * All numbers are hand-written synthetic sample data — replace with your API or warehouse query.
 */

const RETRIEVED_AT = "2026-10-31T12:00:00Z";

export interface DashboardPanel {
  id: string;
  dataset: ChartDataset;
  spec: ChartSpec;
}

export const kpiArrDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-kpi-arr",
  fields: [
    {
      id: "arr",
      label: "Annual recurring revenue",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
  ],
  rows: [{ arr: 4_406_860 }],
  grain: "aggregated",
  completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic ARR snapshot",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

export const kpiArrSpec: ChartSpec = {
  schemaVersion: "1",
  id: "kpi-arr",
  datasetId: kpiArrDataset.id,
  title: "Annual recurring revenue",
  description: "Trailing 12-month recurring revenue. Synthetic data.",
  type: "kpi",
  value: "arr",
};

export const kpiRetentionDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-kpi-retention",
  fields: [
    {
      id: "nrr",
      label: "Net dollar retention",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "percent",
      percentScale: "whole",
      aggregation: "avg",
    },
  ],
  rows: [{ nrr: 114.2 }],
  grain: "aggregated",
  completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic cohort retention",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

export const kpiRetentionSpec: ChartSpec = {
  schemaVersion: "1",
  id: "kpi-retention",
  datasetId: kpiRetentionDataset.id,
  title: "Net dollar retention",
  description: "Trailing 4-quarter enterprise cohort average. Synthetic data.",
  type: "kpi",
  value: "nrr",
};

export const monthlyRevenueDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-monthly-revenue",
  fields: [
    {
      id: "month",
      label: "Month",
      type: "date",
      role: "dimension",
      nullable: false,
      timeGrain: "month",
    },
    {
      id: "revenue",
      label: "Revenue",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
  ],
  rows: [
    { month: "2025-11-01", revenue: 359_707 },
    { month: "2025-12-01", revenue: 379_401 },
    { month: "2026-01-01", revenue: 401_283 },
    { month: "2026-02-01", revenue: 388_463 },
    { month: "2026-03-01", revenue: 382_436 },
    { month: "2026-04-01", revenue: 362_055 },
    { month: "2026-05-01", revenue: 351_110 },
    { month: "2026-06-01", revenue: 341_671 },
    { month: "2026-07-01", revenue: 330_937 },
    { month: "2026-08-01", revenue: 335_256 },
    { month: "2026-09-01", revenue: 368_329 },
    { month: "2026-10-01", revenue: 406_212 },
  ],
  grain: "aggregated",
  primaryKey: ["month"],
  completeness: { status: "complete", returnedRows: 12, totalRows: 12 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic monthly revenue",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

export const kpiMonthlyTrendSpec: ChartSpec = {
  schemaVersion: "1",
  id: "kpi-monthly-revenue-trend",
  datasetId: monthlyRevenueDataset.id,
  title: "Latest monthly revenue",
  description: "Latest month with 12-month history. Synthetic data.",
  type: "kpi",
  value: "revenue",
  trend: { x: "month", value: "revenue" },
};

export const monthlyRevenueLineSpec: ChartSpec = {
  schemaVersion: "1",
  id: "monthly-revenue-line",
  datasetId: monthlyRevenueDataset.id,
  title: "Monthly revenue trend",
  description: "Nov 2025 to Oct 2026. Switch to area, bars, or table with zero refetch.",
  type: "line",
  x: "month",
  measures: ["revenue"],
};

export const regionChannelRevenueDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-region-channel-revenue",
  fields: [
    { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
    { id: "channel", label: "Channel", type: "string", role: "dimension", nullable: false },
    {
      id: "revenue",
      label: "Revenue",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
  ],
  rows: [
    { region: "East", channel: "Online", revenue: 636_668 },
    { region: "East", channel: "Retail", revenue: 587_341 },
    { region: "East", channel: "Partner", revenue: 433_231 },
    { region: "West", channel: "Online", revenue: 504_247 },
    { region: "West", channel: "Retail", revenue: 481_090 },
    { region: "West", channel: "Partner", revenue: 350_290 },
    { region: "Central", channel: "Online", revenue: 524_834 },
    { region: "Central", channel: "Retail", revenue: 514_080 },
    { region: "Central", channel: "Partner", revenue: 375_079 },
  ],
  grain: "aggregated",
  primaryKey: ["region", "channel"],
  completeness: { status: "complete", returnedRows: 9, totalRows: 9 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic revenue by region and channel",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

export const regionChannelBarSpec: ChartSpec = {
  schemaVersion: "1",
  id: "region-channel-bar",
  datasetId: regionChannelRevenueDataset.id,
  title: "Revenue by region and channel",
  description: "Toggle grouped vs stacked bars in place. Synthetic data.",
  type: "bar",
  category: "region",
  measures: ["revenue"],
  series: "channel",
  orientation: "vertical",
  stacking: "none",
};

export const monthlyExpansionDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-monthly-expansion",
  fields: [
    {
      id: "month",
      label: "Month",
      type: "date",
      role: "dimension",
      nullable: false,
      timeGrain: "month",
    },
    {
      id: "expansion",
      label: "Net expansion ARR",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
  ],
  rows: [
    { month: "2025-11-01", expansion: 42_100 },
    { month: "2025-12-01", expansion: 48_900 },
    { month: "2026-01-01", expansion: 55_400 },
    { month: "2026-02-01", expansion: 51_250 },
    { month: "2026-03-01", expansion: 58_600 },
    { month: "2026-04-01", expansion: 61_300 },
    { month: "2026-05-01", expansion: 59_800 },
    { month: "2026-06-01", expansion: 64_900 },
    { month: "2026-07-01", expansion: 67_200 },
    { month: "2026-08-01", expansion: 71_450 },
    { month: "2026-09-01", expansion: 74_800 },
    { month: "2026-10-01", expansion: 79_350 },
  ],
  grain: "aggregated",
  primaryKey: ["month"],
  completeness: { status: "complete", returnedRows: 12, totalRows: 12 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic monthly expansion ARR",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

export const monthlyExpansionAreaSpec: ChartSpec = {
  schemaVersion: "1",
  id: "monthly-expansion-area",
  datasetId: monthlyExpansionDataset.id,
  title: "Monthly net expansion ARR",
  description: "Upgrade and seat expansion trajectory. Synthetic data.",
  type: "area",
  x: "month",
  measures: ["expansion"],
  presentation: { variant: "gradient" },
};

export const regionRevenueDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-region-revenue",
  fields: [
    { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
    {
      id: "revenue",
      label: "Revenue",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
  ],
  rows: [
    { region: "East", revenue: 1_657_240 },
    { region: "Central", revenue: 1_413_993 },
    { region: "West", revenue: 1_335_627 },
  ],
  grain: "aggregated",
  primaryKey: ["region"],
  completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic revenue by region",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

export const regionRevenueBarSpec: ChartSpec = {
  schemaVersion: "1",
  id: "region-revenue-bar",
  datasetId: regionRevenueDataset.id,
  title: "Revenue by region",
  description: "Complete additive totals — supports bars, donut share, or exact table.",
  type: "bar",
  category: "region",
  measures: ["revenue"],
  orientation: "vertical",
  stacking: "none",
};

/**
 * Synthetic non-additive measure dataset (average order value per account).
 * Used to demonstrate semantic validation: bars are valid, while a donut is rejected.
 */
export const accountAverageOrderDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-account-aov",
  fields: [
    { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
    {
      id: "average_order",
      label: "Average order value",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "avg",
    },
  ],
  rows: [
    { account: "Kestrel Studio", average_order: 160.77 },
    { account: "Juniper Works", average_order: 254.06 },
    { account: "Oriole Press", average_order: 187.84 },
    { account: "Alder Systems", average_order: 219.45 },
  ],
  grain: "aggregated",
  primaryKey: ["account"],
  completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic account average order value",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

export const accountAverageOrderBarSpec: ChartSpec = {
  schemaVersion: "1",
  id: "account-aov-bar",
  datasetId: accountAverageOrderDataset.id,
  title: "Average order value by account",
  description: "Non-additive average — notice donut is disabled by semantic validation.",
  type: "bar",
  category: "account",
  measures: ["average_order"],
  orientation: "vertical",
  stacking: "none",
};

export const DASHBOARD_KPIS: readonly DashboardPanel[] = [
  { id: "kpi-arr", dataset: kpiArrDataset, spec: kpiArrSpec },
  { id: "kpi-retention", dataset: kpiRetentionDataset, spec: kpiRetentionSpec },
  { id: "kpi-mrr-trend", dataset: monthlyRevenueDataset, spec: kpiMonthlyTrendSpec },
];

export const DASHBOARD_CHARTS: readonly DashboardPanel[] = [
  { id: "monthly-revenue", dataset: monthlyRevenueDataset, spec: monthlyRevenueLineSpec },
  { id: "region-channel", dataset: regionChannelRevenueDataset, spec: regionChannelBarSpec },
  { id: "monthly-expansion", dataset: monthlyExpansionDataset, spec: monthlyExpansionAreaSpec },
  { id: "region-revenue", dataset: regionRevenueDataset, spec: regionRevenueBarSpec },
];
