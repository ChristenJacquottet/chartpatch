import type { ChartDataset, ChartSpec } from "@chartpatch/core";

/** Synthetic fixture datasets for `@chartpatch/bi-kit` unit tests. */
export const REGION_REVENUE_DATASET: ChartDataset = {
  schemaVersion: "1",
  id: "synthetic-region-revenue",
  fields: [
    {
      id: "region",
      label: "Region",
      type: "string",
      role: "dimension",
      nullable: false,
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
    { region: "East", revenue: 125000 },
    { region: "Central", revenue: 112000 },
    { region: "West", revenue: 98000 },
  ],
  grain: "aggregated",
  completeness: {
    status: "complete",
    returnedRows: 3,
    totalRows: 3,
  },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic Region Revenue",
    retrievedAt: "2026-10-31T12:00:00Z",
  },
  warnings: [],
};

export const REGION_REVENUE_SPEC: ChartSpec = {
  schemaVersion: "1",
  id: "spec-region-revenue-bar",
  datasetId: REGION_REVENUE_DATASET.id,
  title: "Revenue by region",
  type: "bar",
  category: "region",
  measures: ["revenue"],
  orientation: "vertical",
  stacking: "none",
};

export const MULTI_DIM_DATASET: ChartDataset = {
  schemaVersion: "1",
  id: "synthetic-sales-breakdown",
  fields: [
    {
      id: "region",
      label: "Region",
      type: "string",
      role: "dimension",
      nullable: false,
    },
    {
      id: "channel",
      label: "Channel",
      type: "string",
      role: "dimension",
      nullable: false,
    },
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
    {
      id: "margin_pct",
      label: "Margin",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "percent",
      percentScale: "fraction",
      aggregation: "avg",
    },
  ],
  rows: [
    { region: "East", channel: "Direct", month: "2026-01-01", revenue: 65000, margin_pct: 0.42 },
    { region: "East", channel: "Partner", month: "2026-02-01", revenue: 60000, margin_pct: 0.36 },
    { region: "Central", channel: "Direct", month: "2026-01-01", revenue: 72000, margin_pct: 0.39 },
    {
      region: "Central",
      channel: "Partner",
      month: "2026-02-01",
      revenue: 40000,
      margin_pct: 0.31,
    },
    { region: "West", channel: "Direct", month: "2026-01-01", revenue: 58000, margin_pct: 0.45 },
    { region: "West", channel: "Partner", month: "2026-02-01", revenue: 40000, margin_pct: 0.33 },
  ],
  grain: "aggregated",
  completeness: {
    status: "complete",
    returnedRows: 6,
    totalRows: 6,
  },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic Sales Breakdown",
    retrievedAt: "2026-10-31T12:00:00Z",
  },
  warnings: [],
};

export const MULTI_DIM_SPEC: ChartSpec = {
  schemaVersion: "1",
  id: "spec-sales-table",
  datasetId: MULTI_DIM_DATASET.id,
  title: "Sales breakdown",
  type: "table",
  columns: ["region", "channel", "month", "revenue", "margin_pct"],
};
