import type { ChartDataset, ChartSpec } from "@chartpatch/core";

/**
 * Rich default synthetic dataset for Studio.
 * Contains a unique date axis, a unique 6-item category axis, two additive measures, and a
 * percent margin measure so 10 of 11 chart types validate immediately on first visit while KPI
 * demonstrates the collapsible "Doesn't fit this data" disclosure.
 */
export const STUDIO_DEFAULT_DATASET: ChartDataset = {
  schemaVersion: "1",
  id: "studio-monthly-campaigns",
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
      id: "campaign",
      label: "Campaign",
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
    {
      id: "orders",
      label: "Orders",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "count",
      aggregation: "sum",
    },
    {
      id: "gross_margin",
      label: "Gross margin",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "percent",
      percentScale: "fraction",
      aggregation: "avg",
    },
  ],
  rows: [
    {
      month: "2026-05-01",
      campaign: "Spring Launch",
      revenue: 312000,
      orders: 2980,
      gross_margin: 0.382,
    },
    {
      month: "2026-06-01",
      campaign: "Partner Push",
      revenue: 348500,
      orders: 3310,
      gross_margin: 0.395,
    },
    {
      month: "2026-07-01",
      campaign: "Summer Sale",
      revenue: 374200,
      orders: 3590,
      gross_margin: 0.408,
    },
    {
      month: "2026-08-01",
      campaign: "Back to School",
      revenue: 392800,
      orders: 3760,
      gross_margin: 0.414,
    },
    {
      month: "2026-09-01",
      campaign: "Enterprise Q3",
      revenue: 418400,
      orders: 4020,
      gross_margin: 0.421,
    },
    {
      month: "2026-10-01",
      campaign: "Fall Promo",
      revenue: 456900,
      orders: 4390,
      gross_margin: 0.436,
    },
  ],
  grain: "aggregated",
  primaryKey: ["month"],
  completeness: {
    status: "complete",
    returnedRows: 6,
    totalRows: 6,
  },
  source: {
    provider: "fixture",
    resourceLabel: "Monthly campaigns & margin (synthetic)",
    resourceRef: "studio-monthly-campaigns",
    retrievedAt: "2026-10-31T12:00:00Z",
  },
  warnings: [],
};

export const STUDIO_DEFAULT_SPEC: ChartSpec = {
  schemaVersion: "1",
  id: "studio-monthly-campaigns-line",
  datasetId: STUDIO_DEFAULT_DATASET.id,
  type: "line",
  title: "Monthly campaign revenue",
  description: "May – Oct 2026, synthetic sample data.",
  x: "month",
  measures: ["revenue"],
};
