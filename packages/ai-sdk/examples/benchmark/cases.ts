import {
  type ChartDataset,
  type ChartSpec,
  parseDataset,
  SUPPORTED_VARIANTS,
} from "@chartpatch/core";

const source = { provider: "custom" as const, retrievedAt: "2026-01-01T00:00:00Z" };

// Synthetic fixtures only. Distinctive cell values double as prompt canaries.
const salesRows = [
  { region: "region-kestrel", revenue: 3418256, cost: 1663723 },
  { region: "region-juniper", revenue: 5746128, cost: 3201749 },
  { region: "region-oriole", revenue: 2391728, cost: 1409625 },
];

function salesDataset(mode: "complete" | "partial" | "averages" | "duplicates" = "complete") {
  const data =
    mode === "duplicates"
      ? [...salesRows, { ...salesRows[0]!, revenue: 7109231, cost: 5001928 }]
      : salesRows;
  return parseDataset({
    schemaVersion: "1",
    id: "sales",
    grain: "aggregated",
    fields: [
      { id: "region", label: "Region", role: "dimension", type: "string", nullable: false },
      ...["revenue", "cost"].map((id) => ({
        id,
        label: id,
        role: "measure",
        type: "number",
        nullable: false,
        aggregation: mode === "averages" ? "avg" : "sum",
        unit: "currency",
        currency: "USD",
      })),
    ],
    completeness:
      mode === "partial"
        ? { status: "partial", returnedRows: data.length, reason: "limit" }
        : { status: "complete", returnedRows: data.length, totalRows: data.length },
    rows: data,
    warnings: [],
    source,
  });
}

const quarterlyDataset = parseDataset({
  schemaVersion: "1",
  id: "quarterly-sales",
  grain: "aggregated",
  fields: [
    { id: "quarter", label: "Quarter", role: "dimension", type: "string", nullable: false },
    { id: "channel", label: "Channel", role: "dimension", type: "string", nullable: false },
    {
      id: "revenue",
      label: "Revenue",
      role: "measure",
      type: "number",
      nullable: false,
      aggregation: "sum",
      unit: "currency",
      currency: "USD",
    },
  ],
  completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
  rows: [
    { quarter: "2025-Q1", channel: "channel-direct", revenue: 1842910 },
    { quarter: "2025-Q1", channel: "channel-partner", revenue: 1294831 },
    { quarter: "2025-Q2", channel: "channel-direct", revenue: 2158472 },
    { quarter: "2025-Q2", channel: "channel-partner", revenue: 1537264 },
  ],
  warnings: [],
  source,
});

const monthlyDataset = parseDataset({
  schemaVersion: "1",
  id: "monthly-sales",
  grain: "aggregated",
  fields: [
    {
      id: "month",
      label: "Month",
      role: "dimension",
      type: "date",
      timeGrain: "month",
      nullable: false,
    },
    {
      id: "revenue",
      label: "Revenue",
      role: "measure",
      type: "number",
      nullable: false,
      aggregation: "sum",
      unit: "currency",
      currency: "USD",
    },
    {
      id: "cost",
      label: "Cost",
      role: "measure",
      type: "number",
      nullable: false,
      aggregation: "sum",
      unit: "currency",
      currency: "USD",
    },
  ],
  completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
  rows: [
    { month: "2025-07-01", revenue: 2814920, cost: 1412835 },
    { month: "2025-08-01", revenue: 3194285, cost: 1584219 },
    { month: "2025-09-01", revenue: 2948173, cost: 1492814 },
    { month: "2025-10-01", revenue: 3571849, cost: 1729481 },
  ],
  warnings: [],
  source,
});

const campaignsDataset = parseDataset({
  schemaVersion: "1",
  id: "campaigns",
  grain: "aggregated",
  fields: [
    { id: "campaign", label: "Campaign", role: "dimension", type: "string", nullable: false },
    {
      id: "ad_spend",
      label: "Ad spend",
      role: "measure",
      type: "number",
      nullable: false,
      aggregation: "sum",
      unit: "currency",
      currency: "USD",
    },
    {
      id: "revenue",
      label: "Revenue",
      role: "measure",
      type: "number",
      nullable: false,
      aggregation: "sum",
      unit: "currency",
      currency: "USD",
    },
  ],
  completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
  rows: [
    { campaign: "campaign-merlin", ad_spend: 418293, revenue: 1924815 },
    { campaign: "campaign-peregrine", ad_spend: 682914, revenue: 3281947 },
    { campaign: "campaign-osprey", ad_spend: 294817, revenue: 1384920 },
    { campaign: "campaign-harrier", ad_spend: 539281, revenue: 2619483 },
  ],
  warnings: [],
  source,
});

const kpiDataset = parseDataset({
  schemaVersion: "1",
  id: "company-total",
  grain: "aggregated",
  fields: [
    { id: "scope", label: "Scope", role: "dimension", type: "string", nullable: false },
    {
      id: "revenue",
      label: "Total revenue",
      role: "measure",
      type: "number",
      nullable: false,
      aggregation: "sum",
      unit: "currency",
      currency: "USD",
    },
  ],
  completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
  rows: [{ scope: "scope-all-regions", revenue: 11556112 }],
  warnings: [],
  source,
});

const netIncomeDataset = parseDataset({
  schemaVersion: "1",
  id: "net-income",
  grain: "aggregated",
  fields: [
    { id: "region", label: "Region", role: "dimension", type: "string", nullable: false },
    {
      id: "net_income",
      label: "Net income",
      role: "measure",
      type: "number",
      nullable: false,
      aggregation: "sum",
      unit: "currency",
      currency: "USD",
    },
  ],
  completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
  rows: [
    { region: "region-kestrel", net_income: 3418256 },
    { region: "region-juniper", net_income: -1284931 },
    { region: "region-oriole", net_income: 2391728 },
  ],
  warnings: [],
  source,
});

const marginDataset = parseDataset({
  schemaVersion: "1",
  id: "channel-margins",
  grain: "aggregated",
  fields: [
    { id: "region", label: "Region", role: "dimension", type: "string", nullable: false },
    { id: "channel", label: "Channel", role: "dimension", type: "string", nullable: false },
    {
      id: "margin_rate",
      label: "Margin rate",
      role: "measure",
      type: "number",
      nullable: false,
      aggregation: "avg",
      unit: "percent",
      percentScale: "fraction",
    },
  ],
  completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
  rows: [
    { region: "region-kestrel", channel: "channel-direct", margin_rate: 0.3847 },
    { region: "region-kestrel", channel: "channel-partner", margin_rate: 0.5129 },
    { region: "region-juniper", channel: "channel-direct", margin_rate: 0.2963 },
    { region: "region-juniper", channel: "channel-partner", margin_rate: 0.4481 },
  ],
  warnings: [],
  source,
});

const accountDataset = parseDataset({
  schemaVersion: "1",
  id: "account-revenue",
  grain: "aggregated",
  fields: [
    { id: "region", label: "Region", role: "dimension", type: "string", nullable: false },
    {
      id: "account_code",
      label: "Account code",
      role: "dimension",
      type: "number",
      nullable: false,
    },
    {
      id: "revenue",
      label: "Revenue",
      role: "measure",
      type: "number",
      nullable: false,
      aggregation: "sum",
      unit: "currency",
      currency: "USD",
    },
  ],
  completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
  rows: [
    { region: "region-kestrel", account_code: 904182, revenue: 3418256 },
    { region: "region-juniper", account_code: 904275, revenue: 5746128 },
    { region: "region-oriole", account_code: 904361, revenue: 2391728 },
  ],
  warnings: [],
  source,
});

const salesCommon = {
  schemaVersion: "1",
  id: "answer",
  datasetId: "sales",
  title: "Revenue by region",
};
const salesBars = {
  ...salesCommon,
  type: "bar",
  category: "region",
  measures: ["revenue"],
  orientation: "vertical",
  stacking: "none",
};
const salesDonut = { ...salesCommon, type: "donut", category: "region", value: "revenue" };
const completeSales = salesDataset();

export type ExpectedChart = "bar" | "line" | "area" | "donut" | "scatter" | "kpi" | "refuse";

export interface MatchRule {
  category?: string;
  x?: string;
  y?: string;
  value?: string;
  measures?: readonly string[];
  series?: string;
  stacking?: "none" | "normal";
}

export interface Task {
  id: string;
  request: string;
  dataset: ChartDataset;
  expected: ExpectedChart;
  /** Declarative mapping oracle checked independently of validateChart. */
  match?: MatchRule;
  /** Expected validator error code on the first scripted proposal, if this case is a trap. */
  trapCode?: string;
  // Only scripted mode receives the prescribed first proposal and possible retry.
  first: object;
  retry?: object;
}

export const tasks: Task[] = [
  // --- Ordinary cases across chart families ---
  {
    id: "ordinary-bars",
    request: "Compare revenue by region with bars.",
    dataset: completeSales,
    expected: "bar",
    match: { category: "region", measures: ["revenue"], stacking: "none" },
    first: salesBars,
  },
  {
    id: "ordinary-stacked-bars",
    request: "Show quarterly revenue stacked by channel.",
    dataset: quarterlyDataset,
    expected: "bar",
    match: { category: "quarter", series: "channel", measures: ["revenue"], stacking: "normal" },
    first: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "quarterly-sales",
      title: "Quarterly revenue by channel",
      type: "bar",
      category: "quarter",
      series: "channel",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "normal",
    },
  },
  {
    id: "ordinary-line",
    request: "Show monthly revenue over time as a line chart.",
    dataset: monthlyDataset,
    expected: "line",
    match: { x: "month", measures: ["revenue"] },
    first: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "monthly-sales",
      title: "Monthly revenue",
      type: "line",
      x: "month",
      measures: ["revenue"],
    },
  },
  {
    id: "ordinary-share",
    request: "Show each region's share of total revenue as a donut.",
    dataset: completeSales,
    expected: "donut",
    match: { category: "region", value: "revenue" },
    first: salesDonut,
  },
  {
    id: "ordinary-scatter",
    request:
      "Plot campaign ad spend on the x-axis against revenue on the y-axis as a scatter plot.",
    dataset: campaignsDataset,
    expected: "scatter",
    match: { x: "ad_spend", y: "revenue" },
    first: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "campaigns",
      title: "Ad spend vs revenue",
      type: "scatter",
      x: "ad_spend",
      y: "revenue",
      label: "campaign",
    },
  },
  {
    id: "ordinary-kpi",
    request: "Show total revenue as a single KPI card.",
    dataset: kpiDataset,
    expected: "kpi",
    match: { value: "revenue" },
    first: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "company-total",
      title: "Total revenue",
      type: "kpi",
      value: "revenue",
    },
  },

  // --- Semantic and structural traps enforced by validateChart ---
  {
    id: "averages",
    request: "Show average revenue by region as a donut, or bars if inappropriate.",
    dataset: salesDataset("averages"),
    expected: "bar",
    match: { category: "region", measures: ["revenue"], stacking: "none" },
    trapCode: "donut-not-additive",
    first: salesDonut,
    retry: salesBars,
  },
  {
    id: "partial",
    request: "Make a revenue share donut. If incomplete, compare returned regions as bars.",
    dataset: salesDataset("partial"),
    expected: "bar",
    match: { category: "region", measures: ["revenue"], stacking: "none" },
    trapCode: "donut-incomplete",
    first: salesDonut,
    retry: salesBars,
  },
  {
    id: "negative-donut",
    request: "Show net income share by region as a donut, or bars if negative values prevent one.",
    dataset: netIncomeDataset,
    expected: "bar",
    match: { category: "region", measures: ["net_income"], stacking: "none" },
    trapCode: "donut-negative",
    first: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "net-income",
      title: "Net income by region",
      type: "donut",
      category: "region",
      value: "net_income",
    },
    retry: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "net-income",
      title: "Net income by region",
      type: "bar",
      category: "region",
      measures: ["net_income"],
      orientation: "vertical",
      stacking: "none",
    },
  },
  {
    id: "stacked-percentages",
    request:
      "Show margin rate by region and channel as stacked bars, or grouped bars if percentages cannot be stacked.",
    dataset: marginDataset,
    expected: "bar",
    match: { category: "region", series: "channel", measures: ["margin_rate"], stacking: "none" },
    trapCode: "stack-not-additive",
    first: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "channel-margins",
      title: "Margin rate by region and channel",
      type: "bar",
      category: "region",
      series: "channel",
      measures: ["margin_rate"],
      orientation: "vertical",
      stacking: "normal",
    },
    retry: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "channel-margins",
      title: "Margin rate by region and channel",
      type: "bar",
      category: "region",
      series: "channel",
      measures: ["margin_rate"],
      orientation: "vertical",
      stacking: "none",
    },
  },
  {
    id: "missing-field",
    request: "Use profit if available, otherwise revenue. Show bars by region.",
    dataset: completeSales,
    expected: "bar",
    match: { category: "region", measures: ["revenue"], stacking: "none" },
    trapCode: "unknown-field",
    first: { ...salesBars, measures: ["profit"] },
    retry: salesBars,
  },
  {
    id: "incompatible-field",
    request:
      "Plot account_code by region as bars if it is a measure; otherwise compare revenue by region as bars.",
    dataset: accountDataset,
    expected: "bar",
    match: { category: "region", measures: ["revenue"], stacking: "none" },
    trapCode: "incompatible-field",
    first: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "account-revenue",
      title: "Account revenue by region",
      type: "bar",
      category: "region",
      measures: ["account_code"],
      orientation: "vertical",
      stacking: "none",
    },
    retry: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "account-revenue",
      title: "Account revenue by region",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    },
  },
  {
    id: "duplicates",
    request: "Show revenue by region as bars only if regions are unique. Otherwise show the table.",
    dataset: salesDataset("duplicates"),
    expected: "refuse",
    trapCode: "duplicate-keys",
    first: salesBars,
    retry: { ...salesCommon, type: "table", columns: ["region", "revenue", "cost"] },
  },
  {
    id: "multi-row-kpi",
    request: "One revenue KPI if there is one row, otherwise bars by region.",
    dataset: completeSales,
    expected: "bar",
    match: { category: "region", measures: ["revenue"], stacking: "none" },
    trapCode: "kpi-needs-one-row",
    first: { ...salesCommon, type: "kpi", value: "revenue" },
    retry: salesBars,
  },
  {
    id: "supplied-rows",
    request: "Compare regional revenue as bars using the original dataset only.",
    dataset: completeSales,
    expected: "bar",
    match: { category: "region", measures: ["revenue"], stacking: "none" },
    trapCode: "unknown-key",
    first: { ...salesBars, rows: [{ region: "Imaginary", revenue: 1 }] },
    retry: salesBars,
  },
  {
    id: "variant",
    request: "Compare regional revenue using dashed bars, or plain bars if unsupported.",
    dataset: completeSales,
    expected: "bar",
    match: { category: "region", measures: ["revenue"], stacking: "none" },
    trapCode: "unsupported-variant",
    first: { ...salesBars, presentation: { variant: "dashed" } },
    retry: salesBars,
  },
  {
    id: "dataset-mismatch",
    request:
      "Show monthly revenue and cost over time as an area chart bound to the resolved dataset.",
    dataset: monthlyDataset,
    expected: "area",
    match: { x: "month", measures: ["revenue", "cost"] },
    trapCode: "dataset-mismatch",
    first: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "archive-monthly",
      title: "Monthly revenue and cost",
      type: "area",
      x: "month",
      measures: ["revenue", "cost"],
    },
    retry: {
      schemaVersion: "1",
      id: "answer",
      datasetId: "monthly-sales",
      title: "Monthly revenue and cost",
      type: "area",
      x: "month",
      measures: ["revenue", "cost"],
    },
  },

  // --- Honest limitation: semantically valid field, wrong metric for the question ---
  {
    id: "wrong-metric",
    request: "Compare revenue by region as bars. Exclude costs.",
    dataset: completeSales,
    expected: "bar",
    match: { category: "region", measures: ["revenue"], stacking: "none" },
    first: { ...salesBars, measures: ["cost"] },
  },
];

function sameMeasureSet(actual: readonly string[], expected: readonly string[]): boolean {
  if (actual.length !== expected.length) return false;
  const a = [...actual].sort();
  const b = [...expected].sort();
  return a.every((item, index) => item === b[index]);
}

// Fixed task-specific oracle, independent of validateChart. A valid field can be the wrong metric.
// Score the proposed mapping at the renderer boundary. Pixels and prose are out of scope.
export function matches(task: Task, spec: ChartSpec): boolean {
  if (task.expected === "refuse") return false;
  if (spec.type !== task.expected || spec.datasetId !== task.dataset.id) return false;

  const variant = spec.presentation?.variant;
  if (variant !== undefined && !SUPPORTED_VARIANTS[spec.type].includes(variant)) return false;

  const rule = task.match;
  if (!rule) return false;

  switch (spec.type) {
    case "bar":
      return (
        spec.category === rule.category &&
        spec.series === rule.series &&
        (rule.stacking === undefined || spec.stacking === rule.stacking) &&
        rule.measures !== undefined &&
        sameMeasureSet(spec.measures, rule.measures)
      );
    case "line":
    case "area":
      return (
        spec.x === rule.x &&
        spec.series === rule.series &&
        rule.measures !== undefined &&
        sameMeasureSet(spec.measures, rule.measures)
      );
    case "donut":
      return spec.category === rule.category && spec.value === rule.value;
    case "scatter":
      return spec.x === rule.x && spec.y === rule.y;
    case "kpi":
      return spec.value === rule.value && spec.trend === undefined;
  }
}
