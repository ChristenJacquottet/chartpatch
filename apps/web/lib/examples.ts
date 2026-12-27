import type { ChartDataset, ChartSpec, Variant } from "@chartpatch/core";
import accounts from "@/fixtures/datasets/retail-accounts.json";
import activeCustomers from "@/fixtures/datasets/retail-active-customers.json";
import comboRevenueMargin from "@/fixtures/datasets/retail-combo-revenue-margin.json";
import conversionFunnel from "@/fixtures/datasets/retail-conversion-funnel.json";
import detail from "@/fixtures/datasets/retail-detail.json";
import monthlyOrders from "@/fixtures/datasets/retail-monthly-orders.json";
import monthlyRevenue from "@/fixtures/datasets/retail-monthly-revenue.json";
import monthlyRevenueByRegion from "@/fixtures/datasets/retail-monthly-revenue-by-region.json";
import ordersByChannel from "@/fixtures/datasets/retail-orders-by-channel.json";
import ordersByMonthChannel from "@/fixtures/datasets/retail-orders-by-month-channel.json";
import profitBridge from "@/fixtures/datasets/retail-profit-bridge.json";
import regionQuarterHeatmap from "@/fixtures/datasets/retail-region-quarter-heatmap.json";
import retailRevenueByRegion from "@/fixtures/datasets/retail-revenue-by-region.json";
import revenueByRegionChannel from "@/fixtures/datasets/retail-revenue-by-region-channel.json";
import totalOrders from "@/fixtures/datasets/retail-total-orders.json";
import { revenueByRegion, revenueByRegionBar } from "@/lib/fixtures";

/** Block identifiers; each matches a registry item and a component in the registry source. */
export const BLOCKS = [
  "bar-basic",
  "bar-grouped",
  "bar-stacked",
  "line-time-series",
  "area-time-series",
  "donut-share",
  "scatter-correlation",
  "combo-bar-line",
  "funnel-conversion",
  "waterfall-variance",
  "heatmap-matrix",
  "kpi-single",
  "kpi-trend",
  "data-table",
] as const;
export type BlockName = (typeof BLOCKS)[number];

export interface BlockExample {
  name: BlockName;
  title: string;
  summary: string;
  family:
    | "bar"
    | "line"
    | "area"
    | "donut"
    | "scatter"
    | "combo"
    | "funnel"
    | "waterfall"
    | "heatmap"
    | "kpi"
    | "table";
  variants: readonly Variant[];
  dataset: ChartDataset;
  spec: ChartSpec;
  /** Mapping rules shown on the detail page. */
  rules: string[];
}

const ds = (d: unknown) => d as ChartDataset;
const base = (id: string, datasetId: string, title: string, description: string) => ({
  schemaVersion: "1" as const,
  id,
  datasetId,
  title,
  description,
});

/** Canonical examples. Every dataset is synthetic (fixtures/README.md). */
export const EXAMPLES: Record<BlockName, BlockExample> = {
  "bar-basic": {
    name: "bar-basic",
    title: "Bar chart",
    summary: "Compare one measure across categories from a zero baseline.",
    family: "bar",
    variants: ["default", "gradient", "dotted", "hatched", "glow"],
    dataset: revenueByRegion,
    spec: revenueByRegionBar,
    rules: [
      "One dimension and one or more measures with one unit.",
      "Duplicate categories are refused, never summed.",
      "At most 30 visible categories; the table lists all.",
    ],
  },
  "bar-grouped": {
    name: "bar-grouped",
    title: "Grouped bar chart",
    summary: "Compare series side by side within each category.",
    family: "bar",
    variants: ["default", "gradient", "dotted", "hatched", "glow"],
    dataset: ds(revenueByRegionChannel),
    spec: {
      ...base(
        "revenue-by-region-channel",
        "retail-revenue-by-region-channel",
        "Revenue by region and channel",
        "Last 12 months, synthetic retail data.",
      ),
      type: "bar",
      category: "region",
      measures: ["revenue"],
      series: "channel",
      orientation: "vertical",
      stacking: "none",
    },
    rules: [
      "`series` needs exactly one measure.",
      "At most 12 series.",
      "Each (category, series) pair must be unique.",
    ],
  },
  "bar-stacked": {
    name: "bar-stacked",
    title: "Stacked bar chart",
    summary: "Show nonnegative, additive parts of a total.",
    family: "bar",
    variants: ["default", "gradient", "dotted", "hatched", "glow"],
    dataset: ds(ordersByMonthChannel),
    spec: {
      ...base(
        "orders-by-month-channel",
        "retail-orders-by-month-channel",
        "Orders by channel",
        "Monthly order volume by sales channel.",
      ),
      type: "bar",
      category: "month",
      measures: ["orders"],
      series: "channel",
      orientation: "vertical",
      stacking: "normal",
    },
    rules: [
      "Only additive measures (sum or count) stack.",
      "Values must be nonnegative and share one unit.",
      "Percentages and averages are refused.",
    ],
  },
  "line-time-series": {
    name: "line-time-series",
    title: "Line chart",
    summary: "Show one or several measures over time.",
    family: "line",
    variants: ["default", "dashed", "glow"],
    dataset: ds(monthlyRevenueByRegion),
    spec: {
      ...base(
        "monthly-revenue-by-region",
        "retail-monthly-revenue-by-region",
        "Monthly revenue by region",
        "Nov 2025 – Oct 2026.",
      ),
      type: "line",
      x: "month",
      measures: ["revenue"],
      series: "region",
    },
    rules: [
      "x is a date field; points stay in time order.",
      "Nulls leave gaps; lines never connect them.",
      "At most 5,000 points.",
    ],
  },
  "area-time-series": {
    name: "area-time-series",
    title: "Area chart",
    summary: "A single additive measure over time, filled from zero.",
    family: "area",
    variants: ["default", "gradient", "dotted", "hatched", "dashed", "glow"],
    dataset: ds(monthlyOrders),
    spec: {
      ...base(
        "monthly-orders",
        "retail-monthly-orders",
        "Monthly order volume",
        "Completed orders per month.",
      ),
      type: "area",
      x: "month",
      measures: ["orders"],
    },
    rules: [
      "Zero baseline.",
      "Use additive measures; overlapping non-additive areas get a warning.",
    ],
  },
  "donut-share": {
    name: "donut-share",
    title: "Donut chart",
    summary: "Shares of a complete total, with at most eight slices.",
    family: "donut",
    variants: ["default", "gradient"],
    dataset: ds(ordersByChannel),
    spec: {
      ...base(
        "orders-by-channel",
        "retail-orders-by-channel",
        "Orders by channel",
        "Share of orders over the last 12 months.",
      ),
      type: "donut",
      category: "channel",
      value: "orders",
    },
    rules: [
      "The result must be complete with a positive total.",
      "Nonnegative, additive values only; at most 8 slices.",
      "Zero slices are omitted with a note.",
    ],
  },
  "scatter-correlation": {
    name: "scatter-correlation",
    title: "Scatter chart",
    summary: "Relate two numeric measures across records.",
    family: "scatter",
    variants: ["default", "glow"],
    dataset: ds(accounts),
    spec: {
      ...base(
        "account-size-vs-aov",
        "retail-accounts",
        "Account size vs. average order value",
        "48 synthetic accounts.",
      ),
      type: "scatter",
      x: "account_size",
      y: "avg_order_value",
      label: "account",
    },
    rules: [
      "Two numeric measures; ids marked as dimensions are refused.",
      "At most 5,000 points.",
      "No fitted trend is implied.",
    ],
  },
  "combo-bar-line": {
    name: "combo-bar-line",
    title: "Combo bar + line",
    summary: "Pair zero-based bars with a trend line and explicit dual-axis labels.",
    family: "combo",
    variants: ["default", "gradient", "dashed", "glow"],
    dataset: ds(comboRevenueMargin),
    spec: {
      ...base(
        "combo-revenue-margin",
        "retail-combo-revenue-margin",
        "Monthly revenue and gross margin",
        "Revenue in USD (bars) paired with gross margin percentage (line) on labeled dual axes.",
      ),
      type: "combo",
      category: "month",
      barMeasures: ["revenue"],
      lineMeasures: ["gross_margin"],
      dualAxis: true,
      barAxisLabel: "Revenue (USD)",
      lineAxisLabel: "Gross margin (%)",
    },
    rules: [
      "Bar measures share one unit; line measures share one unit.",
      "Different bar and line units require `dualAxis: true` with explicit `barAxisLabel` and `lineAxisLabel`.",
      "Dual axes are refused when bar and line measures share the same unit.",
    ],
  },
  "funnel-conversion": {
    name: "funnel-conversion",
    title: "Conversion funnel",
    summary: "Track ordered stage counts with step-to-step and overall conversion rates.",
    family: "funnel",
    variants: ["default", "gradient"],
    dataset: ds(conversionFunnel),
    spec: {
      ...base(
        "funnel-conversion",
        "retail-conversion-funnel",
        "Checkout conversion funnel",
        "Sessions progressing from storefront visit to completed order.",
      ),
      type: "funnel",
      stage: "stage",
      value: "sessions",
      showConversion: true,
    },
    rules: [
      "Requires a complete result with 2–12 unique stages.",
      "Additive, nonnegative values only; the first stage must exceed zero.",
      "Non-monotonic stages receive a lint warning without dropping rows.",
    ],
  },
  "waterfall-variance": {
    name: "waterfall-variance",
    title: "Waterfall bridge",
    summary: "Decompose a financial or KPI bridge with explicit subtotal and total roles.",
    family: "waterfall",
    variants: ["default", "gradient", "hatched"],
    dataset: ds(profitBridge),
    spec: {
      ...base(
        "waterfall-profit-bridge",
        "retail-profit-bridge",
        "Operating profit bridge",
        "From gross revenue to operating profit with explicit subtotal and total roles.",
      ),
      type: "waterfall",
      category: "step",
      value: "amount",
      roleField: "step_role",
    },
    rules: [
      "Additive measures only, up to 30 unique steps.",
      "`roleField` separates `start`, `delta`, `subtotal`, and `total` so totals never double-count.",
      "Unmarked total rows and mismatched running sums are refused.",
    ],
  },
  "heatmap-matrix": {
    name: "heatmap-matrix",
    title: "Heatmap matrix",
    summary:
      "Compare a measure across two dimensions on a sequential or zero-anchored diverging ramp.",
    family: "heatmap",
    variants: ["default", "dotted"],
    dataset: ds(regionQuarterHeatmap),
    spec: {
      ...base(
        "heatmap-region-quarter",
        "retail-region-quarter-heatmap",
        "YoY revenue growth by region and quarter",
        "Zero-anchored diverging matrix across four regions and four quarters.",
      ),
      type: "heatmap",
      x: "quarter",
      y: "region",
      value: "growth_pct",
      scale: "diverging",
      presentation: { palette: "diverging", showLabels: true },
    },
    rules: [
      "Two distinct dimensions with unique (x, y) pairs; up to 24×24 bins and 400 cells.",
      "Missing cells stay empty rather than being coerced to zero.",
      "Mixed negative and positive values on a sequential scale trigger a diverging-scale lint.",
    ],
  },
  "kpi-single": {
    name: "kpi-single",
    title: "KPI",
    summary: "One validated value for an explicit period.",
    family: "kpi",
    variants: ["default", "gradient"],
    dataset: ds(totalOrders),
    spec: {
      ...base("total-orders", "retail-total-orders", "Total orders", "Nov 2025 – Oct 2026."),
      type: "kpi",
      value: "orders",
    },
    rules: ["Exactly one row: Chartpatch never sums rows into a KPI.", "No delta in v0.1."],
  },
  "kpi-trend": {
    name: "kpi-trend",
    title: "KPI with trend",
    summary: "The latest value of a measure with its history.",
    family: "kpi",
    variants: ["default", "gradient"],
    dataset: ds(activeCustomers),
    spec: {
      ...base(
        "active-customers",
        "retail-active-customers",
        "Active customers",
        "Distinct customers with an order in the month.",
      ),
      type: "kpi",
      value: "active_customers",
      trend: { x: "month", value: "active_customers" },
    },
    rules: [
      "The latest non-null point is shown and labeled as latest.",
      "The trend is never summed.",
    ],
  },
  "data-table": {
    name: "data-table",
    title: "Data table",
    summary: "Exact values with formatting and pagination.",
    family: "table",
    variants: ["default"],
    dataset: ds(detail),
    spec: {
      ...base(
        "retail-detail-table",
        "retail-detail",
        "Retail detail",
        "Revenue and orders by month, region, and channel.",
      ),
      type: "table",
      columns: ["month", "region", "channel", "revenue", "orders"],
    },
    rules: [
      "Values are never rounded for display.",
      "50 rows per page over already authorized rows.",
    ],
  },
};

export const RETAIL = {
  monthlyRevenue: ds(monthlyRevenue),
  revenueByRegion: ds(retailRevenueByRegion),
  detail: ds(detail),
  totalOrders: ds(totalOrders),
  activeCustomers: ds(activeCustomers),
  ordersByChannel: ds(ordersByChannel),
};
